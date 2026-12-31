from typing import Literal
import asyncio
import hashlib
import threading
import json
import os
import re
import time
import subprocess
import socket
from io import BytesIO
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select
from .contracts import AdminLogin, OffsetUpdate, PartySessionCreate, PlaybackCommand, PlaybackStatus, PreparationStatus, RequestCreate, StageSettingsUpdate, LyricsSourceUpdate, LyricsStyleUpdate, LyricsVisibilityUpdate
from .database import SessionLocal, initialize_database
from .lyrics_pipeline import discover_sources, entry_bundle, selected_option, selection_summary
from .models import ErrorLog, PartySession, PlaybackState, PreparationJob, QueueEntry, SearchCache, StageSettings, VideoAvailability
from . import video_availability as videos
from . import playback as transport
from .stages import StageRegistry
from .discovery import start_discovery
from .waiting_music import WaitingMusicLibrary
from .runtime import RuntimeGovernor
from .security import check_password, issue_token, require_admin
from .youtube import extract_video_id, lookup_video, search_videos, prioritize_official, rank_results, search_query, hide_lyrics_by_default
from .contracts import LyricsControlUpdate
from .contracts import LRCLIBSourceImport, CustomLyricsImport, NormalizedLyrics
from .lyrics import lrclib_text_search, lrclib_get, youtube_caption_candidates
from .custom_lyrics import pasted_options
from .lyrics_profiles import save_profile, restore_profile
from .models import VideoLyricsProfile
from .config import data_file, data_dir, waiting_music_dirs, ROOT, env

load_dotenv(ROOT / ".env")
FRONTEND = ROOT / "apps" / "frontend" / "dist"
MEDIA = data_dir() / "media"
DEMO_MEDIA = data_file("media/singup-demo.mp4", "media/partyk-demo.mp4")
clients: set[WebSocket] = set()
stages = StageRegistry()
outbound_lock = asyncio.Lock()
work_queue: asyncio.Queue[str] = asyncio.Queue()
custom_lyrics_slots = asyncio.Semaphore(2)
governor = RuntimeGovernor()
music_folders = waiting_music_dirs()
waiting_library = WaitingMusicLibrary(music_folders[0], data_dir() / "waiting-music-cache", music_folders[1:])


def entry_payload(entry: QueueEntry, include_lyrics=True) -> dict:
    song_title, song_artist = title_parts(entry.title)
    if not song_artist:
        source = json.loads(entry.lyrics_json or "{}").get("source", {})
        song_artist = source.get("artist") or re.sub(r"(?i)(VEVO|\s*-\s*Topic)$", "", entry.channel or "").strip()
    return {"id": entry.id, "youtubeId": entry.youtube_id, "youtubeUrl": entry.youtube_url, "title": entry.title, "songTitle": song_title, "songArtist": song_artist, "channel": entry.channel, "singer": entry.singer, "guestName": entry.guest_name, "preparationStatus": entry.preparation_status, "preparationMessage": entry.preparation_message, "lyrics": json.loads(entry.lyrics_json) if include_lyrics and entry.lyrics_json else None, "lyricsOffsetMs": entry.lyrics_offset_ms, "lyricsPreset": None, "lyricsHidden": entry.lyrics_hidden, "lyricsMode": entry.lyrics_mode, "lyricsLine": entry.lyrics_line, "lyricsRevision": entry.lyrics_revision, "disposition": entry.disposition, "lyricsSelection": selection_summary(entry) if include_lyrics else None}


def active_party(db) -> PartySession:
    party = db.scalar(select(PartySession).where(PartySession.is_active.is_(True)).order_by(PartySession.created_at.desc()))
    if party:
        return party
    party = PartySession(id=str(uuid4()), name="Mi fiesta SingUp", theme="neon", is_active=True)
    db.add(party)
    db.flush()
    return party


def party_payload(party: PartySession) -> dict:
    return {"id": party.id, "name": party.name, "theme": party.theme, "isActive": party.is_active, "createdAt": party.created_at.isoformat()}


def job_payload(job: PreparationJob) -> dict:
    return {"id": job.id, "queueEntryId": job.queue_entry_id, "status": job.status, "stage": job.stage, "message": job.progress_message, "attempts": job.attempts, "lastError": job.last_error}


def stage_settings_payload(settings: StageSettings) -> dict:
    return transport.settings_payload(settings)


def snapshot() -> dict:
    with SessionLocal() as db:
        party = active_party(db)
        db.commit()
        entries = list(db.scalars(select(QueueEntry).where(QueueEntry.session_id == party.id).order_by(QueueEntry.id)))
        jobs = list(db.scalars(select(PreparationJob).where(PreparationJob.session_id == party.id).order_by(PreparationJob.created_at.desc())))
        state = db.get(PlaybackState, 1) or PlaybackState(id=1)
        settings = db.get(StageSettings, 1) or StageSettings(id=1)
        active = db.get(QueueEntry, state.queue_entry_id) if state.queue_entry_id else None
        if active and active.session_id != party.id:
            active = None
        now = time.time()
        stage_list = stages.payload()
        music = waiting_library.payload()
        return {"serverTimeMs": round(now * 1000), "party": party_payload(party), "queue": [entry_payload(entry) for entry in entries if entry.disposition == "ACTIVE"], "history": [entry_payload(entry, False) for entry in reversed(entries) if entry.disposition != "ACTIVE"], "jobs": [job_payload(job) for job in jobs], "stage": stage_settings_payload(settings), "playback": {"status": state.status, "positionMs": transport.position(state, now), "observedAtMs": round(now * 1000), "waitingMusicStartedAtMs": music["epochMs"], "waitingMusic": music, "durationMs": state.duration_ms, "revision": state.revision, "view": state.view, "transitionAt": state.transition_at, "transitionPausedAt": state.transition_paused_at, "stageConnected": bool(stage_list), "stageReady": stages.available(), "stageError": next((item["error"] for item in stage_list if item["error"]), None) if not stages.available() else None, "stages": stage_list, "activeEntry": entry_payload(active) if active else None}}


async def send_all(message):
    async def send(client):
        try:
            await asyncio.wait_for(client.send_json(message), timeout=1)
        except Exception:
            clients.discard(client)
    await asyncio.gather(*(send(client) for client in tuple(clients)))


async def broadcast() -> None:
    async with outbound_lock:
        await send_all({"type": "state.snapshot", "payload": snapshot()})


