"""SingUp settings, with compatibility for existing installations."""
import os
import sys
from pathlib import Path
from dotenv import load_dotenv

ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[3]))
load_dotenv(ROOT / ".env")
load_dotenv(Path(os.getenv("SINGUP_DATA_DIR", str(ROOT / "data"))) / ".env")


def env(name, default=None):
    value = os.getenv(name)
    if value is None:
        value = os.getenv(name.replace("SINGUP_", "PARTYK_", 1))
    return value if value is not None and value.strip() else default


def data_dir():
    return Path(env("SINGUP_DATA_DIR", str(ROOT / "data")))


def waiting_music_dirs():
    """User music stays outside bundled resources and is never moved."""
    override = env("SINGUP_WAITING_MUSIC_DIR")
    if override:
        return (Path(override).expanduser().resolve(),)
    if getattr(sys, "frozen", False) and sys.platform != "darwin":
        primary = Path(sys.executable).parent / "waiting-music"
    elif getattr(sys, "frozen", False):
        primary = data_dir() / "waiting-music"
    else:
        primary = ROOT / "waiting-music"
    candidates = [primary, data_dir() / "waiting-music", ROOT / "waiting-music"]
    if getattr(sys, "frozen", False) and sys.platform == "darwin":
        app_bundle = Path(sys.executable).parents[2]
        candidates.extend([app_bundle.parent / "waiting-music", app_bundle / "waiting-music"])
    if getattr(sys, "frozen", False):
        app_home = Path(sys.executable).parents[2] if sys.platform == "darwin" else Path(sys.executable).parent
        if app_home.parent.name == "dist" and (app_home.parent.parent / "desktop.py").is_file():
            candidates.append(app_home.parent.parent / "waiting-music")
    return tuple(dict.fromkeys(path.resolve() for path in candidates))


def data_file(name, legacy_name):
    current, previous = data_dir() / name, data_dir() / legacy_name
    return current if current.exists() or not previous.exists() else previous
