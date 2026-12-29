import asyncio
import time
import json
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from app.database import Base
from app.models import PartySession, PlaybackState, QueueEntry, StageSettings, PreparationJob
from app.contracts import PlaybackCommand, StageSettingsUpdate, LyricsSourceUpdate
from app import main, playback


@pytest.fixture
def db_factory(monkeypatch, tmp_path):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    with factory() as db:
        db.add(PartySession(id="test", name="Caro", is_active=True))
        db.add(PlaybackState(id=1))
        db.add(StageSettings(id=1))
        for i in range(3):
            db.add(QueueEntry(session_id="test", youtube_id=f"testvideo{i:02}",
                youtube_url="https://www.youtube.com/watch?v=testvideo00",
                title=f"Canción {i}", singer="Caro", guest_name="Caro",
                preparation_status="READY_WITH_LYRICS"))
        db.commit()
    monkeypatch.setattr(main, "SessionLocal", factory)
    monkeypatch.setattr(main, "initialize_database", lambda: None)
    monkeypatch.setattr(main, "stages", main.StageRegistry())
    monkeypatch.setattr(main, "outbound_lock", asyncio.Lock())
    monkeypatch.setattr(main, "clients", set())
    monkeypatch.setattr(main, "work_queue", asyncio.Queue())
    async def no_discovery():
        return None
    monkeypatch.setattr(main, "start_discovery", no_discovery)
    monkeypatch.setattr(main, "waiting_library", main.WaitingMusicLibrary(tmp_path/"waiting-music", tmp_path/"music-cache"))
    yield factory
    engine.dispose()


def cmd(db, name, pos=None):
    playback.command(db, PlaybackCommand(command=name, commandId=f"{name}-{time.time_ns()}", positionMs=pos), "test", True)
    db.commit()


def test_play_is_manual_seek_has_revision_and_history_does_not_replay(db_factory):
    with db_factory() as db:
        state = db.get(PlaybackState, 1)
        assert state.view == "welcome"
        cmd(db, "play")
        assert state.queue_entry_id == 1 and state.status == "PLAYING"
        rev = state.revision
        cmd(db, "seek", 43000)
        assert state.position_ms == 43000 and state.revision > rev
        cmd(db, "next")
        assert db.get(QueueEntry, 1).disposition == "PLAYED"
        assert state.queue_entry_id == 2 and state.status == "WAITING"
        assert [entry["id"] for entry in main.snapshot()["queue"]] == [2, 3]
        assert [entry["id"] for entry in main.snapshot()["history"]] == [1]


def test_transition_waits_for_lyrics_then_countdown(db_factory):
    with db_factory() as db:
        state = db.get(PlaybackState, 1)
        cmd(db, "next")
        deadline = state.transition_at
        entry = db.get(QueueEntry, 1)
        entry.preparation_status = "SEARCHING_LYRICS"
        db.commit()
        assert not playback.tick(db, True, deadline + 100)
        assert state.status == "WAITING"
        entry.preparation_status = "READY_WITH_LYRICS"
        assert playback.tick(db, True, deadline + 100)
        assert state.status == "COUNTDOWN"
        assert not playback.tick(db, True, deadline + 109)
        assert playback.tick(db, True, deadline + 110)
        assert state.status == "PLAYING" and state.view == "song"


def test_first_request_uses_normal_preparation_and_final_countdown(db_factory):
    with db_factory() as db:
        state = db.get(PlaybackState, 1)
        entry = db.get(QueueEntry, 1)
        entry.preparation_status = "SEARCHING_LYRICS"
        assert not playback.tick(db, False, 100)
        assert state.status == "IDLE" and state.view == "welcome"
        assert playback.tick(db, True, 100)
        assert state.queue_entry_id == 1 and state.status == "WAITING"
        assert state.view == "preparation" and state.transition_at == 130
        assert all(e.disposition == "ACTIVE" for e in db.scalars(select(QueueEntry)))
        assert not playback.tick(db, True, 140)  # Lyrics still loading, no countdown.
        entry.preparation_status = "READY_WITH_LYRICS"
        assert playback.tick(db, True, 141, media_ready=False)
        assert state.status == "WAITING"
        assert playback.tick(db, True, 142, media_ready=True)
        assert playback.tick(db, True, 143)
        assert state.status == "COUNTDOWN" and state.transition_at == 153
        assert not playback.tick(db, True, 152)
        assert playback.tick(db, True, 153)
        assert state.status == "PLAYING" and state.view == "song"


@pytest.mark.parametrize("reason", ["empty", "history", "inactive_party", "disabled", "paused"])
def test_automatic_first_request_respects_idle_queue_and_operator(db_factory, reason):
    with db_factory() as db:
        state = db.get(PlaybackState, 1)
        if reason == "empty":
            for entry in db.scalars(select(QueueEntry)):
                db.delete(entry)
        elif reason == "history":
            for entry in db.scalars(select(QueueEntry)):
                entry.disposition = "PLAYED"
        elif reason == "inactive_party":
            db.get(PartySession, "test").is_active = False
            db.add(PartySession(id="new", name="New", is_active=True))
        elif reason == "disabled":
            db.get(StageSettings, 1).config_json = json.dumps({"autoAdvance": False})
        else:
            cmd(db, "play")
            cmd(db, "welcome")
        db.commit()
        before = (state.status, state.view, state.queue_entry_id, state.revision)
        assert not playback.tick(db, True, 100)
        assert (state.status, state.view, state.queue_entry_id, state.revision) == before


