import httpx

from app.config import settings
from app.services import email as email_service


def test_brevo_request_shape(monkeypatch):
    seen = {}

    def fake_post(url, headers=None, json=None, timeout=None):
        seen.update(url=url, headers=headers, json=json)
        return httpx.Response(201, request=httpx.Request("POST", url))

    monkeypatch.setattr(settings, "app_env", "dev")
    monkeypatch.setattr(settings, "brevo_api_key", "k-123")
    monkeypatch.setattr(settings, "email_from", "PaySplit <me@gmail.com>")
    monkeypatch.setattr(email_service.httpx, "post", fake_post)
    email_service.send_email("user@example.com", "Hi", "<p>x</p>")
    assert seen["url"].endswith("/v3/smtp/email") and seen["headers"]["api-key"] == "k-123"
    assert seen["json"]["sender"] == {"name": "PaySplit", "email": "me@gmail.com"}
    assert seen["json"]["to"] == [{"email": "user@example.com"}]


def test_delivery_failure_does_not_raise(monkeypatch):
    def boom(url, **kw):
        return httpx.Response(403, request=httpx.Request("POST", url))

    monkeypatch.setattr(settings, "app_env", "dev")
    monkeypatch.setattr(settings, "brevo_api_key", "k")
    monkeypatch.setattr(email_service.httpx, "post", boom)
    email_service.send_email("u@example.com", "Hi", "<p>x</p>")  # must swallow and log, never break signup
