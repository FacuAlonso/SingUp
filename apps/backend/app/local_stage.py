"""Own the local projector process; no separate Stage installation is needed."""
import os
import shutil
import subprocess
import sys
import threading
from pathlib import Path


def find_browser():
    override = os.getenv("SINGUP_BROWSER")
    if override and Path(override).is_file():
        return override
    candidates = []
    if sys.platform == "darwin":
        for base in (Path("/Applications"), Path.home() / "Applications"):
            for name, binary in (("Google Chrome", "Google Chrome"), ("Microsoft Edge", "Microsoft Edge"), ("Brave Browser", "Brave Browser")):
                candidates.append(base / f"{name}.app/Contents/MacOS/{binary}")
    else:
        for base in (os.getenv("PROGRAMFILES(X86)"), os.getenv("PROGRAMFILES"), os.getenv("LOCALAPPDATA")):
            if base:
                candidates.extend(Path(base) / item for item in (
                    "Microsoft/Edge/Application/msedge.exe", "Google/Chrome/Application/chrome.exe"))
    return next((str(path) for path in candidates if path.is_file()), None)


class LocalStage:
    def __init__(self, root, data, port=8000):
        self.root, self.data, self.port = Path(root), Path(data), port
        self.process = None
        self.children = []
        self.lock = threading.Lock()

    def open(self, login=False):
        with self.lock:
            if not login and self.process and self.process.poll() is None:
                return {"ok": True, "alreadyOpen": True}
            browser = find_browser()
            node = self.root / "runtime" / ("node.exe" if os.name == "nt" else "node")
            executable = str(node) if node.is_file() else shutil.which("node")
            if not browser:
                raise RuntimeError("Instalá Chrome o Edge para abrir el proyector.")
            if not executable:
                raise RuntimeError("Falta Node en el paquete. Desde fuentes, instalá Node 22 o posterior.")
            script = self.root / "scripts" / "stage-browser.mjs"
            command = [executable, str(script), "--browser", browser, "--server",
                       f"http://127.0.0.1:{self.port}", "--data-dir", str(self.data)]
            if login:
                command.append("--login")
            if os.getenv("SINGUP_STAGE_HEADLESS") == "1":
                command.append("--headless")
            self.data.mkdir(parents=True, exist_ok=True)
            with (self.data / "projector.log").open("a", encoding="utf-8") as log:
                process = subprocess.Popen(command, cwd=self.root, stdin=subprocess.PIPE, stdout=log, stderr=log,
                    creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
            self.children.append(process)
            if not login:
                self.process = process
            return {"ok": True}

    def close(self):
        for process in self.children:
            if process.poll() is None:
                try:
                    process.stdin.write(b"quit\n")
                    process.stdin.flush()
                    process.wait(timeout=4)
                except (OSError, subprocess.TimeoutExpired):
                    process.kill()
                    process.wait(timeout=2)
            if process.stdin:
                process.stdin.close()
        self.children.clear()


_instance = None


def local_stage():
    global _instance
    if _instance is None:
        from .config import ROOT, data_dir
        _instance = LocalStage(ROOT, data_dir(), int(os.getenv("SINGUP_PORT", "8000")))
    return _instance