def title_parts(title: str) -> tuple[str, str]:
    from .lyrics import clean_title
    cleaned = clean_title(title)
    parts = re.split(r"\s+[-–—|]\s+", cleaned, maxsplit=1)
    if len(parts) == 2:
        artist, track = parts
        return track.strip(), artist.strip()
    return cleaned, ""


def normalized_search_query(query: str) -> str:
    return " ".join(query.casefold().split())[:300]


def local_demo_lyrics() -> dict:
    return {"schemaVersion": 1, "timingPrecision": "line", "source": {"provider": "singup-demo", "confidence": 1}, "globalOffsetMs": 0, "segments": [
        {"id": "demo-1", "startMs": 0, "endMs": 2000, "text": "SingUp · Media local autorizado", "words": []},
        {"id": "demo-2", "startMs": 2000, "endMs": 4000, "text": "El reloj del video controla esta letra", "words": []},
        {"id": "demo-3", "startMs": 4000, "endMs": 6000, "text": "Lista para tu próxima canción", "words": []},
    ]}


async def prepare_worker() -> None:
    while True:
        job_id = await work_queue.get()
        try:
            with SessionLocal() as db:
                job = db.get(PreparationJob, job_id)
                entry = db.get(QueueEntry, job.queue_entry_id) if job else None
                if not job or not entry:
                    continue
                if entry.disposition != "ACTIVE" or entry.preparation_status == PreparationStatus.CANCELLED or job.status == PreparationStatus.CANCELLED:
                    job.status = PreparationStatus.CANCELLED
                    job.stage = "CANCELLED"
                    job.progress_message = "Cancelada por administración"
                    db.commit()
                    continue
                job.status = "PROCESSING"
                job.stage = "SEARCHING_LYRICS"
                job.progress_message = "Buscando LRCLIB y transcripción de YouTube; comparando tiempos…"
                job.attempts += 1
                entry.preparation_status = PreparationStatus.SEARCHING_LYRICS
                entry.preparation_message = "Buscando LRCLIB y transcripción de YouTube; comparando tiempos…"
                db.commit()
            await broadcast()
            with SessionLocal() as db:
                job = db.get(PreparationJob, job_id)
                entry = db.get(QueueEntry, job.queue_entry_id) if job else None
                if not job or not entry:
                    continue
                if entry.preparation_status == PreparationStatus.CANCELLED or job.status == PreparationStatus.CANCELLED:
                    job.status = PreparationStatus.CANCELLED
                    job.stage = "CANCELLED"
                    job.progress_message = "Cancelada por administración"
                    db.commit()
                    continue
                track, artist = title_parts(entry.title)
                await governor.acquire()
                try:
                    bundle = await asyncio.to_thread(discover_sources, track, artist, entry.youtube_id)
                finally:
                    await governor.release()
                db.refresh(entry)
                db.refresh(job)
                if entry.disposition != "ACTIVE" or job.status == "CANCELLED":
                    job.status, job.stage = "CANCELLED", "CANCELLED"
                    job.progress_message = "La canción ya salió de la cola activa"
                    db.commit()
                    continue
                previous_bundle = entry_bundle(entry)
                previous = selected_option(previous_bundle, entry.lyrics_source_key)
                profile = db.get(VideoLyricsProfile, entry.youtube_id)
                if profile and previous and profile.lyrics_json == entry.lyrics_json and profile.offset_ms == entry.lyrics_offset_ms:
                    previous['savedForVideo'] = True
                # Keep operator-imported alternatives even when auto discovery
                # does not rediscover them, including ones not currently selected.
                for saved in previous_bundle["options"]:
                    if saved.get("savedForVideo"):
                        bundle["options"] = [row for row in bundle["options"] if row["key"] != saved["key"]]
                        bundle["options"].append(saved)
                    elif saved.get("manualImport") and not any(row["key"] == saved["key"] for row in bundle["options"]):
                        bundle["options"].append(saved)
                previous = selected_option(previous_bundle, entry.lyrics_source_key)
                if previous and previous.get('savedForVideo') and entry.lyrics_source_key == 'auto':
                    bundle['defaultKey'] = previous['key']
                chosen = selected_option(bundle, entry.lyrics_source_key)
                # A retry must not discard an operator's choice or erase a usable
                # result just because a provider is temporarily unavailable.
                if not chosen and previous:
                    bundle["options"] = [row for row in bundle["options"] if row["key"] != previous["key"]]
                    bundle["options"].append({**previous, "note":"Fuente anterior conservada; no reapareció en esta búsqueda."})
                    if entry.lyrics_source_key == "auto":
                        bundle["defaultKey"] = previous["key"]
                    bundle["needsReview"] = True
                    bundle["summary"] = "Se conserva la fuente anterior. Revisá los resultados del reintento."
                    chosen = previous
                entry.lyrics_bundle_json = json.dumps(bundle)
                entry.lyrics_json = json.dumps(chosen["lyrics"]) if chosen else None
                if chosen and chosen["lyrics"].get("timingPrecision") == "none":
                    entry.lyrics_mode = "manual"
                if not previous or (chosen and chosen["lyrics"] != previous["lyrics"]):
                    entry.lyrics_line = -1
                    entry.lyrics_revision += 1
                entry.preparation_status = PreparationStatus.READY_WITH_LYRICS if chosen else PreparationStatus.READY_WITHOUT_LYRICS
                entry.preparation_message = ("Lista · revisar fuente de letras en Admin" if bundle["needsReview"] else "Lista con letras contrastadas con el video") if chosen else "Video listo sin letras; podés elegir una fuente en Admin"
                job.status, job.stage = "COMPLETED", "READY"
                job.progress_message = entry.preparation_message
                job.last_error = "; ".join(bundle["errors"]) or None
                if job.last_error:
                    db.add(ErrorLog(level="WARNING", component="lyrics-pipeline", message=job.last_error, job_id=job.id))
                db.commit()
            await broadcast()
        except Exception as exc:
            # A worker failure must become visible and recoverable, not silently kill the task.
            with SessionLocal() as db:
                job = db.get(PreparationJob, job_id)
                entry = db.get(QueueEntry, job.queue_entry_id) if job else None
                if job:
                    job.status = "FAILED"
                    job.stage = "FAILED"
                    job.last_error = str(exc)
                    job.progress_message = "No se pudieron buscar letras; el video puede reproducirse"
                if entry and entry.disposition == "ACTIVE" and entry.preparation_status != PreparationStatus.CANCELLED:
                    entry.preparation_status = PreparationStatus.READY_WITH_LYRICS if entry.lyrics_json else PreparationStatus.READY_WITHOUT_LYRICS
                    entry.preparation_message = "Video listo; falló la búsqueda de letras. Podés reintentar sin detener la canción."
                db.add(ErrorLog(level="ERROR", component="preparation-worker", message=str(exc), job_id=job_id))
                db.commit()
            await broadcast()
        finally:
            work_queue.task_done()


