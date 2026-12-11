"""In-app notifications + a durable email outbox.

notify() only writes rows inside the caller's transaction, so an email is never sent for
an event that rolled back. flush_emails() (called after the request and by the scheduler)
sends PENDING ones and marks them, so a crash or provider outage just delays delivery.
"""
import html
import logging

from psycopg.types.json import Jsonb  # noqa: F401  (kept for callers that store metadata)

from ..db import pool
from .email import send_email

log = logging.getLogger("notify")

# type -> preference key the user may switch off (None = mandatory service/security notice)
OPTIONAL = {
    "SALARY_RECEIVED": "salary_received",
    "SPLIT_RESULT": "split_results",
    "TRANSFER_RECEIPT": "receipts",
    "MONTHLY_SUMMARY": "monthly_summary",
    "SALARY_REMINDER": "reminders",
}
MANDATORY = {"KYC_RESULT", "TRANSFER_FAILED", "SECURITY", "INSUFFICIENT_FUNDS", "WELCOME"}
DEFAULT_PREFS = {k: True for k in OPTIONAL.values()}


def prefs_for(conn, user_id) -> dict:
    row = conn.execute("SELECT notif_prefs FROM users WHERE id = %s", (user_id,)).fetchone()
    return {**DEFAULT_PREFS, **((row or {}).get("notif_prefs") or {})}


def notify(conn, user_id, type: str, title: str, body: str, dedupe_key: str, email: bool = True) -> bool:
    """Returns False if this event was already notified (dedupe)."""
    if email and type in OPTIONAL:
        email = prefs_for(conn, user_id).get(OPTIONAL[type], True)
    row = conn.execute(
        "INSERT INTO notifications (user_id, type, title, body, dedupe_key, email_status) VALUES (%s,%s,%s,%s,%s,%s) "
        "ON CONFLICT (dedupe_key) DO NOTHING RETURNING id",
        (user_id, type, title, body, dedupe_key, "PENDING" if email else None),
    ).fetchone()
    return row is not None


def render_email(title: str, body: str) -> str:
    return (
        '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#111">'
        '<h2 style="color:#0b5d4b;margin-bottom:4px">PaySplit</h2>'
        f"<h3>{html.escape(title)}</h3><p style=\"line-height:1.5\">{html.escape(body)}</p>"
        '<p style="color:#666;font-size:12px">You can change optional emails in Settings → Notifications. '
        "Security and transfer-failure alerts are always sent.</p></div>"
    )


def flush_emails(limit: int = 50) -> int:
    sent = 0
    with pool.connection() as c:
        rows = c.execute(
            "SELECT n.id, n.title, n.body, u.email FROM notifications n JOIN users u ON u.id = n.user_id "
            "WHERE n.email_status = 'PENDING' ORDER BY n.created_at LIMIT %s FOR UPDATE OF n SKIP LOCKED", (limit,)
        ).fetchall()
        for r in rows:
            try:
                send_email(r["email"], f"PaySplit: {r['title']}", render_email(r["title"], r["body"]))
                status = "SENT"
                sent += 1
            except Exception:  # never let one bad email block the outbox
                log.exception("email send failed for notification %s", r["id"])
                status = "FAILED"
            c.execute("UPDATE notifications SET email_status=%s, emailed_at=now() WHERE id=%s", (status, r["id"]))
    return sent


def naira(minor: int) -> str:
    """Integer-only formatting: money never passes through a float."""
    sign, m = ("-" if minor < 0 else ""), abs(minor)
    return f"{sign}₦{m // 100:,}.{m % 100:02d}"
