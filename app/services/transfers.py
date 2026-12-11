"""Beneficiary payouts: send, reconcile, settle or reverse.

The transfer's PaySplit reference (lower-cased) is sent to the provider as ITS reference, so
the provider itself refuses a second payment for the same instruction. Before any resend we
ask the provider what happened to the previous attempt (reconcile-before-retry): an unknown
outcome (timeout, 5xx) is never treated as a failure and never blindly retried.
"""
import logging

from ..db import pool
from ..providers import PaymentError
from .ledger import Entry, post_transaction, system_account
from .notify import naira, notify
from .splits import recompute

log = logging.getLogger("transfers")
MAX_ATTEMPTS = 5


def provider_reference(reference: str) -> str:
    return reference.lower()


def settle(conn, txn_id, provider_ref: str | None = None) -> bool:
    t = conn.execute(
        "UPDATE transactions SET status='SUCCESS', provider_ref=COALESCE(%s, provider_ref), updated_at=now() "
        "WHERE id=%s AND status='PENDING' RETURNING id, user_id, amount_minor, reference, execution_id, beneficiary_id",
        (provider_ref, txn_id),
    ).fetchone()
    if not t:
        return False  # already final: a late/duplicate event must not move state backwards
    conn.execute("UPDATE execution_items SET status='SUCCESS' WHERE transaction_id=%s", (txn_id,))
    if t["execution_id"]:
        recompute(conn, t["execution_id"])
    b = conn.execute("SELECT name FROM beneficiaries WHERE id=%s", (t["beneficiary_id"],)).fetchone()
    notify(conn, t["user_id"], "TRANSFER_RECEIPT", "Transfer successful",
           f"{naira(t['amount_minor'])} was sent to {b['name'] if b else 'your beneficiary'}. "
           f"Reference {t['reference']}. Your receipt is in PaySplit.", f"transfer-ok:{txn_id}")
    return True


def fail(conn, txn_id, reason: str, reversed_after_success: bool = False) -> bool:
    """Marks the transfer failed and returns the committed money to the salary account with a REVERSAL."""
    allowed = ("PENDING", "SUCCESS") if reversed_after_success else ("PENDING",)
    t = conn.execute(
        "SELECT * FROM transactions WHERE id=%s AND status = ANY(%s::txn_status[]) FOR UPDATE", (txn_id, list(allowed))
    ).fetchone()
    if not t:
        return False
    payout = system_account(conn, "EXTERNAL_PAYOUT")
    post_transaction(conn, user_id=t["user_id"], type="REVERSAL", status="SUCCESS", amount_minor=t["amount_minor"],
                     idempotency_key=f"reversal:{txn_id}", entries=[Entry(payout, -t["amount_minor"]),
                                                                     Entry(t["source_account_id"], t["amount_minor"])],
                     source_account_id=payout, dest_account_id=t["source_account_id"], reverses_id=txn_id,
                     beneficiary_id=t["beneficiary_id"], execution_id=t["execution_id"], rule_id=t["rule_id"],
                     description=f"Refund of failed transfer {t['reference']}")
    new = "REVERSED" if t["status"] == "SUCCESS" else "FAILED"
    conn.execute("UPDATE transactions SET status=%s, failure_reason=%s, updated_at=now() WHERE id=%s",
                 (new, reason[:200], txn_id))
    conn.execute("UPDATE execution_items SET status='FAILED', reason=%s WHERE transaction_id=%s", (reason[:200], txn_id))
    if t["execution_id"]:
        recompute(conn, t["execution_id"])
    notify(conn, t["user_id"], "TRANSFER_FAILED", "Transfer failed",
           f"A transfer of {naira(t['amount_minor'])} (ref {t['reference']}) didn't go through. "
           "The money is back in your salary account.", f"transfer-fail:{txn_id}")
    return True


