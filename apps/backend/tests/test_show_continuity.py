import asyncio
import json
import pytest
from fastapi.testclient import TestClient
from app import main, playback, video_availability as videos
from app.contracts import PlaybackCommand, RequestCreate
from app.models import PlaybackState, PreparationJob, QueueEntry, StageSettings
from app.youtube import hide_lyrics_by_default
from test_playback import db_factory, cmd


@pytest.mark.parametrize("title", [
    "Artist - Song (KARAOKE)", "Song · Instrumental", "Song / Official Lyrics Video",
    "Song (con letra)", "Song LETRAS", "Song subtítulos español", "Sing-along Song",
    "Song backing track", "Song sin voz", "Song sin voces", "Song no vocals",
    "Song without vocals", "Song Off Vocal", "Song vocal removed", "Song pista",
    "Song instrumental con letra", "Song - Lyric video", "Song (singalong)",
])
def test_video_lyrics_and_backing_tracks_start_with_overlay_hidden(title):
    assert hide_lyrics_by_default(title)


def test_normal_titles_remain_visible_and_karaoke_search_is_independent():
    assert not hide_lyrics_by_default("Artist - Song (Official Video)", "ArtistVEVO")
    assert not hide_lyrics_by_default("No Me Doy Por Vencido", "Artist")
    assert hide_lyrics_by_default("Artist - Song", search_mode="karaoke")
    assert not hide_lyrics_by_default("Artist - Song", search_mode="relevance")


def test_selected_search_metadata_survives_oembed_failure(db_factory, monkeypatch):
    def unavailable(*args):
        pytest.fail("A selected search result must not depend on a second metadata lookup")
    monkeypatch.setattr(videos, "check", unavailable)
    result = asyncio.run(main.create_request(RequestCreate(youtubeUrl="abcdefghijk",
        title="Artist - Song (Karaoke)", channel="Chosen channel", singer="Guest")))
    assert result["title"] == "Artist - Song (Karaoke)"
    assert result["channel"] == "Chosen channel" and result["lyricsHidden"]
    assert result["youtubeUrl"] == "https://www.youtube.com/watch?v=abcdefghijk"
    assert result["preparationStatus"] == "QUEUED"


@pytest.mark.parametrize("status", ["IDLE", "WAITING", "COUNTDOWN", "PLAYING"])
def test_emergency_hold_stops_transport_and_never_advances_until_resumed(db_factory, status):
    with db_factory() as db:
        state = db.get(PlaybackState, 1)
        if status != "IDLE":
            cmd(db, "play")
            state.status = status
            state.position_ms = 12345
            state.clock_anchor_at = None
            state.transition_at = 100
        playback.command(db, PlaybackCommand(command="hold", commandId="emergency-hold",
            expectedRevision=999), "test", False)
        db.commit()
        assert state.status == "HELD" and state.view == "welcome"
        assert state.transition_at is None and state.clock_anchor_at is None
        assert not playback.tick(db, True, 100000)
        assert all(item.disposition == "ACTIVE" for item in db.query(QueueEntry))
        if status != "IDLE":
            assert state.queue_entry_id == 1 and state.position_ms == 12345
        cmd(db, "play")
        assert state.status == "PLAYING" and state.queue_entry_id == 1


def test_lyrics_size_is_validated_persisted_and_old_gate_cannot_block(db_factory):
    with TestClient(main.app) as client:
        headers = {"Authorization": "Bearer " + main.issue_token()}
        for value in [59, 161]:
            assert client.patch('/api/stage-settings', headers=headers,
                json={"lyricsSizePercent": value}).status_code == 422
        assert client.patch('/api/stage-settings', headers=headers,
            json={"lyricsSizePercent": 135, "allowWithoutLyrics": False}).status_code == 200
        config = client.get('/api/state').json()["stage"]
        assert config["lyricsSizePercent"] == 135 and config["allowWithoutLyrics"] is True
    with db_factory() as db:
        assert playback.settings_payload(db.get(StageSettings, 1))["lyricsSizePercent"] == 135


@pytest.mark.parametrize("with_active", [True, False])
def test_restart_does_not_release_an_emergency_hold(db_factory, with_active):
    with db_factory() as db:
        if with_active:
            cmd(db, "play")
        cmd(db, "hold")
    with TestClient(main.app) as client:
        assert client.get('/api/state').json()["playback"]["status"] == "HELD"


def test_provider_exception_keeps_video_playable_and_queue_continues(db_factory, monkeypatch):
    def fail(*args):
        raise TimeoutError("Lyrics provider offline")
    monkeypatch.setattr(main, "discover_sources", fail)
    class Governor:
        async def acquire(self): pass
        async def release(self): pass
    monkeypatch.setattr(main, "governor", Governor())
    with db_factory() as db:
        db.add(PreparationJob(id="lyrics-offline", queue_entry_id=1, session_id="test"))
        db.commit()
    async def run():
        worker = asyncio.create_task(main.prepare_worker())
        await main.work_queue.put("lyrics-offline")
        await asyncio.wait_for(main.work_queue.join(), 3)
        worker.cancel()
        await asyncio.gather(worker, return_exceptions=True)
    asyncio.run(run())
    with db_factory() as db:
        assert db.get(PreparationJob, "lyrics-offline").status == "FAILED"
        assert db.get(QueueEntry, 1).preparation_status == "READY_WITHOUT_LYRICS"
        state = db.get(PlaybackState, 1)
        assert playback.tick(db, True, 100)
        assert playback.tick(db, True, 130)
        assert playback.tick(db, True, 140)
        assert state.status == "PLAYING" and state.queue_entry_id == 1
