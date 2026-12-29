import asyncio
import json
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from fastapi.testclient import TestClient
from app import main, database
from app.lyrics import parse_lrc
from app.lyrics_profiles import restore_profile
from app.models import QueueEntry, PreparationJob, VideoLyricsProfile
from test_playback import db_factory, source_bundle


def test_custom_source_and_offset_are_reused_in_new_party_without_provider(db_factory,monkeypatch):
    calls=[]
    def get(record_id):
        calls.append(record_id)
        return parse_lrc('[00:10]Custom line\n[00:15]Next line',source={'id':record_id,'title':'The Code','artist':'Nemo'})
    monkeypatch.setattr(main,'lrclib_get',get)
    monkeypatch.setattr(main.videos,'check',lambda factory,video_id:{'videoId':video_id,'url':'https://youtu.be/'+video_id,'title':'Nemo - The Code','channel':'Nemo'})
    with TestClient(main.app) as client:
        headers={'Authorization':'Bearer '+main.issue_token()}
        result=client.post('/api/queue/1/lrclib-source',headers=headers,json={'recordId':123,'expectedRevision':0})
        assert result.status_code==200 and result.json()['sources']['savedForVideo']
        client.patch('/api/queue/1/lyrics-offset',headers=headers,json={'offsetMs':2750})
        client.patch('/api/queue/1/lyrics-style',headers=headers,json={'preset':'cinema'})
        assert client.post('/api/party-sessions',headers=headers,json={'name':'Another party'}).status_code==200
        fresh=client.post('/api/requests',json={'youtubeUrl':'https://youtu.be/testvideo00','singer':'Another guest','guestName':'Another guest'}).json()
        assert fresh['lyricsOffsetMs']==2750 and fresh['lyricsPreset'] is None
        assert fresh['lyrics']['segments'][0]['text']=='Custom line'
        assert fresh['lyricsSelection']['mode']=='manual-lrclib:123' and fresh['lyricsSelection']['savedForVideo']
        assert fresh['preparationStatus']=='READY_WITH_LYRICS' and fresh['lyricsLine']==-1 and not fresh['lyricsHidden']
        assert calls==[123]
        with db_factory() as db:
            assert list(db.scalars(select(PreparationJob)))==[]
            profile=db.get(VideoLyricsProfile,'testvideo00')
            assert profile.offset_ms==2750
            unrelated=QueueEntry(youtube_id='other-video',title='Another version')
            assert not restore_profile(db,unrelated)


def test_existing_custom_history_is_backfilled_once_and_survives_reopened_database(tmp_path,monkeypatch):
    path='sqlite:///'+str(tmp_path/'saved.db')
    engine=create_engine(path);monkeypatch.setattr(database,'engine',engine);database.initialize_database()
    lyrics=parse_lrc('[00:01]Permanent line',source={'id':7}).model_dump()
    bundle={'options':[{'key':'manual-lrclib:7','label':'Custom','lyrics':lyrics}],'defaultKey':'manual-lrclib:7'}
    with sessionmaker(bind=engine)() as db:
        for offset in [1000,2500]:
            db.add(QueueEntry(youtube_id='abcdefghijk',youtube_url='https://youtu.be/abcdefghijk',title='Song',singer='Old guest',guest_name='Old guest',lyrics_json=json.dumps(lyrics),lyrics_bundle_json=json.dumps(bundle),lyrics_source_key='manual-lrclib:7',lyrics_offset_ms=offset,lyrics_mode='manual'))
        db.commit()
    database.initialize_database();engine.dispose()
    reopened=create_engine(path);monkeypatch.setattr(database,'engine',reopened);database.initialize_database()
    with sessionmaker(bind=reopened)() as db:
        assert db.get(VideoLyricsProfile,'abcdefghijk').offset_ms==2500
        entry=QueueEntry(youtube_id='abcdefghijk',youtube_url='https://youtu.be/abcdefghijk',title='New request',singer='New guest',guest_name='New guest')
        assert restore_profile(db,entry)
        assert entry.lyrics_offset_ms==2500 and entry.lyrics_mode=='manual' and entry.lyrics_line==-1
        assert json.loads(entry.lyrics_json)['segments'][0]['text']=='Permanent line'
        db.get(QueueEntry,2).lyrics_offset_ms=9000;db.commit()
    database.initialize_database()
    with sessionmaker(bind=reopened)() as db:
        assert db.get(VideoLyricsProfile,'abcdefghijk').offset_ms==2500
    reopened.dispose()


def test_retry_does_not_replace_saved_timings_when_same_source_changes(db_factory,monkeypatch):
    bundle=source_bundle()
    chosen=next(row for row in bundle['options'] if row['key']=='lrclib:42')
    with db_factory() as db:
        entry=db.get(QueueEntry,1);entry.lyrics_source_key='lrclib:42';entry.lyrics_bundle_json=json.dumps(bundle);entry.lyrics_json=json.dumps(chosen['lyrics'])
        entry.lyrics_offset_ms=3500;main.save_profile(db,entry)
        db.add(PreparationJob(id='retry-saved',queue_entry_id=1,session_id='test',status='QUEUED'));db.commit()
    changed=json.loads(json.dumps(bundle))
    for row in changed['options']:
        for segment in row['lyrics']['segments']:
            segment['startMs']+=5000;segment['endMs']+=5000
    monkeypatch.setattr(main,'discover_sources',lambda *args:changed)
    class Governor:
        async def acquire(self):pass
        async def release(self):pass
    monkeypatch.setattr(main,'governor',Governor())
    async def run():
        worker=asyncio.create_task(main.prepare_worker());await main.work_queue.put('retry-saved');await asyncio.wait_for(main.work_queue.join(),3);worker.cancel();await asyncio.gather(worker,return_exceptions=True)
    asyncio.run(run())
    with db_factory() as db:
        entry=db.get(QueueEntry,1)
        assert json.loads(entry.lyrics_json)==chosen['lyrics'] and entry.lyrics_offset_ms==3500
        assert main.selection_summary(entry)['savedForVideo']
