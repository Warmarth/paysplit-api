import uuid

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.email import OUTBOX

PW = "Str0ngPassw0rd"


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def signup(client, email=None, password=PW, confirm=None):
    email = email or f"{uuid.uuid4().hex[:10]}@t.dev"
    r = client.post("/auth/register", json={
        "first_name": "Ada", "last_name": "Obi", "email": email,
        "password": password, "confirm_password": confirm or password})
    return email, r


def last_code(email):
    import re
    msgs = [m for m in OUTBOX if m["to"] == email]
    return re.search(r"<b>(\d{6})</b>", msgs[-1]["html"]).group(1)


def test_full_signup_flow(client):
    email, r = signup(client)
    assert r.status_code == 202
    assert client.post("/auth/login", json={"email": email, "password": PW}).status_code == 403  # unverified
    assert client.post("/auth/verify-email", json={"email": email, "code": "000000"}).status_code == 400
    assert client.post("/auth/verify-email", json={"email": email, "code": last_code(email)}).status_code == 200
    r = client.post("/auth/login", json={"email": email, "password": PW})
    assert r.status_code == 200 and "access_token" in r.cookies
    assert client.get("/auth/me").json()["email"] == email


def test_code_is_single_use(client):
    email, _ = signup(client)
    code = last_code(email)
    assert client.post("/auth/verify-email", json={"email": email, "code": code}).status_code == 200
    assert client.post("/auth/verify-email", json={"email": email, "code": code}).status_code == 400


def test_validation_and_no_password_echo(client):
    _, r = signup(client, password="weak", confirm="weak")
    assert r.status_code == 422 and "weak" not in r.text
    _, r = signup(client, confirm="Different1234")
    assert r.status_code == 422


def test_duplicate_registration_is_not_revealing(client):
    email, r1 = signup(client)
    _, r2 = signup(client, email=email)
    assert r1.status_code == r2.status_code == 202 and r1.json() == r2.json()


def test_wrong_password_and_unknown_user_look_identical(client):
    email, _ = signup(client)
    a = client.post("/auth/login", json={"email": email, "password": "Nope12345678"})
    b = client.post("/auth/login", json={"email": "ghost@t.dev", "password": "Nope12345678"})
    assert a.status_code == b.status_code == 401 and a.json() == b.json()


def test_user_cannot_use_admin_login(client):
    email, _ = signup(client)
    client.post("/auth/verify-email", json={"email": email, "code": last_code(email)})
    assert client.post("/auth/admin/login", json={"email": email, "password": PW}).status_code == 401


def test_password_reset(client):
    email, _ = signup(client)
    client.post("/auth/verify-email", json={"email": email, "code": last_code(email)})
    client.post("/auth/forgot-password", json={"email": email})
    new = "BrandNew12345"
    r = client.post("/auth/reset-password", json={"email": email, "code": last_code(email),
                                                   "new_password": new, "confirm_password": new})
    assert r.status_code == 200
    assert client.post("/auth/login", json={"email": email, "password": PW}).status_code == 401
    assert client.post("/auth/login", json={"email": email, "password": new}).status_code == 200


def test_me_requires_auth(client):
    client.cookies.clear()  # module-scoped client keeps cookies from earlier logins
    assert client.get("/auth/me").status_code == 401
