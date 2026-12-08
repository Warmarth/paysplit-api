import logging

import httpx

from ..config import settings

log = logging.getLogger("email")
OUTBOX: list[dict] = []  # populated only when APP_ENV=test


def send_email(to: str, subject: str, html: str) -> None:
    if settings.app_env == "test":
        OUTBOX.append({"to": to, "subject": subject, "html": html})
        return
    if not settings.resend_api_key:
        if settings.app_env == "dev":  # dev convenience only; never log message bodies elsewhere
            log.warning("EMAIL (dev, not sent) to=%s subject=%s body=%s", to, subject, html)
        return
    try:
        r = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {settings.resend_api_key}"},
            json={"from": settings.email_from, "to": [to], "subject": subject, "html": html},
            timeout=10,
        )
        r.raise_for_status()
    except httpx.HTTPError:
        log.exception("email delivery failed")  # no body/recipient in logs
