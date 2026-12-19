"""Demo staff authentication using HMAC-signed bearer tokens (stdlib only)."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from typing import Any

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import DEMO_USERS, SECRET_KEY, TOKEN_TTL_HOURS

_bearer = HTTPBearer(auto_error=False)


def _b64e(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64d(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _sign(payload: str) -> str:
    return _b64e(hmac.new(SECRET_KEY.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).digest())


def create_token(email: str) -> tuple[str, int]:
    expires_at = int(time.time()) + TOKEN_TTL_HOURS * 3600
    payload = _b64e(json.dumps({"sub": email, "exp": expires_at}, separators=(",", ":")).encode("utf-8"))
    return f"{payload}.{_sign(payload)}", expires_at


def decode_token(token: str) -> dict[str, Any]:
    try:
        payload, signature = token.split(".", 1)
        if not hmac.compare_digest(_sign(payload), signature):
            raise ValueError("bad signature")
        data = json.loads(_b64d(payload))
        if int(data.get("exp", 0)) < int(time.time()):
            raise ValueError("expired")
        if data.get("sub") not in DEMO_USERS:
            raise ValueError("unknown user")
        return data
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session is invalid or has expired. Please sign in again.") from exc


def public_user(email: str) -> dict[str, Any]:
    u = DEMO_USERS[email]
    return {"email": email, "name": u["name"], "role": u["role"], "initials": u["initials"]}


def authenticate(email: str, password: str) -> dict[str, Any] | None:
    email = email.strip().lower()
    user = DEMO_USERS.get(email)
    if not user or not hmac.compare_digest(user["password"], password):
        return None
    token, expires_at = create_token(email)
    return {"access_token": token, "token_type": "bearer", "expires_at": expires_at, "user": public_user(email)}


def get_current_user(credentials: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> dict[str, Any]:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in to continue.")
    data = decode_token(credentials.credentials)
    return public_user(data["sub"])
