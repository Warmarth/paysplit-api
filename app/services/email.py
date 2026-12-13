import base64
import binascii
import json
import logging
from email.utils import parseaddr

import httpx

from ..config import settings

log = logging.getLogger("email")
OUTBOX: list[dict] = []  # populated only when APP_ENV=test


def brevo_key(raw: str) -> str:
    """Brevo's newer "MCP" keys are base64 JSON wrapping the real xkeysib- key; accept either form."""
    raw = raw.strip()
    if raw.startswith("xkeysib-"):
        return raw
    try:
        inner = json.loads(base64.b64decode(raw + "=" * (-len(raw) % 4)))
        return str(inner.get("api_key") or raw)
    except (ValueError, binascii.Error, AttributeError):
        return raw


def _brevo(to: str, subject: str, html: str) -> httpx.Response:
    name, addr = parseaddr(settings.email_from)
    return httpx.post(
        "https://api.brevo.com/v3/smtp/email",
        headers={"api-key": brevo_key(settings.brevo_api_key), "accept": "application/json"},
        json={"sender": {"name": name or "PaySplit", "email": addr}, "to": [{"email": to}],
              "subject": subject, "htmlContent": html},
        timeout=10,
    )


def _resend(to: str, subject: str, html: str) -> httpx.Response:
    return httpx.post(
        "https://api.resend.com/emails",
        headers={"Authorization": f"Bearer {settings.resend_api_key}"},
        json={"from": settings.email_from, "to": [to], "subject": subject, "html": html},
        timeout=10,
    )


def send_email(to: str, subject: str, html: str) -> None:
    """Provider is chosen by whichever key is set: Brevo, then Resend, else dev console."""
    if settings.app_env == "test":
        OUTBOX.append({"to": to, "subject": subject, "html": html})
        return
    if settings.brevo_api_key:
        provider, send = "brevo", _brevo
    elif settings.resend_api_key:
        provider, send = "resend", _resend
    else:
        if settings.app_env == "dev":  # dev convenience only; never log message bodies elsewhere
            log.warning("EMAIL (dev, not sent) to=%s subject=%s body=%s", to, subject, html)
        else:
            log.error("email NOT sent: no BREVO_API_KEY or RESEND_API_KEY configured")
        return
    try:
        response = send(to, subject, html)
        response.raise_for_status()
    except httpx.HTTPStatusError as e:
        hint = {401: "invalid API key", 403: "sender not allowed (Resend test sender only mails the account owner; verify a domain or use Brevo)",
                422: "invalid sender/recipient (check EMAIL_FROM)", 400: "rejected request (check EMAIL_FROM is a verified sender)"}
        log.error("email delivery failed via %s: HTTP %s %s", provider, e.response.status_code,
                  hint.get(e.response.status_code, ""))  # no body/recipient
    except httpx.HTTPError:
        log.error("email delivery failed via %s: network error", provider)