def test_request_after_empty_queue_starts_again_without_admin(db_factory):
    with db_factory() as db:
        for entry in db.scalars(select(QueueEntry)):
            entry.disposition = "PLAYED"
        db.commit()
        state = db.get(PlaybackState, 1)
        assert not playback.tick(db, True, 100)
        entry = db.get(QueueEntry, 3)
        entry.disposition = "ACTIVE"
        db.commit()
        assert playback.tick(db, True, 110)
        assert state.queue_entry_id == 3 and state.status == "WAITING"
        assert playback.tick(db, True, 140)
        assert playback.tick(db, True, 150)
        state.duration_ms = 1000
        assert playback.tick(db, True, 151)
        assert state.status == "IDLE" and state.view == "welcome"
        assert entry.disposition == "PLAYED"
        assert not playback.tick(db, True, 152)


def test_manual_lyrics_shared_cursor_conflicts_and_transport_are_independent(db_factory):
    from app.contracts import LyricsControlUpdate
    with db_factory() as db:
        cmd(db, "play")
        entry = db.get(QueueEntry, 1)
        entry.lyrics_json = json.dumps({"segments":[{"id":str(i),"text":f"Line {i}","startMs":i*1000,"endMs":(i+1)*1000} for i in range(4)]})
        db.commit()
        revision = db.get(PlaybackState, 1).revision
    def control(action, version, index=None):
        return asyncio.run(main.control_lyrics(1, LyricsControlUpdate(action=action, expectedRevision=version, lineIndex=index), None))
    assert control("select", 0, 2)["lyricsLine"] == 2
    with pytest.raises(HTTPException) as conflict:
        control("next", 0)
    assert conflict.value.status_code == 409
    assert control("previous", 1)["lyricsLine"] == 1
    assert control("next", 2)["lyricsLine"] == 2
    assert control("select", 3, -1)["lyricsLine"] == -1
    assert control("next", 4)["lyricsLine"] == 0
    assert main.snapshot()["playback"]["activeEntry"]["lyricsMode"] == "manual"
    assert control("auto", 5)["lyricsMode"] == "auto"
    with pytest.raises(HTTPException): control("select", 6, 99)
    with db_factory() as db:
        assert db.get(PlaybackState, 1).status == "PLAYING"
        assert db.get(PlaybackState, 1).revision == revision
        db.get(QueueEntry, 1).lyrics_json = json.dumps({"timingPrecision":"none","segments":[{"text":"Text only","startMs":0,"endMs":0}]})
        db.commit()
    assert control("next", 6)["lyricsMode"] == "manual"
    with pytest.raises(HTTPException): control("auto", 7)


def test_request_qr_has_local_target_and_can_use_custom_domain(db_factory, monkeypatch):
    import qrcode
    async def no_clock():
        await asyncio.Future()
    # The QR is read-only. Keep the in-memory fixture's single SQLite connection
    # free of unrelated clock transactions while changing its URL setting.
    monkeypatch.setattr(main, "transport_clock", no_clock)
    urls = []
    make = qrcode.make
    def tracked(url, **kwargs):
        urls.append(url)
        return make(url, **kwargs)
    monkeypatch.setattr(qrcode, "make", tracked)
    with TestClient(main.app) as client:
        qr = client.get("/api/request-qr", headers={"host":"192.168.1.20:8000"})
        assert qr.status_code == 200 and "svg" in qr.headers["content-type"]
        assert urls[-1] == "http://192.168.1.20:8000/request"
        with db_factory() as db:
            db.get(StageSettings, 1).config_json = json.dumps({"requestUrl":"https://singup.example/request"})
            db.commit()
        assert client.get("/api/request-qr").status_code == 200
        assert urls[-1] == "https://singup.example/request"
        matrix=client.get('/api/request-qr?format=matrix').json()
        assert matrix['url']=='https://singup.example/request'
        assert len(matrix['matrix'])>=29
        assert all(len(row)==len(matrix['matrix']) for row in matrix['matrix'])
        assert any(any(row) for row in matrix['matrix'])
        assert not any(matrix['matrix'][0])  # The scanner's quiet zone is preserved.


def test_manual_takeover_uses_the_visible_preview_line(db_factory):
    from app.contracts import LyricsControlUpdate
    with db_factory() as db:
        cmd(db, "play")
        cmd(db, "seek", 8500)
        cmd(db, "pause")
        db.get(QueueEntry, 1).lyrics_json = json.dumps({"segments":[{"id":str(i),"text":str(i),"startMs":10000+i*3000,"endMs":13000+i*3000} for i in range(3)]})
        db.commit()
    result = asyncio.run(main.control_lyrics(1, LyricsControlUpdate(action="next", expectedRevision=0), None))
    assert result["lyricsLine"] == 1  # Row zero is already visible in grey.


