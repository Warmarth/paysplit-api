"""Split rules (the user's instructions) and split executions (what actually happened)."""
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, Field, StringConstraints, model_validator

from ..clients import get_payments
from ..db import get_conn
from ..deps import require_kyc_approved, verified_user
from ..limits import limiter
from ..services import splits
from ..services.audit import audit
from ..services.kyc import get_status
from ..services.notify import flush_emails
from ..services.transfers import dispatch_pending

router = APIRouter(tags=["split rules & executions"])
MAX_KOBO = 10**13


class RuleIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    destination_type: Literal["WALLET", "BENEFICIARY"]
    destination_id: UUID
    method: Literal["FIXED", "PERCENTAGE"]
    value: int = Field(gt=0, le=MAX_KOBO, description="FIXED: kobo. PERCENTAGE: basis points (10% = 1000).")
    priority: int = Field(ge=1, le=10)
    activate: bool = False

    @model_validator(mode="after")
    def check_percent(self):
        if self.method == "PERCENTAGE" and self.value > 10_000:
            raise ValueError("Percentage can't be more than 100%")
        return self


class RulePatch(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)] | None = None
    method: Literal["FIXED", "PERCENTAGE"] | None = None
    value: int | None = Field(default=None, gt=0, le=MAX_KOBO)
    priority: int | None = Field(default=None, ge=1, le=10)


RULE_SQL = """SELECT r.*, w.name AS wallet_name, w.category AS wallet_category,
                     b.name AS beneficiary_name, b.category AS beneficiary_category, b.provider_recipient
              FROM split_rules r LEFT JOIN wallets w ON w.id = r.wallet_id LEFT JOIN beneficiaries b ON b.id = r.beneficiary_id
              WHERE r.user_id = %s AND r.deleted_at IS NULL"""


def rule_view(r: dict, kyc_ok: bool) -> dict:
    is_wallet = r["wallet_id"] is not None
    blocked = None
    if r["status"] == "ACTIVE" and not kyc_ok:
        blocked = "Complete identity verification for this rule to run."
    elif r["status"] == "ACTIVE" and not is_wallet and not r["provider_recipient"]:
        blocked = "Beneficiary payout details need re-checking."
    return {"id": r["id"], "name": r["name"], "method": r["method"], "value": r["value"], "priority": r["priority"],
            "status": r["status"], "created_at": r["created_at"],
            "destination_type": "WALLET" if is_wallet else "BENEFICIARY",
            "destination_id": r["wallet_id"] or r["beneficiary_id"],
            "destination_name": r["wallet_name"] if is_wallet else r["beneficiary_name"],
            "destination_category": r["wallet_category"] if is_wallet else r["beneficiary_category"],
            "blocked_reason": blocked}  # never show a rule as operational when it can't run (FR-17)


def kyc_ok(conn, user_id) -> bool:
    return get_status(conn, user_id)["overall_status"] == "APPROVED"


def get_rule(conn, user_id, rule_id) -> dict:
    r = conn.execute(RULE_SQL + " AND r.id = %s", (user_id, rule_id)).fetchone()
    if not r:
        raise HTTPException(404, "Rule not found")
    return r


def check_activation(conn, user_id, rule_id, method, value) -> None:
    if not kyc_ok(conn, user_id):
        raise HTTPException(403, {"code": "KYC_REQUIRED", "message": "Complete identity verification to activate rules. "
                                  "You can keep this rule as a draft until then."})
    if method == "PERCENTAGE":
        total = conn.execute(
            "SELECT COALESCE(SUM(value),0)::bigint AS s FROM split_rules WHERE user_id=%s AND status='ACTIVE' "
            "AND method='PERCENTAGE' AND deleted_at IS NULL AND id IS DISTINCT FROM %s", (user_id, rule_id)).fetchone()["s"]
        if total + value > 10_000:
            raise HTTPException(422, {"code": "OVER_ALLOCATED",
                                      "message": f"Active percentage rules would total {(total + value) / 100:g}%. Keep them at or under 100%."})


@router.get("/rules")
def list_rules(status: Literal["ACTIVE", "PAUSED", "DRAFT"] | None = None, user: dict = Depends(verified_user),
               conn=Depends(get_conn)):
    sql, args = RULE_SQL, [user["id"]]
    if status:
        sql += " AND r.status = %s"
        args.append(status)
    ok = kyc_ok(conn, user["id"])
    rows = conn.execute(sql + " ORDER BY r.priority, r.created_at", args).fetchall()
    return {"items": [rule_view(r, ok) for r in rows], "kyc_approved": ok}


