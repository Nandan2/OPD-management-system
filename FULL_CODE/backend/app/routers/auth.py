from __future__ import annotations

from fastapi import APIRouter, HTTPException, status

from ..auth import authenticate, get_current_user
from ..schemas import LoginRequest
from fastapi import Depends

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login")
def login(payload: LoginRequest) -> dict:
    result = authenticate(payload.email, payload.password)
    if result is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Incorrect email or password. Use one of the demo staff accounts.")
    return result


@router.get("/me")
def me(user: dict = Depends(get_current_user)) -> dict:
    return {"user": user}