def test_click_sync_replaces_offset_includes_global_offset_and_resumes_auto(db_factory):
    from app.contracts import LyricsControlUpdate
    with db_factory() as db:
        cmd(db, "play")
        cmd(db, "pause")
        cmd(db, "seek", 45000)
        entry = db.get(QueueEntry, 1)
        entry.lyrics_json = json.dumps({"globalOffsetMs":2000,"segments":[{"id":str(i),"text":str(i),"startMs":10000+i*3000,"endMs":13000+i*3000} for i in range(3)]})
        entry.lyrics_mode, entry.lyrics_offset_ms = "manual", 9000
        revision = db.get(PlaybackState, 1).revision
        db.commit()
    def control(action, version, index):
        return asyncio.run(main.control_lyrics(1, LyricsControlUpdate(action=action, expectedRevision=version, lineIndex=index), None))
    result = control("sync", 0, 0)
    assert result["lyricsMode"] == "auto" and result["lyricsOffsetMs"] == 33000
    assert 45000-result["lyricsOffsetMs"]-result["lyrics"]["globalOffsetMs"] == 10000
    assert 48000-result["lyricsOffsetMs"]-result["lyrics"]["globalOffsetMs"] == 13000
    result = control("select", 1, 1)
    assert result["lyricsMode"] == "manual" and result["lyricsOffsetMs"] == 33000
    with db_factory() as db:
        assert db.get(PlaybackState, 1).revision == revision
        assert db.get(PlaybackState, 1).position_ms == 45000
        cmd(db, "seek", 2000)
    result = control("sync", 2, 0)
    assert result["lyricsOffsetMs"] == -10000 and result["lyricsMode"] == "auto"
    with pytest.raises(HTTPException) as conflict:
        control("sync", 2, 1)
    assert conflict.value.status_code == 409
    with pytest.raises(HTTPException): control("sync", 3, -1)
    with db_factory() as db:
        db.get(QueueEntry, 1).lyrics_json = json.dumps({"timingPrecision":"none","segments":[{"text":"Plain","startMs":0,"endMs":0}]})
        db.commit()
    with pytest.raises(HTTPException): control("sync", 3, 0)


def test_lower_third_config_and_song_metadata_are_shared(db_factory):
    with db_factory() as db:
        entry = db.get(QueueEntry, 1)
        entry.title = "Pet Shop Boys - It's A Sin (Official Video) [HD REMASTERED]"
        db.commit()
    assert main.snapshot()["stage"]["lowerThirdEnabled"] is False
    asyncio.run(main.update_stage_settings(StageSettingsUpdate(lowerThirdEnabled=True, lowerThirdStartSeconds=6, lowerThirdEndSeconds=12, lowerThirdStartDelaySeconds=2, lowerThirdEndLeadSeconds=30), None))
    state = main.snapshot()
    assert state["stage"]["lowerThirdEnabled"] is True
    assert state["stage"]["lowerThirdStartSeconds"] == 6
    assert state["stage"]["lowerThirdEndSeconds"] == 12
    assert state["stage"]["lowerThirdStartDelaySeconds"] == 2
    assert state["stage"]["lowerThirdEndLeadSeconds"] == 30
    assert state["queue"][0]["songTitle"] == "It's A Sin"
    assert state["queue"][0]["songArtist"] == "Pet Shop Boys"


def test_manual_lrclib_search_cache_import_and_conflict(db_factory, monkeypatch):
    from app.contracts import LRCLIBSourceImport
    from app.lyrics import parse_lrc
    calls=[]
    monkeypatch.setattr(main,"lrclib_text_search",lambda query: calls.append(query) or [{"id":123,"title":"Different title","artist":"Someone","synced":True}])
    assert asyncio.run(main.search_lrclib_source(1,"Some words",None))[0]["id"]==123
    asyncio.run(main.search_lrclib_source(2,"some   words",None))
    assert calls==["Some words"]
    with db_factory() as db:
        cmd(db,"play");cmd(db,"pause");cmd(db,"seek",43000)
        entry=db.get(QueueEntry,1);entry.lyrics_offset_ms=2500;entry.lyrics_bundle_json=json.dumps(source_bundle());db.commit()
    monkeypatch.setattr(main,"lrclib_get",lambda record_id:parse_lrc('[00:10]Imported line\n[00:15]Next line',source={"id":record_id,"title":"Different title","artist":"Someone"}))
    before=main.snapshot()["playback"]
    result=asyncio.run(main.import_lrclib_source(1,LRCLIBSourceImport(recordId=123,expectedRevision=0),None))
    assert result["entry"]["lyricsSelection"]["mode"]=="manual-lrclib:123"
    assert result["entry"]["lyrics"]["segments"][0]["text"]=="Imported line"
    assert result["entry"]["lyricsOffsetMs"]==0 and result["entry"]["lyricsMode"]=="auto"
    assert len(result["sources"]["options"])==len(source_bundle()["options"])+1
    after=main.snapshot()["playback"]
    assert (after["positionMs"],after["revision"],after["status"])==(before["positionMs"],before["revision"],before["status"])
    with pytest.raises(HTTPException) as conflict:
        asyncio.run(main.import_lrclib_source(1,LRCLIBSourceImport(recordId=123,expectedRevision=0),None))
    assert conflict.value.status_code==409
    from app.contracts import NormalizedLyrics,LyricsSegment
    monkeypatch.setattr(main,"lrclib_get",lambda record_id:NormalizedLyrics(timingPrecision="none",source={"id":record_id,"title":"Plain"},segments=[LyricsSegment(id="p",text="Plain line",startMs=0,endMs=0)]))
    result=asyncio.run(main.import_lrclib_source(1,LRCLIBSourceImport(recordId=124,expectedRevision=1),None))
    assert result["entry"]["lyricsMode"]=="manual" and result["entry"]["lyricsLine"]==-1
    assert len(result["sources"]["options"])==len(source_bundle()["options"])+2


def test_manual_lrclib_import_rechecks_revision_after_download(db_factory,monkeypatch):
    from app.contracts import LRCLIBSourceImport
    from app.lyrics import parse_lrc
    def changed(record_id):
        with db_factory() as db:
            db.get(QueueEntry,1).lyrics_revision+=1
            db.commit()
        return parse_lrc('[00:01]A line',source={"id":record_id})
    monkeypatch.setattr(main,"lrclib_get",changed)
    with pytest.raises(HTTPException) as conflict:
        asyncio.run(main.import_lrclib_source(1,LRCLIBSourceImport(recordId=123,expectedRevision=0),None))
    assert conflict.value.status_code==409
    with db_factory() as db:
        assert db.get(QueueEntry,1).lyrics_source_key=="auto"


