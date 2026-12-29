from .config import env, data_file
import os
from pathlib import Path
from sqlalchemy import create_engine, inspect, text, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

ROOT = Path(__file__).resolve().parents[3]
database_url = env("SINGUP_DATABASE_URL", f"sqlite:///{data_file('singup.db', 'partyk.db')}")
if database_url.startswith("sqlite:///"):
    Path(database_url.removeprefix("sqlite:///" )).parent.mkdir(parents=True, exist_ok=True)
engine = create_engine(database_url, connect_args={"check_same_thread": False})
if database_url.startswith("sqlite:"):
    @event.listens_for(engine, "connect")
    def sqlite_concurrency(connection, _):
        cursor = connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA busy_timeout=3000")
        cursor.close()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


class Base(DeclarativeBase):
    pass


def initialize_database() -> None:
    """Creates current tables and applies the additive migration needed by Phase 1."""
    from .models import ErrorLog, PartySession, PlaybackState, PreparationJob, QueueEntry, SearchCache, StageSettings, PlaybackReceipt  # registers models
    Base.metadata.create_all(engine)
    with engine.begin() as connection:
        columns = {column["name"] for column in inspect(connection).get_columns("queue_entries")}
        if "session_id" not in columns:
            connection.execute(text("ALTER TABLE queue_entries ADD COLUMN session_id VARCHAR(36)"))
        additions = {
            "queue_entries": {"disposition": "VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'", "lyrics_bundle_json": "TEXT", "lyrics_source_key": "VARCHAR(100) NOT NULL DEFAULT 'auto'"},
            "playback_state": {"revision": "INTEGER NOT NULL DEFAULT 0", "duration_ms": "INTEGER NOT NULL DEFAULT 0", "transition_at": "FLOAT", "transition_paused_at": "FLOAT", "clock_anchor_at": "FLOAT", "view": "VARCHAR(20) NOT NULL DEFAULT 'welcome'"},
            "stage_settings": {"config_json": "TEXT NOT NULL DEFAULT '{}'"},
        }
        for table, fields in additions.items():
            if table == "queue_entries":
                fields.update(lyrics_mode="VARCHAR(10) NOT NULL DEFAULT 'auto'", lyrics_line="INTEGER NOT NULL DEFAULT -1", lyrics_revision="INTEGER NOT NULL DEFAULT 0", lyrics_preset="VARCHAR(20)", lyrics_hidden="BOOLEAN NOT NULL DEFAULT 0")
            existing = {column["name"] for column in inspect(connection).get_columns(table)}
            for name, declaration in fields.items():
                if name not in existing:
                    connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {declaration}"))
                    if table == "queue_entries" and name == "disposition":
                        connection.execute(text("UPDATE queue_entries SET disposition='PLAYED' WHERE id < (SELECT queue_entry_id FROM playback_state WHERE id=1) AND preparation_status != 'CANCELLED'"))
        connection.execute(text("UPDATE queue_entries SET disposition='CANCELLED' WHERE preparation_status='CANCELLED' AND disposition='ACTIVE'"))
        # Recover the latest existing operator choice, once per video. Profiles
        # survive later startups and are never replaced by this backfill.
        connection.execute(text("""INSERT INTO video_lyrics_profiles
            (youtube_id, lyrics_json, bundle_json, source_key, offset_ms, mode, preset, updated_at)
            SELECT q.youtube_id, q.lyrics_json, COALESCE(q.lyrics_bundle_json, '{}'),
                   q.lyrics_source_key, q.lyrics_offset_ms, q.lyrics_mode, q.lyrics_preset, CURRENT_TIMESTAMP
            FROM queue_entries q
            WHERE q.lyrics_json IS NOT NULL
              AND (q.lyrics_source_key != 'auto' OR q.lyrics_offset_ms != 0)
              AND q.id = (SELECT MAX(other.id) FROM queue_entries other
                          WHERE other.youtube_id=q.youtube_id AND other.lyrics_json IS NOT NULL
                            AND (other.lyrics_source_key != 'auto' OR other.lyrics_offset_ms != 0))
              AND NOT EXISTS (SELECT 1 FROM video_lyrics_profiles p WHERE p.youtube_id=q.youtube_id)
        """))
        # Blacklisting was removed: legacy failure records are diagnostic history only.
        connection.execute(text("UPDATE video_availability SET blocked=0 WHERE blocked=1"))
        connection.execute(text("""UPDATE queue_entries SET disposition='ACTIVE', preparation_message='Lista para volver a intentar'
            WHERE disposition='UNAVAILABLE' AND session_id IN (SELECT id FROM party_sessions WHERE is_active=1)
            AND NOT EXISTS (SELECT 1 FROM queue_entries AS current WHERE current.disposition='ACTIVE'
                AND current.session_id=queue_entries.session_id AND current.youtube_id=queue_entries.youtube_id
                AND current.singer=queue_entries.singer AND current.guest_name=queue_entries.guest_name)"""))
