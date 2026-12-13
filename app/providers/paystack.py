"""Paystack adapter (test mode). Docs: https://paystack.com/docs/api/"""
import json
import time

import httpx

from ..config import settings
from . import PaymentError, TransferResult, VirtualAccount

_STATUS = {"success": "SUCCESS", "failed": "FAILED", "reversed": "FAILED", "abandoned": "FAILED",
           "rejected": "FAILED", "blocked": "FAILED"}  # anything else (pending, otp, received, queued) = PENDING


def normalize_transfer_status(s: str | None) -> str:
    return _STATUS.get((s or "").lower(), "PENDING")


class PaystackClient:
    name = "paystack"

    def __init__(self, http: httpx.Client | None = None):
        self._http = http or httpx.Client(base_url="https://api.paystack.co", timeout=20)
        self._banks: tuple[float, list[dict]] | None = None
        self._resolved: dict[tuple[str, str], tuple[float, str]] = {}

    def _req(self, method: str, path: str, **kw) -> dict:
        if not settings.paystack_secret_key:
            raise PaymentError(503, "Payments are not configured")
        try:
            r = self._http.request(method, path, headers={"Authorization": f"Bearer {settings.paystack_secret_key}"}, **kw)
        except httpx.HTTPError:
            raise PaymentError(None, "Payment provider unreachable")
        try:
            body = r.json()
        except (ValueError, json.JSONDecodeError):
            raise PaymentError(r.status_code if r.status_code >= 400 else 502, "Unexpected provider response")
        if r.status_code >= 400 or body.get("status") is False:
            raise PaymentError(r.status_code if r.status_code >= 400 else 400, str(body.get("message") or "Request failed")[:200])
        return body.get("data") or {}

    # ---- banks ----
    def list_banks(self) -> list[dict]:
        if self._banks and time.time() - self._banks[0] < 3600:
            return self._banks[1]
        data = self._req("GET", "/bank", params={"country": "nigeria", "currency": "NGN", "perPage": 200})
        banks = sorted(({"code": b["code"], "name": b["name"]} for b in data if b.get("active", True)),
                       key=lambda b: b["name"])
        self._banks = (time.time(), banks)
        return banks

    def resolve_account(self, account_number: str, bank_code: str) -> str:
        # The form looks the name up as you type, then saving checks it again. Paystack test mode rate-limits
        # lookups, so reuse a recent successful answer instead of spending a second call on it.
        key = (bank_code, account_number)
        hit = self._resolved.get(key)
        if hit and time.time() - hit[0] < 900:
            return hit[1]
        data = self._req("GET", "/bank/resolve", params={"account_number": account_number, "bank_code": bank_code})
        name = data.get("account_name")
        if not name:
            raise PaymentError(422, "Could not resolve account name")
        if len(self._resolved) > 5000:
            self._resolved.clear()
        self._resolved[key] = (time.time(), name)
        return name

    # ---- dedicated virtual (salary) account ----
    def create_virtual_account(self, *, reference, first_name, last_name, email, phone=None, bvn=None) -> VirtualAccount:
        cust = self._req("POST", "/customer", json={"email": email, "first_name": first_name, "last_name": last_name,
                                                   "phone": phone, "metadata": {"paysplit_ref": reference}})
        try:
            acct = self._req("POST", "/dedicated_account",
                             json={"customer": cust["customer_code"], "preferred_bank": settings.paystack_dva_bank})
        except PaymentError as e:
            if not e.definitive:
                raise
            # created on an earlier attempt that we never saved: fetch it instead of failing
            found = self._req("GET", "/dedicated_account", params={"customer": cust["id"], "active": "true"})
            if not found:
                raise
            acct = found[0]
        return VirtualAccount(account_number=acct["account_number"], bank_name=(acct.get("bank") or {}).get("name", ""),
                              account_name=acct.get("account_name"), provider_ref=cust["customer_code"])

    # ---- payouts ----
    def create_recipient(self, *, name, account_number, bank_code) -> str:
        data = self._req("POST", "/transferrecipient", json={"type": "nuban", "name": name, "account_number": account_number,
                                                            "bank_code": bank_code, "currency": "NGN"})
        return data["recipient_code"]

    def transfer(self, *, reference, amount_minor, recipient, reason) -> TransferResult:
        # Paystack rejects a second transfer with the same reference: the reference IS the idempotency key.
        data = self._req("POST", "/transfer", json={"source": "balance", "amount": amount_minor, "recipient": recipient,
                                                    "reference": reference, "reason": reason[:100], "currency": "NGN"})
        return TransferResult(normalize_transfer_status(data.get("status")), data.get("transfer_code"))

    def get_transfer(self, reference) -> TransferResult | None:
        try:
            data = self._req("GET", f"/transfer/verify/{reference}")
        except PaymentError as e:
            if e.status in (400, 404):
                return None  # provider has no such transfer: it was never created
            raise
        return TransferResult(normalize_transfer_status(data.get("status")), data.get("transfer_code"),
                              data.get("reason") if normalize_transfer_status(data.get("status")) == "FAILED" else None)

    def verify_charge(self, reference) -> dict | None:
        """Paystack's own record of a checkout payment (same shape as the charge.success webhook data)."""
        try:
            return self._req("GET", f"/transaction/verify/{reference}")
        except PaymentError as e:
            if e.status in (400, 404):
                return None
            raise

    # ---- admin test pay-in (hosted checkout, paid with a Paystack test card) ----
    def start_test_payin(self, *, reference, email, amount_minor, metadata, callback_url) -> str:
        body = {"email": email, "amount": amount_minor, "reference": reference, "currency": "NGN", "metadata": metadata}
        if callback_url:
            body["callback_url"] = callback_url
        return self._req("POST", "/transaction/initialize", json=body)["authorization_url"]
