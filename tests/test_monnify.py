import hashlib
import hmac
import json
import uuid

import pytest

from app.config import settings
from app.services.ledger import get_balance
from app.services.monnify import MonnifyError
from app.services.payins import naira_to_kobo
from app.services.provisioning import provision_salary_account


def send(client, payload, key=None, sign=True):
    body = json.dumps(payload).encode()
    sig = hmac.new((key or settings.monnify_secret_key).encode(), body, hashlib.sha512).hexdigest()
    return client.post("/webhooks/monnify", content=body, headers={"monnify-signature": sig if sign else "bad"})


def event(account, amount=600000.0, ref=None, status="PAID", etype="SUCCESSFUL_TRANSACTION"):
    return {"eventType": etype, "eventData": {
        "transactionReference": ref or f"MNFY|{uuid.uuid4().hex[:12]}", "amountPaid": amount,
        "currency": "NGN", "paymentStatus": status,
        "destinationAccountInformation": {"accountNumber": account}}}


@pytest.fixture(autouse=True)
def _keys(monkeypatch):
    monkeypatch.setattr(settings, "monnify_secret_key", "monnify-test-secret")


def test_naira_to_kobo_is_exact():
    assert naira_to_kobo("4500.50") == 450050
    assert naira_to_kobo(600000) == 60000000
    for bad in ("10.005", "NaN", "Infinity"):
        with pytest.raises(ValueError):
            naira_to_kobo(bad)


def test_bad_or_missing_signature_rejected(client, salary):
    assert send(client, event(salary[1]), sign=False).status_code == 401
    assert send(client, event(salary[1]), key="wrong").status_code == 401


def test_unconfigured_secret_refuses_everything(client, salary, monkeypatch):
    monkeypatch.setattr(settings, "monnify_secret_key", "")
    assert send(client, event(salary[1]), key="").status_code == 503


def test_paid_event_credits_exact_kobo(client, conn, salary):
    acc, number = salary
    assert send(client, event(number, amount=4500.5)).json()["status"] == "credited"
    assert get_balance(conn, acc) == 450050


def test_replay_never_credits_twice(client, conn, salary):
    acc, number = salary
    ev = event(number, amount=1000.0)
    assert send(client, ev).json()["status"] == "credited"
    assert send(client, ev).json()["status"] == "duplicate"
    assert get_balance(conn, acc) == 100000


def test_ignored_cases_do_not_credit(client, conn, salary):
    acc, number = salary
    assert send(client, event("0000000000")).json()["status"].startswith("ignored")
    assert send(client, event(number, status="PENDING")).json()["status"].startswith("ignored")
    assert send(client, event(number, etype="FAILED_TRANSACTION")).json()["status"].startswith("ignored")
    assert send(client, event(number, amount=10.005)).json()["status"].startswith("ignored")
    assert send(client, event(number, amount=-5.0)).json()["status"].startswith("ignored")
    assert get_balance(conn, acc) == 0


def test_malformed_payload_rejected(client):
    body = b"nope"
    sig = hmac.new(settings.monnify_secret_key.encode(), body, hashlib.sha512).hexdigest()
    assert client.post("/webhooks/monnify", content=body, headers={"monnify-signature": sig}).status_code == 400


class FakeClient:
    calls = 0

    def reserve_account(self, **kw):
        FakeClient.calls += 1
        return {"accounts": [
            {"bankCode": "232", "bankName": "Sterling bank", "accountNumber": "2107868555", "accountName": "Ada"},
            {"bankCode": "035", "bankName": "Wema bank", "accountNumber": str(uuid.uuid4().int)[:10], "accountName": "Ada"}]}


def test_provisioning_is_idempotent_and_prefers_wema(conn, client):
    uid = conn.execute("INSERT INTO users (email,password_hash,first_name,last_name) VALUES (%s,'x','Ada','Obi') RETURNING id",
                       (f"{uuid.uuid4()}@t.dev",)).fetchone()["id"]
    conn.commit()
    FakeClient.calls = 0
    first = provision_salary_account(conn, FakeClient(), user_id=uid, name="Ada Obi", email="a@t.dev", bvn="22222222222")
    conn.commit()
    second = provision_salary_account(conn, FakeClient(), user_id=uid, name="Ada Obi", email="a@t.dev", bvn="22222222222")
    conn.commit()
    assert first["bank_name"] == "Wema bank" and second == first and FakeClient.calls == 1
    # end to end: pay-in to the provisioned account credits that user
    assert send(client, event(first["account_number"], amount=2500.0)).json()["status"] == "credited"
    acc = conn.execute("SELECT account_id FROM salary_accounts WHERE user_id=%s", (uid,)).fetchone()["account_id"]
    assert get_balance(conn, acc) == 250000
