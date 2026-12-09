"""Turns a confirmed provider payment into a salary credit (provider-agnostic core + adapters)."""
from decimal import Decimal, InvalidOperation

from .audit import audit
from .ledger import Entry, post_transaction


def credit_salary(conn, *, provider: str, account_number: str, amount_minor: int, reference: str) -> str:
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
    )
    if not result.created:
        return "duplicate"
    conn.execute(
        "INSERT INTO notifications (user_id, type, title, body, dedupe_key) VALUES (%s,%s,%s,%s,%s) "
        "ON CONFLICT (dedupe_key) DO NOTHING",
        (sa["user_id"], "SALARY_RECEIVED", "Salary received",
         f"₦{amount_minor / 100:,.2f} has been received.", f"salary:{result.transaction_id}"),
    )
    audit("salary_received", actor_id=sa["user_id"], entity_type="transaction",
          entity_id=result.transaction_id, conn=conn)
    # Day 3: trigger the split run for result.transaction_id here.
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
def handle_charge_success(conn, data: dict) -> str:
    if data.get("status") != "success":
        return "ignored: not successful"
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
