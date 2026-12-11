from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response

from .. import security
from ..config import settings
from ..db import get_conn
from ..deps import current_user
from ..limits import limiter
from ..schemas import (PASSWORD_RULES, ChangePasswordIn, EmailIn, LoginIn, RegisterIn, ResetPasswordIn, VerifyEmailIn)
from ..services.notify import notify
from ..services.audit import audit
from ..services.email import send_email

router = APIRouter(prefix="/auth", tags=["auth"])

CODE_TTL_MIN = 15
RESEND_COOLDOWN_S = 60
GENERIC = {"message": "If the details are valid, a verification code has been sent to your email."}
GENERIC_RESET = {"message": "If an account exists for that email, a reset code has been sent."}


def issue_code(conn, user_id, purpose: str) -> str:
    conn.execute(
        "UPDATE email_tokens SET used_at = now() WHERE user_id = %s AND purpose = %s AND used_at IS NULL",
        (user_id, purpose),
    )
    code = security.new_code()
    conn.execute(
        "INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at) "
        "VALUES (%s, %s, %s, now() + make_interval(mins => %s))",
        (user_id, purpose, security.hash_code(user_id, code), CODE_TTL_MIN),
    )
    return code


def consume_code(conn, user_id, purpose: str, code: str) -> bool:
    row = conn.execute(
        "SELECT id FROM email_tokens WHERE user_id = %s AND purpose = %s AND token_hash = %s "
        "AND used_at IS NULL AND expires_at > now() FOR UPDATE",
        (user_id, purpose, security.hash_code(user_id, code)),
    ).fetchone()
    if not row:
        return False
    conn.execute("UPDATE email_tokens SET used_at = now() WHERE id = %s", (row["id"],))
    return True


def recently_issued(conn, user_id, purpose: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM email_tokens WHERE user_id = %s AND purpose = %s "
        "AND created_at > now() - make_interval(secs => %s)",
        (user_id, purpose, RESEND_COOLDOWN_S),
    ).fetchone()
    return row is not None


def code_email(bg: BackgroundTasks, to: str, subject: str, code: str) -> None:
    bg.add_task(
        send_email, to, subject,
        f"<p>Your PaySplit code is <b>{code}</b>. It expires in {CODE_TTL_MIN} minutes. "
        "If you didn't request this, ignore this email.</p>",
    )


@router.get("/password-policy")
def password_policy():
    return {"rules": PASSWORD_RULES}


@router.post("/register", status_code=202)
@limiter.limit("10/minute")
def register(request: Request, body: RegisterIn, bg: BackgroundTasks, conn=Depends(get_conn)):
    # Same response whether or not the email exists (no account enumeration).
    row = conn.execute(
        "INSERT INTO users (email, password_hash, first_name, last_name) VALUES (%s,%s,%s,%s) "
        "ON CONFLICT (email) DO NOTHING RETURNING id",
        (body.email, security.hash_password(body.password), body.first_name, body.last_name),
    ).fetchone()
    if row:
        code_email(bg, body.email, "Verify your PaySplit email", issue_code(conn, row["id"], "EMAIL_VERIFY"))
        audit("register", request, actor_id=row["id"], conn=conn)
        return GENERIC
    existing = conn.execute(
        "SELECT id, email_verified_at FROM users WHERE email = %s", (body.email,)
    ).fetchone()
    if existing and not existing["email_verified_at"] and not recently_issued(conn, existing["id"], "EMAIL_VERIFY"):
        code_email(bg, body.email, "Verify your PaySplit email", issue_code(conn, existing["id"], "EMAIL_VERIFY"))
    return GENERIC


@router.post("/verify-email")
@limiter.limit("10/minute")
def verify_email(request: Request, body: VerifyEmailIn, conn=Depends(get_conn)):
    user = conn.execute("SELECT id, email_verified_at FROM users WHERE email = %s", (body.email,)).fetchone()
    if not user or not consume_code(conn, user["id"], "EMAIL_VERIFY", body.code):
        raise HTTPException(400, "Invalid or expired code")
    conn.execute(
        "UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = %s", (user["id"],)
    )
    audit("email_verified", request, actor_id=user["id"])
    notify(conn, user["id"], "WELCOME", "Welcome to PaySplit",
           "Your email is verified. Next: add your country and phone number, then verify your identity to get "
           "your salary account.", f"welcome:{user['id']}")
    return {"message": "Email verified"}


@router.post("/resend-verification", status_code=202)
@limiter.limit("3/minute")
def resend_verification(request: Request, body: EmailIn, bg: BackgroundTasks, conn=Depends(get_conn)):
    user = conn.execute("SELECT id, email_verified_at FROM users WHERE email = %s", (body.email,)).fetchone()
    if user and not user["email_verified_at"] and not recently_issued(conn, user["id"], "EMAIL_VERIFY"):
        code_email(bg, body.email, "Verify your PaySplit email", issue_code(conn, user["id"], "EMAIL_VERIFY"))
    return GENERIC


