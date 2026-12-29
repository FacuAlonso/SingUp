import asyncio
import json
from datetime import datetime, timedelta, timezone
import pytest
from fastapi.testclient import TestClient
from app import main, video_availability as videos, playback
from app.contracts import RequestCreate
from app.models import PlaybackState, QueueEntry, SearchCache, VideoAvailability
from test_playback import db_factory, cmd, receive, flush


def test_legacy_ban_does_not_filter_search_or_prevent_new_requests(db_factory, monkeypatch):
    video={"videoId":"testvideo00","url":"https://youtu.be/testvideo00","title":"Test","channel":"Test"}
    with db_factory() as db:
        db.add(VideoAvailability(youtube_id="testvideo00",blocked=True,reason="Old failure",checked_at=0))
        db.add(SearchCache(normalized_query="test",results_json=json.dumps([video]),expires_at=datetime.now(timezone.utc)+timedelta(hours=1)))
        db.commit()
    monkeypatch.setattr(videos,"lookup_video",lambda _:video)
    assert main.search("test")==[video]
    assert videos.check(db_factory,"testvideo00")==video
    entry=asyncio.run(main.create_request(RequestCreate(youtubeUrl="testvideo00",singer="Caro",guestName="Caro")))
    assert entry["youtubeId"]=="testvideo00"
    with db_factory() as db:
        assert not db.get(VideoAvailability,"testvideo00").blocked


def test_temporary_metadata_failure_allows_request_and_is_not_cached(db_factory, monkeypatch):
    def timeout(_):raise TimeoutError("network")
    monkeypatch.setattr(videos,"lookup_video",timeout)
    assert videos.check(db_factory,"testvideo00")["videoId"]=="testvideo00"
    with db_factory() as db:assert db.get(VideoAvailability,"testvideo00") is None
    monkeypatch.setattr(videos,"lookup_video",lambda _:{"title":"Recovered"})
    assert videos.check(db_factory,"testvideo00")["title"]=="Recovered"


@pytest.mark.parametrize("code",[100,101,150,5,153,"browser"])
def test_playback_failure_keeps_song_and_never_bans(db_factory,code):
    with TestClient(main.app) as client:
        with client.websocket_connect("/ws?role=stage") as ws:
            receive(ws,"stage.registered")
            ws.send_json({"type":"stage.ready","ready":True});flush(ws)
            with db_factory() as db:
                cmd(db,"play");revision=db.get(PlaybackState,1).revision
            event={"type":"stage.video-error","entryId":1,"videoId":"testvideo00","revision":revision,"code":code}
            ws.send_json({**event,"revision":revision-1});flush(ws)
            assert client.get("/api/state").json()["playback"]["status"]=="PLAYING"
            ws.send_json(event);flush(ws)
            snap=client.get("/api/state").json()
            assert snap["playback"]["status"]=="PAUSED"
            assert snap["playback"]["activeEntry"]["id"]==1
            assert len(snap["queue"])==3 and not snap["history"]
            with db_factory() as db:assert db.get(VideoAvailability,"testvideo00") is None


def test_browser_media_readiness_gates_countdown_without_stopping_waiting_music(db_factory):
    registry=main.StageRegistry();stage=registry.register(object());stage.update(ready=True,engine="browser",mediaEntryId=1,mediaReady=False)
    assert registry.available() and not registry.media_ready(1)
    with db_factory() as db:
        cmd(db,"next");state=db.get(PlaybackState,1);state.transition_at=100
        assert playback.tick(db,True,101,media_ready=False)
        assert state.status=="WAITING" and state.transition_paused_at==101
        stage["mediaReady"]=True
        assert registry.media_ready(1)
        assert playback.tick(db,True,110,media_ready=True)
        assert playback.tick(db,True,111,media_ready=True)
        assert state.status=="COUNTDOWN"


def test_retry_requires_admin_and_broadcasts_without_mutating_queue(db_factory):
    with TestClient(main.app) as client:
        assert client.post("/api/stage/retry").status_code==401
        with client.websocket_connect("/ws?role=stage") as ws:
            receive(ws,"stage.registered")
            response=client.post("/api/stage/retry",headers={"Authorization":"Bearer "+main.issue_token()})
            assert response.status_code==200
            receive(ws,"stage.retry")
            assert len(client.get("/api/state").json()["queue"])==3