def test_manual_countdown_skips_wait_but_waits_for_lyrics_and_video(db_factory):
    with db_factory() as db:
        db.get(StageSettings,1).config_json=json.dumps({"autoAdvance":False,"waitSeconds":30,"countdownSeconds":3})
        db.get(QueueEntry,1).preparation_status="SEARCHING_LYRICS"
        cmd(db,"countdown");state=db.get(PlaybackState,1);start=state.transition_at
        assert state.queue_entry_id==1 and state.view=="preparation" and state.status=="WAITING"
        assert start<=time.time() and not playback.tick(db,True,start+1)
        db.get(QueueEntry,1).preparation_status="READY_WITH_LYRICS"
        assert playback.tick(db,True,start+2,media_ready=False)
        assert state.status=="WAITING"
        assert playback.tick(db,True,start+3,media_ready=True)
        assert playback.tick(db,True,start+3.1,media_ready=True)
        assert state.status=="COUNTDOWN"
        assert playback.tick(db,True,state.transition_at)
        assert state.status=="PLAYING"
        assert all(item.disposition=="ACTIVE" for item in db.scalars(select(QueueEntry)))


def test_manual_countdown_keeps_selected_seek_and_cannot_reset_running_count(db_factory):
    with db_factory() as db:
        cmd(db,"play");cmd(db,"seek",43000);cmd(db,"pause")
        state=db.get(PlaybackState,1);position=state.position_ms
        cmd(db,"countdown");assert state.position_ms==position
        assert playback.tick(db,True,state.transition_at+.01)
        deadline=state.transition_at;revision=state.revision
        cmd(db,"countdown")
        assert state.transition_at==deadline and state.revision==revision
        assert playback.tick(db,True,deadline)
        assert state.status=="PLAYING" and state.position_ms==position


def test_manual_countdown_refuses_to_interrupt_song_or_run_without_stage(db_factory):
    with db_factory() as db:
        with pytest.raises(HTTPException):
            playback.command(db,PlaybackCommand(command="countdown",commandId="no-stage-countdown"),"test",False)
        cmd(db,"play")
        with pytest.raises(HTTPException):cmd(db,"countdown")
        assert db.get(PlaybackState,1).status=="PLAYING"


@pytest.mark.parametrize("phase", ["WAITING", "COUNTDOWN"])
def test_preparation_connection_loss_freezes_and_resumes_countdown(db_factory, phase):
    with db_factory() as db:
        state = db.get(PlaybackState, 1)
        cmd(db, "next")
        state.status, state.transition_at = phase, 110
        assert playback.tick(db, False, 103)
        assert state.status == phase and state.transition_paused_at == 103
        assert not playback.tick(db, False, 150)
        # Reconnection preserves the seven remaining seconds, even a minute later.
        assert playback.tick(db, True, 163)
        assert state.status == phase and state.transition_at == 170
        assert state.transition_paused_at is None
        assert not playback.tick(db, True, 169)
        assert playback.tick(db, True, 170)
        assert state.status == ("COUNTDOWN" if phase == "WAITING" else "PLAYING")


def test_manual_pause_during_suspended_countdown_cancels_automatic_resume(db_factory):
    with db_factory() as db:
        state = db.get(PlaybackState, 1)
        cmd(db, "next")
        state.status = "COUNTDOWN"
        playback.tick(db, False)
        cmd(db, "pause")
        assert state.transition_paused_at is None
        assert not playback.tick(db, True)
        assert state.status == "PAUSED"


def test_lyrics_reload_freezes_existing_countdown_instead_of_starting_another(db_factory):
    with db_factory() as db:
        cmd(db,"next");state=db.get(PlaybackState,1)
        state.status,state.transition_at="COUNTDOWN",110
        entry=db.get(QueueEntry,state.queue_entry_id);entry.preparation_status="SEARCHING_LYRICS"
        assert playback.tick(db,True,103)
        assert state.status=="COUNTDOWN" and state.transition_paused_at==103
        assert not playback.tick(db,True,120)
        entry.preparation_status="READY_WITH_LYRICS"
        assert playback.tick(db,True,123)
        assert state.transition_at==130 and state.status=="COUNTDOWN"
        assert playback.tick(db,True,130) and state.status=="PLAYING"


def test_without_lyrics_requires_manual_play_by_default(db_factory):
    with db_factory() as db:
        cmd(db, "next")
        state = db.get(PlaybackState, 1)
        db.get(QueueEntry, 1).preparation_status = "READY_WITHOUT_LYRICS"
        assert not playback.tick(db, True, state.transition_at + 100)
        cmd(db, "play")
        assert state.status == "PLAYING"


def test_play_requires_stage_and_welcome_keeps_position(db_factory):
    with db_factory() as db:
        with pytest.raises(HTTPException):
            playback.command(db, PlaybackCommand(command="play", commandId="no-stage"), "test", False)
        cmd(db, "play")
        cmd(db, "seek", 28000)
        cmd(db, "welcome")
        state = db.get(PlaybackState, 1)
        assert state.view == "welcome" and state.position_ms == pytest.approx(28000, abs=100)
        cmd(db, "play")
        assert state.position_ms == pytest.approx(28000, abs=100)