@router.post("/rules", status_code=201)
def create_rule(body: RuleIn, request: Request, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    table = "wallets" if body.destination_type == "WALLET" else "beneficiaries"
    if not conn.execute(f"SELECT 1 FROM {table} WHERE id=%s AND user_id=%s AND deleted_at IS NULL",
                        (body.destination_id, user["id"])).fetchone():
        raise HTTPException(404, "Destination not found")
    col = "wallet_id" if body.destination_type == "WALLET" else "beneficiary_id"
    existing = conn.execute(f"SELECT id FROM split_rules WHERE {col}=%s AND deleted_at IS NULL", (body.destination_id,)).fetchone()
    if existing:  # one rule per destination: send the user to reconfigure it
        raise HTTPException(409, {"code": "RULE_EXISTS", "rule_id": str(existing["id"]),
                                  "message": "This destination already has a rule. Edit that rule instead."})
    if body.activate:
        check_activation(conn, user["id"], None, body.method, body.value)
    try:
        r = conn.execute(
            f"INSERT INTO split_rules (user_id, name, {col}, method, value, priority, status) VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id",
            (user["id"], body.name, body.destination_id, body.method, body.value, body.priority,
             "ACTIVE" if body.activate else "DRAFT")).fetchone()
    except UniqueViolation:
        raise HTTPException(409, {"code": "RULE_EXISTS", "message": "This destination already has a rule."})
    audit("rule_created", request, actor_id=user["id"], entity_type="split_rule", entity_id=r["id"], conn=conn,
          status="ACTIVE" if body.activate else "DRAFT")
    return rule_view(get_rule(conn, user["id"], r["id"]), kyc_ok(conn, user["id"]))


@router.get("/rules/{rule_id}")
def rule_detail(rule_id: UUID, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    out = rule_view(get_rule(conn, user["id"], rule_id), kyc_ok(conn, user["id"]))
    out["history"] = conn.execute(
        "SELECT i.execution_id, e.created_at, i.requested_minor, i.allocated_minor, i.status, i.reason, i.transaction_id "
        "FROM execution_items i JOIN split_executions e ON e.id = i.execution_id WHERE i.rule_id=%s "
        "ORDER BY e.created_at DESC LIMIT 20", (rule_id,)).fetchall()
    return out


@router.patch("/rules/{rule_id}")
def update_rule(rule_id: UUID, body: RulePatch, request: Request, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    r = get_rule(conn, user["id"], rule_id)
    f = body.model_fields_set
    method = body.method if "method" in f and body.method else r["method"]
    value = body.value if "value" in f and body.value else r["value"]
    if method == "PERCENTAGE" and value > 10_000:
        raise HTTPException(422, "Percentage can't be more than 100%")
    if r["status"] == "ACTIVE":
        check_activation(conn, user["id"], rule_id, method, value)
    conn.execute("UPDATE split_rules SET name=%s, method=%s, value=%s, priority=%s WHERE id=%s",
                 (body.name if "name" in f and body.name else r["name"], method, value,
                  body.priority if "priority" in f and body.priority else r["priority"], rule_id))
    audit("rule_updated", request, actor_id=user["id"], entity_type="split_rule", entity_id=rule_id, conn=conn)
    return rule_view(get_rule(conn, user["id"], rule_id), kyc_ok(conn, user["id"]))


@router.post("/rules/{rule_id}/{action}")
def change_status(rule_id: UUID, action: Literal["activate", "pause", "resume"], request: Request,
                  user: dict = Depends(verified_user), conn=Depends(get_conn)):
    r = get_rule(conn, user["id"], rule_id)
    if action in ("activate", "resume"):
        check_activation(conn, user["id"], rule_id, r["method"], r["value"])
        new = "ACTIVE"
    else:
        if r["status"] != "ACTIVE":
            raise HTTPException(409, "Only active rules can be paused")
        new = "PAUSED"
    conn.execute("UPDATE split_rules SET status=%s WHERE id=%s", (new, rule_id))
    audit(f"rule_{action}", request, actor_id=user["id"], entity_type="split_rule", entity_id=rule_id, conn=conn)
    return rule_view(get_rule(conn, user["id"], rule_id), kyc_ok(conn, user["id"]))


@router.delete("/rules/{rule_id}")
def delete_rule(rule_id: UUID, request: Request, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    get_rule(conn, user["id"], rule_id)
    conn.execute("UPDATE split_rules SET deleted_at=now(), status='PAUSED' WHERE id=%s", (rule_id,))
    audit("rule_deleted", request, actor_id=user["id"], entity_type="split_rule", entity_id=rule_id, conn=conn)
    return {"message": "Rule deleted. Past splits that used it are kept."}


# ------------------------------------------------------------------ executions
def execution_view(conn, ex: dict, with_items: bool = False) -> dict:
    out = {k: ex[k] for k in ("id", "trigger", "status", "salary_minor", "allocated_minor", "remaining_minor",
                              "created_at", "completed_at", "salary_txn_id")}
    totals = conn.execute(
        "SELECT COALESCE(SUM(allocated_minor) FILTER (WHERE rule_snapshot->>'wallet_id' IS NOT NULL AND status='SUCCESS'),0)::bigint AS to_wallets, "
        "COALESCE(SUM(allocated_minor) FILTER (WHERE rule_snapshot->>'beneficiary_id' IS NOT NULL AND status='SUCCESS'),0)::bigint AS to_beneficiaries "
        "FROM execution_items WHERE execution_id=%s", (ex["id"],)).fetchone()
    out.update(totals)
    if with_items:
        out["items"] = [
            {"rule_id": i["rule_id"], "rule_name": i["rule_snapshot"].get("name"),
             "destination_type": "WALLET" if i["rule_snapshot"].get("wallet_id") else "BENEFICIARY",
             "destination_name": i["rule_snapshot"].get("wallet_name") or i["rule_snapshot"].get("beneficiary_name"),
             "method": i["rule_snapshot"].get("method"), "value": i["rule_snapshot"].get("value"),
             "priority": i["priority"], "requested_minor": i["requested_minor"], "available_minor": i["available_minor"],
             "allocated_minor": i["allocated_minor"], "status": i["status"], "reason": i["reason"],
             "transaction_id": i["transaction_id"]}
            for i in conn.execute("SELECT * FROM execution_items WHERE execution_id=%s ORDER BY priority, rule_snapshot->>'name'",
                                  (ex["id"],)).fetchall()]
    return out


@router.get("/splits")
def list_executions(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                    user: dict = Depends(verified_user), conn=Depends(get_conn)):
    rows = conn.execute("SELECT * FROM split_executions WHERE user_id=%s ORDER BY created_at DESC LIMIT %s OFFSET %s",
                        (user["id"], limit, (page - 1) * limit)).fetchall()
    total = conn.execute("SELECT count(*) AS n FROM split_executions WHERE user_id=%s", (user["id"],)).fetchone()["n"]
    return {"items": [execution_view(conn, e) for e in rows], "page": page, "limit": limit, "total": total}


@router.get("/splits/preview")
def run_now_preview(user: dict = Depends(verified_user), conn=Depends(get_conn)):
    out = splits.preview(conn, user["id"])
    out["kyc_approved"] = kyc_ok(conn, user["id"])
    return out


class RunIn(BaseModel):
    salary_transaction_id: UUID  # the payment shown in the preview: confirms exactly what is being split


@router.post("/splits/run")
@limiter.limit("10/minute")
def run_now(request: Request, body: RunIn, bg: BackgroundTasks, user: dict = Depends(require_kyc_approved),
            conn=Depends(get_conn), payments=Depends(get_payments)):
    try:
        res = splits.execute(conn, user["id"], body.salary_transaction_id, "MANUAL", triggered_by=user["id"])
    except splits.SplitError as e:
        raise HTTPException(e.status, {"code": e.code, "message": e.message})
    if not res["created"]:
        raise HTTPException(409, {"code": "ALREADY_SPLIT", "execution_id": str(res["execution_id"]),
                                  "message": "This salary payment has already been split."})
    audit("split_run_manual", request, actor_id=user["id"], entity_type="split_execution", entity_id=res["execution_id"], conn=conn)
    conn.commit()  # transfers are sent only after the split is durably recorded
    bg.add_task(dispatch_pending, payments, user["id"])
    bg.add_task(flush_emails)
    ex = conn.execute("SELECT * FROM split_executions WHERE id=%s", (res["execution_id"],)).fetchone()
    return execution_view(conn, ex, with_items=True)


@router.get("/splits/{execution_id}")
def execution_detail(execution_id: UUID, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    ex = conn.execute("SELECT * FROM split_executions WHERE id=%s AND user_id=%s", (execution_id, user["id"])).fetchone()
    if not ex:
        raise HTTPException(404, "Split not found")
    return execution_view(conn, ex, with_items=True)
