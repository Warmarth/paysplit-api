"""Orchestrates identity + liveness verification, then provisions the salary account.

Nothing here stores the BVN/NIN or the selfie: they live in memory for one request.
Provider outages raise ProviderUnavailable and the surrounding DB transaction rolls back,
so a user is never left half-verified.
"""
from concurrent.futures import ThreadPoolExecutor
import re
from dataclasses import dataclass, field

from ..config import settings
from .dojah import DojahError, IdentityCheck
from .kyc import apply_result, get_status, mask_id
from ..providers import PaymentError
from .provisioning import provision_salary_account


class ProviderUnavailable(Exception):
    pass


@dataclass
class KycOutcome:
    status: str
    identity: str
    liveness: str
    reasons: list[str] = field(default_factory=list)
    salary_account: dict | None = None


def names_match(first: str, last: str, record: IdentityCheck) -> bool:
    """Both registered names must appear on the ID record (order and middle names ignored)."""
    def tokens(s: str) -> set[str]:
        return set(re.findall(r"\w+", s.casefold()))
    on_record = tokens(f"{record.first_name} {record.middle_name} {record.last_name}")
    return bool(tokens(first)) and bool(tokens(last)) and tokens(first) <= on_record and tokens(last) <= on_record


def _existing_salary_account(conn, user_id) -> dict | None:
    return conn.execute(
        "SELECT bank_name, account_number, account_name FROM salary_accounts WHERE user_id = %s", (user_id,)
    ).fetchone()


def run_verification(conn, dojah, monnify, user: dict, id_type: str, id_number: str, selfie_b64: str) -> KycOutcome:
    current = get_status(conn, user["id"])
    if current["overall_status"] == "APPROVED":  # never re-bill the provider for an approved user
        return KycOutcome("APPROVED", current["identity_status"], current["liveness_status"],
                          salary_account=_existing_salary_account(conn, user["id"]))

    reasons: list[str] = []
    # The two Dojah checks are independent, so run them at the same time: the user waits for
    # the slower one instead of both back to back.
    with ThreadPoolExecutor(max_workers=2) as pool:
        identity_f = pool.submit(dojah.verify_selfie, id_type, id_number, selfie_b64, settings.kyc_selfie_threshold)
        liveness_f = pool.submit(dojah.liveness, selfie_b64)
    try:
        identity = identity_f.result()
    except DojahError as e:
        if e.status not in (400, 404):  # 401/402/424/429/5xx/network = our or their outage, not the user's fault
            raise ProviderUnavailable() from e
        identity = None
        reasons.append("ID_OR_PHOTO_REJECTED")
    try:
        liveness = liveness_f.result()
    except DojahError as e:
        if e.status != 400:
            raise ProviderUnavailable() from e
        liveness = None
        reasons.append("LIVENESS_FAILED")

    identity_ok = False
    if identity:
        if not identity.match:
            reasons.append("SELFIE_MISMATCH")
        elif settings.kyc_name_match and not names_match(user["first_name"], user["last_name"], identity):
            reasons.append("NAME_MISMATCH")
        else:
            identity_ok = True

    liveness_ok = False
    if liveness:
        if liveness.multiple_faces or not liveness.face_detected:
            reasons.append("FACE_NOT_CLEAR")
        elif not (liveness.passed and liveness.probability >= settings.kyc_min_liveness):
            reasons.append("LIVENESS_FAILED")
        else:
            liveness_ok = True

    overall = apply_result(
        conn, user["id"],
        identity="APPROVED" if identity_ok else "ACTION_REQUIRED",
        liveness="APPROVED" if liveness_ok else "ACTION_REQUIRED",
        provider="dojah", id_type=id_type, id_masked=mask_id(id_number),
    )
    salary = None
    if overall == "APPROVED":
        # Identity is proven either way: keep the approval even if the payment provider is down.
        # The salary account is retried later (POST /kyc/salary-account, offered in onboarding);
        # a savepoint keeps a half-done provisioning from leaking into the approval.
        try:
            with conn.transaction():
                salary = provision_salary_account(
                    conn, monnify, user_id=user["id"], name=f"{user['first_name']} {user['last_name']}", email=user["email"],
                    first_name=user["first_name"], last_name=user["last_name"], phone=user.get("phone"),
                    bvn=id_number if id_type == "BVN" else None, nin=id_number if id_type == "NIN" else None)
        except PaymentError:
            reasons.append("SALARY_ACCOUNT_PENDING")
    return KycOutcome(overall, "APPROVED" if identity_ok else "ACTION_REQUIRED",
                      "APPROVED" if liveness_ok else "ACTION_REQUIRED", reasons, salary)
