from .config import env, data_file
import base64
import hashlib
import hmac
import os
import secrets
import time
from pathlib import Path
from fastapi import Header, HTTPException

ROOT = Path(__file__).resolve().parents[3]


def load_signing_key() -> str:
    configured = env("SINGUP_TOKEN_SECRET")
    if configured:
        return configured
    secret_file = data_file(".singup-token-secret", ".partyk-token-secret")
    try:
        saved = secret_file.read_text(encoding="utf-8").strip()
        if saved:
            return saved
    except FileNotFoundError:
        pass
    key = secrets.token_urlsafe(32)
    secret_file.parent.mkdir(parents=True, exist_ok=True)
    secret_file.write_text(key, encoding="utf-8")
    return key


_signing_key = load_signing_key()


def check_password(value: str) -> bool:
    expected = env("SINGUP_ADMIN_PASSWORD", "partyk" if (ROOT / "data" / "partyk.db").exists() else "singup")
    return hmac.compare_digest(value.encode(), expected.encode())


def issue_token() -> str:
    expires = str(int(time.time()) + 12 * 3600)
    nonce = secrets.token_urlsafe(16)
    payload = f"{expires}.{nonce}"
    signature = hmac.new(_signing_key.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return base64.urlsafe_b64encode(f"{payload}.{signature}".encode()).decode()


def require_admin(authorization: str | None = Header(default=None)) -> None:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Se requiere iniciar sesión como administrador.")
    try:
        decoded = base64.urlsafe_b64decode(authorization.removeprefix("Bearer ")).decode()
        expires, nonce, signature = decoded.split(".", 2)
        payload = f"{expires}.{nonce}"
        expected = hmac.new(_signing_key.encode(), payload.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected) or int(expires) < time.time():
            raise ValueError("expired")
    except Exception as exc:
        raise HTTPException(401, "La sesión de administrador no es válida o venció.") from exc
