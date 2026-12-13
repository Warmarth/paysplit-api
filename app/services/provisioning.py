import secrets

from ..config import settings
from ..providers import PaymentError


def sandbox_fallback_allowed() -> bool:
    """Only with a Paystack TEST key: never invents an account number in live mode."""
    return settings.test_mode_fallbacks and settings.paystack_secret_key.startswith("sk_test_")


def provision_salary_account(conn, client, *, user_id, name: str, email: str, first_name: str | None = None,
                             last_name: str | None = None, phone: str | None = None,
                             bvn: str | None = None, nin: str | None = None) -> dict:
    """Creates the user's SALARY ledger account and a provider virtual account for it. Idempotent.

    Call right after KYC approval, passing the BVN/NIN the user just verified. Never store them.
    `client` is a PaymentProvider (create_virtual_account) or the legacy Monnify client (reserve_account).
    """
    # Serializes provisioning per user without blocking foreign-key checks from other connections.
    conn.execute("SELECT id FROM users WHERE id = %s FOR NO KEY UPDATE", (user_id,))
    existing = conn.execute(
        "SELECT account_number, bank_name, account_name FROM salary_accounts WHERE user_id = %s", (user_id,)
    ).fetchone()
    if existing:
        return existing

    ref = f"ps-{user_id}"
    if hasattr(client, "create_virtual_account"):
        first, _, last = name.partition(" ")
        try:
            va = client.create_virtual_account(reference=ref, first_name=first_name or first, last_name=last_name or last,
                                               email=email, phone=phone, bvn=bvn)
            chosen = {"bankName": va.bank_name, "accountNumber": va.account_number, "accountName": va.account_name}
            provider_ref = va.provider_ref
        except PaymentError as e:
            # Paystack test accounts often can't open dedicated virtual accounts. In TEST mode only, give the
            # user a clearly labelled PaySplit test account so the sandbox flow (admin Paystack checkout pay-in,
            # which credits by user, not by bank transfer) can still be demonstrated end to end.
            if not (e.definitive and sandbox_fallback_allowed()):
                raise
            chosen = {"bankName": "PaySplit Test Account (sandbox)", "accountNumber": _test_account_number(conn),
                      "accountName": f"PAYSPLIT / {name.upper()}"}
            provider_ref = f"sandbox:{ref}"
    else:  # Monnify reserved account (kept as an alternative rail)
        try:
            acct = client.reserve_account(reference=ref, name=name, email=email, bvn=bvn, nin=nin)
        except PaymentError:
            acct = client.get_reserved_account(ref)  # created earlier but never saved; recover it
        accounts = acct.get("accounts") or []
        if not accounts:
            raise PaymentError(502, "no virtual account returned")
        chosen = next((a for a in accounts if a.get("bankCode") == "035"), accounts[0])
        provider_ref = ref

    ledger = conn.execute(
        "SELECT id FROM ledger_accounts WHERE user_id = %s AND type = 'SALARY'", (user_id,)
    ).fetchone() or conn.execute(
        "INSERT INTO ledger_accounts (user_id, type) VALUES (%s, 'SALARY') RETURNING id", (user_id,)
    ).fetchone()
    conn.execute(
        "INSERT INTO salary_accounts (account_id, user_id, status, bank_name, account_number, account_name, provider_ref) "
        "VALUES (%s,%s,'ACTIVE',%s,%s,%s,%s)",
        (ledger["id"], user_id, chosen["bankName"], chosen["accountNumber"], chosen.get("accountName"), provider_ref),
    )
    return {"account_number": chosen["accountNumber"], "bank_name": chosen["bankName"],
            "account_name": chosen.get("accountName")}


def _test_account_number(conn) -> str:
    while True:  # "99" prefix marks sandbox accounts; unique constraint backs this up
        candidate = "99" + "".join(secrets.choice("0123456789") for _ in range(8))
        if not conn.execute("SELECT 1 FROM salary_accounts WHERE account_number = %s", (candidate,)).fetchone():
            return candidate
