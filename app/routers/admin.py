"""Admin console API. Every route requires role=ADMIN (customers get 403); every action is audited."""
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, StringConstraints

from ..clients import get_payments
from ..config import settings
from ..db import get_conn
from ..deps import require_role
from ..limits import limiter
from ..providers import PaymentError
from ..services.audit import audit
from ..services.ledger import get_balance
from ..services.profile import normalize_phone
from .rules import execution_view

router = APIRouter(prefix="/admin", tags=["admin"])
admin_only = require_role("ADMIN")


def mask(n: str | None) -> str | None:
    return ("******" + n[-4:]) if n else None


@router.get("/overview")
def overview(admin: dict = Depends(admin_only), conn=Depends(get_conn)):
    row = conn.execute(
        """SELECT count(*) FILTER (WHERE u.role='USER') AS total_users,
                  count(*) FILTER (WHERE u.role='USER' AND k.overall_status='APPROVED') AS verified_users,
                  (SELECT COALESCE(SUM(amount_minor),0)::bigint FROM transactions WHERE type='SALARY_IN' AND status='SUCCESS') AS total_salary_minor,
                  (SELECT COALESCE(SUM(amount_minor),0)::bigint FROM transactions WHERE type='SALARY_IN' AND status='SUCCESS' AND is_test) AS test_salary_minor,
                  (SELECT count(*) FROM split_executions) AS executions,
                  (SELECT count(*) FROM transactions WHERE status='PENDING') AS pending_transactions
           FROM users u LEFT JOIN kyc k ON k.user_id = u.id""").fetchone()
    row["unverified_users"] = row["total_users"] - row["verified_users"]
    return row


@router.get("/users")
def users(q: str | None = Query(None, max_length=80), page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
          admin: dict = Depends(admin_only), conn=Depends(get_conn)):
    sql = """SELECT u.id, u.email, u.first_name, u.last_name, u.country, u.created_at, u.email_verified_at,
                    COALESCE(k.overall_status::text, 'NOT_STARTED') AS kyc_status, s.account_number IS NOT NULL AS has_salary_account
             FROM users u LEFT JOIN kyc k ON k.user_id = u.id LEFT JOIN salary_accounts s ON s.user_id = u.id
             WHERE u.role = 'USER'"""
    args: list = []
    if q:
        sql += " AND (u.email ILIKE %s OR u.first_name ILIKE %s OR u.last_name ILIKE %s)"
        args += [f"%{q}%"] * 3
    total = conn.execute(f"SELECT count(*) AS n FROM ({sql}) x", args).fetchone()["n"]
    rows = conn.execute(sql + " ORDER BY u.created_at DESC LIMIT %s OFFSET %s", [*args, limit, (page - 1) * limit]).fetchall()
    for r in rows:
        r["payin_eligible"] = r["kyc_status"] == "APPROVED" and r["has_salary_account"]
        r["payin_ineligible_reason"] = None if r["payin_eligible"] else (
            "Identity not verified" if r["kyc_status"] != "APPROVED" else "No salary account yet")
    return {"items": rows, "total": total, "page": page, "limit": limit}


@router.get("/users/{user_id}")
def user_detail(user_id: UUID, request: Request, admin: dict = Depends(admin_only), conn=Depends(get_conn)):
    u = conn.execute("SELECT id, email, first_name, last_name, country, phone, expected_salary_day, created_at, email_verified_at "
                     "FROM users WHERE id=%s AND role='USER'", (user_id,)).fetchone()
    if not u:
        raise HTTPException(404, "User not found")
    audit("admin_viewed_user", request, actor_id=admin["id"], entity_type="user", entity_id=user_id, conn=conn)
    sa = conn.execute("SELECT account_id, bank_name, account_number, account_name FROM salary_accounts WHERE user_id=%s", (user_id,)).fetchone()
    wallets = conn.execute("SELECT id, name, category, target_minor, account_id, deleted_at FROM wallets WHERE user_id=%s ORDER BY created_at",
                           (user_id,)).fetchall()
    for w in wallets:
        w["balance_minor"] = get_balance(conn, w.pop("account_id"))
    return {
        "user": u,
        "kyc": conn.execute("SELECT overall_status, identity_status, liveness_status, id_type, id_masked, updated_at FROM kyc WHERE user_id=%s",
                            (user_id,)).fetchone(),
        "salary_account": None if not sa else {"bank_name": sa["bank_name"], "account_number": sa["account_number"],
                                               "account_name": sa["account_name"], "balance_minor": get_balance(conn, sa["account_id"])},
        "wallets": wallets,
        "beneficiaries": [{**b, "account_number": mask(b["account_number"])} for b in conn.execute(
            "SELECT id, name, category, bank_name, account_number, account_name, deleted_at FROM beneficiaries WHERE user_id=%s ORDER BY created_at",
            (user_id,)).fetchall()],
        "rules": conn.execute("""SELECT r.id, r.name, r.method, r.value, r.priority, r.status, r.deleted_at,
                                        COALESCE(w.name, b.name) AS destination_name, CASE WHEN r.wallet_id IS NULL THEN 'BENEFICIARY' ELSE 'WALLET' END AS destination_type
                                 FROM split_rules r LEFT JOIN wallets w ON w.id=r.wallet_id LEFT JOIN beneficiaries b ON b.id=r.beneficiary_id
                                 WHERE r.user_id=%s ORDER BY r.priority, r.created_at""", (user_id,)).fetchall(),
        "salary_transactions": conn.execute("SELECT id, reference, status, amount_minor, is_test, provider_ref, created_at FROM transactions "
                                            "WHERE user_id=%s AND type='SALARY_IN' ORDER BY created_at DESC LIMIT 50", (user_id,)).fetchall(),
        "executions": [execution_view(conn, e, with_items=True) for e in conn.execute(
            "SELECT * FROM split_executions WHERE user_id=%s ORDER BY created_at DESC LIMIT 20", (user_id,)).fetchall()],
    }


