import uuid

import psycopg
import pytest

from app.services.ledger import (Entry, InsufficientFunds, UnbalancedTransaction, get_balance, post_transaction)


def make_user_with_accounts(conn):
    uid = conn.execute(
        "INSERT INTO users (email, password_hash, first_name, last_name) VALUES (%s,'x','T','U') RETURNING id",
        (f"{uuid.uuid4()}@t.dev",),
    ).fetchone()["id"]
    salary = conn.execute(
        "INSERT INTO ledger_accounts (user_id, type) VALUES (%s,'SALARY') RETURNING id", (uid,)
    ).fetchone()["id"]
    wallet = conn.execute(
        "INSERT INTO ledger_accounts (user_id, type) VALUES (%s,'WALLET') RETURNING id", (uid,)
    ).fetchone()["id"]
    cash = conn.execute("INSERT INTO ledger_accounts (type) VALUES ('PROVIDER_CASH') RETURNING id").fetchone()["id"]
    conn.commit()
    return uid, salary, wallet, cash


def pay_in(conn, uid, salary, cash, amount, key=None):
    return post_transaction(
        conn, user_id=uid, type="SALARY_IN", amount_minor=amount,
        idempotency_key=key or f"in-{uuid.uuid4()}",
        entries=[Entry(salary, amount), Entry(cash, -amount)], status="SUCCESS",
    )


def test_balanced_posting_updates_balances(conn):
    uid, salary, wallet, cash = make_user_with_accounts(conn)
    pay_in(conn, uid, salary, cash, 600_000_00)
    conn.commit()
    assert get_balance(conn, salary) == 600_000_00
    assert get_balance(conn, cash) == -600_000_00


def test_unbalanced_entries_rejected_in_python(conn):
    uid, salary, wallet, cash = make_user_with_accounts(conn)
    with pytest.raises(UnbalancedTransaction):
        post_transaction(conn, user_id=uid, type="SALARY_IN", amount_minor=100, idempotency_key="u1",
                         entries=[Entry(salary, 100), Entry(cash, -90)])


def test_db_trigger_rejects_unbalanced_commit(conn):
    uid, salary, wallet, cash = make_user_with_accounts(conn)
    tid = conn.execute(
        "INSERT INTO transactions (reference, idempotency_key, user_id, type, amount_minor) "
        "VALUES ('R1', 'raw1', %s, 'SALARY_IN', 100) RETURNING id", (uid,)).fetchone()["id"]
    conn.execute("INSERT INTO ledger_entries (transaction_id, account_id, amount_minor) VALUES (%s,%s,100)", (tid, salary))
    with pytest.raises(psycopg.Error):
        conn.commit()
    conn.rollback()


def test_idempotent_replay_does_not_double_post(conn):
    uid, salary, wallet, cash = make_user_with_accounts(conn)
    first = pay_in(conn, uid, salary, cash, 5_000, key="same-key")
    second = pay_in(conn, uid, salary, cash, 5_000, key="same-key")
    conn.commit()
    assert first.created and not second.created
    assert first.transaction_id == second.transaction_id
    assert get_balance(conn, salary) == 5_000


def test_overdraft_blocked(conn):
    uid, salary, wallet, cash = make_user_with_accounts(conn)
    pay_in(conn, uid, salary, cash, 100)
    conn.commit()
    with pytest.raises(InsufficientFunds):
        post_transaction(conn, user_id=uid, type="WALLET_ALLOCATION", amount_minor=200,
                         idempotency_key="over", entries=[Entry(salary, -200), Entry(wallet, 200)])
    conn.rollback()
    assert get_balance(conn, salary) == 100


def test_ledger_entries_are_immutable(conn):
    uid, salary, wallet, cash = make_user_with_accounts(conn)
    pay_in(conn, uid, salary, cash, 100)
    conn.commit()
    with pytest.raises(psycopg.Error):
        conn.execute("UPDATE ledger_entries SET amount_minor = 1")
    conn.rollback()
    with pytest.raises(psycopg.Error):
        conn.execute("DELETE FROM ledger_entries")
    conn.rollback()
