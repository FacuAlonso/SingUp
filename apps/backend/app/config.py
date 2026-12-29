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


def data_file(name, legacy_name):
    current, previous = data_dir() / name, data_dir() / legacy_name
    return current if current.exists() or not previous.exists() else previous
