import jwt
from fastapi import Depends, HTTPException, Request

from .db import get_conn
from .security import decode_access_token


def current_user(request: Request, conn=Depends(get_conn)) -> dict:
    token = request.cookies.get("access_token")
    if not token:
        raise HTTPException(401, "Not authenticated")
    try:
        claims = decode_access_token(token)
    except jwt.PyJWTError:
        raise HTTPException(401, "Not authenticated")
    user = conn.execute(
        "SELECT id, email, first_name, last_name, role, email_verified_at, country, phone, expected_salary_day "
        "FROM users WHERE id = %s",
        (claims["sub"],),
    ).fetchone()
    if not user:
        raise HTTPException(401, "Not authenticated")
    return user


def require_role(role: str):
    def dep(user: dict = Depends(current_user)) -> dict:
        if user["role"] != role:
            raise HTTPException(403, "Forbidden")
        return user

    return dep