def test_remove_active_and_restore_clones_to_end(db_factory):
    with db_factory() as db:
        cmd(db, "play")
    asyncio.run(main.cancel_entry(1, None))
    assert [e["id"] for e in main.snapshot()["queue"]] == [2, 3]
    assert main.snapshot()["playback"]["activeEntry"] is None
    asyncio.run(main.restore_entry(1, None))
    assert [e["id"] for e in main.snapshot()["queue"]] == [2, 3, 4]
    assert main.snapshot()["history"][0]["id"] == 1


def test_live_settings_update_wait_and_can_stop_countdown(db_factory):
    with db_factory() as db:
        cmd(db, "next")
        deadline = db.get(PlaybackState, 1).transition_at
    asyncio.run(main.update_stage_settings(StageSettingsUpdate(waitSeconds=5), None))
    with db_factory() as db:
        assert db.get(PlaybackState, 1).transition_at == deadline - 25
    asyncio.run(main.update_stage_settings(StageSettingsUpdate(autoAdvance=False), None))
    with db_factory() as db:
        state = db.get(PlaybackState, 1)
        assert state.status == "READY" and state.transition_at is None
        cmd(db, "next")
        assert state.status == "READY"


def receive(ws, kind):
    for _ in range(20):
        message = ws.receive_json()
        if message["type"] == kind:
            return message
    raise AssertionError(kind)


def flush(ws):
    ws.send_json({"type":"clock.ping","clientTimeMs":123})
    receive(ws,"clock.pong")


def test_all_stages_share_transport_and_join_does_not_reset_it(db_factory):
    headers = {"Authorization":"Bearer "+main.issue_token()}
    with TestClient(main.app) as client:
        with client.websocket_connect("/ws?role=stage") as first:
            assert receive(first,"stage.registered")["stageId"]
            receive(first,"state.snapshot")
            first.send_json({"type":"stage.ready","ready":True})
            flush(first)
            response=client.post("/api/playback/command",headers=headers,json={"command":"play","commandId":"first-play"})
            assert response.status_code==200
            initial=response.json()
            with client.websocket_connect("/ws?role=stage") as second:
                assert receive(second,"stage.registered")["stageId"]
                joined=receive(second,"state.snapshot")["payload"]["playback"]
                assert joined["status"]=="PLAYING" and joined["revision"]==initial["revision"]
                assert len(joined["stages"])==2
                second.send_json({"type":"stage.ready","ready":True})
                flush(second)
                # Any player can supply duration; none can replace the playhead.
                second.send_json({"type":"stage.progress","entryId":1,"revision":initial["revision"],"positionMs":999000,"durationMs":180000})
                flush(second)
                current=client.get("/api/state").json()["playback"]
                assert current["positionMs"] < 3000 and current["durationMs"]==180000
                seek=client.post("/api/playback/command",headers=headers,json={"command":"seek","positionMs":60000,"commandId":"shared-seek"}).json()
                first.send_json({"type":"stage.progress","entryId":1,"revision":initial["revision"],"positionMs":44000,"durationMs":200000})
                flush(first)
                current=client.get("/api/state").json()["playback"]
                assert 60000 <= current["positionMs"] < 62000 and current["durationMs"]==180000
                assert current["revision"]==seek["revision"]
                # Closing one Stage leaves the other one playing.
            current=client.get("/api/state").json()["playback"]
            assert current["status"]=="PLAYING" and len(current["stages"])==1
        recovered=client.get("/api/state").json()["playback"]
        assert recovered["status"]=="PAUSED" and 60000 <= recovered["positionMs"] < 63000
        with client.websocket_connect("/ws?role=stage") as replacement:
            receive(replacement,"stage.registered")
            restored=receive(replacement,"state.snapshot")["payload"]["playback"]
            assert restored["view"]=="song" and restored["status"]=="PAUSED"
            assert restored["positionMs"]==recovered["positionMs"]


def test_websocket_recovery_keeps_countdown_without_another_admin_play(db_factory):
    with TestClient(main.app) as client:
        with client.websocket_connect("/ws?role=stage") as stage:
            receive(stage, "stage.registered")
            stage.send_json({"type": "stage.ready", "ready": True})
            flush(stage)
            with db_factory() as db:
                cmd(db, "next")
                state = db.get(PlaybackState, 1)
                state.status, state.transition_at = "COUNTDOWN", time.time() + 8
                deadline = state.transition_at
                db.commit()
            stage.send_json({"type": "stage.ready", "ready": False, "error": "Audio bloqueado"})
            flush(stage)
            paused = client.get("/api/state").json()["playback"]
            assert paused["status"] == "COUNTDOWN"
            assert paused["transitionAt"] == deadline
            assert paused["transitionPausedAt"] is not None
            stage.send_json({"type": "stage.ready", "ready": True})
            flush(stage)
            for _ in range(20):
                restored = client.get("/api/state").json()["playback"]
                if restored["transitionPausedAt"] is None:
                    break
                time.sleep(.05)
            assert restored["transitionPausedAt"] is None
            assert restored["status"] == "COUNTDOWN"
            assert restored["transitionAt"] >= deadline
            assert 6 < restored["transitionAt"] - time.time() <= 8


def test_ended_archives_once_and_advances(db_factory):
    with TestClient(main.app) as client:
        with client.websocket_connect("/ws?role=stage") as stage:
            receive(stage,"stage.registered")
            receive(stage,"state.snapshot")
            stage.send_json({"type":"stage.ready","ready":True})
            flush(stage)
            with db_factory() as db:
                cmd(db,"play")
                state=db.get(PlaybackState,1)
                state.duration_ms=180000
                state.position_ms=179700
                state.clock_anchor_at=time.time()
                db.commit()
                revision=state.revision
            event={"type":"stage.progress","entryId":1,"revision":revision,"positionMs":180000,"durationMs":180000,"ended":True}
            stage.send_json(event)
            # The clock may have queued an older snapshot. A pong confirms that
            # this progress event was handled before reading canonical state.
            flush(stage)
            snap=client.get("/api/state").json()
            stage.send_json(event)
            flush(stage)
            assert snap["playback"]["activeEntry"]["id"]==2
            assert snap["playback"]["status"]=="WAITING"
            assert [e["id"] for e in snap["queue"]]==[2,3]
            assert [e["id"] for e in snap["history"]]==[1]
            assert client.get("/api/state").json()["playback"]["activeEntry"]["id"]==2


