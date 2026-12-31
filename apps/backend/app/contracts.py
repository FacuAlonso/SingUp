from enum import StrEnum
from typing import Literal
from pydantic import BaseModel, Field

LYRICS_PRESETS = ('flow', 'neon', 'cinema', 'minimal', 'spotlight', 'glass', 'outline', 'gradient', 'echo', 'concert', 'float', 'retro', 'zoom', 'orbit', 'impact', 'epic', 'bounce', 'tilt', 'rush', 'dream', 'slam', 'elastic', 'chromatic', 'whip', 'sticker', 'extrude', 'comet', 'portal', 'supernova', 'laser', 'phoenix', 'radiance', 'diamond', 'electric', 'zoom-close', 'zoom-wide', 'camera-pan', 'camera-drift', 'camera-depth', 'camera-breathe')
LYRICS_PRESET_PATTERN = "^(" + "|".join(LYRICS_PRESETS) + ")$"


class PlaybackStatus(StrEnum):
    IDLE = "IDLE"
    READY = "READY"
    PLAYING = "PLAYING"
    PAUSED = "PAUSED"
    ENDED = "ENDED"
    ERROR = "ERROR"


class PreparationStatus(StrEnum):
    QUEUED = "QUEUED"
    FETCHING_METADATA = "FETCHING_METADATA"
    SEARCHING_LYRICS = "SEARCHING_LYRICS"
    READY_WITH_LYRICS = "READY_WITH_LYRICS"
    READY_WITHOUT_LYRICS = "READY_WITHOUT_LYRICS"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class WordTiming(BaseModel):
    text: str
    startMs: int
    endMs: int


class LyricsSegment(BaseModel):
    id: str
    startMs: int
    endMs: int
    text: str
    words: list[WordTiming] = Field(default_factory=list)


class NormalizedLyrics(BaseModel):
    schemaVersion: int = 1
    trackId: str | None = None
    mediaId: str | None = None
    language: str | None = None
    timingPrecision: str = "line"
    source: dict = Field(default_factory=dict)
    globalOffsetMs: int = 0
    segments: list[LyricsSegment] = Field(default_factory=list)


class RequestCreate(BaseModel):
    youtubeUrl: str = Field(min_length=3, max_length=500)
    singer: str = Field(min_length=1, max_length=80)
    guestName: str = Field(default="Invitado", max_length=80)
    title: str | None = Field(default=None, max_length=300)
    channel: str | None = Field(default=None, max_length=200)
    searchMode: Literal["official", "karaoke", "relevance"] | None = None


class PlaybackCommand(BaseModel):
    command: str
    positionMs: int | None = Field(default=None, ge=0)
    commandId: str = Field(min_length=8, max_length=120)
    expectedRevision: int | None = Field(default=None, ge=0)


class OffsetUpdate(BaseModel):
    offsetMs: int = Field(ge=-60000, le=60000)


class LyricsStyleUpdate(BaseModel):
    preset: str | None = Field(pattern=LYRICS_PRESET_PATTERN)


class LyricsVisibilityUpdate(BaseModel):
    hidden: bool
    expectedRevision: int = Field(ge=0)


class LyricsSourceUpdate(BaseModel):
    sourceKey: str = Field(min_length=1, max_length=100)


class LRCLIBSourceImport(BaseModel):
    recordId: int = Field(ge=1, le=2147483647)
    expectedRevision: int = Field(ge=0)


class CustomLyricsImport(BaseModel):
    text: str = Field(min_length=1, max_length=20000)
    alignYoutube: bool = True
    expectedRevision: int = Field(ge=0)


class LyricsControlUpdate(BaseModel):
    action: str = Field(pattern="^(auto|manual|next|previous|select|sync)$")
    lineIndex: int | None = Field(default=None, ge=-1)
    expectedRevision: int = Field(ge=0)


class AdminLogin(BaseModel):
    password: str = Field(min_length=1, max_length=256)


class PartySessionCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    theme: str = Field(default="neon", max_length=40)


class StageSettingsUpdate(BaseModel):
    lyricsSizePercent: int | None = Field(default=None, ge=60, le=160)
    searchMode: Literal["official", "karaoke", "relevance"] | None = None
    showQrDuringSongs: bool | None = None
    lyricsPreset: str | None = Field(default=None, pattern=LYRICS_PRESET_PATTERN)
    previewMs: int | None = Field(default=None, ge=0, le=10000)
    colorLeadMs: int | None = Field(default=None, ge=0, le=3000)
    consecutiveGapMs: int | None = Field(default=None, ge=0, le=2000)
    waitSeconds: int | None = Field(default=None, ge=0, le=300)
    countdownSeconds: int | None = Field(default=None, ge=0, le=60)
    fadeMs: int | None = Field(default=None, ge=0, le=5000)
    autoAdvance: bool | None = None
    allowWithoutLyrics: bool | None = None
    waitingMusicUrl: str | None = Field(default=None, max_length=500)
    waitingVolume: float | None = Field(default=None, ge=0, le=1)
    songVolume: float | None = Field(default=None, ge=0, le=1)
    smoothSync: bool | None = None
    waitingFadeInMs: int | None = Field(default=None, ge=0, le=15000)
    waitingFadeOutMs: int | None = Field(default=None, ge=0, le=15000)
    requestUrl: str | None = Field(default=None, max_length=500, pattern=r"^(https?://[^\s]+)?$")
    countdownBeepVolume: float | None = Field(default=None, ge=0, le=1)
    lowerThirdEnabled: bool | None = None
    lowerThirdStartSeconds: int | None = Field(default=None, ge=0, le=60)
    lowerThirdEndSeconds: int | None = Field(default=None, ge=0, le=60)
    lowerThirdStartDelaySeconds: int | None = Field(default=None, ge=0, le=120)
    lowerThirdEndLeadSeconds: int | None = Field(default=None, ge=0, le=300)
