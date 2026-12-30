"""Small native launcher with the API in this process and the existing web UI."""
import logging
import json
import os
from pathlib import Path
import socket
import sys
import threading
import time
import tkinter as tk
from tkinter import messagebox, ttk
import urllib.request
import webbrowser


def resource_root():
    return Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))


def default_data_dir():
    executable_dir = Path(sys.executable).parent if getattr(sys, "frozen", False) else resource_root()
    if (executable_dir / "portable.txt").exists():
        return existing_data_dir(executable_dir / "SingUp-data",
                                 executable_dir.parent / "SingUp-Light/SingUp-data")
    if sys.platform == "darwin":
        base = Path.home() / "Library/Application Support"
    else:
        base = Path(os.getenv("LOCALAPPDATA", Path.home()))
    return existing_data_dir(base / "SingUp", base / "SingUp-Light")


def existing_data_dir(primary, legacy):
    """Reuse existing installations in place; never move or merge party data."""
    def populated(folder):
        return folder.is_dir() and any(folder.iterdir())
    if populated(primary) or not populated(legacy):
        return primary
    return legacy


def lan_addresses():
    try:
        import psutil
        return sorted({address.address for addresses in psutil.net_if_addrs().values()
                       for address in addresses if address.family == socket.AF_INET
                       and not address.address.startswith(("127.", "169.254."))})
    except OSError:
        return []