def test_restart_recovers_preparation_jobs_and_position(db_factory, monkeypatch):
    async def hold_worker():
        await asyncio.Future()
    monkeypatch.setattr(main, "prepare_worker", hold_worker)
    with db_factory() as db:
        state = db.get(PlaybackState, 1)
        state.queue_entry_id, state.position_ms, state.status = 1, 42000, "PLAYING"
        db.add(PreparationJob(id="resume-test", queue_entry_id=1, session_id="test", status="PROCESSING"))
        db.commit()
    with TestClient(main.app) as client:
        snapshot = client.get("/api/state").json()
        assert snapshot["playback"]["status"] == "PAUSED"
        assert snapshot["playback"]["view"] == "welcome"
        assert snapshot["playback"]["positionMs"] == 42000
        assert main.work_queue.qsize() == 1
        assert snapshot["jobs"][0]["status"] == "QUEUED"


def source_bundle():
    from app.lyrics import parse_lrc, parse_json3
    from app.lyrics_pipeline import build_bundle
    lines=["Sale la luna violeta","Cruzamos juntos por el cielo","Cantamos hasta ver el sol"]
    lrc=parse_lrc("\n".join(f"[00:{10+i*4:02}]"+line for i,line in enumerate(lines)),
                  source={"id":42,"confidence":1})
    captions=parse_json3({"events":[{"tStartMs":20000+i*4000,"dDurationMs":3000,
                                    "segs":[{"utf8":line}]} for i,line in enumerate(lines)]},"es")
    return build_bundle([lrc],[captions])


def test_admin_can_choose_source_live_and_selection_is_persisted(db_factory):
    bundle=source_bundle()
    with db_factory() as db:
        cmd(db,"play")
        entry=db.get(QueueEntry,1)
        entry.lyrics_bundle_json=json.dumps(bundle)
        entry.lyrics_offset_ms=2000
        db.commit()
    before=main.snapshot()["playback"]
    asyncio.run(main.choose_lyrics_source(1,LyricsSourceUpdate(sourceKey="lrclib:42"),None))
    after=main.snapshot()["playback"]
    assert abs(before["positionMs"]-after["positionMs"])<1000 and before["revision"]==after["revision"]
    assert after["activeEntry"]["lyrics"]["segments"][0]["startMs"]==10000
    assert after["activeEntry"]["lyricsSelection"]["mode"]=="lrclib:42"
    assert after["activeEntry"]["lyricsOffsetMs"]==0
    asyncio.run(main.choose_lyrics_source(1,LyricsSourceUpdate(sourceKey="auto"),None))
    assert main.snapshot()["playback"]["activeEntry"]["lyrics"]["segments"][0]["startMs"]==20000
    with pytest.raises(HTTPException):
        asyncio.run(main.choose_lyrics_source(1,LyricsSourceUpdate(sourceKey="missing"),None))


def test_retry_preserves_manual_source_even_if_provider_disappears(db_factory,monkeypatch):
    bundle=source_bundle()
    extra={**next(row for row in bundle["options"] if row["key"]=="lrclib:42"),"key":"manual-lrclib:999","manualImport":True}
    bundle["options"].append(extra)
    with db_factory() as db:
        entry=db.get(QueueEntry,1)
        entry.lyrics_source_key="lrclib:42"
        entry.lyrics_bundle_json=json.dumps(bundle)
        entry.lyrics_json=json.dumps(next(row["lyrics"] for row in bundle["options"] if row["key"]=="lrclib:42"))
        db.add(PreparationJob(id="source-retry",queue_entry_id=1,session_id="test",status="QUEUED"))
        db.commit()
    # Only YouTube reappears. The previously chosen LRCLIB source stays usable.
    new_bundle={**bundle,"options":[row for row in bundle["options"] if row["key"].startswith("youtube:")],
                "errors":["lrclib: offline"]}
    new_bundle["defaultKey"]=new_bundle["options"][0]["key"]
    monkeypatch.setattr(main,"discover_sources",lambda *args:new_bundle)
    class Governor:
        async def acquire(self): pass
        async def release(self): pass
    monkeypatch.setattr(main,"governor",Governor())
    async def run():
        worker=asyncio.create_task(main.prepare_worker())
        await main.work_queue.put("source-retry")
        await asyncio.wait_for(main.work_queue.join(),3)
        worker.cancel()
        await asyncio.gather(worker,return_exceptions=True)
    asyncio.run(run())
    with db_factory() as db:
        entry=db.get(QueueEntry,1)
        assert entry.lyrics_source_key=="lrclib:42"
        assert json.loads(entry.lyrics_json)["segments"][0]["startMs"]==10000
        assert main.selection_summary(entry)["needsReview"]
        assert any(row["key"]=="manual-lrclib:999" for row in json.loads(entry.lyrics_bundle_json)["options"])
        assert db.get(PreparationJob,"source-retry").status=="COMPLETED"


