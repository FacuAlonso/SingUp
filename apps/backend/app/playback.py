"""Server-owned transport with automatic queue progression and shared Admin controls."""
import json
import time
from sqlalchemy import select
from fastapi import HTTPException
from .models import PlaybackState, QueueEntry, StageSettings, PlaybackReceipt, PartySession
from .contracts import LYRICS_PRESETS

DEFAULTS = dict(searchMode="official", showQrDuringSongs=False, lyricsSizePercent=100, previewMs=3000, colorLeadMs=300, consecutiveGapMs=200,
                waitSeconds=30, countdownSeconds=10, fadeMs=1500,
                autoAdvance=True, allowWithoutLyrics=True,
                waitingMusicUrl="/api/waiting-music", waitingVolume=0.10, countdownBeepVolume=0.18,
                songVolume=0.80, smoothSync=False,
                waitingFadeInMs=3000, waitingFadeOutMs=3000, requestUrl="",
                lowerThirdEnabled=False, lowerThirdStartSeconds=8, lowerThirdEndSeconds=12,
                lowerThirdStartDelaySeconds=0, lowerThirdEndLeadSeconds=30)
READY = {"READY_WITH_LYRICS", "READY_WITHOUT_LYRICS"}


def position(state, now=None):
    now = time.time() if now is None else now
    elapsed = max(0, now - state.clock_anchor_at) * 1000 if state.status == "PLAYING" and state.clock_anchor_at else 0
    value = state.position_ms + round(elapsed)
    return min(value, state.duration_ms) if state.duration_ms else value


def freeze(state, now=None):
    state.position_ms = position(state, now)
    state.clock_anchor_at = None


def settings_payload(settings):
    # Old installations saved False. Lyrics are now optional in every case;
    # keep the field for compatibility with older presentation clients.
    return {**DEFAULTS, **json.loads(settings.config_json or "{}"), "allowWithoutLyrics": True, "lyricsPreset": settings.lyrics_preset if settings.lyrics_preset in LYRICS_PRESETS else "flow"}


def next_entry(db, party_id):
    return db.scalar(select(QueueEntry).where(QueueEntry.session_id == party_id,
                     QueueEntry.disposition == "ACTIVE").order_by(QueueEntry.id))


def transition(db, state, party_id, automatic=True, now=None):
    state.transition_paused_at = None
    current = db.get(QueueEntry, state.queue_entry_id) if state.queue_entry_id else None
    if current and current.disposition == "ACTIVE":
        current.disposition = "PLAYED"
        db.flush()
    item = next_entry(db, party_id)
    state.queue_entry_id = item.id if item else None
    state.position_ms = state.duration_ms = 0
    state.clock_anchor_at = None
    state.revision += 1
    config = settings_payload(db.get(StageSettings, 1))
    state.status = "WAITING" if item and automatic else "READY" if item else "IDLE"
    state.view = "preparation" if item else "welcome"
    state.transition_at = (time.time() if now is None else now) + config["waitSeconds"] if item and automatic else None


