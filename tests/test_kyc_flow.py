import base64
import json
import uuid

import httpx
import pytest

from app.clients import get_dojah, get_payments
from app.config import settings
from app.services import kyc as kyc_service
from app.services.dojah import DojahClient, DojahError, IdentityCheck, LivenessCheck
from app.services.kyc_flow import names_match
from app.services.monnify import MonnifyError

from .conftest import login_new_user

BVN = "22222222222"
SELFIE = base64.b64encode(b"\xff\xd8\xff" + b"x" * 64).decode()


class FakeDojah:
    def __init__(self, match=True, first="Ada", last="Obi", live=True, prob=98, faces=False, error=None, live_error=None):
        self.m, self.f, self.l, self.live, self.prob, self.faces = match, first, last, live, prob, faces
        self.error, self.live_error, self.calls = error, live_error, 0

    def verify_selfie(self, id_type, id_number, selfie, threshold):
        self.calls += 1
        if self.error:
            raise self.error
        return IdentityCheck(self.f, "", self.l, self.m, 99.0 if self.m else 10.0)

    def liveness(self, selfie):
        if self.live_error:
            raise self.live_error
        return LivenessCheck(self.live, self.prob, True, self.faces)


class FakeMonnify:
    fail = False

    def reserve_account(self, **kw):
        if self.fail:
            raise MonnifyError("down")
        return {"accounts": [{"bankCode": "035", "bankName": "Wema bank",
                              "accountNumber": str(uuid.uuid4().int)[:10], "accountName": "Ada Obi"}]}

    def get_reserved_account(self, ref):
        raise MonnifyError("none")


@pytest.fixture()
def use(client):
    from app.main import app

    def _use(dojah, monnify=None):
        app.dependency_overrides[get_dojah] = lambda: dojah
        app.dependency_overrides[get_payments] = lambda: monnify or FakeMonnify()
    yield _use
    app.dependency_overrides.clear()


def ng_user(client):
    email, uid = login_new_user(client)
    client.patch("/profile", json={"country": "NG"})
    return email, uid


def submit(client, **over):
    body = {"id_type": "BVN", "id_number": BVN, "selfie_image": SELFIE, **over}
    return client.post("/kyc/verify", json=body)


def status_of(conn, uid):
    conn.rollback()
    return kyc_service.get_status(conn, uid)["overall_status"]


def test_happy_path_approves_and_provisions(client, conn, use):
    _, uid = ng_user(client)
    use(FakeDojah())
    r = submit(client)
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "APPROVED" and body["reasons"] == []
    assert body["salary_account"]["bank_name"] == "Wema bank"
    assert client.get("/profile").json()["can_disburse"] is True
    # the full BVN is never persisted anywhere we control
    conn.rollback()
    assert conn.execute("SELECT id_masked FROM kyc WHERE user_id=%s", (uid,)).fetchone()["id_masked"] == "*******2222"
    assert BVN not in json.dumps(conn.execute("SELECT * FROM kyc WHERE user_id=%s", (uid,)).fetchone(), default=str)
    assert BVN not in json.dumps(conn.execute("SELECT metadata FROM audit_log WHERE actor_id=%s", (uid,)).fetchall(), default=str)


@pytest.mark.parametrize("dojah,reason", [
    (FakeDojah(match=False), "SELFIE_MISMATCH"),
    (FakeDojah(live=False), "LIVENESS_FAILED"),
    (FakeDojah(prob=40), "LIVENESS_FAILED"),
    (FakeDojah(faces=True), "FACE_NOT_CLEAR"),
    (FakeDojah(first="John", last="Musa"), "NAME_MISMATCH"),
    (FakeDojah(error=DojahError(404, "x")), "ID_OR_PHOTO_REJECTED"),
    (FakeDojah(live_error=DojahError(400, "x")), "LIVENESS_FAILED")])
def test_failures_need_action_and_do_not_provision(client, conn, use, dojah, reason):
    _, uid = ng_user(client)
    use(dojah)
    r = submit(client)
    assert r.status_code == 200 and r.json()["status"] == "ACTION_REQUIRED"
    assert reason in r.json()["reasons"] and r.json()["salary_account"] is None
    assert status_of(conn, uid) == "ACTION_REQUIRED"
    assert client.get("/profile").json()["can_disburse"] is False


def test_user_can_retry_after_a_failure(client, use):
    ng_user(client)
    use(FakeDojah(match=False))
    assert submit(client).json()["status"] == "ACTION_REQUIRED"
    use(FakeDojah())
    assert submit(client).json()["status"] == "APPROVED"


def test_name_match_can_be_disabled_for_sandbox(client, use, monkeypatch):
    ng_user(client)
    monkeypatch.setattr(settings, "kyc_name_match", False)
    use(FakeDojah(first="John", last="Musa"))
    assert submit(client).json()["status"] == "APPROVED"


@pytest.mark.parametrize("status", [401, 402, 424, 429, 500, None])
def test_provider_outage_is_503_and_changes_nothing(client, conn, use, status):
    _, uid = ng_user(client)
    use(FakeDojah(error=DojahError(status, "x")))
    r = submit(client)
    assert r.status_code == 503 and r.json()["detail"]["code"] == "KYC_PROVIDER_UNAVAILABLE"
    assert status_of(conn, uid) == "NOT_STARTED"


