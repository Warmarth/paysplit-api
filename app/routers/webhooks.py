import hashlib
import hmac
import json
from decimal import Decimal

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request
from psycopg.types.json import Jsonb

from ..config import settings
from ..db import get_conn
from ..clients import get_payments
from ..services.notify import flush_emails
from ..services.payins import handle_charge_success, handle_monnify_event
from ..services.transfers import dispatch_pending, handle_transfer_event

router = APIRouter(prefix="/webhooks", tags=["webhooks"])


async def raw_body(request: Request) -> bytes:
    return await request.body()  # signatures are over the exact raw bytes


def verify_signature(key: str, raw: bytes, signature: str) -> None:
    if not key:  # never verify against an empty key: anyone could forge that HMAC
        raise HTTPException(503, "Webhook not configured")
    expected = hmac.new(key.encode(), raw, hashlib.sha512).hexdigest()
    if not hmac.compare_digest(signature.encode(), expected.encode()):
        raise HTTPException(401, "Invalid signature")


def record_and_process(conn, provider: str, event_id: str, event_type: str, payload: dict, run) -> dict:
    """Stores the raw event once, then runs the (idempotent) handler once."""
    row = conn.execute(
        "INSERT INTO provider_events (provider, event_id, event_type, payload) VALUES (%s,%s,%s,%s) "
        "ON CONFLICT (provider, event_id) DO NOTHING RETURNING id",
        (provider, event_id, event_type, Jsonb(payload)),
    ).fetchone()
    if row is None:
        row = conn.execute(
            "SELECT id, processed_at FROM provider_events WHERE provider=%s AND event_id=%s", (provider, event_id)
        ).fetchone()
        if row["processed_at"]:
            return {"status": "duplicate"}  # already handled; ack so the provider stops retrying
    outcome = run()
    conn.execute("UPDATE provider_events SET processed_at = now() WHERE id = %s", (row["id"],))
    return {"status": outcome}


def after_commit(conn, bg: BackgroundTasks, payments) -> None:
    """Commits the webhook's work, then (after the response) sends the transfers a split created
    and any queued emails. The scheduler does the same, so nothing is lost if this is skipped."""
    conn.commit()
    bg.add_task(dispatch_pending, payments)
    bg.add_task(flush_emails)


TRANSFER_EVENTS = {"transfer.success", "transfer.failed", "transfer.reversed"}


@router.post("/paystack")
def paystack_webhook(bg: BackgroundTasks, raw: bytes = Depends(raw_body), x_paystack_signature: str = Header(default=""),
                     conn=Depends(get_conn), payments=Depends(get_payments)):
    verify_signature(settings.paystack_secret_key, raw, x_paystack_signature)
    try:
        payload = json.loads(raw)
        event, data = payload["event"], payload.get("data") or {}
    except (ValueError, KeyError, TypeError):
        raise HTTPException(400, "Malformed payload")
    event_id = f"{event}:{data.get('id') or data.get('reference')}"
    if event == "charge.success":
        def run():
            return handle_charge_success(conn, data)
    elif event in TRANSFER_EVENTS:
        def run():
            return handle_transfer_event(conn, event, data)
    else:
        def run():
            return "ignored: unhandled event"
    out = record_and_process(conn, "paystack", event_id, event, payload, run)
    after_commit(conn, bg, payments)
    return out


@router.post("/monnify")
def monnify_webhook(bg: BackgroundTasks, raw: bytes = Depends(raw_body), monnify_signature: str = Header(default=""),
                    conn=Depends(get_conn), payments=Depends(get_payments)):
    verify_signature(settings.monnify_secret_key, raw, monnify_signature)
    try:
        payload = json.loads(raw)
        exact = json.loads(raw, parse_float=Decimal)  # money is read as Decimal, never float
        event = payload["eventType"]
        data = payload.get("eventData") or {}
    except (ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(400, "Malformed payload")
    ref = data.get("transactionReference") if isinstance(data, dict) else None
    event_id = f"{event}:{ref or hashlib.sha256(raw).hexdigest()}"
    out = record_and_process(conn, "monnify", event_id, event, payload, lambda: handle_monnify_event(conn, exact))
    after_commit(conn, bg, payments)
    return out
