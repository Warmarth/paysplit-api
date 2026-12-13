"""Provider-independent KYC state machine and the money-movement guard."""
import uuid

from .audit import audit

STATUSES = ["NOT_STARTED", "IN_PROGRESS", "PENDING_REVIEW", "ACTION_REQUIRED", "APPROVED", "REJECTED", "REVERIFY_REQUIRED"]

REQUIREMENTS = {  # configurable per country; providers plug in behind this
    "NG": {"identity": ["BVN or NIN"], "liveness": True},
    "DEFAULT": {"identity": ["Government-issued ID"], "liveness": True},
}


class KycRequired(Exception):
    def __init__(self, status: str):
        super().__init__(status)
        self.status = status


def compute_overall(identity: str, liveness: str) -> str:
    statuses = {identity, liveness}
    if "REVERIFY_REQUIRED" in statuses:
        return "REVERIFY_REQUIRED"
    if "REJECTED" in statuses:
        return "REJECTED"
    if "ACTION_REQUIRED" in statuses:
        return "ACTION_REQUIRED"
    if "PENDING_REVIEW" in statuses:
        return "PENDING_REVIEW"
    if statuses == {"APPROVED"}:
        return "APPROVED"
    if statuses == {"NOT_STARTED"}:
        return "NOT_STARTED"
    return "IN_PROGRESS"


def mask_id(number: str) -> str:
    return "*" * max(len(number) - 4, 0) + number[-4:]  # never store the full BVN/NIN


def get_status(conn, user_id) -> dict:
    row = conn.execute(
        "SELECT overall_status, identity_status, liveness_status FROM kyc WHERE user_id = %s", (user_id,)
    ).fetchone()
    return row or {"overall_status": "NOT_STARTED", "identity_status": "NOT_STARTED", "liveness_status": "NOT_STARTED"}


def apply_result(conn, user_id, *, identity: str | None = None, liveness: str | None = None,
                 provider: str | None = None, provider_ref: str | None = None,
                 id_type: str | None = None, id_masked: str | None = None, reverify: bool = False) -> str:
    """Records a provider result and recomputes the overall status. Returns the overall status."""
    conn.execute(
        "INSERT INTO kyc (user_id, provider) VALUES (%s, %s) ON CONFLICT (user_id) DO NOTHING",
        (user_id, provider or "unassigned"),
    )
    row = conn.execute("SELECT * FROM kyc WHERE user_id = %s FOR UPDATE", (user_id,)).fetchone()
    new_identity = identity or row["identity_status"]
    new_liveness = liveness or row["liveness_status"]
    overall = compute_overall(new_identity, new_liveness)
    if row["overall_status"] == "APPROVED" and overall != "APPROVED" and not reverify:
        return "APPROVED"  # a late or duplicate provider callback must not un-approve a user
    conn.execute(
        "UPDATE kyc SET identity_status=%s, liveness_status=%s, overall_status=%s, "
        "provider=COALESCE(%s, provider), provider_ref=COALESCE(%s, provider_ref), "
        "id_type=COALESCE(%s, id_type), id_masked=COALESCE(%s, id_masked), updated_at=now() WHERE user_id=%s",
        (new_identity, new_liveness, overall, provider, provider_ref, id_type, id_masked, user_id),
    )
    if overall != row["overall_status"]:
        audit("kyc_status_changed", actor_id=user_id, entity_type="kyc", entity_id=user_id, conn=conn,
              status=overall)
        if overall in ("APPROVED", "REJECTED", "ACTION_REQUIRED"):
            from .notify import notify
            notify(conn, user_id, "KYC_RESULT", "Verification update",
                   {"APPROVED": "Your identity is verified. Your salary account is ready and you can now send money.",
                    "REJECTED": "We couldn't verify your identity.",
                    "ACTION_REQUIRED": "More information is needed to verify your identity. "
                                       "Open PaySplit to see what to fix and try again."}[overall],
                   f"kyc:{user_id}:{overall}:{uuid.uuid4().hex[:8]}")
    return overall


def assert_can_disburse(conn, user_id) -> None:
    """Call this before ANY money leaves the user's accounts, from requests and background jobs alike."""
    status = get_status(conn, user_id)["overall_status"]
    if status != "APPROVED":
        raise KycRequired(status)
