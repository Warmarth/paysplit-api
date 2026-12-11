"""Double-entry ledger service.

- Entries are signed (credit +, debit -) and every transaction must sum to zero
  (checked here AND by a deferred DB trigger).
- User accounts (SALARY, WALLET) can never go negative: the accounts are row-locked
  and the balance re-checked inside the same DB transaction.
- post_transaction is idempotent on idempotency_key.
"""
import secrets
from dataclasses import dataclass
from uuid import UUID


class LedgerError(Exception):
    pass


class UnbalancedTransaction(LedgerError):
    pass


class InsufficientFunds(LedgerError):
    pass


@dataclass(frozen=True)
class Entry:
    account_id: UUID
    amount_minor: int


@dataclass(frozen=True)
class PostResult:
    transaction_id: UUID
    created: bool  # False => idempotent replay of an existing transaction


NON_NEGATIVE_TYPES = {"SALARY", "WALLET"}
LINK_COLUMNS = {"description", "wallet_id", "beneficiary_id", "execution_id", "rule_id", "reverses_id", "is_test"}


def system_account(conn, type: str) -> UUID:
    return conn.execute(
        "SELECT id FROM ledger_accounts WHERE type = %s AND user_id IS NULL ORDER BY created_at LIMIT 1", (type,)
    ).fetchone()["id"]


def new_reference() -> str:
    return "PS" + secrets.token_hex(8).upper()


def get_balance(conn, account_id: UUID) -> int:
    row = conn.execute(
        "SELECT COALESCE(SUM(amount_minor), 0)::BIGINT AS b FROM ledger_entries WHERE account_id = %s",
        (account_id,),
    ).fetchone()
    return row["b"]


def post_transaction(
    conn,
    *,
    user_id: UUID,
    type: str,
    amount_minor: int,
    idempotency_key: str,
    entries: list[Entry],
    status: str = "PENDING",
    source_account_id: UUID | None = None,
    dest_account_id: UUID | None = None,
    provider_ref: str | None = None,
    reference: str | None = None,
    **links,
) -> PostResult:
    """links: optional traceability columns (description, wallet_id, beneficiary_id, execution_id,
    rule_id, reverses_id, is_test)."""
    if amount_minor <= 0:
        raise ValueError("amount_minor must be positive")
    if not entries or any(e.amount_minor == 0 for e in entries):
        raise ValueError("entries must be non-empty and non-zero")
    if sum(e.amount_minor for e in entries) != 0:
        raise UnbalancedTransaction("entries must sum to zero")

    bad = set(links) - LINK_COLUMNS
    if bad:
        raise ValueError(f"unknown transaction columns: {bad}")
    cols = ["reference", "idempotency_key", "user_id", "type", "status", "amount_minor",
            "source_account_id", "dest_account_id", "provider_ref", *links]
    vals = [reference or new_reference(), idempotency_key, user_id, type, status, amount_minor,
            source_account_id, dest_account_id, provider_ref, *links.values()]
    # Idempotency first: a replay must never touch balances.
    row = conn.execute(
        f"INSERT INTO transactions ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))}) "
        "ON CONFLICT (idempotency_key) DO NOTHING RETURNING id",
        vals,
    ).fetchone()
    if row is None:
        existing = conn.execute(
            "SELECT id FROM transactions WHERE idempotency_key = %s", (idempotency_key,)
        ).fetchone()
        return PostResult(existing["id"], created=False)
    txn_id = row["id"]

    # Lock in a stable order (avoids deadlocks), then enforce no-overdraft on user accounts.
    ids = sorted({e.account_id for e in entries}, key=str)
    accounts = conn.execute(
        "SELECT id, type FROM ledger_accounts WHERE id = ANY(%s) ORDER BY id FOR UPDATE", (ids,)
    ).fetchall()
    if len(accounts) != len(ids):
        raise LedgerError("unknown account in entries")
    types = {a["id"]: a["type"] for a in accounts}
    delta: dict[UUID, int] = {}
    for e in entries:
        delta[e.account_id] = delta.get(e.account_id, 0) + e.amount_minor
    for acc_id, d in delta.items():
        if types[acc_id] in NON_NEGATIVE_TYPES and d < 0 and get_balance(conn, acc_id) + d < 0:
            raise InsufficientFunds(f"insufficient funds in account {acc_id}")

    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO ledger_entries (transaction_id, account_id, amount_minor) VALUES (%s,%s,%s)",
            [(txn_id, e.account_id, e.amount_minor) for e in entries],
        )
    return PostResult(txn_id, created=True)
