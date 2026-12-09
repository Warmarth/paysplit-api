from .monnify import MonnifyError


def provision_salary_account(conn, client, *, user_id, name: str, email: str,
                             bvn: str | None = None, nin: str | None = None) -> dict:
    """Creates the user's SALARY ledger account and a Monnify virtual account for it. Idempotent.

    Call right after KYC approval, passing the BVN/NIN the user just verified. Never store them.
    """
    conn.execute("SELECT id FROM users WHERE id = %s FOR NO KEY UPDATE", (user_id,))
    # ^ serializes per user without blocking FK checks (audit_log etc.) from other connections
    existing = conn.execute(
        "SELECT account_number, bank_name, account_name FROM salary_accounts WHERE user_id = %s", (user_id,)
    ).fetchone()
    if existing:
        return existing

    ref = f"ps-{user_id}"  # Monnify refuses a second account for the same reference
    try:
        acct = client.reserve_account(reference=ref, name=name, email=email, bvn=bvn, nin=nin)
    except MonnifyError:
        acct = client.get_reserved_account(ref)  # created earlier but never saved; recover it
    accounts = acct.get("accounts") or []
    if not accounts:
        raise MonnifyError("no virtual account returned")
    chosen = next((a for a in accounts if a.get("bankCode") == "035"), accounts[0])

    ledger = conn.execute(
        "SELECT id FROM ledger_accounts WHERE user_id = %s AND type = 'SALARY'", (user_id,)
    ).fetchone() or conn.execute(
        "INSERT INTO ledger_accounts (user_id, type) VALUES (%s, 'SALARY') RETURNING id", (user_id,)
    ).fetchone()
    conn.execute(
        "INSERT INTO salary_accounts (account_id, user_id, status, bank_name, account_number, account_name, provider_ref) "
        "VALUES (%s,%s,'ACTIVE',%s,%s,%s,%s)",
        (ledger["id"], user_id, chosen["bankName"], chosen["accountNumber"], chosen.get("accountName"), ref),
    )
    return {"account_number": chosen["accountNumber"], "bank_name": chosen["bankName"],
            "account_name": chosen.get("accountName")}
