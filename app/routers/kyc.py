import base64
import binascii
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from ..clients import get_dojah, get_payments
from ..db import get_conn
from ..deps import require_kyc_approved, verified_user
from ..limits import limiter
from ..services import kyc as kyc_service
from ..services.audit import audit
from ..services.kyc_flow import ProviderUnavailable, run_verification
from ..services.provisioning import provision_salary_account
from ..providers import PaymentError

router = APIRouter(prefix="/kyc", tags=["kyc"])
MAX_IMAGE_BYTES = 4 * 1024 * 1024


class VerifyIn(BaseModel):
    id_type: Literal["BVN", "NIN"]
    id_number: str = Field(pattern=r"^\d{11}$")
    selfie_image: str = Field(min_length=8, max_length=6_000_000)


def clean_image(data: str) -> str:
    """Strips a data-URL prefix and checks it is really a JPEG/PNG of sane size."""
    if data.startswith("data:"):
        data = data.partition(",")[2]
    try:
        raw = base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "Selfie must be a base64-encoded image")
    if len(raw) > MAX_IMAGE_BYTES:
        raise HTTPException(422, "Selfie is too large (max 4 MB)")
    if not (raw.startswith(b"\xff\xd8\xff") or raw.startswith(b"\x89PNG")):
        raise HTTPException(422, "Selfie must be a JPEG or PNG image")
    return data


@router.get("")
def kyc_status(user: dict = Depends(verified_user), conn=Depends(get_conn)):
    kyc = kyc_service.get_status(conn, user["id"])
    req = kyc_service.REQUIREMENTS.get(user["country"] or "", kyc_service.REQUIREMENTS["DEFAULT"])
    return {"status": kyc["overall_status"], "identity": kyc["identity_status"], "liveness": kyc["liveness_status"],
            "requirements": req, "can_disburse": kyc["overall_status"] == "APPROVED"}


@router.post("/verify")
@limiter.limit("5/hour")
def verify(request: Request, body: VerifyIn, user: dict = Depends(verified_user), conn=Depends(get_conn),
           dojah=Depends(get_dojah), payments=Depends(get_payments)):
    if not user["country"]:
        raise HTTPException(422, "Set your country first")
    if user["country"] != "NG":
        raise HTTPException(422, "Identity verification isn't available for your country yet")
    selfie = clean_image(body.selfie_image)
    try:
        out = run_verification(conn, dojah, payments, user, body.id_type, body.id_number, selfie)
    except ProviderUnavailable:
        raise HTTPException(503, {"code": "KYC_PROVIDER_UNAVAILABLE",
                                  "message": "Verification is temporarily unavailable. Please try again."})
    except PaymentError:
        raise HTTPException(502, {"code": "ACCOUNT_SETUP_FAILED",
                                  "message": "We couldn't set up your salary account. Please try again."})
    audit("kyc_submitted", request, actor_id=user["id"], conn=conn, status=out.status)
    return {"status": out.status, "identity": out.identity, "liveness": out.liveness,
            "reasons": out.reasons, "salary_account": out.salary_account}


@router.post("/salary-account")
@limiter.limit("5/minute")
def retry_salary_account(request: Request, user: dict = Depends(require_kyc_approved), conn=Depends(get_conn),
                         payments=Depends(get_payments)):
    """Creates the salary account for an approved user whose provisioning failed earlier (idempotent)."""
    try:
        acct = provision_salary_account(conn, payments, user_id=user["id"], name=f"{user['first_name']} {user['last_name']}",
                                        email=user["email"], first_name=user["first_name"], last_name=user["last_name"],
                                        phone=user["phone"])
    except PaymentError:
        raise HTTPException(502, {"code": "ACCOUNT_SETUP_FAILED",
                                  "message": "We couldn't set up your salary account yet. Please try again shortly."})
    audit("salary_account_provisioned", request, actor_id=user["id"], conn=conn)
    return acct
