"""Verify the frozen application against a temporary empty party, without media."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[1]
binary = root / "dist" / ("SingUp-Light.app/Contents/MacOS/SingUp-Light" if sys.platform == "darwin"
                          else "SingUp-Light/SingUp-Light.exe")
with tempfile.TemporaryDirectory(prefix="singup-light-smoke-") as temporary:
    output = Path(temporary) / "result.json"
    env = {**os.environ, "SINGUP_DATA_DIR": temporary, "SINGUP_PORT": "18763",
           "SINGUP_SMOKE_OUTPUT": str(output), "SINGUP_DISCOVERY_ENABLED": "0",
           "SINGUP_STAGE_HEADLESS": "1"}
    process = subprocess.run([str(binary)], env=env, timeout=75)
    if not output.exists():
        print((Path(temporary) / "desktop.log").read_text(encoding="utf-8") if (Path(temporary) / "desktop.log").exists() else "No startup log")
        raise SystemExit("El paquete no completó el inicio.")
    result = json.loads(output.read_text(encoding="utf-8"))
    if not result.get("ok") or process.returncode:
        for log in ("desktop.log", "projector.log", "stage-browser.log"):
            if (Path(temporary) / log).exists():
                print((Path(temporary) / log).read_text(encoding="utf-8")[-6000:])
        raise SystemExit(str(result))
    print("Paquete verificado: inicio, API, SQLite, control, pedidos y cierre.")