def _authenticate(request: Request, response: Response, conn, body: LoginIn, role: str) -> dict:
    user = conn.execute(
        "SELECT id, email, first_name, last_name, role, password_hash, email_verified_at FROM users WHERE email = %s",
        (body.email,),
    ).fetchone()
    ok = security.verify_password(user["password_hash"] if user else None, body.password)
    if not (user and ok and user["role"] == role):
        audit("login_failed", request, actor_id=user["id"] if user else None, role=role)
        raise HTTPException(401, "Invalid email or password")
    if role == "USER" and not user["email_verified_at"]:
        raise HTTPException(403, {"code": "EMAIL_NOT_VERIFIED", "message": "Verify your email to continue"})
    response.set_cookie(
        "access_token",
        security.create_access_token(user["id"], user["role"]),
        max_age=settings.jwt_ttl_minutes * 60,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        path="/",
    )
    ip = request.client.host if request.client else None
    seen = conn.execute("SELECT 1 FROM audit_log WHERE actor_id=%s AND action='login' AND ip IS NOT DISTINCT FROM %s::inet LIMIT 1",
                        (user["id"], _ip(ip))).fetchone()
    first_ever = not conn.execute("SELECT 1 FROM audit_log WHERE actor_id=%s AND action='login' LIMIT 1", (user["id"],)).fetchone()
    if not seen and not first_ever:  # security alert for a sign-in from a new network
        notify(conn, user["id"], "SECURITY", "New sign-in to your account",
               "Your PaySplit account was just signed in to from a new network. If this wasn't you, reset your password now.",
               f"login:{user['id']}:{_ip(ip)}")
    audit("login", request, actor_id=user["id"], conn=conn, role=role)
    return {k: user[k] for k in ("id", "email", "first_name", "last_name", "role")}


def _ip(host: str | None) -> str | None:
    import ipaddress
    try:
        return str(ipaddress.ip_address(host)) if host else None
    except ValueError:
        return None


@router.post("/login")
@limiter.limit("10/minute")
def login(request: Request, response: Response, body: LoginIn, conn=Depends(get_conn)):
    return _authenticate(request, response, conn, body, "USER")


@router.post("/admin/login")
@limiter.limit("5/minute")
def admin_login(request: Request, response: Response, body: LoginIn, conn=Depends(get_conn)):
    return _authenticate(request, response, conn, body, "ADMIN")


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie("access_token", path="/")
    return {"message": "Logged out"}


@router.post("/forgot-password", status_code=202)
@limiter.limit("3/minute")
def forgot_password(request: Request, body: EmailIn, bg: BackgroundTasks, conn=Depends(get_conn)):
    user = conn.execute("SELECT id FROM users WHERE email = %s", (body.email,)).fetchone()
    if user and not recently_issued(conn, user["id"], "PASSWORD_RESET"):
        code_email(bg, body.email, "Reset your PaySplit password", issue_code(conn, user["id"], "PASSWORD_RESET"))
        audit("password_reset_requested", request, actor_id=user["id"])
    return GENERIC_RESET


@router.post("/reset-password")
@limiter.limit("5/minute")
def reset_password(request: Request, body: ResetPasswordIn, conn=Depends(get_conn)):
    user = conn.execute("SELECT id FROM users WHERE email = %s", (body.email,)).fetchone()
    if not user or not consume_code(conn, user["id"], "PASSWORD_RESET", body.code):
        raise HTTPException(400, "Invalid or expired code")
    conn.execute("UPDATE users SET password_hash = %s WHERE id = %s", (security.hash_password(body.new_password), user["id"]))
    audit("password_reset", request, actor_id=user["id"])
    return {"message": "Password updated"}


@router.post("/change-password")
@limiter.limit("5/minute")
def change_password(request: Request, body: ChangePasswordIn, user: dict = Depends(current_user), conn=Depends(get_conn)):
    row = conn.execute("SELECT password_hash FROM users WHERE id=%s", (user["id"],)).fetchone()
    if not security.verify_password(row["password_hash"], body.current_password):
        raise HTTPException(400, "Current password is incorrect")
    conn.execute("UPDATE users SET password_hash=%s WHERE id=%s", (security.hash_password(body.new_password), user["id"]))
    notify(conn, user["id"], "SECURITY", "Your password was changed",
           "Your PaySplit password was just changed. If this wasn't you, reset it immediately.", f"pwchange:{user['id']}:{security.new_code()}")
    audit("password_changed", request, actor_id=user["id"], conn=conn)
    return {"message": "Password updated"}


@router.get("/me")
def me(user: dict = Depends(current_user)):
    return user
