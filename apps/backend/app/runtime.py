from .config import env
"""Adaptive resource governor for background work on a single party PC."""
import asyncio
import os
import subprocess
import time
from dataclasses import dataclass

import psutil


PARTY_PROCESS_NAMES = {"obs64.exe", "obs.exe", "spotify.exe", "chrome.exe", "msedge.exe"}


@dataclass(frozen=True)
class RuntimePolicy:
    max_workers: int
    reserve_cores: int


def recommended_concurrency(max_workers: int, cpu_percent: float, memory_percent: float, party_apps_active: bool) -> tuple[int, str]:
    """Pure policy used by workers and tests; never returns zero."""
    if cpu_percent >= 90 or memory_percent >= 90:
        return 1, "Presión alta de CPU o memoria"
    if cpu_percent >= 75 or memory_percent >= 80:
        return min(max_workers, 2), "Carga elevada; preparación limitada"
    if party_apps_active:
        return min(max_workers, 2), "OBS, Spotify o navegador detectado; reserva activa"
    return max_workers, "Capacidad normal"


class RuntimeGovernor:
    def __init__(self) -> None:
        cores = os.cpu_count() or 4
        reserve = max(1, int(env("SINGUP_CPU_RESERVE_CORES", "2")))
        default_workers = max(1, min(4, cores - reserve))
        configured = max(1, int(env("SINGUP_MAX_PREPARATION_WORKERS", "1")))
        self.policy = RuntimePolicy(max_workers=min(configured, max(1, cores - reserve)), reserve_cores=reserve)
        self._active = 0
        self._lock = asyncio.Lock()
        self._gpu_cache: tuple[float, list[dict]] = (0.0, [])
        psutil.cpu_percent(interval=None)  # Prime psutil's non-blocking counter.

    def _party_apps(self) -> list[str]:
        names: set[str] = set()
        for process in psutil.process_iter(["name"]):
            try:
                name = (process.info["name"] or "").lower()
                if name in PARTY_PROCESS_NAMES:
                    names.add(name)
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                continue
        return sorted(names)

    def _gpus(self) -> list[dict]:
        cached_at, cached = self._gpu_cache
        if time.monotonic() - cached_at < 5:
            return cached
        try:
            output = subprocess.run(
                ["nvidia-smi", "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader,nounits"],
                capture_output=True, text=True, timeout=2, check=True,
            ).stdout
            gpus = []
            for line in output.splitlines():
                name, utilization, memory_used, memory_total, temperature = [value.strip() for value in line.split(",")]
                gpus.append({"name": name, "utilizationPercent": int(utilization), "memoryUsedMiB": int(memory_used), "memoryTotalMiB": int(memory_total), "temperatureC": int(temperature), "provider": "nvidia-smi"})
        except (FileNotFoundError, subprocess.SubprocessError, ValueError):
            gpus = []
        self._gpu_cache = (time.monotonic(), gpus)
        return gpus

    def snapshot(self) -> dict:
        cpu = psutil.cpu_percent(interval=None)
        memory = psutil.virtual_memory()
        apps = self._party_apps()
        limit, reason = recommended_concurrency(self.policy.max_workers, cpu, memory.percent, bool(apps))
        gpus = []  # No GPU subprocess probes in the all-in-one edition.
        return {
            "cpu": {"logicalCores": os.cpu_count() or 1, "usagePercent": cpu, "reservedCores": self.policy.reserve_cores},
            "memory": {"usagePercent": memory.percent, "availableMiB": round(memory.available / 1024 / 1024)},
            "gpu": {"devices": gpus, "aiAccelerationEnabled": env("SINGUP_GPU_AI_ENABLED", "false").lower() == "true", "status": "available" if gpus else "not-detected"},
            "partyApps": apps,
            "workers": {"configured": self.policy.max_workers, "active": self._active, "recommended": limit, "reason": reason},
        }

    async def acquire(self) -> None:
        while True:
            # Process/GPU probes can take seconds on Windows; keep them off the
            # event loop that receives Stage heartbeats and transport commands.
            limit = (await asyncio.to_thread(self.snapshot))["workers"]["recommended"]
            async with self._lock:
                if self._active < limit:
                    self._active += 1
                    return
            await asyncio.sleep(0.35)

    async def release(self) -> None:
        async with self._lock:
            self._active = max(0, self._active - 1)