def command(db, body, party_id, connected):
    state = db.get(PlaybackState, 1)
    if db.get(PlaybackReceipt, body.commandId):
        return
    if body.command != "hold" and body.expectedRevision is not None and body.expectedRevision != state.revision:
        raise HTTPException(409, "Otro administrador actualizó la reproducción. Revisá el estado actual y volvé a intentar.")
    if body.command == "next":
        transition(db, state, party_id, settings_payload(db.get(StageSettings, 1))["autoAdvance"])
    elif body.command == "countdown":
        if not connected:
            raise HTTPException(409, "Abrí Stage antes de iniciar la cuenta regresiva.")
        if state.status == "PLAYING":
            raise HTTPException(409, "Pausá la canción antes de iniciar una cuenta regresiva.")
        if state.status != "COUNTDOWN":
            if not state.queue_entry_id:
                item = next_entry(db, party_id)
                if not item:
                    raise HTTPException(409, "La cola está vacía.")
                state.queue_entry_id = item.id
                state.position_ms = state.duration_ms = 0
            freeze(state)
            # Skip the inter-song delay, but still wait for the video.
            state.status, state.view = "WAITING", "preparation"
            state.transition_at = time.time()
            state.transition_paused_at = None
            state.revision += 1
    elif body.command == "play":
        if not connected:
            raise HTTPException(409, "Abrí y activá Stage antes de reproducir.")
        if not state.queue_entry_id:
            item = next_entry(db, party_id)
            if not item:
                raise HTTPException(409, "La cola está vacía.")
            state.queue_entry_id = item.id
            state.position_ms = state.duration_ms = 0
            state.clock_anchor_at = None
        state.status, state.view, state.transition_at = "PLAYING", "song", None
        state.transition_paused_at = None
        if state.clock_anchor_at is None:
            state.clock_anchor_at = time.time()
        state.revision += 1
    elif body.command == "hold":
        # Emergency stop also works before the first request and while offline.
        # HELD cannot be restarted by tick; the operator must resume explicitly.
        freeze(state)
        state.status, state.view = "HELD", "welcome"
        state.transition_at = state.transition_paused_at = None
        state.revision += 1
    elif body.command in {"pause", "welcome", "ready"}:
        freeze(state)
        state.status = "PAUSED" if state.queue_entry_id else "IDLE"
        if body.command != "pause":
            state.view = "welcome"
        state.transition_at = None
        state.transition_paused_at = None
        state.revision += 1
    elif body.command == "seek":
        if not state.queue_entry_id:
            raise HTTPException(409, "No hay canción seleccionada.")
        state.position_ms = min(body.positionMs or 0, state.duration_ms) if state.duration_ms else body.positionMs or 0
        state.clock_anchor_at = time.time() if state.status == "PLAYING" else None
        state.revision += 1
    else:
        raise HTTPException(422, "Comando no admitido")
    state.last_command_id = body.commandId
    db.add(PlaybackReceipt(command_id=body.commandId))


def tick(db, connected, now=None, media_ready=True):
    state = db.get(PlaybackState, 1)
    now = time.time() if now is None else now
    item = db.get(QueueEntry, state.queue_entry_id) if state.queue_entry_id else None
    config = settings_payload(db.get(StageSettings, 1))
    if connected and state.status == "IDLE" and state.queue_entry_id is None and config["autoAdvance"]:
        party = db.scalar(select(PartySession).where(PartySession.is_active.is_(True)).order_by(PartySession.created_at.desc()))
        if party and next_entry(db, party.id):
            # First request and later requests after an empty queue use exactly
            # the same preparation flow as a normally completed song.
            transition(db, state, party.id, automatic=True, now=now)
            return True
    # Preparation describes the optional overlay, never video playability.
    # A slow/offline lyrics provider must not hold the head of the queue.
    ready = bool(item and item.disposition == "ACTIVE" and item.preparation_status != "CANCELLED")
    assets_ready = media_ready and (state.status != "COUNTDOWN" or ready)
    if state.status in {"WAITING", "COUNTDOWN"}:
        if not (connected and assets_ready) and state.transition_paused_at is None:
            state.transition_paused_at = now
            state.revision += 1
            return True
        if connected and assets_ready and state.transition_paused_at is not None:
            if state.transition_at is not None:
                state.transition_at += max(0, now - state.transition_paused_at)
            state.transition_paused_at = None
            state.revision += 1
            return True
    if not connected or (state.status in {"WAITING", "COUNTDOWN"} and not assets_ready):
        return False
    if state.status == "PLAYING":
        if state.duration_ms and position(state, now) >= state.duration_ms:
            item = db.get(QueueEntry, state.queue_entry_id)
            if item:
                transition(db, state, item.session_id, config["autoAdvance"], now=now)
                return True
        return False
    if state.status not in {"WAITING", "COUNTDOWN"}:
        return False
    if not item or item.disposition != "ACTIVE":
        return False
    if state.status == "WAITING" and ready and now >= (state.transition_at or now):
        state.status = "COUNTDOWN"
        state.transition_at = now + config["countdownSeconds"]
        state.revision += 1
        return True
    if state.status == "COUNTDOWN":
        if not ready:
            state.status, state.transition_at = "WAITING", now
            state.revision += 1
            return True
        if now >= (state.transition_at or now):
            state.status, state.view, state.transition_at = "PLAYING", "song", None
            state.clock_anchor_at = now
            state.revision += 1
            return True
    return False