def test_independent_admin_logins_control_same_session_and_stale_commands_do_not_skip(db_factory,monkeypatch):
    monkeypatch.setenv("SINGUP_ADMIN_PASSWORD","test-password")
    with TestClient(main.app) as client:
        first=client.post("/api/auth/login",json={"password":"test-password"},headers={"Host":"192.168.1.20:8000"}).json()["accessToken"]
        second=client.post("/api/auth/login",json={"password":"test-password"},headers={"Host":"localhost:8000"}).json()["accessToken"]
        assert first!=second
        a={"Authorization":"Bearer "+first}
        b={"Authorization":"Bearer "+second}
        # Authentication and Admin control require no Stage binding.
        revision=client.get("/api/state").json()["playback"]["revision"]
        result=client.post("/api/playback/command",headers=a,json={"command":"next","commandId":"admin-a-next","expectedRevision":revision})
        assert result.status_code==200 and result.json()["activeEntry"]["id"]==1
        rejected=client.post("/api/playback/command",headers=b,json={"command":"next","commandId":"admin-b-stale","expectedRevision":revision})
        assert rejected.status_code==409
        assert client.get("/api/state").json()["playback"]["activeEntry"]["id"]==1
        fresh=client.get("/api/state").json()["playback"]["revision"]
        client.post("/api/playback/command",headers=b,json={"command":"welcome","commandId":"admin-b-welcome","expectedRevision":fresh})
        # Retrying an older command after another one is still idempotent.
        assert client.post("/api/playback/command",headers=a,json={"command":"next","commandId":"admin-a-next","expectedRevision":revision}).status_code==200
        assert client.get("/api/state").json()["playback"]["activeEntry"]["id"]==1


def test_failure_of_one_stage_does_not_pause_healthy_stage(db_factory):
    with TestClient(main.app) as client:
        with client.websocket_connect("/ws?role=stage") as a, client.websocket_connect("/ws?role=stage") as b:
            receive(a,"stage.registered");receive(b,"stage.registered")
            a.send_json({"type":"stage.ready","ready":True});flush(a)
            b.send_json({"type":"stage.ready","ready":True});flush(b)
            with db_factory() as db:
                cmd(db,"play")
            a.send_json({"type":"stage.ready","ready":False,"error":"Audio bloqueado"})
            flush(a)
            state=client.get("/api/state").json()["playback"]
            assert state["status"]=="PLAYING" and state["stageReady"]
            assert state["stageError"] is None and state["stages"][0]["error"]=="Audio bloqueado"
            b.send_json({"type":"stage.ready","ready":False,"error":"Sin video"})
            flush(b)
            state=client.get("/api/state").json()["playback"]
            assert state["status"]=="PAUSED" and not state["stageReady"]


def test_native_stage_reports_its_live_lyrics_capabilities(db_factory):
    with TestClient(main.app) as client:
        with client.websocket_connect('/ws?role=stage&engine=browser') as stage:
            receive(stage,'stage.registered')
            stage.send_json({'type':'stage.ready','ready':True});flush(stage)
            assert 'capabilities' not in client.get('/api/state').json()['playback']['stages'][0]
            stage.send_json({'type':'stage.ready','ready':True,'capabilities':{'lyricsVisibility':True,'perSongStyle':True,'ignored':'anything'}});flush(stage)
            payload=client.get('/api/state').json()['playback']['stages'][0]
            assert payload['capabilities']=={'lyricsVisibility':True,'perSongStyle':True,'safeSync':False}


def test_resync_preserves_transport_and_sync_warning_is_throttled(db_factory):
    from app.models import ErrorLog
    with TestClient(main.app) as client:
        headers={'Authorization':'Bearer '+main.issue_token()}
        assert client.post('/api/stage/resync').status_code==401
        assert client.post('/api/stage/resync',headers=headers).status_code==409
        with client.websocket_connect('/ws?role=stage&engine=browser') as stage:
            receive(stage,'stage.registered');stage.send_json({'type':'stage.ready','ready':True});flush(stage)
            with db_factory() as db:cmd(db,'play')
            before=client.get('/api/state').json()['playback']
            assert client.post('/api/stage/resync',headers=headers).status_code==200
            assert receive(stage,'stage.resync')['type']=='stage.resync'
            after=client.get('/api/state').json()['playback']
            assert after['status']==before['status']=='PLAYING' and after['revision']==before['revision']
            assert after['activeEntry']['id']==before['activeEntry']['id']
            for _ in range(3):stage.send_json({'type':'stage.sync-warning'});flush(stage)
            with db_factory() as db:assert len(list(db.scalars(select(ErrorLog).where(ErrorLog.component=='stage-sync'))))==1


def test_canonical_clock_and_end_do_not_depend_on_player_telemetry(db_factory):
    with db_factory() as db:
        cmd(db,"play")
        state=db.get(PlaybackState,1)
        anchor=state.clock_anchor_at
        assert playback.position(state,anchor+2.5)==2500
        state.duration_ms=10000
        assert playback.tick(db,True,anchor+10)
        assert state.queue_entry_id==2 and state.status=="WAITING"
        assert db.get(QueueEntry,1).disposition=="PLAYED"