def test_salary_account_failure_keeps_approval_and_can_be_retried(client, conn, use):
    _, uid = ng_user(client)
    m = FakeMonnify()
    m.fail = True
    use(FakeDojah(), m)
    r = submit(client)
    assert r.status_code == 200 and r.json()["status"] == "APPROVED"
    assert r.json()["salary_account"] is None and "SALARY_ACCOUNT_PENDING" in r.json()["reasons"]
    assert conn.execute("SELECT 1 FROM salary_accounts WHERE user_id=%s", (uid,)).fetchone() is None
    assert client.post("/kyc/salary-account").status_code == 502  # provider still down
    m.fail = False
    r = client.post("/kyc/salary-account")
    assert r.status_code == 200 and r.json()["account_number"]
    assert client.post("/kyc/salary-account").json()["account_number"] == r.json()["account_number"]  # idempotent


def test_approved_user_is_not_re_verified(client, use):
    ng_user(client)
    d = FakeDojah()
    use(d)
    submit(client)
    again = submit(client)
    assert again.json()["status"] == "APPROVED" and again.json()["salary_account"] and d.calls == 1


def test_input_validation(client, use):
    use(FakeDojah())
    client.cookies.clear()
    assert submit(client).status_code == 401
    login_new_user(client)
    assert submit(client).status_code == 422  # no country yet
    client.patch("/profile", json={"country": "GH"})
    assert submit(client).status_code == 422  # not supported yet
    client.patch("/profile", json={"country": "NG"})
    assert submit(client, id_number="123").status_code == 422
    assert submit(client, id_type="PASSPORT").status_code == 422
    assert submit(client, selfie_image="not base64!!").status_code == 422
    assert submit(client, selfie_image=base64.b64encode(b"hello world, not an image").decode()).status_code == 422
    big = base64.b64encode(b"\xff\xd8\xff" + b"0" * (4 * 1024 * 1024 + 1)).decode()
    assert submit(client, selfie_image=big).status_code == 422


def test_data_url_prefix_is_accepted(client, use):
    ng_user(client)
    use(FakeDojah())
    assert submit(client, selfie_image="data:image/jpeg;base64," + SELFIE).status_code == 200


# ---------- name matching ----------
def rec(first, last, middle=""):
    return IdentityCheck(first, middle, last, True, 99)


def test_names_match_rules():
    assert names_match("Ada", "Obi", rec("ADA", "OBI"))
    assert names_match("Ada", "Obi", rec("OBI", "ADA"))               # swapped order
    assert names_match("Ada", "Obi", rec("ADA", "OBI", "CHINWE"))     # middle name on record
    assert not names_match("Ada", "Obi", rec("JOHN", "MUSA"))
    assert not names_match("Ada", "Obi", rec("ADA", "NWOSU"))
    assert not names_match("", "Obi", rec("ADA", "OBI"))


# ---------- the real HTTP shape ----------
def test_dojah_request_and_response_shapes(monkeypatch):
    monkeypatch.setattr(settings, "dojah_secret_key", "sk-raw")
    monkeypatch.setattr(settings, "dojah_app_id", "app-1")
    seen = []

    def handler(req: httpx.Request):
        seen.append(req)
        if req.url.path.endswith("/bvn/verify"):
            return httpx.Response(200, json={"entity": {"first_name": "JOHN", "middle_name": "DOE", "last_name": "MUSA",
                                  "selfie_verification": {"confidence_value": 99.9, "match": True}}})
        if req.url.path.endswith("/nin/verify"):
            return httpx.Response(200, json={"entity": {"firstname": "JOHN", "surname": "MUSA",
                                  "selfie_verification": {"confidence_value": 50, "match": False}}})
        if req.url.path.endswith("/ml/liveness"):
            return httpx.Response(200, json={"entity": {"face": {"face_detected": True, "multiface_detected": False},
                                  "liveness": {"liveness_check": True, "liveness_probability": 98}}})
        return httpx.Response(401)

    c = DojahClient(httpx.Client(base_url="https://sandbox.dojah.io", transport=httpx.MockTransport(handler)))
    bvn = c.verify_selfie("BVN", BVN, "AAAA", 90)
    assert (bvn.first_name, bvn.middle_name, bvn.last_name, bvn.match) == ("JOHN", "DOE", "MUSA", True)
    nin = c.verify_selfie("NIN", "70123456789", "AAAA", 90)
    assert (nin.first_name, nin.last_name, nin.match) == ("JOHN", "MUSA", False)  # NIN uses firstname/surname
    lv = c.liveness("AAAA")
    assert lv.passed and lv.probability == 98 and lv.face_detected and not lv.multiple_faces

    b = json.loads(seen[0].content)
    assert seen[0].url.path == "/api/v1/kyc/bvn/verify" and b == {"bvn": BVN, "selfie_image": "AAAA", "threshold": 90}
    assert json.loads(seen[1].content)["nin"] == "70123456789"
    assert seen[0].headers["authorization"] == "sk-raw" and seen[0].headers["appid"] == "app-1"  # no Bearer


def test_dojah_error_mapping():
    def handler(req):
        return httpx.Response(402, json={"message": f"bvn {BVN} insufficient"})

    c = DojahClient(httpx.Client(base_url="https://x", transport=httpx.MockTransport(handler)))
    with pytest.raises(DojahError) as e:
        c.liveness("AAAA")
    assert e.value.status == 402 and BVN not in str(e.value)  # provider text (may echo the BVN) is never propagated

    def weird(req):
        return httpx.Response(200, json={"entity": {}})

    c = DojahClient(httpx.Client(base_url="https://x", transport=httpx.MockTransport(weird)))
    with pytest.raises(DojahError):
        c.verify_selfie("BVN", BVN, "AAAA", 90)  # missing selfie_verification is an error, not a silent reject
