from datetime import datetime, timezone
from sqlalchemy import Boolean, DateTime, Integer, String, Text, Float
from sqlalchemy.orm import Mapped, mapped_column
from .database import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


class QueueEntry(Base):
    __tablename__ = "queue_entries"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    youtube_id: Mapped[str] = mapped_column(String(32), index=True)
    youtube_url: Mapped[str] = mapped_column(String(500))
    title: Mapped[str] = mapped_column(String(300))
    channel: Mapped[str] = mapped_column(String(200), default="YouTube")
    singer: Mapped[str] = mapped_column(String(80))
    guest_name: Mapped[str] = mapped_column(String(80))
    preparation_status: Mapped[str] = mapped_column(String(40), default="QUEUED")
    preparation_message: Mapped[str] = mapped_column(String(300), default="En cola")
    lyrics_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    lyrics_bundle_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    lyrics_source_key: Mapped[str] = mapped_column(String(100), default="auto")
    lyrics_offset_ms: Mapped[int] = mapped_column(Integer, default=0)
    lyrics_preset: Mapped[str | None] = mapped_column(String(20), nullable=True)
    lyrics_hidden: Mapped[bool] = mapped_column(Boolean, default=False)
    lyrics_mode: Mapped[str] = mapped_column(String(10), default="auto")
    lyrics_line: Mapped[int] = mapped_column(Integer, default=-1)
    lyrics_revision: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    disposition: Mapped[str] = mapped_column(String(20), default="ACTIVE")


class PlaybackState(Base):
    __tablename__ = "playback_state"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    queue_entry_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(30), default="IDLE")
    position_ms: Mapped[int] = mapped_column(Integer, default=0)
    last_command_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    revision: Mapped[int] = mapped_column(Integer, default=0)
    duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    transition_at: Mapped[float | None] = mapped_column(Float, nullable=True)
    transition_paused_at: Mapped[float | None] = mapped_column(Float, nullable=True)
    clock_anchor_at: Mapped[float | None] = mapped_column(Float, nullable=True)
    view: Mapped[str] = mapped_column(String(20), default="welcome")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class VideoLyricsProfile(Base):
    __tablename__ = "video_lyrics_profiles"
    youtube_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    lyrics_json: Mapped[str] = mapped_column(Text)
    bundle_json: Mapped[str] = mapped_column(Text)
    source_key: Mapped[str] = mapped_column(String(100), default="auto")
    offset_ms: Mapped[int] = mapped_column(Integer, default=0)
    mode: Mapped[str] = mapped_column(String(10), default="auto")
    preset: Mapped[str | None] = mapped_column(String(20), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class PreparationJob(Base):
    __tablename__ = "preparation_jobs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    queue_entry_id: Mapped[int] = mapped_column(Integer, index=True)
    session_id: Mapped[str] = mapped_column(String(36), index=True)
    status: Mapped[str] = mapped_column(String(30), default="QUEUED", index=True)
    stage: Mapped[str] = mapped_column(String(50), default="VALIDATING_REQUEST")
    progress_message: Mapped[str] = mapped_column(String(300), default="En cola")
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class ErrorLog(Base):
    __tablename__ = "error_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    level: Mapped[str] = mapped_column(String(20), index=True)
    component: Mapped[str] = mapped_column(String(60), index=True)
    message: Mapped[str] = mapped_column(Text)
    job_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)


class SearchCache(Base):
    __tablename__ = "search_cache"
    normalized_query: Mapped[str] = mapped_column(String(300), primary_key=True)
    results_json: Mapped[str] = mapped_column(Text)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class VideoAvailability(Base):
    __tablename__ = "video_availability"
    youtube_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    blocked: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    verified: Mapped[bool] = mapped_column(Boolean, default=False)
    title: Mapped[str] = mapped_column(String(300), default="")
    reason: Mapped[str] = mapped_column(String(300), default="")
    error_code: Mapped[int | None] = mapped_column(Integer, nullable=True)
    metadata_json: Mapped[str] = mapped_column(Text, default="{}")
    checked_at: Mapped[float] = mapped_column(Float, default=0)


class StageSettings(Base):
    __tablename__ = "stage_settings"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    lyrics_preset: Mapped[str] = mapped_column(String(20), default="flow")
    config_json: Mapped[str] = mapped_column(Text, default="{}")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class PlaybackReceipt(Base):
    __tablename__ = "playback_receipts"
    command_id: Mapped[str] = mapped_column(String(120), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)


class PartySession(Base):
    __tablename__ = "party_sessions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    theme: Mapped[str] = mapped_column(String(40), default="neon")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