def dispatch_one(conn, provider, txn_id) -> str:
    """Sends (or reconciles) one pending transfer. Commits its own steps. Returns the outcome."""
    t = conn.execute(
        "SELECT t.id, t.reference, t.amount_minor, t.status, t.attempts, b.provider_recipient, b.narration, b.name "
        "FROM transactions t JOIN beneficiaries b ON b.id = t.beneficiary_id "
        "WHERE t.id=%s AND t.type='BENEFICIARY_TRANSFER' FOR UPDATE OF t SKIP LOCKED", (txn_id,),
    ).fetchone()
    if not t or t["status"] != "PENDING":
        conn.commit()
        return "skipped"
    ref = provider_reference(t["reference"])

    if t["attempts"] > 0:  # a previous attempt's outcome is unknown: reconcile before any resend
        try:
            found = provider.get_transfer(ref)
        except PaymentError:
            conn.commit()
            return "provider-unavailable"
        if found is not None:
            outcome = _apply(conn, t["id"], found.status, found.provider_ref, found.reason or "Transfer failed")
            conn.commit()
            return outcome
        if t["attempts"] >= MAX_ATTEMPTS:
            fail(conn, t["id"], "Transfer could not be sent after several attempts")
            conn.commit()
            return "failed"

    # Record the attempt BEFORE calling the provider, so a crash mid-call is reconciled, not resent.
    conn.execute("UPDATE transactions SET attempts = attempts + 1, last_attempt_at = now() WHERE id=%s", (t["id"],))
    conn.commit()
    try:
        res = provider.transfer(reference=ref, amount_minor=t["amount_minor"], recipient=t["provider_recipient"],
                                reason=t["narration"] or f"PaySplit {t['reference']}")
    except PaymentError as e:
        if e.definitive:
            fail(conn, t["id"], str(e) or "Transfer rejected by the provider")
            conn.commit()
            return "failed"
        log.warning("transfer %s outcome unknown (%s); will reconcile", t["reference"], e.status)
        return "unknown"
    outcome = _apply(conn, t["id"], res.status, res.provider_ref, res.reason or "Transfer failed")
    conn.commit()
    return outcome


def _apply(conn, txn_id, status: str, provider_ref: str | None, reason: str) -> str:
    if status == "SUCCESS":
        settle(conn, txn_id, provider_ref)
        return "success"
    if status == "FAILED":
        fail(conn, txn_id, reason)
        return "failed"
    if provider_ref:
        conn.execute("UPDATE transactions SET provider_ref=%s WHERE id=%s", (provider_ref, txn_id))
    return "pending"


def dispatch_pending(provider, user_id=None, older_than_s: int = 0, limit: int = 50) -> dict:
    """Sends never-sent transfers and reconciles stale ones. Safe to run concurrently."""
    out: dict[str, int] = {}
    with pool.connection() as c:
        ids = [r["id"] for r in c.execute(
            "SELECT id FROM transactions WHERE type='BENEFICIARY_TRANSFER' AND status='PENDING' "
            "AND (%s::uuid IS NULL OR user_id = %s::uuid) "
            "AND (attempts = 0 OR last_attempt_at < now() - make_interval(secs => %s)) "
            "ORDER BY created_at LIMIT %s", (user_id, user_id, older_than_s, limit)).fetchall()]
        c.commit()
        for tid in ids:
            try:
                r = dispatch_one(c, provider, tid)
            except Exception:
                c.rollback()
                log.exception("dispatch failed for %s", tid)
                r = "error"
            out[r] = out.get(r, 0) + 1
    return out


def handle_transfer_event(conn, event: str, data: dict) -> str:
    """Paystack transfer.success / transfer.failed / transfer.reversed webhooks."""
    ref = data.get("reference")
    if not ref:
        return "ignored: no reference"
    t = conn.execute(
        "SELECT id, status FROM transactions WHERE lower(reference) = lower(%s) AND type='BENEFICIARY_TRANSFER'", (ref,)
    ).fetchone()
    if not t:
        return "ignored: unknown transfer"
    if event == "transfer.success":
        return "settled" if settle(conn, t["id"], data.get("transfer_code")) else "no-op"
    if event in ("transfer.failed", "transfer.reversed"):
        reason = "Transfer reversed by the bank" if event == "transfer.reversed" else "Transfer failed at the bank"
        return "reversed" if fail(conn, t["id"], reason, reversed_after_success=event == "transfer.reversed") else "no-op"
    return "ignored: unhandled event"
