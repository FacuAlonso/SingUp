from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from app import database
from app.models import PlaybackState, QueueEntry, StageSettings, PartySession, VideoAvailability


def test_old_database_is_migrated_without_losing_position(tmp_path, monkeypatch):
    engine = create_engine("sqlite:///" + str(tmp_path / "old.db"))
    monkeypatch.setattr(database, "engine", engine)
    database.initialize_database()
    factory = sessionmaker(bind=engine)
    with factory() as db:
        for i in range(3):
            db.add(QueueEntry(title=f"Canción {i}", youtube_id="abcdefghijk",
                youtube_url="https://www.youtube.com/watch?v=abcdefghijk",
                singer="Caro", guest_name="Caro"))
        db.add(PlaybackState(id=1,queue_entry_id=2,position_ms=42000,status="PLAYING"))
        db.add(StageSettings(id=1))
        db.commit()
    with engine.begin() as conn:
        for table, columns in {
            "queue_entries":["disposition","lyrics_bundle_json","lyrics_source_key","lyrics_preset","lyrics_hidden"],
            "playback_state":["revision","duration_ms","transition_at","clock_anchor_at","view"],
            "stage_settings":["config_json"],
        }.items():
            for column in columns:
                conn.execute(text(f"ALTER TABLE {table} DROP COLUMN {column}"))
    database.initialize_database()
    database.initialize_database()  # The migration is safe to repeat.
    with factory() as db:
        state=db.get(PlaybackState,1)
        assert state.position_ms == 42000 and state.queue_entry_id == 2
        assert state.view == "welcome"
        assert state.clock_anchor_at is None
        assert db.get(QueueEntry,1).disposition == "PLAYED"
        assert db.get(QueueEntry,2).disposition == "ACTIVE"
        assert db.get(QueueEntry,3).disposition == "ACTIVE"
        assert db.get(QueueEntry,2).lyrics_source_key == "auto"
        assert db.get(QueueEntry,2).lyrics_preset is None
        assert db.get(QueueEntry,2).lyrics_hidden is False
        assert db.get(QueueEntry,2).lyrics_bundle_json is None
        assert db.get(StageSettings,1).config_json == "{}"
    engine.dispose()


def test_blacklist_removal_recovers_active_party_without_duplicates(tmp_path, monkeypatch):
    engine=create_engine("sqlite:///"+str(tmp_path/"unblock.db"))
    monkeypatch.setattr(database,"engine",engine)
    database.initialize_database()
    factory=sessionmaker(bind=engine)
    with factory() as db:
        db.add(PartySession(id="party",name="Caro",is_active=True))
        for video,disposition in [("abcdefghijk","UNAVAILABLE"),("lmnopqrstuv","UNAVAILABLE"),("lmnopqrstuv","ACTIVE")]:
            db.add(QueueEntry(session_id="party",youtube_id=video,youtube_url="https://youtu.be/"+video,title="Test",singer="Caro",guest_name="Caro",disposition=disposition))
        db.add(VideoAvailability(youtube_id="abcdefghijk",blocked=True,reason="Previous browser error"))
        db.commit()
    database.initialize_database();database.initialize_database()
    with factory() as db:
        assert not db.get(VideoAvailability,"abcdefghijk").blocked
        assert db.get(QueueEntry,1).disposition=="ACTIVE"
        assert db.get(QueueEntry,2).disposition=="UNAVAILABLE"
        assert db.get(QueueEntry,3).disposition=="ACTIVE"
    engine.dispose()
