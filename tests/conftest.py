import os

import pytest

TEST_DSN = os.environ.get("TEST_DATABASE_URL")
os.environ["DATABASE_URL"] = TEST_DSN or "postgresql://unused/unused"  # lets modules import when skipping
os.environ.setdefault("JWT_SECRET", "test-secret-test-secret-test-secret")
os.environ["APP_ENV"] = "test"
os.environ["PAYSTACK_SECRET_KEY"] = "sk_test_unit_test_key"


def pytest_collection_modifyitems(config, items):
    if not TEST_DSN:
        skip = pytest.mark.skip(reason="set TEST_DATABASE_URL to run DB tests")
        for item in items:
            item.add_marker(skip)


@pytest.fixture(scope="session", autouse=True)
def fresh_schema():
    if not TEST_DSN:
        yield
        return
    import psycopg

    from app import migrate

    with psycopg.connect(TEST_DSN, autocommit=True) as c:
        c.execute("DROP SCHEMA public CASCADE")
        c.execute("CREATE SCHEMA public")
    migrate.run(TEST_DSN)
    yield


@pytest.fixture()
def conn():
    import psycopg
    from psycopg.rows import dict_row

    with psycopg.connect(TEST_DSN, row_factory=dict_row) as c:
        yield c


@pytest.fixture(scope="session")
def client():
    # One app lifespan for the whole run: the shared DB pool can't be reopened once closed.
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as c:
        yield c


import uuid  # noqa: E402


@pytest.fixture()
def salary(conn):
    uid = conn.execute("INSERT INTO users (email,password_hash,first_name,last_name) VALUES (%s,'x','A','B') RETURNING id",
                       (f"{uuid.uuid4()}@t.dev",)).fetchone()["id"]
    acc = conn.execute("INSERT INTO ledger_accounts (user_id,type) VALUES (%s,'SALARY') RETURNING id", (uid,)).fetchone()["id"]
    number = str(uuid.uuid4().int)[:10]
    conn.execute("INSERT INTO salary_accounts (account_id,user_id,status,account_number) VALUES (%s,%s,'ACTIVE',%s)", (acc, uid, number))
    conn.commit()
    return acc, number


def login_new_user(client, verified=True):
    """Registers (and optionally verifies) a user, logs in, returns (email, user_id)."""
    import re

    from app.services.email import OUTBOX

    email = f"{uuid.uuid4().hex[:10]}@t.dev"
    pw = "Str0ngPassw0rd"
    client.cookies.clear()
    client.post("/auth/register", json={"first_name": "Ada", "last_name": "Obi", "email": email,
                                        "password": pw, "confirm_password": pw})
    if verified:
        code = re.search(r"<b>(\d{6})</b>", [m for m in OUTBOX if m["to"] == email][-1]["html"]).group(1)
        client.post("/auth/verify-email", json={"email": email, "code": code})
        r = client.post("/auth/login", json={"email": email, "password": pw})
        return email, r.json()["id"]
    return email, None
