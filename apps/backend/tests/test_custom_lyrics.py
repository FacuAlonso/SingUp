import json
from fastapi.testclient import TestClient
from app import main
from app.custom_lyrics import pasted_options
from app.contracts import NormalizedLyrics, LyricsSegment
from app.models import QueueEntry, VideoLyricsProfile
from test_playback import db_factory


TEXT = "We dance under the moon\nWe sing beneath the stars\nWe leave the night behind"


def captions():
    return NormalizedLyrics(language="en", source={"provider":"youtube-captions", "kind":"automatic"}, segments=[
        LyricsSegment(id=str(i), text=line, startMs=10000+i*5000, endMs=14000+i*5000)
        for i,line in enumerate(TEXT.splitlines())])


def test_paste_keeps_full_original_and_offers_reviewable_video_times():
    options = pasted_options(TEXT, [captions()])
    assert options[0]["lyrics"]["timingPrecision"] == "none"
    assert [s["text"] for s in options[0]["lyrics"]["segments"]] == TEXT.splitlines()
    assert options[1]["coverage"] == 100 and options[1]["needsReview"]
    assert [s["startMs"] for s in options[1]["lyrics"]["segments"]] == [10000,15000,20000]
    partial = captions();partial.segments = partial.segments[:2]
    result = pasted_options(TEXT,[partial])
    assert len(result[0]["lyrics"]["segments"]) == 3
    assert result[1]["lyrics"]["source"]["omittedLines"] == 1


def test_import_auth_revision_persistence_and_cached_captions(db_factory,monkeypatch):
    monkeypatch.setattr(main, "youtube_caption_candidates", lambda _: (_ for _ in ()).throw(AssertionError("cached captions must be reused")))
    with db_factory() as db:
        entry=db.get(QueueEntry,1)
        entry.lyrics_bundle_json=json.dumps({"options":[{"key":"youtube:automatic:en","label":"YouTube","lyrics":captions().model_dump()}],"defaultKey":None,"needsReview":True,"summary":"","errors":[]})
        db.commit()
    with TestClient(main.app) as client:
        body={"text":TEXT,"alignYoutube":True,"expectedRevision":0}
        assert client.post('/api/queue/1/custom-lyrics',json=body).status_code == 401
        headers={"Authorization":"Bearer "+main.issue_token()}
        response=client.post('/api/queue/1/custom-lyrics',headers=headers,json=body)
        assert response.status_code==200,response.text
        result=response.json()
        assert result['alignedCount']==1 and result['warning'] is None
        assert result['entry']['lyricsMode']=='manual'
        assert result['sources']['savedForVideo']
        assert client.post('/api/queue/1/custom-lyrics',headers=headers,json=body).status_code==409
        assert client.post('/api/queue/1/custom-lyrics',headers=headers,json={**body,'text':'  '}).status_code==422
        key=result['sources']['options'][-1]['key']
        selected=client.patch('/api/queue/1/lyrics-source',headers=headers,json={'sourceKey':key})
        assert selected.status_code==200
    with db_factory() as db:
        profile=db.get(VideoLyricsProfile,'testvideo00')
        assert profile and profile.source_key==key
        assert json.loads(db.get(QueueEntry,1).lyrics_json)['segments'][0]['startMs']==10000


def test_provider_failure_saves_original_and_lrc_keeps_its_times(db_factory,monkeypatch):
    def fail(_):raise RuntimeError('offline')
    monkeypatch.setattr(main,'youtube_caption_candidates',fail)
    with TestClient(main.app) as client:
        headers={'Authorization':'Bearer '+main.issue_token()}
        result=client.post('/api/queue/1/custom-lyrics',headers=headers,json={'text':TEXT,'expectedRevision':0}).json()
        assert result['warning'] and result['alignedCount']==0
        assert len(result['entry']['lyrics']['segments'])==3
        result=client.post('/api/queue/1/custom-lyrics',headers=headers,json={'text':'[00:10]One line\n[00:15]Next line','alignYoutube':False,'expectedRevision':1}).json()
        assert result['entry']['lyricsMode']=='auto'
        assert result['entry']['lyrics']['segments'][0]['startMs']==10000


def test_fetched_transcript_is_reused_for_another_paste(db_factory,monkeypatch):
    calls=[]
    def fetch(video):calls.append(video);return [captions()]
    monkeypatch.setattr(main,'youtube_caption_candidates',fetch)
    with TestClient(main.app) as client:
        headers={'Authorization':'Bearer '+main.issue_token()}
        for revision in [0,1]:
            result=client.post('/api/queue/1/custom-lyrics',headers=headers,json={'text':TEXT,'expectedRevision':revision})
            assert result.status_code==200,result.text
            assert result.json()['alignedCount']==1
        assert calls==['testvideo00']