@asynccontextmanager
async def lifespan(app: FastAPI):
    global stages, outbound_lock
    stages = StageRegistry()
    outbound_lock = asyncio.Lock()
    initialize_database()
    waiting_library.start()
    with SessionLocal() as db:
        if not db.get(PlaybackState, 1):
            db.add(PlaybackState(id=1, status=PlaybackStatus.IDLE))
        if not db.get(StageSettings, 1):
            db.add(StageSettings(id=1, lyrics_preset="flow", config_json=json.dumps({"requestUrl": env("SINGUP_REQUEST_URL", "")})))
        active_party(db)
        # Adopt Phase 0 queue entries into the first party instead of losing them.
        party = active_party(db)
        for entry in db.scalars(select(QueueEntry).where(QueueEntry.session_id.is_(None))):
            entry.session_id = party.id
        state = db.get(PlaybackState, 1)
        active = db.get(QueueEntry, state.queue_entry_id) if state and state.queue_entry_id else None
        if state and active and (active.session_id != party.id or active.disposition != "ACTIVE"):
            state.queue_entry_id = None
            state.position_ms = 0
            state.status = PlaybackStatus.IDLE
        if state.status != "HELD":
            state.status = "PAUSED" if state.queue_entry_id else "IDLE"
        state.view = "welcome"
        state.clock_anchor_at = None
        state.transition_at = None
        state.transition_paused_at = None
        state.revision += 1
        db.commit()
    with SessionLocal() as db:
        resumable_jobs = list(db.scalars(select(PreparationJob).where(PreparationJob.status.in_(["QUEUED", "PROCESSING"]))))
        for job in resumable_jobs:
            job.status = "QUEUED"
            job.stage = "RECOVERING"
            job.progress_message = "Recuperada después de reiniciar SingUp"
        resumable_ids = [job.id for job in resumable_jobs]
        db.commit()
    tasks = [asyncio.create_task(prepare_worker()) for _ in range(governor.policy.max_workers)]
    tasks.append(asyncio.create_task(transport_clock()))
    tasks.append(asyncio.create_task(waiting_music_watcher()))
    discovery_transport = await start_discovery()
    for job_id in resumable_ids:
        await work_queue.put(job_id)
    yield
    if discovery_transport:
        discovery_transport.close()
    waiting_library.stop()
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


