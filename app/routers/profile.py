from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..db import get_conn
from ..deps import verified_user
from ..services import kyc as kyc_service
from ..services.profile import SUPPORTED_COUNTRIES, next_expected_salary_date, normalize_phone

router = APIRouter(tags=["profile"])


class ProfileIn(BaseModel):
    country: Annotated[str, Field(min_length=2, max_length=2)] | None = None
    phone: Annotated[str, Field(min_length=5, max_length=30)] | None = None
    expected_salary_day: Annotated[int, Field(ge=1, le=31)] | None = None


def view(conn, user: dict) -> dict:
    kyc = kyc_service.get_status(conn, user["id"])
    return {
        "id": user["id"], "email": user["email"], "first_name": user["first_name"], "last_name": user["last_name"],
        "country": user["country"], "phone": user["phone"],
        "expected_salary_day": user["expected_salary_day"],
        "next_expected_salary_date": next_expected_salary_date(user["expected_salary_day"]),
        "expected_salary_note": "Expected date only. A split runs when your salary is actually received.",
        "kyc": {"status": kyc["overall_status"], "identity": kyc["identity_status"], "liveness": kyc["liveness_status"]},
        "can_disburse": kyc["overall_status"] == "APPROVED",
    }


@router.get("/profile")
def get_profile(user: dict = Depends(verified_user), conn=Depends(get_conn)):
    return view(conn, user)


@router.patch("/profile")
def update_profile(body: ProfileIn, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    fields = body.model_fields_set
    country = (body.country.upper() if body.country else None) if "country" in fields else user["country"]
    phone = body.phone if "phone" in fields else user["phone"]
    day = body.expected_salary_day if "expected_salary_day" in fields else user["expected_salary_day"]

    if country is not None and country not in SUPPORTED_COUNTRIES:
        raise HTTPException(422, "Country not supported")
    if "country" in fields and country != user["country"]:
        if kyc_service.get_status(conn, user["id"])["overall_status"] != "NOT_STARTED":
            raise HTTPException(409, "Country can't be changed after identity verification has started")
    if phone and not country:
        raise HTTPException(422, "Select your country first")
    if phone:
        try:
            phone = normalize_phone(country, phone)
        except ValueError as e:
            raise HTTPException(422, str(e))

    row = conn.execute(
        "UPDATE users SET country=%s, phone=%s, expected_salary_day=%s WHERE id=%s "
        "RETURNING id, email, first_name, last_name, country, phone, expected_salary_day",
        (country, phone, day, user["id"]),
    ).fetchone()
    return view(conn, row)