@router.get("/transactions")
def salary_transactions(q: str | None = Query(None, max_length=80), status: str | None = Query(None, pattern="^(PENDING|SUCCESS|FAILED|REVERSED)$"),
                        page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                        admin: dict = Depends(admin_only), conn=Depends(get_conn)):
    sql = """SELECT t.id, t.reference, t.status, t.amount_minor, t.is_test, t.provider_ref, t.created_at,
                    u.id AS user_id, u.email, u.first_name, u.last_name, e.id AS execution_id, e.status AS split_status
             FROM transactions t JOIN users u ON u.id = t.user_id LEFT JOIN split_executions e ON e.salary_txn_id = t.id
             WHERE t.type = 'SALARY_IN'"""
    args: list = []
    if status:
        sql += " AND t.status = %s"
        args.append(status)
    if q:
        sql += " AND (t.reference ILIKE %s OR u.email ILIKE %s)"
        args += [f"%{q}%", f"%{q}%"]
    total = conn.execute(f"SELECT count(*) AS n FROM ({sql}) x", args).fetchone()["n"]
    rows = conn.execute(sql + " ORDER BY t.created_at DESC LIMIT %s OFFSET %s", [*args, limit, (page - 1) * limit]).fetchall()
    return {"items": rows, "total": total, "page": page, "limit": limit}


class PayinIn(BaseModel):
    user_id: UUID
    amount_minor: int = Field(ge=100_00, le=100_000_000_00)  # ₦100 – ₦100m


@router.post("/payins", status_code=201)
@limiter.limit("10/minute")
def start_payin(request: Request, body: PayinIn, admin: dict = Depends(admin_only), conn=Depends(get_conn),
                payments=Depends(get_payments)):
    """Starts a REAL Paystack test-mode payment for the user's salary. Nothing is credited here: the
    salary is credited (and split) only when Paystack's signed charge.success webhook confirms it."""
    u = conn.execute("""SELECT u.id, u.email, k.overall_status, s.account_number FROM users u
                        LEFT JOIN kyc k ON k.user_id=u.id LEFT JOIN salary_accounts s ON s.user_id=u.id
                        WHERE u.id=%s AND u.role='USER'""", (body.user_id,)).fetchone()
    if not u:
        raise HTTPException(404, "User not found")
    if u["overall_status"] != "APPROVED" or not u["account_number"]:
        raise HTTPException(422, {"code": "NOT_ELIGIBLE", "message": "Only verified users with a salary account can receive a test pay-in."})
    pid, ref = uuid4(), f"psin_{uuid4().hex[:20]}"
    try:
        url = payments.start_test_payin(reference=ref, email=admin["email"], amount_minor=body.amount_minor,
                                        metadata={"paysplit_payin_id": str(pid), "purpose": "test_salary"},
                                        callback_url=f"{settings.frontend_origin}/admin/payins/{pid}")
    except PaymentError:
        raise HTTPException(503, {"code": "PROVIDER_UNAVAILABLE", "message": "Paystack is unavailable. Try again shortly."})
    conn.execute("INSERT INTO admin_payins (id, admin_id, user_id, amount_minor, provider_ref, reference, authorization_url) "
                 "VALUES (%s,%s,%s,%s,%s,%s,%s)", (pid, admin["id"], body.user_id, body.amount_minor, ref, ref, url))
    audit("admin_payin_started", request, actor_id=admin["id"], entity_type="admin_payin", entity_id=pid, conn=conn,
          user_id=str(body.user_id), amount_minor=body.amount_minor)
    return {"id": pid, "reference": ref, "authorization_url": url, "status": "SUBMITTED"}