def main():
    root = resource_root()
    sys.path.insert(0, str(root / "apps/backend"))
    data = Path(os.environ.setdefault("SINGUP_DATA_DIR", str(default_data_dir())))
    data.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(filename=data / "desktop.log", level=logging.INFO,
                        format="%(asctime)s %(levelname)s %(message)s")
    from dotenv import load_dotenv
    load_dotenv(data / ".env")
    from app.config import waiting_music_dirs
    music = waiting_music_dirs()[0]
    music.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("SINGUP_MAX_PREPARATION_WORKERS", "1")
    os.environ.setdefault("SINGUP_DISCOVERY_ENABLED", "0")
    port = int(os.environ.setdefault("SINGUP_PORT", "8000"))
    window = tk.Tk()
    smoke_output = os.getenv("SINGUP_SMOKE_OUTPUT")
    if smoke_output:
        window.withdraw()
    window.title("SingUp")
    window.geometry("620x510")
    window.minsize(560, 470)
    panel = ttk.Frame(window, padding=24)
    panel.pack(fill="both", expand=True)
    ttk.Label(panel, text="SingUp", font=("Arial", 24, "bold")).pack(anchor="w")
    ttk.Label(panel, text="Control y proyector desde esta computadora").pack(anchor="w", pady=(4, 16))
    status = tk.StringVar(value="Iniciando…")
    ttk.Label(panel, textvariable=status, wraplength=540).pack(anchor="w", pady=8)
    base = f"http://127.0.0.1:{port}"
    addresses = lan_addresses()
    request_url = f"http://{addresses[0]}:{port}/request" if addresses else base + "/request"
    # Seed only a new installation. Operators can choose the Wi-Fi interface in Settings.
    os.environ.setdefault("SINGUP_REQUEST_URL", request_url)
    ttk.Label(panel, text="Pedidos desde teléfonos (misma red Wi-Fi):").pack(anchor="w")
    urls = tk.Text(panel, height=3, wrap="word", font=("Arial", 11))
    urls.insert("1.0", "\n".join(f"http://{ip}:{port}/request" for ip in addresses) or "Sin red local detectada")
    urls.configure(state="disabled")
    urls.pack(fill="x", pady=6)
    ttk.Label(panel, text="Extendé el escritorio, mové la pantalla al proyector y activá pantalla completa.\nEn macOS, usá el botón de pantalla completa de Stage.", wraplength=540).pack(anchor="w", pady=8)
    from app.local_stage import local_stage
    stage = local_stage()
    buttons = ttk.Frame(panel)
    buttons.pack(fill="x", pady=10)
    controls = []

    def open_stage(login=False):
        try:
            stage.open(login=login)
            status.set("YouTube abierto para iniciar sesión." if login else "Pantalla abierta. Si no aparece, revisá projector.log en la carpeta de datos.")
        except Exception as exc:
            messagebox.showerror("SingUp", str(exc))

    for label, command in (("Abrir control", lambda: webbrowser.open(base + "/admin")),
                           ("Abrir proyector", open_stage),
                           ("Cuenta YouTube", lambda: open_stage(True))):
        button = ttk.Button(buttons, text=label, command=command, state="disabled")
        button.pack(side="left", padx=(0, 8))
        controls.append(button)

    def open_folder(folder):
        import subprocess
        if os.name == "nt":
            os.startfile(folder)
        else:
            subprocess.Popen(["open", str(folder)])

    ttk.Button(panel, text="Abrir música de espera", command=lambda: open_folder(music)).pack(anchor="w")
    ttk.Label(panel, text=str(music), wraplength=540).pack(anchor="w", pady=(3, 7))
    ttk.Button(panel, text="Abrir carpeta de datos", command=lambda: open_folder(data)).pack(anchor="w")
    ttk.Label(panel, text="Mantené esta ventana abierta durante la fiesta.").pack(anchor="w", pady=12)
    import uvicorn
    # Reserve the socket before importing app (which creates its own SQLite database).
    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        if os.name == "nt":
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        listener.bind(("0.0.0.0", port))
        listener.listen(128)
    except OSError:
        listener.close()
        messagebox.showerror("SingUp", f"El puerto {port} está ocupado. Cerrá la otra instancia o configurá SINGUP_PORT.")
        window.destroy()
        return
    server = uvicorn.Server(uvicorn.Config("app.main:app", host="0.0.0.0", port=port,
                                           log_config=None, workers=1))
    thread = threading.Thread(target=lambda: server.run(sockets=[listener]), daemon=True)
    thread.start()
    deadline = time.monotonic() + 45

    def ready():
        if server.started:
            if smoke_output:
                operation = "/api/health"
                try:
                    with urllib.request.urlopen(base + "/api/health", timeout=5) as response:
                        assert json.load(response)["ok"]
                    operation = "/api/state"
                    with urllib.request.urlopen(base + "/api/state", timeout=10) as response:
                        assert "playback" in json.load(response)
                    for path in ("/admin", "/request", "/native-audio.html"):
                        operation = path
                        with urllib.request.urlopen(base + path, timeout=5) as response:
                            html = response.read().decode()
                            assert "html" in html.lower()
                        import re
                        for asset in re.findall(r'(?:src|href)="(/assets/[^\"]+)"', html):
                            operation = asset
                            with urllib.request.urlopen(base + asset, timeout=5) as response:
                                assert response.status == 200
                    if os.getenv("SINGUP_SMOKE_PROJECTOR") == "1":
                        operation = "projector"
                        stage.open()
                        until = time.monotonic() + 25
                        while True:
                            with urllib.request.urlopen(base + "/api/state", timeout=5) as response:
                                playback = json.load(response)["playback"]
                            if playback["stageConnected"] and playback["stageReady"]:
                                break
                            if time.monotonic() > until:
                                raise RuntimeError("El proyector no se conectó: revisar projector.log")
                            time.sleep(0.2)
                    result = {"ok": True}
                except Exception as exc:
                    result = {"ok": False, "error": f"{operation}: {exc}"}
                Path(smoke_output).write_text(json.dumps(result), encoding="utf-8")
                window.after(0, close)
                return
            for button in controls:
                button.configure(state="normal")
            status.set("Listo. Abrí el proyector desde aquí o desde el control.")
            webbrowser.open(base + "/admin")
        elif thread.is_alive() and time.monotonic() < deadline:
            window.after(200, ready)
        else:
            status.set("No se pudo iniciar. Revisá desktop.log en la carpeta de datos.")
            if smoke_output:
                Path(smoke_output).write_text(json.dumps({"ok": False, "error": "Startup failed"}), encoding="utf-8")
                window.after(0, close)

    def close():
        status.set("Cerrando…")
        stage.close()
        server.should_exit = True
        thread.join(timeout=6)
        listener.close()
        window.destroy()

    window.protocol("WM_DELETE_WINDOW", close)
    window.after(200, ready)
    window.mainloop()


if __name__ == "__main__":
    main()
