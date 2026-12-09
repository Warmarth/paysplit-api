import hashlib
import hmac
import json
import uuid

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.services.ledger import get_balance


def send(client, payload, key=None, sign=True):
    body = json.dumps(payload).encode()
    sig = hmac.new((key or settings.paystack_secret_key).encode(), body, hashlib.sha512).hexdigest()
    return client.post("/webhooks/paystack", content=body,
                       headers={"x-paystack-signature": sig if sign else "bad"})


def event(account, amount=60_000_000, ref=None, channel="dedicated_nuban", status="success"):
    ref = ref or f"ref-{uuid.uuid4().hex[:10]}"
    return {"event": "charge.success", "data": {
        "id": abs(hash(ref)) % 10**9, "reference": ref, "status": status, "channel": channel,
        "amount": amount, "authorization": {"receiver_bank_account_number": account}}}


def test_bad_signature_rejected(client, salary):
    r = send(client, event(salary[1]), sign=False)
    assert r.status_code == 401


def test_signature_from_wrong_key_rejected(client, salary):
    assert send(client, event(salary[1]), key="some-other-key").status_code == 401


def test_valid_payin_credits_salary_account(client, conn, salary):
    acc, number = salary
    r = send(client, event(number, amount=60_000_000))
    assert r.status_code == 200 and r.json()["status"] == "credited"
    assert get_balance(conn, acc) == 60_000_000


def test_replayed_event_never_credits_twice(client, conn, salary):
    acc, number = salary
    ev = event(number, amount=1_000_000)
    assert send(client, ev).json()["status"] == "credited"
    assert send(client, ev).json()["status"] == "duplicate"
    assert get_balance(conn, acc) == 1_000_000


def test_same_reference_in_new_event_still_idempotent(client, conn, salary):
    acc, number = salary
    ev = event(number, amount=500_000, ref="shared-ref-1")
    send(client, ev)
    ev["data"]["id"] += 1  # different provider event id, same payment reference
    assert send(client, ev).json()["status"] == "duplicate"
    assert get_balance(conn, acc) == 500_000


def test_unknown_account_and_other_channels_ignored(client, conn, salary):
    acc, number = salary
    assert send(client, event("9999999999")).json()["status"].startswith("ignored")
    assert send(client, event(number, channel="card")).json()["status"].startswith("ignored")
    assert send(client, event(number, status="failed")).json()["status"].startswith("ignored")
    assert get_balance(conn, acc) == 0


def test_malformed_payload_rejected(client):
    body = b"not json"
    sig = hmac.new(settings.paystack_secret_key.encode(), body, hashlib.sha512).hexdigest()
    assert client.post("/webhooks/paystack", content=body, headers={"x-paystack-signature": sig}).status_code == 400
