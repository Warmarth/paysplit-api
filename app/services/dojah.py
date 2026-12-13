"""Dojah client (sandbox: https://sandbox.dojah.io). Auth = raw secret key + AppId, no 'Bearer'."""
from dataclasses import dataclass

import httpx

from ..config import settings


class DojahError(Exception):
    """status is the HTTP status (None = network). Messages never include provider text,
    which can echo the BVN/NIN."""

    def __init__(self, status: int | None, message: str):
        super().__init__(message)
        self.status = status


@dataclass(frozen=True)
class IdentityCheck:
    first_name: str
    middle_name: str
    last_name: str
    match: bool
    confidence: float


@dataclass(frozen=True)
class LivenessCheck:
    passed: bool
    probability: float
    face_detected: bool
    multiple_faces: bool


class DojahClient:
    def __init__(self, http: httpx.Client | None = None):
        self._http = http or httpx.Client(base_url=settings.dojah_base_url, timeout=30)

    def _post(self, path: str, body: dict) -> dict:
        try:
            response = self._http.post(path, json=body,
                                headers={"Authorization": settings.dojah_secret_key, "AppId": settings.dojah_app_id})
        except httpx.HTTPError:
            raise DojahError(None, "network error")
        if response.status_code != 200:
            raise DojahError(response.status_code, f"HTTP {response.status_code}")
        try:
            return response.json().get("entity") or {}
        except (ValueError, AttributeError):
            raise DojahError(200, "invalid response")

    def verify_selfie(self, id_type: str, id_number: str, selfie_b64: str, threshold: int) -> IdentityCheck:
        key = "bvn" if id_type == "BVN" else "nin"
        e = self._post(f"/api/v1/kyc/{key}/verify", {key: id_number, "selfie_image": selfie_b64, "threshold": threshold})
        sv = e.get("selfie_verification")
        if not isinstance(sv, dict):
            raise DojahError(200, "unexpected response")
        return IdentityCheck(
            first_name=e.get("first_name") or e.get("firstname") or "",   # BVN and NIN records differ
            middle_name=e.get("middle_name") or e.get("middlename") or "",
            last_name=e.get("last_name") or e.get("surname") or "",
            match=sv.get("match") is True,
            confidence=float(sv.get("confidence_value") or 0),
        )

    def liveness(self, selfie_b64: str) -> LivenessCheck:
        e = self._post("/api/v1/ml/liveness", {"image": selfie_b64})
        lv, face = e.get("liveness"), e.get("face") or {}
        if not isinstance(lv, dict):
            raise DojahError(200, "unexpected response")
        return LivenessCheck(
            passed=lv.get("liveness_check") is True,
            probability=float(lv.get("liveness_probability") or 0),
            face_detected=face.get("face_detected", True) is True,
            multiple_faces=face.get("multiface_detected", False) is True,
        )
