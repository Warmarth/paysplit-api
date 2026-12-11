"""Turns a confirmed provider payment into a salary credit (provider-agnostic core + adapters)."""
from decimal import Decimal, InvalidOperation

import json

from .audit import audit
from .ledger import Entry, post_transaction
from .notify import naira, notify
from .splits import auto_split


def credit_salary(conn, *, provider: str, account_number: str, amount_minor: int, reference: str,
                  is_test: bool = False, triggered_by=None) -> str:
    sa = conn.execute(
        "SELECT account_id, user_id FROM salary_accounts WHERE account_number = %s", (account_number,)
    ).fetchone()
    if not sa:
        return "ignored: unknown account"
    cash = conn.execute(
        "SELECT id FROM ledger_accounts WHERE type = 'PROVIDER_CASH' AND user_id IS NULL ORDER BY created_at LIMIT 1"
    ).fetchone()
    result = post_transaction(
        conn,
        user_id=sa["user_id"],
        type="SALARY_IN",
        amount_minor=amount_minor,
        idempotency_key=f"{provider}:{reference}",  # a replayed event can never credit twice
        entries=[Entry(sa["account_id"], amount_minor), Entry(cash["id"], -amount_minor)],
        status="SUCCESS",
        dest_account_id=sa["account_id"],
        provider_ref=reference,
        description="Test salary pay-in (admin)" if is_test else "Salary received",
        is_test=is_test,
    )
    if not result.created:
        return "duplicate"
    notify(conn, sa["user_id"], "SALARY_RECEIVED", "Salary received",
           f"{naira(amount_minor)} has arrived in your PaySplit salary account.", f"salary:{result.transaction_id}")
    audit("salary_received", actor_id=sa["user_id"], entity_type="transaction",
          entity_id=result.transaction_id, conn=conn)
    # Confirmed salary triggers the split for this pay cycle (UNIQUE per salary payment, so a replay can't re-run it).
    # If this raises, the whole webhook rolls back and the provider's retry re-runs it: that is the missed-run recovery.
    auto_split(conn, sa["user_id"], result.transaction_id, triggered_by=triggered_by)
    return "credited"


def naira_to_kobo(amount) -> int:
    """Exact conversion; rejects anything that isn't a whole number of kobo."""
    d = Decimal(str(amount))
    if not d.is_finite():
        raise ValueError("not finite")
    kobo = d * 100
    if kobo != kobo.to_integral_value():
        raise ValueError("fractional kobo")
    return int(kobo)


# ---- Paystack (amounts already in kobo) ----
def _metadata(data: dict) -> dict:
    m = data.get("metadata")
    if isinstance(m, str):
        try:
            m = json.loads(m)
        except ValueError:
            return {}
    return m if isinstance(m, dict) else {}


def handle_admin_payin(conn, data: dict, payin_id: str) -> str:
    """A test salary paid by an admin through Paystack checkout: credits the chosen user's salary account."""
    p = conn.execute(
        "SELECT p.*, s.account_number FROM admin_payins p JOIN salary_accounts s ON s.user_id = p.user_id "
        "WHERE p.id::text = %s FOR UPDATE OF p", (payin_id,)
    ).fetchone()
    reference, amount = data.get("reference"), data.get("amount")
    if not p or reference != p["reference"]:
        return "ignored: unknown pay-in"
    if not isinstance(amount, int) or amount != p["amount_minor"]:
        conn.execute("UPDATE admin_payins SET status='FAILED' WHERE id=%s", (p["id"],))
        return "ignored: amount mismatch"
    outcome = credit_salary(conn, provider="paystack", account_number=p["account_number"], amount_minor=amount,
                            reference=reference, is_test=True, triggered_by=p["admin_id"])
    txn = conn.execute("SELECT id FROM transactions WHERE idempotency_key=%s", (f"paystack:{reference}",)).fetchone()
    conn.execute("UPDATE admin_payins SET status='CONFIRMED', transaction_id=%s WHERE id=%s",
                 (txn["id"] if txn else None, p["id"]))
    return outcome


def handle_charge_success(conn, data: dict) -> str:
    if data.get("status") != "success":
        return "ignored: not successful"
    payin_id = _metadata(data).get("paysplit_payin_id")
    if payin_id:
        return handle_admin_payin(conn, data, str(payin_id))
    account_number = (data.get("authorization") or {}).get("receiver_bank_account_number")
    if data.get("channel") != "dedicated_nuban" or not account_number:
        return "ignored: not a virtual account payment"
    reference, amount = data.get("reference"), data.get("amount")
    if not reference or not isinstance(amount, int) or amount <= 0:
        return "ignored: malformed payment"
    return credit_salary(conn, provider="paystack", account_number=account_number,
                         amount_minor=amount, reference=reference)


# ---- Monnify (amounts in naira, with decimals) ----
def handle_monnify_event(conn, payload: dict) -> str:
    """payload must be parsed with parse_float=Decimal so money never touches binary floats."""
    if payload.get("eventType") != "SUCCESSFUL_TRANSACTION":
        return "ignored: unhandled event"
    d = payload.get("eventData") or {}
    if d.get("paymentStatus") != "PAID" or d.get("currency", "NGN") != "NGN":
        return "ignored: not a paid NGN transaction"
    account_number = (d.get("destinationAccountInformation") or {}).get("accountNumber")
    reference = d.get("transactionReference")
    try:
        kobo = naira_to_kobo(d.get("amountPaid"))
    except (InvalidOperation, TypeError, ValueError, OverflowError):
        return "ignored: malformed payment"
    if not account_number or not reference or kobo <= 0:
        return "ignored: malformed payment"
    return credit_salary(conn, provider="monnify", account_number=account_number,
                         amount_minor=kobo, reference=reference)