def test_legacy_song_style_changes_global_style_without_changing_transport(db_factory):
    # Arrange the song before TestClient starts its background transport clock;
    # the in-memory fixture shares one SQLite connection across threads.
    with db_factory() as db:
        item=db.get(QueueEntry,1)
        item.lyrics_offset_ms=1250
        item.lyrics_json='{"segments":[]}'
        db.commit()
    with TestClient(main.app) as client:
        headers={"Authorization":"Bearer "+main.issue_token()}
        with db_factory() as db:
            cmd(db,"play")
        before=client.get('/api/state').json()['playback']
        assert client.patch('/api/queue/1/lyrics-style',json={"preset":"cinema"}).status_code==401
        assert client.patch('/api/queue/1/lyrics-style',headers=headers,json={"preset":"unknown"}).status_code==422
        assert client.patch('/api/queue/1/lyrics-style',headers=headers,json={}).status_code==422
        assert client.patch('/api/queue/999/lyrics-style',headers=headers,json={"preset":"cinema"}).status_code==404
        result=client.patch('/api/queue/1/lyrics-style',headers=headers,json={"preset":"cinema"})
        assert result.status_code==200 and result.json()['lyricsPreset'] is None
        state=client.get('/api/state').json()
        assert state['stage']['lyricsPreset']=='cinema' and state['playback']['activeEntry']['lyricsPreset'] is None
        assert state['playback']['revision']==before['revision']
        assert state['playback']['status']=='PLAYING'
        assert state['playback']['activeEntry']['lyricsOffsetMs']==1250
        assert state['queue'][1]['lyricsPreset'] is None
        assert client.patch('/api/stage-settings',headers=headers,json={'lyricsPreset':'zoom'}).status_code==200
        assert client.get('/api/state').json()['stage']['lyricsPreset']=='zoom'
        with db_factory() as db:
            cmd(db,'next')
        assert client.post('/api/queue/1/restore',headers=headers).status_code==200
        assert client.get('/api/state').json()['queue'][-1]['lyricsPreset'] is None
        assert client.patch('/api/queue/1/lyrics-style',headers=headers,json={'preset':None}).json()['lyricsPreset'] is None


def test_all_lyrics_presets_are_supported_by_global_and_song_settings():
    from app.contracts import LyricsStyleUpdate
    presets='flow neon cinema minimal spotlight glass outline gradient echo concert float retro zoom orbit impact epic bounce tilt rush dream slam elastic chromatic whip sticker extrude comet portal supernova laser phoenix radiance diamond electric'.split()
    for preset in presets:
        assert StageSettingsUpdate(lyricsPreset=preset).lyricsPreset==preset
        assert LyricsStyleUpdate(preset=preset).preset==preset


def test_song_volume_and_audio_speed_settings_are_independent_and_persist(db_factory):
    with TestClient(main.app) as client:
        headers={'Authorization':'Bearer '+main.issue_token()}
        original=client.get('/api/state').json()['stage']
        assert original['songVolume']==.8 and original['smoothSync'] is False
        assert client.patch('/api/stage-settings',headers=headers,json={'songVolume':1.5}).status_code==422
        assert client.patch('/api/stage-settings',headers=headers,json={'songVolume':-.1}).status_code==422
        assert client.patch('/api/stage-settings',headers=headers,json={'songVolume':.65,'smoothSync':True}).status_code==200
        current=client.get('/api/state').json()['stage']
        assert current['songVolume']==.65 and current['smoothSync'] is True
        assert current['waitingVolume']==original['waitingVolume']
        assert client.patch('/api/stage-settings',headers=headers,json={'smoothSync':False}).status_code==200
    with db_factory() as db:
        saved=playback.settings_payload(db.get(StageSettings,1))
        assert saved['songVolume']==.65 and saved['smoothSync'] is False


def test_panic_visibility_preserves_manual_cursor_offset_and_transport(db_factory):
    with TestClient(main.app) as client:
        headers={"Authorization":"Bearer "+main.issue_token()}
        with db_factory() as db:
            item=db.get(QueueEntry,1);item.lyrics_mode='manual';item.lyrics_line=5;item.lyrics_offset_ms=2300
            cmd(db,'play')
        before=client.get('/api/state').json()['playback']
        assert client.patch('/api/queue/1/lyrics-visibility',json={'hidden':True,'expectedRevision':0}).status_code==401
        hidden=client.patch('/api/queue/1/lyrics-visibility',headers=headers,json={'hidden':True,'expectedRevision':0}).json()
        assert hidden['lyricsHidden'] and hidden['lyricsMode']=='manual' and hidden['lyricsLine']==5 and hidden['lyricsOffsetMs']==2300
        assert client.patch('/api/queue/1/lyrics-visibility',headers=headers,json={'hidden':False,'expectedRevision':0}).status_code==409
        shown=client.patch('/api/queue/1/lyrics-visibility',headers=headers,json={'hidden':False,'expectedRevision':1}).json()
        assert not shown['lyricsHidden'] and shown['lyricsLine']==5 and shown['lyricsMode']=='manual'
        after=client.get('/api/state').json()['playback']
        assert after['revision']==before['revision'] and after['status']=='PLAYING'
        assert client.get('/api/state').json()['queue'][1]['lyricsHidden'] is False


def test_waiting_music_uses_discovered_ids_and_supports_byte_ranges(db_factory):
    import wave
    library=main.waiting_library
    library.start()
    with wave.open(str(library.folder/"tema.wav"),"wb") as audio:
        audio.setnchannels(1);audio.setsampwidth(2);audio.setframerate(16000)
        audio.writeframes(b"\0\0"*16000)
    library.refresh()
    track=library.payload()["tracks"][0]
    with TestClient(main.app) as client:
        response=client.get(track["url"],headers={"Range":"bytes=0-19"})
        assert response.status_code==206 and len(response.content)==20
        assert response.headers["content-type"]=="audio/mpeg"
        assert client.get("/api/waiting-music/files/missing").status_code==404
        assert client.post("/api/waiting-music/rescan").status_code==401
        assert client.post("/api/waiting-music/rescan",headers={"Authorization":"Bearer "+main.issue_token()}).status_code==200
