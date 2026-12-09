from datetime import date

import pytest
from fastapi import Depends

from app.deps import require_kyc_approved
from app.services import kyc as kyc_service
from app.services.profile import next_expected_salary_date, normalize_phone

from .conftest import login_new_user


# ---------- pure logic ----------
@pytest.mark.parametrize("raw,expected", [("08031234567", "+2348031234567"), ("0803 123 4567", "+2348031234567"),
                                          ("2348031234567", "+2348031234567"), ("+2348031234567", "+2348031234567")])
def test_ng_phone_normalized(raw, expected):
    assert normalize_phone("NG", raw) == expected


@pytest.mark.parametrize("bad", ["12345", "0603123456", "+2341234567890", "abc"])
def test_ng_phone_rejected(bad):
    with pytest.raises(ValueError):
        normalize_phone("NG", bad)


def test_international_phone_needs_e164():
    assert normalize_phone("US", "+1 415 555 0123") == "+14155550123"
    with pytest.raises(ValueError):
        normalize_phone("US", "4155550123")


def test_salary_date_clamps_and_rolls_over():
    assert next_expected_salary_date(31, date(2027, 2, 10)) == date(2027, 2, 28)
    assert next_expected_salary_date(31, date(2028, 2, 10)) == date(2028, 2, 29)  # leap year
    assert next_expected_salary_date(15, date(2026, 12, 20)) == date(2027, 1, 15)  # passed -> next month
    assert next_expected_salary_date(20, date(2026, 12, 20)) == date(2026, 12, 20)  # today counts
    assert next_expected_salary_date(None) is None


@pytest.mark.parametrize("i,l,o", [
    ("NOT_STARTED", "NOT_STARTED", "NOT_STARTED"), ("APPROVED", "NOT_STARTED", "IN_PROGRESS"),
    ("APPROVED", "APPROVED", "APPROVED"), ("APPROVED", "REJECTED", "REJECTED"),
    ("PENDING_REVIEW", "APPROVED", "PENDING_REVIEW"), ("ACTION_REQUIRED", "APPROVED", "ACTION_REQUIRED"),
    ("IN_PROGRESS", "NOT_STARTED", "IN_PROGRESS"), ("APPROVED", "REVERIFY_REQUIRED", "REVERIFY_REQUIRED")])
def test_overall_status(i, l, o):
    assert kyc_service.compute_overall(i, l) == o


def test_mask_id_never_keeps_full_number():
    assert kyc_service.mask_id("22222222222") == "*******2222"


# ---------- API ----------
def test_profile_requires_login(client):
    client.cookies.clear()
    assert client.get("/profile").status_code == 401


def test_update_profile_and_defaults(client):
    login_new_user(client)
    p = client.get("/profile").json()
    assert p["kyc"]["status"] == "NOT_STARTED" and p["can_disburse"] is False
    r = client.patch("/profile", json={"country": "ng", "phone": "0803 123 4567", "expected_salary_day": 28})
    assert r.status_code == 200
    body = r.json()
    assert body["country"] == "NG" and body["phone"] == "+2348031234567" and body["next_expected_salary_date"]
    assert "expected" in body["expected_salary_note"].lower()


def test_profile_validation(client):
    login_new_user(client)
    assert client.patch("/profile", json={"phone": "08031234567"}).status_code == 422  # no country yet
    assert client.patch("/profile", json={"country": "XX"}).status_code == 422
    client.patch("/profile", json={"country": "NG"})
    assert client.patch("/profile", json={"phone": "123"}).status_code == 422
    assert client.patch("/profile", json={"expected_salary_day": 0}).status_code == 422
    assert client.patch("/profile", json={"expected_salary_day": 32}).status_code == 422


def test_country_locked_once_kyc_started(client, conn):
    _, uid = login_new_user(client)
    client.patch("/profile", json={"country": "NG"})
    kyc_service.apply_result(conn, uid, identity="IN_PROGRESS")
    conn.commit()
    assert client.patch("/profile", json={"country": "GH"}).status_code == 409


# ---------- the guard ----------
def test_assert_can_disburse_blocks_until_approved(client, conn):
    _, uid = login_new_user(client)
    with pytest.raises(kyc_service.KycRequired):
        kyc_service.assert_can_disburse(conn, uid)
    kyc_service.apply_result(conn, uid, identity="APPROVED")
    kyc_service.apply_result(conn, uid, liveness="PENDING_REVIEW")
    with pytest.raises(kyc_service.KycRequired):
        kyc_service.assert_can_disburse(conn, uid)
    kyc_service.apply_result(conn, uid, liveness="APPROVED")
    kyc_service.assert_can_disburse(conn, uid)  # no raise
    conn.commit()


def test_approved_is_not_downgraded_by_late_callbacks(client, conn):
    _, uid = login_new_user(client)
    kyc_service.apply_result(conn, uid, identity="APPROVED", liveness="APPROVED")
    assert kyc_service.apply_result(conn, uid, liveness="IN_PROGRESS") == "APPROVED"
    assert kyc_service.apply_result(conn, uid, liveness="REVERIFY_REQUIRED", reverify=True) == "REVERIFY_REQUIRED"
    conn.commit()


def test_guard_dependency_on_a_route(client, conn):
    from app.main import app
    app.add_api_route("/_guarded", lambda user=Depends(require_kyc_approved): {"ok": True}, methods=["GET"])
    _, uid = login_new_user(client)
    r = client.get("/_guarded")
    assert r.status_code == 403 and r.json()["detail"]["code"] == "KYC_REQUIRED"
    kyc_service.apply_result(conn, uid, identity="APPROVED", liveness="APPROVED")
    conn.commit()
    assert client.get("/_guarded").json() == {"ok": True}


def test_kyc_status_endpoint(client):
    login_new_user(client)
    client.patch("/profile", json={"country": "NG"})
    k = client.get("/kyc").json()
    assert k["status"] == "NOT_STARTED" and k["can_disburse"] is False
    assert k["requirements"]["identity"] == ["BVN or NIN"]
