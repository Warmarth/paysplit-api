import base64
import time

import httpx

from ..config import settings


from ..providers import PaymentError


class MonnifyError(PaymentError):
    def __init__(self, message: str, status: int | None = 502):
        super().__init__(status, message)


class MonnifyClient:
    """Minimal Monnify client: token caching + reserved accounts."""

    def __init__(self, http: httpx.Client | None = None):
        self._http = http or httpx.Client(base_url=settings.monnify_base_url, timeout=15)
        self._token: str | None = None
        self._expires = 0.0

    @staticmethod
    def _unwrap(r: httpx.Response) -> dict:
        try:
            data = r.json()
        except ValueError:
            raise MonnifyError(f"unexpected response (HTTP {r.status_code})")
        if r.status_code >= 400 or not data.get("requestSuccessful"):
            raise MonnifyError(data.get("responseMessage") or f"HTTP {r.status_code}")
        return data["responseBody"]

    def _auth(self) -> dict:
        if not (self._token and time.time() < self._expires - 60):
            cred = base64.b64encode(f"{settings.monnify_api_key}:{settings.monnify_secret_key}".encode()).decode()
            body = self._unwrap(self._http.post("/api/v1/auth/login", headers={"Authorization": f"Basic {cred}"}))
            self._token = body["accessToken"]
            self._expires = time.time() + int(body.get("expiresIn", 3000))
        return {"Authorization": f"Bearer {self._token}"}

    def reserve_account(self, *, reference: str, name: str, email: str,
                        bvn: str | None = None, nin: str | None = None, preferred_bank: str = "035") -> dict:
        body = {
            "accountReference": reference, "accountName": name, "currencyCode": "NGN",
            "contractCode": settings.monnify_contract_code, "customerEmail": email, "customerName": name,
            "getAllAvailableBanks": False, "preferredBanks": [preferred_bank],
        }
        if bvn:
            body["bvn"] = bvn
        if nin:
            body["nin"] = nin
        return self._unwrap(self._http.post("/api/v2/bank-transfer/reserved-accounts", json=body, headers=self._auth()))

    def get_reserved_account(self, reference: str) -> dict:
        return self._unwrap(self._http.get(f"/api/v2/bank-transfer/reserved-accounts/{reference}", headers=self._auth()))