def payin_view(conn, p: dict) -> dict:
    out = {k: p[k] for k in ("id", "user_id", "amount_minor", "reference", "status", "created_at", "authorization_url")}
    out["user"] = conn.execute("SELECT email, first_name, last_name FROM users WHERE id=%s", (p["user_id"],)).fetchone()
    out["admin"] = conn.execute("SELECT email FROM users WHERE id=%s", (p["admin_id"],)).fetchone()["email"]
    ex = conn.execute("SELECT * FROM split_executions WHERE salary_txn_id=%s", (p["transaction_id"],)).fetchone() if p["transaction_id"] else None
    out["execution"] = execution_view(conn, ex, with_items=True) if ex else None
    return out


@router.get("/payins")
def list_payins(admin: dict = Depends(admin_only), conn=Depends(get_conn)):
    return {"items": [payin_view(conn, p) for p in conn.execute("SELECT * FROM admin_payins ORDER BY created_at DESC LIMIT 50").fetchall()]}


@router.get("/payins/{pid}")
def get_payin(pid: UUID, admin: dict = Depends(admin_only), conn=Depends(get_conn)):
    p = conn.execute("SELECT * FROM admin_payins WHERE id=%s", (pid,)).fetchone()
    if not p:
        raise HTTPException(404, "Pay-in not found")
    out = payin_view(conn, p)
    out["active_rules"] = conn.execute(
        """SELECT r.name, r.method, r.value, r.priority, COALESCE(w.name, b.name) AS destination_name
           FROM split_rules r LEFT JOIN wallets w ON w.id=r.wallet_id LEFT JOIN beneficiaries b ON b.id=r.beneficiary_id
           WHERE r.user_id=%s AND r.status='ACTIVE' AND r.deleted_at IS NULL ORDER BY r.priority, r.created_at""", (p["user_id"],)).fetchall()
    return out


def reconcile_payin(conn, payments, p: dict) -> str:
    """Asks Paystack directly whether a checkout was paid, so a missed webhook can't strand a pay-in.
    Uses the same handler as the webhook, so crediting stays idempotent either way."""
    from ..services.payins import handle_charge_success
    data = payments.verify_charge(p["reference"])
    if not data:
        return "not_found"
    if data.get("status") != "success":
        return str(data.get("status") or "pending")
    meta = data.get("metadata") if isinstance(data.get("metadata"), dict) else {}
    data = {**data, "metadata": {**meta, "paysplit_payin_id": str(p["id"])}}
    return handle_charge_success(conn, data)


@router.post("/payins/{pid}/check")
@limiter.limit("20/minute")
def check_payin(request: Request, pid: UUID, admin: dict = Depends(admin_only), conn=Depends(get_conn),
                payments=Depends(get_payments)):
    p = conn.execute("SELECT * FROM admin_payins WHERE id=%s", (pid,)).fetchone()
    if not p:
        raise HTTPException(404, "Pay-in not found")
    if p["status"] != "SUBMITTED":
        return {"result": "already processed", "status": p["status"]}
    try:
        result = reconcile_payin(conn, payments, p)
    except PaymentError:
        raise HTTPException(503, {"code": "PROVIDER_UNAVAILABLE", "message": "Couldn't reach Paystack. Try again shortly."})
    audit("admin_payin_checked", request, actor_id=admin["id"], entity_type="admin_payin", entity_id=pid, conn=conn, result=result)
    conn.commit()
    from ..services.notify import flush_emails
    from ..services.transfers import dispatch_pending
    dispatch_pending(payments, p["user_id"])
    flush_emails()
    status = conn.execute("SELECT status FROM admin_payins WHERE id=%s", (pid,)).fetchone()["status"]
    return {"result": result, "status": status}


class AdminProfileIn(BaseModel):
    first_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)] | None = None
    last_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)] | None = None
    phone: Annotated[str, StringConstraints(min_length=5, max_length=30)] | None = None


@router.patch("/profile")
def admin_profile(body: AdminProfileIn, request: Request, admin: dict = Depends(admin_only), conn=Depends(get_conn)):
    phone = admin["phone"]
    if body.phone:
        try:
            phone = normalize_phone(admin["country"] or "NG", body.phone)
        except ValueError as e:
            raise HTTPException(422, str(e))
    row = conn.execute("UPDATE users SET first_name=%s, last_name=%s, phone=%s WHERE id=%s RETURNING id, email, first_name, last_name, phone",
                       (body.first_name or admin["first_name"], body.last_name or admin["last_name"], phone, admin["id"])).fetchone()
    audit("admin_profile_updated", request, actor_id=admin["id"], conn=conn)
    return row


@router.get("/audit")
def audit_log(limit: int = Query(50, ge=1, le=200), admin: dict = Depends(admin_only), conn=Depends(get_conn)):
    return {"items": conn.execute("SELECT a.action, a.entity_type, a.entity_id, a.metadata, a.created_at, u.email AS actor "
                                  "FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT %s", (limit,)).fetchall()}
