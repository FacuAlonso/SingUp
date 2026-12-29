"""A live folder playlist with cached browser-compatible audio and a shared clock."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import threading
import time

EXTENSIONS = {".mp3", ".mp2", ".wav", ".wave", ".m4a", ".m4b", ".m4r", ".aac",
              ".flac", ".ogg", ".oga", ".opus", ".wma", ".aif", ".aiff", ".aifc", ".alac",
              ".ape", ".caf", ".amr", ".ac3", ".mka", ".mp4", ".webm", ".weba"}


def ffmpeg_executable():
    executable = shutil.which("ffmpeg")
    if executable:
        return executable
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except (ImportError, RuntimeError) as exc:
        raise RuntimeError("Falta FFmpeg. Ejecutá INSTALAR-SingUp.bat para instalar el conversor incluido.") from exc


class WaitingMusicLibrary:
    def __init__(self, folder: Path, cache: Path, extra_folders=()):
        self.folder, self.cache = folder.resolve(), cache.resolve()
        self.folders = tuple(dict.fromkeys([self.folder, *(Path(path).resolve() for path in extra_folders)]))
        self._lock = threading.RLock()
        self._scan_lock = threading.Lock()
        self._stop = threading.Event()
        self._process = None
        self._memo, self._files = {}, {}
        self.tracks, self.errors = [], []
        self.epoch_ms, self.revision = 0, 0
        self._paused_at_ms = None
        self.scanning, self.processing, self.requested = False, None, True

    def _relative(self, file):
        for index, folder in enumerate(self.folders):
            if file.is_relative_to(folder):
                relative = file.relative_to(folder).as_posix()
                return relative if index == 0 else f"{folder.parent.name}/{relative}"
        raise ValueError("Archivo fuera de las carpetas de música")

    def start(self):
        self.folder.mkdir(parents=True, exist_ok=True)
        self.cache.mkdir(parents=True, exist_ok=True)
        self._stop.clear()
        self.requested = True

    def stop(self):
        self._stop.set()
        with self._lock:
            process = self._process
        if process and process.poll() is None:
            try:
                process.terminate()
            except OSError:
                pass

    def request_refresh(self):
        with self._lock:
            self.requested = True
            self._memo = {key: value for key, value in self._memo.items() if value.get("track")}

    def payload(self):
        with self._lock:
            return {"tracks": list(self.tracks), "epochMs": self.epoch_ms, "revision": self.revision,
                    "scanning": self.scanning, "processing": self.processing, "errors": list(self.errors),
                    "frozenAtMs": self._paused_at_ms}

    def set_active(self, active):
        with self._lock:
            now = round(time.time()*1000)
            if not active and self._paused_at_ms is None:
                self._paused_at_ms = now
                self.revision += 1
            elif active and self._paused_at_ms is not None:
                self.epoch_ms += now-self._paused_at_ms
                self._paused_at_ms = None
                self.revision += 1

    @staticmethod
    def current(tracks, epoch_ms, now_ms):
        total = sum(row["durationMs"] for row in tracks)
        if not total:
            return None, 0
        position = max(0, now_ms - epoch_ms) % total
        for row in tracks:
            if position < row["durationMs"]:
                return row, position
            position -= row["durationMs"]
        return tracks[0], 0

    def _publish(self, tracks, errors, scanning, processing=None):
        with self._lock:
            now = self._paused_at_ms if self._paused_at_ms is not None else round(time.time()*1000)
            if tracks != self.tracks:
                current, position = self.current(self.tracks, self.epoch_ms, now)
                before = 0
                self.epoch_ms = now
                if current:
                    for row in tracks:
                        if row["id"] == current["id"]:
                            self.epoch_ms = now - before - min(position, row["durationMs"]-1)
                            break
                        before += row["durationMs"]
                self.tracks = list(tracks)
            if (self.errors, self.scanning, self.processing) != (errors, scanning, processing):
                self.errors, self.scanning, self.processing = list(errors), scanning, processing
            self.revision += 1

    def _run(self, args, timeout=180):
        if self._stop.is_set():
            raise RuntimeError("Escaneo detenido")
        flags = subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS if os.name == "nt" else 0
        process = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                   stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
                                   creationflags=flags)
        with self._lock:
            self._process = process
            if self._stop.is_set() and process.poll() is None:
                process.terminate()
        try:
            _, stderr = process.communicate(timeout=timeout)
            return process.returncode, stderr
        except subprocess.TimeoutExpired:
            process.kill()
            process.communicate()
            raise RuntimeError("Se agotó el tiempo para preparar el audio")
        finally:
            with self._lock:
                self._process = None

    def _prepare(self, file, signature):
        stat = file.stat()
        relative = self._relative(file)
        identity = hashlib.sha256(f"{relative}:{stat.st_size}:{stat.st_mtime_ns}".encode()).hexdigest()[:24]
        target = file if file.suffix.lower() == ".mp3" else self.cache / (identity+".mp3")
        metadata = self.cache / (identity+".json")
        duration = None
        if target.exists() and metadata.exists():
            try:
                duration = json.loads(metadata.read_text(encoding="utf-8"))["durationMs"]
            except (ValueError, KeyError, OSError):
                pass
        if not duration:
            executable = ffmpeg_executable()
            if target != file:
                temporary = self.cache / (identity+".partial.mp3")
                code, _ = self._run([executable, "-nostdin", "-hide_banner", "-loglevel", "error",
                    "-y", "-threads", "1", "-filter_threads", "1", "-i", str(file), "-map", "0:a:0", "-vn",
                    "-map_metadata", "-1", "-c:a", "libmp3lame", "-threads", "1",
                    "-b:a", "192k", "-ar", "48000", "-ac", "2", str(temporary)])
                if code or not temporary.exists():
                    temporary.unlink(missing_ok=True)
                    raise RuntimeError("No se pudo decodificar el audio; archivo dañado, protegido o formato no compatible")
                temporary.replace(target)
            _, diagnostic = self._run([executable, "-nostdin", "-hide_banner", "-i", str(target)], timeout=20)
            match = re.search(r"^\s*Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", diagnostic, re.MULTILINE)
            if not match:
                raise RuntimeError("No se pudo leer la duración del audio")
            duration = round((int(match[1])*3600+int(match[2])*60+float(match[3]))*1000)
            if duration <= 0:
                raise RuntimeError("El archivo no contiene audio reproducible")
            metadata.write_text(json.dumps({"durationMs": duration}), encoding="utf-8")
        after = file.stat()
        if (after.st_size, after.st_mtime_ns) != signature:
            raise RuntimeError("El archivo cambió durante el escaneo; se reintentará al terminar la copia")
        with self._lock:
            self._files[identity] = target
        return {"id": identity, "title": file.stem, "file": relative, "durationMs": duration,
                "url": "/api/waiting-music/files/"+identity, "converted": target != file}

    def refresh(self):
        if not self._scan_lock.acquire(blocking=False):
            return
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            self.cache.mkdir(parents=True, exist_ok=True)
            with self._lock:
                self.requested = False
            files_by_name = {}
            for folder in self.folders:
                if not folder.is_dir():
                    continue
                for file in folder.rglob("*"):
                    resolved = file.resolve()
                    if file.is_file() and file.suffix.lower() in EXTENSIONS and resolved.is_relative_to(folder):
                        # A user copy replaces the same relative path in the
                        # bundled defaults instead of playing it twice.
                        files_by_name.setdefault(resolved.relative_to(folder).as_posix().casefold(), resolved)
            files = sorted(set(files_by_name.values()), key=lambda file: self._relative(file).casefold())
            tracks, errors = [], []
            # Keep known tracks playing while new files are prepared.
            existing = {self._relative(file) for file in files}
            known = [row for row in self.tracks if row["file"] in existing]
            self._publish(known, [], True)
            for file in files:
                if self._stop.is_set():
                    return
                relative = self._relative(file)
                try:
                    stat = file.stat()
                    signature = (stat.st_size, stat.st_mtime_ns)
                    key = str(file)
                    memo = self._memo.get(key)
                    if not memo or memo["signature"] != signature or (memo.get("track") and not self._files.get(memo["track"]["id"], Path()).is_file()):
                        self._publish(sorted(tracks+[row for row in known if row["file"] not in {t["file"] for t in tracks}],
                                             key=lambda row: row["file"].casefold()), errors, True, relative)
                        try:
                            track = self._prepare(file, signature)
                            memo = {"signature":signature, "track":track}
                        except Exception as exc:
                            memo = {"signature":signature, "error":str(exc)}
                        self._memo[key] = memo
                    if memo.get("track"):
                        tracks.append(memo["track"])
                    else:
                        errors.append({"file":relative, "message":memo["error"]})
                except OSError as exc:
                    errors.append({"file":relative, "message":str(exc)})
                visible = sorted(tracks+[row for row in known if row["file"] not in {t["file"] for t in tracks}],
                                 key=lambda row: row["file"].casefold())
                self._publish(visible, errors, True, relative)
            self._publish(tracks, errors, False)
        except OSError as exc:
            self._publish(self.tracks, [{"file":"waiting-music", "message":str(exc)}], False)
        finally:
            self._scan_lock.release()

    def file(self, identity):
        with self._lock:
            # Only current, discovered IDs can be served; never accept a path.
            if not any(row["id"] == identity for row in self.tracks):
                return None
            file = self._files.get(identity)
        if file:
            resolved = file.resolve()
            if any(resolved.is_relative_to(folder) for folder in self.folders) or resolved.is_relative_to(self.cache):
                return resolved if resolved.is_file() else None
        return None