app = FastAPI(title="SingUp", version="0.2.1", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"], allow_methods=["*"], allow_headers=["*"])


@app.get("/api/health")
def health():
    return {"ok": True, "app": "SingUp", "displayName": "SingUp", "stageProtocol": 1, "phase": "1", "workers": {"configured": governor.policy.max_workers}}


@app.get("/api/diagnostics")
def diagnostics(_: None = Depends(require_admin)):
    with SessionLocal() as db:
        errors = list(db.scalars(select(ErrorLog).order_by(ErrorLog.created_at.desc()).limit(30)))
    return {"runtime": governor.snapshot(), "errors": [{"level": error.level, "component": error.component, "message": error.message, "jobId": error.job_id, "createdAt": error.created_at.isoformat()} for error in errors]}


@app.get("/api/videos/{video_id}/check")
def check_video(video_id: str):
    if not extract_video_id(video_id) or len(video_id) != 11:
        raise HTTPException(422, "ID de video inválido")
    videos.check(SessionLocal, video_id)
    return {"ok": True}


@app.get("/api/state")
def get_state():
    return snapshot()


@app.post("/api/stage/retry")
async def retry_stage(_: None = Depends(require_admin)):
    async with outbound_lock:
        await send_all({"type": "stage.retry"})
    return {"ok": True}


@app.post("/api/stage/browser/open")
async def open_browser_stage(login: bool = False, _: None = Depends(require_admin)):
    from .local_stage import local_stage
    try:
        return await asyncio.to_thread(local_stage().open, login)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc



@app.post('/api/stage/resync')
async def resync_stages(_: None = Depends(require_admin)):
    if not stages.clients:
        raise HTTPException(409, 'No hay pantallas Stage conectadas.')
    async with outbound_lock:
        await send_all({'type':'stage.resync'})
    return {'ok':True}


@app.patch("/api/stage-settings")
async def update_stage_settings(body: StageSettingsUpdate, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        settings = db.get(StageSettings, 1)
        if not settings:
            settings = StageSettings(id=1)
            db.add(settings)
            db.flush()
        previous = stage_settings_payload(settings)
        values = body.model_dump(exclude_none=True)
        if "lyricsPreset" in values:
            settings.lyrics_preset = values.pop("lyricsPreset")
        url = values.get("waitingMusicUrl", "")
        if url and not (url.startswith("/media/") or url == "/api/waiting-music"):
            raise HTTPException(422, "Usá /api/waiting-music o un archivo dentro de /media/.")
        settings.config_json = json.dumps({**json.loads(settings.config_json or "{}"), **values})
        state = db.get(PlaybackState, 1)
        if state.status in {"WAITING", "COUNTDOWN"}:
            if values.get("autoAdvance") is False:
                state.status, state.transition_at = "READY", None
                state.transition_paused_at = None
                state.revision += 1
            elif state.transition_at is not None:
                key = "waitSeconds" if state.status == "WAITING" else "countdownSeconds"
                if key in values:
                    state.transition_at += values[key] - previous[key]
        db.commit()
        result = stage_settings_payload(settings)
    await broadcast()
    return result


@app.post("/api/auth/login")
def login(body: AdminLogin):
    if not check_password(body.password):
        raise HTTPException(401, "Contraseña incorrecta")
    return {"accessToken": issue_token(), "expiresInSeconds": 43200}


@app.get("/api/party-sessions")
def list_party_sessions(_: None = Depends(require_admin)):
    with SessionLocal() as db:
        return [party_payload(party) for party in db.scalars(select(PartySession).order_by(PartySession.created_at.desc()).limit(20))]


@app.post("/api/party-sessions")
async def create_party_session(body: PartySessionCreate, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        for party in db.scalars(select(PartySession).where(PartySession.is_active.is_(True))):
            party.is_active = False
            party.ended_at = datetime.now(timezone.utc)
        party = PartySession(id=str(uuid4()), name=body.name, theme=body.theme, is_active=True)
        db.add(party)
        state = db.get(PlaybackState, 1)
        if state:
            state.queue_entry_id = None
            state.position_ms = 0
            state.duration_ms = 0
            state.clock_anchor_at = None
            state.revision += 1
            state.status = PlaybackStatus.IDLE
            state.view = "welcome"
            state.transition_at = None
            state.transition_paused_at = None
        db.commit()
        db.refresh(party)
        result = party_payload(party)
    await broadcast()
    return result


search_locks = [threading.Lock() for _ in range(32)]
search_slots = threading.BoundedSemaphore(2)


@app.get("/api/search")
def search(query: str, limit: int = 10, mode: Literal["official", "karaoke", "relevance"] | None = None):
    if not 10 <= limit <= 100:
        raise HTTPException(422, "La cantidad de resultados debe estar entre 10 y 100.")
    video_id = extract_video_id(query)
    try:
        if video_id:
            return [videos.check(SessionLocal, video_id)]
        normalized = " ".join(query.casefold().split())
        if len(query) > 500:
            raise HTTPException(422, "La búsqueda admite hasta 500 caracteres.")
        if len(normalized) < 2:
            raise HTTPException(422, "Escribí al menos dos caracteres para buscar.")
        # Fetch in pools of twenty: the next expansion reuses the same cache,
        # and official channels can surface before the first ten are shown.
        with SessionLocal() as db:
            settings = db.get(StageSettings, 1)
            mode = mode or (stage_settings_payload(settings)["searchMode"] if settings else "official")
        pool_size = min(100, ((limit + 19) // 20) * 20)
        cache_key = f"youtube-v3:{mode}:{pool_size}:" + hashlib.sha256(normalized.encode()).hexdigest()
        with search_locks[hash(cache_key) % len(search_locks)]:
            now = datetime.now(timezone.utc)
            with SessionLocal() as db:
                cached = db.get(SearchCache, cache_key)
                if cached and cached.expires_at.replace(tzinfo=timezone.utc) > now:
                    return rank_results(json.loads(cached.results_json), mode)[:limit]
                legacy = db.get(SearchCache, normalized_search_query(query)) if limit == 10 and mode == "official" else None
                if legacy and legacy.expires_at.replace(tzinfo=timezone.utc) > now:
                    return prioritize_official(json.loads(legacy.results_json))[:limit]
            with search_slots:
                results = rank_results(search_videos(search_query(query, mode), pool_size, mode=mode), mode)
            with SessionLocal() as db:
                db.merge(SearchCache(normalized_query=cache_key, results_json=json.dumps(results), expires_at=now + timedelta(hours=24)))
                db.commit()
            return results[:limit]
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(502, f"No fue posible consultar YouTube: {exc}") from exc


@app.post("/api/requests")
async def create_request(body: RequestCreate):
    if body.youtubeUrl == "local:demo":
        if not DEMO_MEDIA.is_file():
            raise HTTPException(409, "Falta data/media/singup-demo.mp4. Ejecutá scripts/create-demo-media.ps1.")
        with SessionLocal() as db:
            party = active_party(db)
            entry = QueueEntry(session_id=party.id, youtube_id="local:"+DEMO_MEDIA.name, youtube_url="/media/"+DEMO_MEDIA.name, title="SingUp — Demo local", channel="Biblioteca local", singer=body.singer, guest_name=body.guestName, preparation_status=PreparationStatus.READY_WITH_LYRICS, preparation_message="Lista desde biblioteca local", lyrics_json=json.dumps(local_demo_lyrics()))
            db.add(entry)
            db.commit()
            db.refresh(entry)
            result = entry_payload(entry)
        await broadcast()
        return result
    video_id = extract_video_id(body.youtubeUrl)
    if not video_id:
        raise HTTPException(422, "Ingresá una URL o ID válido de YouTube.")
    if body.title and body.title.strip():
        # The search already knows the selected version. Do not discard it when
        # YouTube's separate oEmbed endpoint is down or requires authentication.
        video = {"url": f"https://www.youtube.com/watch?v={video_id}",
                 "title": body.title.strip(), "channel": (body.channel or "YouTube").strip() or "YouTube"}
    else:
        video = await asyncio.to_thread(videos.check, SessionLocal, video_id)
    with SessionLocal() as db:
        party = active_party(db)
        entry = QueueEntry(session_id=party.id, youtube_id=video_id, youtube_url=video["url"], title=video["title"], channel=video["channel"], singer=body.singer, guest_name=body.guestName, preparation_status=PreparationStatus.QUEUED, preparation_message="Solicitud recibida; preparando recursos…")
        saved = restore_profile(db, entry)
        entry.lyrics_hidden = hide_lyrics_by_default(entry.title, entry.channel, body.searchMode)
        db.add(entry)
        db.flush()
        job = None
        if not saved:
            job = PreparationJob(id=str(uuid4()), queue_entry_id=entry.id, session_id=party.id, status="QUEUED", stage="FETCHING_METADATA", progress_message="Video validado; esperando preparación")
            db.add(job)
        db.commit()
        db.refresh(entry)
        result = entry_payload(entry)
        job_id = job.id if job else None
    if job_id:
        await work_queue.put(job_id)
    await broadcast()
    return result


@app.patch("/api/queue/{entry_id}/lyrics-offset")
async def update_offset(entry_id: int, body: OffsetUpdate, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        entry = db.get(QueueEntry, entry_id)
        if not entry:
            raise HTTPException(404, "Canción no encontrada")
        entry.lyrics_offset_ms = body.offsetMs
        save_profile(db, entry)
        db.commit()
        payload = entry_payload(entry)
    await broadcast()
    return payload


@app.patch("/api/queue/{entry_id}/lyrics-style")
async def update_lyrics_style(entry_id: int, body: LyricsStyleUpdate, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        entry = db.get(QueueEntry, entry_id)
        if not entry:
            raise HTTPException(404, "Canción no encontrada")
        # Compatibility for older admins: a style command now changes the global
        # setting, never a video profile or a queue-specific override.
        settings = db.get(StageSettings, 1)
        if not settings:
            settings = StageSettings(id=1)
            db.add(settings)
        settings.lyrics_preset = body.preset or "flow"
        entry.lyrics_preset = None
        db.commit()
        payload = entry_payload(entry)
    await broadcast()
    return payload


@app.patch("/api/queue/{entry_id}/lyrics-visibility")
async def update_lyrics_visibility(entry_id: int, body: LyricsVisibilityUpdate, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        entry = db.get(QueueEntry, entry_id)
        if not entry:
            raise HTTPException(404, "Canción no encontrada")
        if body.expectedRevision != entry.lyrics_revision:
            raise HTTPException(409, "Otro administrador actualizó las letras. Revisá el estado y volvé a intentar.")
        entry.lyrics_hidden = body.hidden
        entry.lyrics_revision += 1
        db.commit()
        payload = entry_payload(entry)
    await broadcast()
    return payload


@app.post("/api/queue/{entry_id}/cancel")
async def cancel_entry(entry_id: int, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        entry = db.get(QueueEntry, entry_id)
        if not entry:
            raise HTTPException(404, "Canción no encontrada")
        entry.disposition = "CANCELLED"
        state = db.get(PlaybackState, 1)
        if state.queue_entry_id == entry.id:
            state.queue_entry_id = None
            state.position_ms = state.duration_ms = 0
            state.clock_anchor_at = None
            state.status, state.view, state.transition_at = "IDLE", "welcome", None
            state.transition_paused_at = None
            state.revision += 1
        entry.preparation_status = PreparationStatus.CANCELLED
        entry.preparation_message = "Cancelada por administración"
        for job in db.scalars(select(PreparationJob).where(PreparationJob.queue_entry_id == entry.id).where(PreparationJob.status.in_(["QUEUED", "PROCESSING"]))):
            job.status = PreparationStatus.CANCELLED
            job.stage = "CANCELLED"
            job.progress_message = entry.preparation_message
        db.commit()
    await broadcast()
    return {"ok": True}


@app.post("/api/playback/command")
async def playback_command(body: PlaybackCommand, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        transport.command(db, body, active_party(db).id, stages.available())
        db.commit()
    await broadcast()
    return snapshot()["playback"]


@app.get("/api/waiting-music")
def waiting_music():
    state = waiting_library.payload()
    track, _ = waiting_library.current(state["tracks"], state["epochMs"], state["frozenAtMs"] or round(time.time()*1000))
    file = waiting_library.file(track["id"]) if track else None
    if not file:
        raise HTTPException(404, "No hay música lista en waiting-music.")
    return FileResponse(file, media_type="audio/mpeg")


@app.get("/api/waiting-music/files/{track_id}")
def waiting_music_file(track_id: str):
    file = waiting_library.file(track_id)
    if not file:
        raise HTTPException(404, "Pista no encontrada en la biblioteca de espera.")
    return FileResponse(file, media_type="audio/mpeg")


@app.post("/api/waiting-music/rescan")
def rescan_waiting_music(_: None = Depends(require_admin)):
    waiting_library.request_refresh()
    return {"ok": True, "message":"Actualización de waiting-music solicitada"}


@app.post("/api/queue/{entry_id}/restore")
async def restore_entry(entry_id: int, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        original = db.get(QueueEntry, entry_id)
        if not original or original.session_id != active_party(db).id:
            raise HTTPException(404, "Canción no encontrada")
        if original.disposition == "ACTIVE":
            raise HTTPException(409, "Esa canción ya está en la cola activa")
        item = QueueEntry(session_id=original.session_id, youtube_id=original.youtube_id,
            youtube_url=original.youtube_url, title=original.title, channel=original.channel, lyrics_mode=original.lyrics_mode,
            singer=original.singer, guest_name=original.guest_name,
            preparation_status="READY_WITH_LYRICS" if original.lyrics_json else "QUEUED",
            preparation_message="Reintroducida desde historial", lyrics_json=original.lyrics_json,
            lyrics_offset_ms=original.lyrics_offset_ms, lyrics_bundle_json=original.lyrics_bundle_json,
            lyrics_source_key=original.lyrics_source_key, lyrics_preset=original.lyrics_preset,
            lyrics_hidden=original.lyrics_hidden)
        restore_profile(db, item)
        db.add(item)
        db.flush()
        job_id = None
        if not item.lyrics_json:
            job = PreparationJob(id=str(uuid4()), queue_entry_id=item.id, session_id=item.session_id, status="QUEUED")
            db.add(job)
            job_id = job.id
        db.commit()
    if job_id:
        await work_queue.put(job_id)
    await broadcast()
    return {"ok": True}


@app.get("/api/queue/{entry_id}/lyrics-sources")
def lyrics_sources(entry_id: int, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        item = db.get(QueueEntry, entry_id)
        if not item or item.session_id != active_party(db).id:
            raise HTTPException(404, "Canción no encontrada")
        return {**entry_bundle(item), **selection_summary(item), "lyricsRevision": item.lyrics_revision}


def lrclib_entry(db, entry_id):
    item = db.get(QueueEntry, entry_id)
    if not item or item.disposition != "ACTIVE" or item.session_id != active_party(db).id:
        raise HTTPException(404, "Canción activa no encontrada")
    return item


def lrclib_error(exc):
    from urllib.error import HTTPError
    if isinstance(exc, HTTPError) and exc.code in {429, 503}:
        retry = exc.headers.get("Retry-After", "30")
        return HTTPException(503, "LRCLIB está ocupado. Esperá un momento y volvé a intentar.", headers={"Retry-After": retry})
    if isinstance(exc, ValueError):
        return HTTPException(422, str(exc))
    return HTTPException(502, "No se pudo consultar LRCLIB. Volvé a intentar en unos segundos.")


@app.get("/api/queue/{entry_id}/lrclib-search")
async def search_lrclib_source(entry_id: int, query: str = Query(min_length=2, max_length=200), _: None = Depends(require_admin)):
    query = query.strip()
    if len(query) < 2:
        raise HTTPException(422, "Escribí al menos dos caracteres para buscar.")
    now = datetime.now(timezone.utc)
    key = "lrclib-manual-v2:" + normalized_search_query(query)
    with SessionLocal() as db:
        lrclib_entry(db, entry_id)
        cached = db.get(SearchCache, key)
        if cached and cached.expires_at.replace(tzinfo=timezone.utc) > now:
            return json.loads(cached.results_json)
    try:
        results = await asyncio.to_thread(lrclib_text_search, query)
    except Exception as exc:
        raise lrclib_error(exc) from exc
    with SessionLocal() as db:
        db.merge(SearchCache(normalized_query=key, results_json=json.dumps(results), expires_at=now+timedelta(minutes=30)))
        db.commit()
    return results


@app.post("/api/queue/{entry_id}/lrclib-source")
async def import_lrclib_source(entry_id: int, body: LRCLIBSourceImport, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        item = lrclib_entry(db, entry_id)
        if item.lyrics_revision != body.expectedRevision:
            raise HTTPException(409, "Las letras cambiaron desde otro control. Revisá las fuentes y volvé a intentar.")
    try:
        lyrics = await asyncio.to_thread(lrclib_get, body.recordId)
    except Exception as exc:
        raise lrclib_error(exc) from exc
    with SessionLocal() as db:
        item = lrclib_entry(db, entry_id)
        if item.lyrics_revision != body.expectedRevision:
            raise HTTPException(409, "Las letras cambiaron durante la carga. Revisá las fuentes y volvé a intentar.")
        bundle = entry_bundle(item)
        key = f"manual-lrclib:{body.recordId}"
        label = "LRCLIB · " + (lyrics.source.get("artist") or "") + " · " + (lyrics.source.get("title") or "Letra") + " · elegida manualmente"
        imported = {"key":key, "label":label, "lyrics":lyrics.model_dump(), "playable":True,
                    "manualImport":True, "manualOnly":lyrics.timingPrecision == "none",
                    "note":"Letra cargada por búsqueda manual. Revisá el desfase del videoclip." if lyrics.timingPrecision != "none" else "Texto sin tiempos: usá el control manual de líneas."}
        bundle["options"] = [row for row in bundle["options"] if row["key"] != key] + [imported]
        apply_lyrics_source(db, item, bundle, key)
        db.commit()
        result = {"entry":entry_payload(item), "sources":{**bundle, **selection_summary(item), "lyricsRevision":item.lyrics_revision}}
    await broadcast()
    return result


@app.post("/api/queue/{entry_id}/custom-lyrics")
async def import_custom_lyrics(entry_id: int, body: CustomLyricsImport, _: None = Depends(require_admin)):
    # Validate text before making any provider request.
    try:
        pasted_options(body.text, [])
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    with SessionLocal() as db:
        item = lrclib_entry(db, entry_id)
        if item.lyrics_revision != body.expectedRevision:
            raise HTTPException(409, "Las letras cambiaron. Revisá las fuentes y volvé a intentar.")
        video_id = item.youtube_id
        captions = [NormalizedLyrics.model_validate(row["lyrics"]) for row in entry_bundle(item)["options"]
                    if row.get("lyrics", {}).get("source", {}).get("provider") == "youtube-captions"] if body.alignYoutube else []
    warning = None
    async with custom_lyrics_slots:
        if body.alignYoutube and not captions and not video_id.startswith("local:"):
            try:
                captions = await asyncio.wait_for(asyncio.to_thread(youtube_caption_candidates, video_id), timeout=35)
            except Exception:
                warning = "No se pudieron consultar los subtítulos. Se guardó el texto completo para control manual o para volver a comparar después."
        options = await asyncio.to_thread(pasted_options, body.text, captions)
    if body.alignYoutube and len(options) == 1 and not warning:
        warning = "No hubo coincidencias suficientes con subtítulos de YouTube. El texto completo sigue disponible."
    with SessionLocal() as db:
        item = lrclib_entry(db, entry_id)
        if item.lyrics_revision != body.expectedRevision:
            raise HTTPException(409, "Las letras cambiaron durante la comparación. Volvé a intentar.")
        bundle = entry_bundle(item)
        keys = {row["key"] for row in options}
        bundle["options"] = [row for row in bundle["options"] if row["key"] not in keys] + options
        # Retain fetched transcripts with the song so another paste/comparison
        # can reuse them without repeating YouTube requests.
        existing = {row["key"] for row in bundle["options"]}
        for caption in captions:
            caption_key = f"youtube:{caption.source.get('kind', 'automatic')}:{caption.language or 'und'}"
            if caption_key not in existing:
                bundle["options"].append({"key": caption_key, "label": f"YouTube · {caption.language or 'und'}", "lyrics": caption.model_dump()})
                existing.add(caption_key)
        # Always load the complete original. Partial alignments require an explicit
        # choice so missing verses can never silently disappear from the Stage.
        apply_lyrics_source(db, item, bundle, options[0]["key"])
        db.commit()
        result = {"entry": entry_payload(item), "sources": {**bundle, **selection_summary(item), "lyricsRevision": item.lyrics_revision},
                  "alignedCount": len(options)-1, "warning": warning}
    await broadcast()
    return result


def apply_lyrics_source(db, item, bundle, key):
    chosen = selected_option(bundle, key)
    if not chosen or chosen.get("playable") is False:
        raise HTTPException(422, "Esa fuente no tiene letras utilizables; elegí otra alternativa.")
    item.lyrics_bundle_json = json.dumps(bundle)
    item.lyrics_source_key = key
    item.lyrics_json = json.dumps(chosen["lyrics"])
    item.lyrics_offset_ms = 0
    item.lyrics_mode = "manual" if chosen["lyrics"].get("timingPrecision") == "none" else "auto"
    item.lyrics_line = -1
    item.lyrics_revision += 1
    running = db.scalar(select(PreparationJob).where(PreparationJob.queue_entry_id == item.id, PreparationJob.status.in_(["QUEUED", "PROCESSING"])))
    if not running:
        item.preparation_status = PreparationStatus.READY_WITH_LYRICS
    item.preparation_message = "Fuente de letras elegida desde Admin"
    save_profile(db, item)


@app.patch("/api/queue/{entry_id}/lyrics-control")
async def control_lyrics(entry_id: int, body: LyricsControlUpdate, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        item = db.get(QueueEntry, entry_id)
        state = db.get(PlaybackState, 1)
        if not item or item.disposition != "ACTIVE" or item.session_id != active_party(db).id or state.queue_entry_id != item.id:
            raise HTTPException(409, "La canción seleccionada cambió. Revisá el control actual.")
        if body.expectedRevision != item.lyrics_revision:
            raise HTTPException(409, "Otro administrador cambió las letras. Volvé a intentar con el estado actual.")
        lyrics = json.loads(item.lyrics_json or "{}")
        previous_mode = item.lyrics_mode
        rows = lyrics.get("segments", [])
        if not rows:
            raise HTTPException(422, "Esta canción todavía no tiene letras.")
        if body.action == "sync":
            if body.lineIndex is None or not 0 <= body.lineIndex < len(rows):
                raise HTTPException(422, "Elegí una línea válida para sincronizar.")
            row = rows[body.lineIndex]
            if lyrics.get("timingPrecision") == "none" or row["endMs"] <= row["startMs"]:
                raise HTTPException(422, "Esta letra no tiene tiempos; usá el control manual.")
            offset = transport.position(state) - lyrics.get("globalOffsetMs", 0) - row["startMs"]
            if abs(offset) > 60000:
                raise HTTPException(422, "El ajuste supera los 60 segundos de desfase. Elegí otra línea o usá control manual.")
            # Replace the previous correction: the clicked cue starts now.
            item.lyrics_offset_ms = offset
            item.lyrics_mode, item.lyrics_line = "auto", body.lineIndex
        elif body.action == "auto":
            if lyrics.get("timingPrecision") == "none":
                raise HTTPException(422, "Esta letra no tiene tiempos; usá el control manual.")
            item.lyrics_mode = "auto"
        else:
            index = item.lyrics_line
            if item.lyrics_mode != "manual":
                moment = transport.position(state) - item.lyrics_offset_ms - lyrics.get("globalOffsetMs", 0)
                config = transport.settings_payload(db.get(StageSettings, 1))
                lead = min(config["colorLeadMs"], config["previewMs"])
                index = -1
                for i, row in enumerate(rows):
                    if moment >= row["startMs"] - lead and (index < 0 or row["startMs"] >= rows[index]["startMs"]):
                        index = i
                if index >= 0 and moment >= rows[index]["endMs"]:
                    index = -1
                if index < 0:
                    index = next((i for i, row in enumerate(rows) if 0 < row["startMs"]-moment <= config["previewMs"]), -1)
            if body.action == "select":
                if body.lineIndex is None or body.lineIndex >= len(rows):
                    raise HTTPException(422, "Elegí una línea válida.")
                index = body.lineIndex
            elif body.action == "next":
                index += 1
            elif body.action == "previous":
                index -= 1
            item.lyrics_mode, item.lyrics_line = "manual", max(-1, min(len(rows)-1, index))
        if body.action in {'sync', 'auto', 'manual'} or previous_mode != item.lyrics_mode:
            save_profile(db, item)
        item.lyrics_revision += 1
        db.commit()
        result = entry_payload(item)
    await broadcast()
    return result


@app.get("/api/request-qr")
def request_qr(request: Request, format: str = Query(default="svg", pattern="^(svg|matrix)$")):
    import qrcode
    from qrcode.image.svg import SvgPathImage
    with SessionLocal() as db:
        config = transport.settings_payload(db.get(StageSettings, 1))
    url = config["requestUrl"]
    if not url:
        host = request.url.hostname
        if host in {"127.0.0.1", "localhost", "0.0.0.0", "testserver"}:
            try:
                with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
                    probe.connect(("192.0.2.1", 9))
                    host = probe.getsockname()[0]
            except OSError:
                host = socket.gethostbyname(socket.gethostname())
        if ":" in host:
            host = f"[{host}]"
        url = f"{request.url.scheme}://{host}{(':'+str(request.url.port)) if request.url.port else ''}/request"
    if format == "matrix":
        code = qrcode.QRCode(border=4)
        code.add_data(url)
        code.make(fit=True)
        return {"url":url, "matrix":code.get_matrix()}
    data = BytesIO()
    qrcode.make(url, image_factory=SvgPathImage, border=4).save(data)
    return Response(data.getvalue(), media_type="image/svg+xml", headers={"Cache-Control": "no-cache"})


@app.patch("/api/queue/{entry_id}/lyrics-source")
async def choose_lyrics_source(entry_id: int, body: LyricsSourceUpdate, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        item = db.get(QueueEntry, entry_id)
        if not item or item.disposition != "ACTIVE" or item.session_id != active_party(db).id:
            raise HTTPException(404, "Canción activa no encontrada")
        bundle = entry_bundle(item)
        apply_lyrics_source(db, item, bundle, body.sourceKey)
        db.commit()
        result = entry_payload(item)
    await broadcast()
    return result


@app.post("/api/queue/{entry_id}/retry-lyrics")
async def retry_lyrics(entry_id: int, _: None = Depends(require_admin)):
    with SessionLocal() as db:
        item = db.get(QueueEntry, entry_id)
        if not item or item.disposition != "ACTIVE":
            raise HTTPException(404, "Canción activa no encontrada")
        running = db.scalar(select(PreparationJob).where(PreparationJob.queue_entry_id == item.id,
                            PreparationJob.status.in_(["QUEUED", "PROCESSING"])))
        if running:
            return {"ok": True}
        item.preparation_status = "QUEUED"
        item.preparation_message = "Reintentando búsqueda de letras"
        job = PreparationJob(id=str(uuid4()), queue_entry_id=item.id, session_id=item.session_id, status="QUEUED")
        db.add(job)
        db.commit()
        job_id = job.id
    await work_queue.put(job_id)
    await broadcast()
    return {"ok": True}


async def pause_if_no_stage():
    if stages.available():
        return
    with SessionLocal() as db:
        state = db.get(PlaybackState, 1)
        if state.status in {"WAITING", "COUNTDOWN"}:
            if transport.tick(db, False):
                db.commit()
        elif state.status == "PLAYING":
            transport.freeze(state)
            state.status = "PAUSED" if state.queue_entry_id else "IDLE"
            state.transition_at = None
            state.revision += 1
            db.commit()


async def release_stage(websocket):
    stages.clients.pop(websocket, None)
    await pause_if_no_stage()
    await broadcast()


async def waiting_music_watcher():
    while True:
        await governor.acquire()
        try:
            await asyncio.to_thread(waiting_library.refresh)
        finally:
            await governor.release()
        for _ in range(20):
            if waiting_library.requested:
                break
            await asyncio.sleep(0.5)


async def transport_clock():
    last_checkpoint = 0
    last_music_revision = -1
    while True:
        await asyncio.sleep(0.25)
        for stale in stages.expired():
            clients.discard(stale)
            await release_stage(stale)
            try:
                await stale.close()
            except Exception:
                pass
        now = time.time()
        with SessionLocal() as db:
            state = db.get(PlaybackState, 1)
            changed = transport.tick(db, stages.available(), now, media_ready=stages.media_ready(state.queue_entry_id))
            waiting_library.set_active(state.view != "song" and stages.available())
            progress = None
            if state.status == "PLAYING" and now - last_checkpoint >= 1:
                state.position_ms = transport.position(state, now)
                state.clock_anchor_at = now
                last_checkpoint = now
                progress = {"type":"playback.progress", "entryId":state.queue_entry_id,
                            "revision":state.revision, "positionMs":state.position_ms,
                            "durationMs":state.duration_ms, "observedAtMs":round(now*1000)}
                db.commit()
            elif changed:
                db.commit()
        music_revision = waiting_library.payload()["revision"]
        if changed or music_revision != last_music_revision:
            last_music_revision = music_revision
            await broadcast()
        elif progress:
            async with outbound_lock:
                await send_all(progress)


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    clients.add(websocket)
    is_stage = websocket.query_params.get("role") == "stage"
    if is_stage:
        stage = stages.register(websocket)
        stage["engine"] = "browser" if websocket.query_params.get("engine") == "browser" else "embed"
        await websocket.send_json({"type":"stage.registered", "stageId":stage["id"]})
        # Joining never resets the global transport or steals another Stage.
        await broadcast()
    else:
        await websocket.send_json({"type":"state.snapshot", "payload":snapshot()})
    try:
        while True:
            message = await websocket.receive_json()
            if message.get("type") == "clock.ping":
                await websocket.send_json({"type":"clock.pong", "clientTimeMs":message.get("clientTimeMs"), "serverTimeMs":round(time.time()*1000)})
                if is_stage:
                    stage["lastSeen"] = time.monotonic()
                continue
            if not is_stage or websocket not in stages.clients:
                continue
            stage["lastSeen"] = time.monotonic()
            if message.get('type') == 'stage.sync-warning':
                if time.monotonic()-stage.get('lastSyncWarning',-100)>30:
                    stage['lastSyncWarning']=time.monotonic()
                    with SessionLocal() as db:
                        db.add(ErrorLog(level='WARNING',component='stage-sync',message='Se limitaron correcciones repetidas de video para evitar saltos. Revisar conexión y carga de la PC; usar Resincronizar si hace falta.'))
                        db.commit()
                continue
            if message.get("type") == "stage.media" and stage.get("engine") == "browser":
                stage["mediaEntryId"] = message.get("entryId")
                stage["mediaReady"] = message.get("ready") is True
                continue
            if message.get("type") == "stage.video-error":
                with SessionLocal() as db:
                    state = db.get(PlaybackState, 1)
                    item = db.get(QueueEntry, state.queue_entry_id) if state.queue_entry_id else None
                    if not item or message.get("entryId") != item.id or message.get("revision") != state.revision or message.get("videoId") != item.youtube_id:
                        continue
                    code = str(message.get("code", "unknown"))[:40]
                    reason = str(message.get("message") or f"No se pudo reproducir el video (código {code}). Podés reintentar.")[:300]
                    previous_error = stage.get("error")
                    stage["ready"], stage["error"] = False, reason
                    if previous_error != reason:
                        db.add(ErrorLog(level="WARNING", component="youtube", message=f"{item.title} ({item.youtube_id}): {reason}"))
                    db.commit()
                await pause_if_no_stage()
                await broadcast()
                continue
            if message.get("type") == "stage.ready":
                capabilities = message.get('capabilities')
                if isinstance(capabilities, dict):
                    stage['capabilities'] = {key:capabilities.get(key) is True for key in ('lyricsVisibility','perSongStyle','safeSync')}
                stage["ready"] = bool(message.get("ready"))
                stage["error"] = str(message["error"])[:300] if message.get("error") else None
                await pause_if_no_stage()
                await broadcast()
            if message.get("type") != "stage.progress":
                continue
            with SessionLocal() as db:
                state = db.get(PlaybackState, 1)
                if message.get("entryId") != state.queue_entry_id or message.get("revision") != state.revision:
                    continue
                stage["entryId"], stage["revision"] = state.queue_entry_id, state.revision
                stage["positionMs"] = max(0, min(int(message.get("positionMs", 0)), 86400000))
                duration = max(0, min(int(message.get("durationMs") or 0), 86400000))
                # Player reports provide duration/diagnostics; never overwrite
                # the shared playhead with one browser's local currentTime.
                if duration and abs(duration - state.duration_ms) > 500:
                    state.duration_ms = duration
                if message.get("blocked"):
                    stage["ready"], stage["error"] = False, "Activá el audio en esta pantalla Stage."
                # ENDED is accepted only near the end of the canonical clock;
                # duplicate/early browser events cannot skip another song.
                ended = bool(message.get("ended") and state.status == "PLAYING" and state.duration_ms
                             and transport.position(state) >= state.duration_ms - 1000)
                if ended:
                    transport.transition(db, state, active_party(db).id, transport.settings_payload(db.get(StageSettings, 1))["autoAdvance"])
                db.commit()
            if message.get("blocked"):
                await pause_if_no_stage()
            if ended or message.get("blocked"):
                await broadcast()
    except (WebSocketDisconnect, ValueError, TypeError):
        pass
    finally:
        clients.discard(websocket)
        if is_stage:
            await release_stage(websocket)


if FRONTEND.exists():
    MEDIA.mkdir(parents=True, exist_ok=True)
    app.mount("/media", StaticFiles(directory=MEDIA), name="media")
    app.mount("/assets", StaticFiles(directory=FRONTEND / "assets"), name="assets")
    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        file = (FRONTEND / path).resolve()
        if not file.is_relative_to(FRONTEND.resolve()):
            raise HTTPException(404)
        return FileResponse(file) if path and file.is_file() else FileResponse(FRONTEND / "index.html")
