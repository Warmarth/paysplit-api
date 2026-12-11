"""Dashboard, transaction history, receipts, statements, notifications, settings and data export."""
import calendar
from datetime import date, datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel

from ..db import get_conn
from ..deps import current_user, verified_user
from ..limits import limiter
from ..services import documents
from ..services.audit import audit
from ..services.kyc import get_status
from ..services.ledger import get_balance
from ..services.notify import DEFAULT_PREFS, prefs_for
from ..services.profile import next_expected_salary_date
from ..services.splits import preview, salary_account_id

router = APIRouter(tags=["dashboard & records"])

TxnType = Literal["SALARY_IN", "WALLET_ALLOCATION", "BENEFICIARY_TRANSFER", "WALLET_TO_SALARY", "FEE", "REVERSAL"]
TxnStatus = Literal["PENDING", "SUCCESS", "FAILED", "REVERSED"]

TXN_SQL = """SELECT t.id, t.reference, t.type, t.status, t.amount_minor, t.fee_minor, t.currency, t.description,
                    t.created_at, t.updated_at, t.provider_ref, t.failure_reason, t.attempts, t.is_test,
                    t.execution_id, t.rule_id, t.wallet_id, t.beneficiary_id, t.reverses_id,
                    w.name AS wallet_name, b.name AS beneficiary_name, b.bank_name, b.account_number, b.narration,
                    r.name AS rule_name
             FROM transactions t
             LEFT JOIN wallets w ON w.id = t.wallet_id
             LEFT JOIN beneficiaries b ON b.id = t.beneficiary_id
             LEFT JOIN split_rules r ON r.id = t.rule_id
             WHERE t.user_id = %s"""


def labels(t: dict) -> tuple[str, str]:
    """Human source/destination for history rows and receipts (account numbers masked)."""
    bene = f"{t['beneficiary_name']} · {t['bank_name']} ******{(t['account_number'] or '')[-4:]}" if t.get("beneficiary_name") else "Beneficiary"
    return {
        "SALARY_IN": ("Employer / payer", "Salary account"),
        "WALLET_ALLOCATION": ("Salary account", f"{t['wallet_name']} wallet"),
        "BENEFICIARY_TRANSFER": ("Salary account", bene),
        "WALLET_TO_SALARY": (f"{t['wallet_name']} wallet", "Salary account"),
        "REVERSAL": (bene if t.get("beneficiary_name") else "PaySplit", "Salary account"),
        "FEE": ("Salary account", "PaySplit fees"),
    }.get(t["type"], ("", ""))


def txn_view(t: dict) -> dict:
    src, dst = labels(t)
    status = t["status"]
    display = "RETRYING" if status == "PENDING" and t["attempts"] > 1 else status  # normalized set incl. retrying
    keep = ("id", "reference", "type", "status", "amount_minor", "fee_minor", "currency", "description", "created_at",
            "updated_at", "provider_ref", "failure_reason", "is_test", "execution_id", "rule_id", "rule_name",
            "wallet_id", "beneficiary_id", "reverses_id")
    out = {k: t[k] for k in keep}
    out.update(source=src, destination=dst, display_status=display,
               direction="IN" if t["type"] in ("SALARY_IN", "REVERSAL", "WALLET_TO_SALARY") else "OUT",
               receipt_available=status == "SUCCESS")
    return out


def salary_awaited(day: int | None, last_received: date | None, today: date | None = None) -> bool:
    """True when this month's expected date has passed and no salary has arrived this month (FR-08)."""
    if not day:
        return False
    today = today or date.today()
    due = today.replace(day=min(day, calendar.monthrange(today.year, today.month)[1]))
    return today >= due and not (last_received and last_received >= today.replace(day=1))


@router.get("/dashboard")
def dashboard(user: dict = Depends(verified_user), conn=Depends(get_conn)):
    uid = user["id"]
    k = get_status(conn, uid)
    sa = conn.execute("SELECT account_id, bank_name, account_number, account_name, status FROM salary_accounts WHERE user_id=%s",
                      (uid,)).fetchone()
    month_start = date.today().replace(day=1)
    stats = conn.execute(
        """SELECT COALESCE(SUM(amount_minor) FILTER (WHERE type='SALARY_IN' AND status='SUCCESS'),0)::bigint AS salary_received,
                  COALESCE(SUM(amount_minor) FILTER (WHERE type IN ('WALLET_ALLOCATION','BENEFICIARY_TRANSFER') AND status='SUCCESS'),0)::bigint AS allocated,
                  COALESCE(SUM(amount_minor) FILTER (WHERE type='BENEFICIARY_TRANSFER' AND status='PENDING'),0)::bigint AS pending_out
           FROM transactions WHERE user_id=%s AND created_at >= %s""", (uid, month_start)).fetchone()
    wallets = conn.execute("SELECT id, name, category, account_id, target_minor FROM wallets WHERE user_id=%s AND deleted_at IS NULL ORDER BY created_at",
                           (uid,)).fetchall()
    wallet_items = [{"id": w["id"], "name": w["name"], "category": w["category"], "target_minor": w["target_minor"],
                     "balance_minor": get_balance(conn, w["account_id"])} for w in wallets]
    expected = next_expected_salary_date(user["expected_salary_day"])
    pv = preview(conn, uid) if sa else {"eligible": False, "salary": None}
    steps = {"email_verified": True, "profile": bool(user["country"] and user["phone"]),
             "kyc": k["overall_status"] == "APPROVED", "salary_account": bool(sa),
             "salary_day": bool(user["expected_salary_day"]),
             "has_destination": bool(wallets) or bool(conn.execute("SELECT 1 FROM beneficiaries WHERE user_id=%s AND deleted_at IS NULL", (uid,)).fetchone()),
             "has_active_rule": bool(conn.execute("SELECT 1 FROM split_rules WHERE user_id=%s AND status='ACTIVE' AND deleted_at IS NULL", (uid,)).fetchone())}
    last_salary = conn.execute("SELECT created_at FROM transactions WHERE user_id=%s AND type='SALARY_IN' AND status='SUCCESS' ORDER BY created_at DESC LIMIT 1",
                               (uid,)).fetchone()
    return {
        "user": {"first_name": user["first_name"], "last_name": user["last_name"], "email": user["email"]},
        "kyc_status": k["overall_status"], "can_disburse": k["overall_status"] == "APPROVED",
        "onboarding": steps,
        "salary_account": None if not sa else {"bank_name": sa["bank_name"], "account_number": sa["account_number"],
                                               "account_name": sa["account_name"], "status": sa["status"],
                                               "balance_minor": get_balance(conn, sa["account_id"])},
        "period": {"label": f"{month_start:%B %Y}", "from": month_start},
        "salary_received_minor": stats["salary_received"], "allocated_minor": stats["allocated"],
        "pending_transfers_minor": stats["pending_out"],
        "total_wallet_balance_minor": sum(w["balance_minor"] for w in wallet_items),
        "next_expected_salary_date": expected,
        "salary_awaited": salary_awaited(user["expected_salary_day"], last_salary["created_at"].date() if last_salary else None),
        "expected_note": "Expected date only. A split runs when your salary is actually received.",
        "run_now": {"available": bool(pv.get("eligible")) and k["overall_status"] == "APPROVED",
                    "unsplit_salary_minor": (pv.get("salary") or {}).get("amount_minor")},
        "wallets": wallet_items,
        "recent_splits": conn.execute("SELECT id, status, trigger, salary_minor, allocated_minor, remaining_minor, created_at "
                                      "FROM split_executions WHERE user_id=%s ORDER BY created_at DESC LIMIT 5", (uid,)).fetchall(),
        "recent_transactions": [txn_view(t) for t in conn.execute(TXN_SQL + " ORDER BY t.created_at DESC LIMIT 6", (uid,)).fetchall()],
        "unread_notifications": conn.execute("SELECT count(*) AS n FROM notifications WHERE user_id=%s AND read_at IS NULL", (uid,)).fetchone()["n"],
    }


@router.get("/transactions")
def history(type: TxnType | None = None, status: TxnStatus | None = None, wallet_id: UUID | None = None,
            beneficiary_id: UUID | None = None, date_from: date | None = Query(None, alias="from"),
            date_to: date | None = Query(None, alias="to"), q: str | None = Query(None, max_length=60),
            page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
            user: dict = Depends(verified_user), conn=Depends(get_conn)):
    sql, args = TXN_SQL, [user["id"]]
    for col, val in (("t.type", type), ("t.status", status), ("t.wallet_id", wallet_id), ("t.beneficiary_id", beneficiary_id)):
        if val:
            sql += f" AND {col} = %s"
            args.append(val)
    if date_from or date_to:
        lo, hi = documents.period_bounds(date_from or date(2000, 1, 1), date_to or date(2100, 1, 1))
        sql += " AND t.created_at >= %s AND t.created_at < %s"
        args += [lo, hi]
    if q:
        sql += " AND (t.reference ILIKE %s OR t.description ILIKE %s)"
        args += [f"%{q}%", f"%{q}%"]
    total = conn.execute(f"SELECT count(*) AS n FROM ({sql}) x", args).fetchone()["n"]
    rows = conn.execute(sql + " ORDER BY t.created_at DESC, t.id LIMIT %s OFFSET %s", [*args, limit, (page - 1) * limit]).fetchall()
    return {"items": [txn_view(t) for t in rows], "page": page, "limit": limit, "total": total}


def get_txn(conn, user_id, txn_id) -> dict:
    t = conn.execute(TXN_SQL + " AND t.id = %s", (user_id, txn_id)).fetchone()
    if not t:
        raise HTTPException(404, "Transaction not found")
    return t


@router.get("/transactions/{txn_id}")
def transaction_detail(txn_id: UUID, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    t = get_txn(conn, user["id"], txn_id)
    out = txn_view(t)
    out["next_step"] = ("The money has been returned to your salary account." if t["status"] in ("FAILED", "REVERSED")
                        else "Waiting for the bank to confirm. We'll update this automatically." if t["status"] == "PENDING" else None)
    out["related"] = conn.execute("SELECT id, reference, type, status, amount_minor FROM transactions WHERE reverses_id=%s OR id=%s",
                                  (txn_id, t["reverses_id"])).fetchall()
    return out


@router.get("/transactions/{txn_id}/receipt")
def receipt(txn_id: UUID, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    t = get_txn(conn, user["id"], txn_id)
    if t["status"] != "SUCCESS":
        raise HTTPException(409, "Receipts are available once a transaction succeeds")
    src, dst = labels(t)
    pdf = documents.receipt_pdf({**t, "source_label": src, "destination_label": dst}, f"{user['first_name']} {user['last_name']}")
    return Response(pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="PaySplit-receipt-{t["reference"]}.pdf"'})


@router.get("/statements")
@limiter.limit("20/minute")
def statement(request: Request, date_from: date = Query(alias="from"), date_to: date = Query(alias="to"),
              format: Literal["csv", "pdf"] = "csv", user: dict = Depends(verified_user), conn=Depends(get_conn)):
    if date_to < date_from or (date_to - date_from).days > 366:
        raise HTTPException(422, "Choose a period of up to one year")
    acc = salary_account_id(conn, user["id"])
    data = documents.statement_data(conn, user["id"], acc, date_from, date_to)
    name = f"PaySplit-statement-{date_from}-to-{date_to}.{format}"
    audit("statement_downloaded", request, actor_id=user["id"], conn=conn, format=format)
    if format == "csv":
        return Response(documents.statement_csv(data), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="{name}"'})
    sa = conn.execute("SELECT bank_name, account_number FROM salary_accounts WHERE user_id=%s", (user["id"],)).fetchone()
    return Response(documents.statement_pdf(data, f"{user['first_name']} {user['last_name']}", sa), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


# ------------------------------------------------------------------ notifications & settings
@router.get("/notifications")
def notifications(unread: bool = False, limit: int = Query(30, ge=1, le=100), user: dict = Depends(current_user),
                  conn=Depends(get_conn)):
    sql = "SELECT id, type, title, body, read_at, created_at FROM notifications WHERE user_id=%s"
    if unread:
        sql += " AND read_at IS NULL"
    return {"items": conn.execute(sql + " ORDER BY created_at DESC LIMIT %s", (user["id"], limit)).fetchall()}


@router.post("/notifications/read-all")
def read_all(user: dict = Depends(current_user), conn=Depends(get_conn)):
    conn.execute("UPDATE notifications SET read_at=now() WHERE user_id=%s AND read_at IS NULL", (user["id"],))
    return {"message": "All caught up"}


@router.post("/notifications/{nid}/read")
def read_one(nid: UUID, user: dict = Depends(current_user), conn=Depends(get_conn)):
    conn.execute("UPDATE notifications SET read_at=COALESCE(read_at, now()) WHERE id=%s AND user_id=%s", (nid, user["id"]))
    return {"message": "ok"}


class Prefs(BaseModel):
    salary_received: bool | None = None
    split_results: bool | None = None
    receipts: bool | None = None
    monthly_summary: bool | None = None
    reminders: bool | None = None


@router.get("/settings/notifications")
def get_prefs(user: dict = Depends(current_user), conn=Depends(get_conn)):
    return {"preferences": prefs_for(conn, user["id"]),
            "mandatory": ["Security alerts", "Verification results", "Failed-transfer alerts", "Insufficient-funds alerts"]}


@router.put("/settings/notifications")
def set_prefs(body: Prefs, request: Request, user: dict = Depends(current_user), conn=Depends(get_conn)):
    new = {**prefs_for(conn, user["id"]), **{k: v for k, v in body.model_dump().items() if v is not None}}
    new = {k: bool(v) for k, v in new.items() if k in DEFAULT_PREFS}
    from psycopg.types.json import Jsonb
    conn.execute("UPDATE users SET notif_prefs=%s WHERE id=%s", (Jsonb(new), user["id"]))
    audit("notification_prefs_changed", request, actor_id=user["id"], conn=conn)
    return {"preferences": new}


@router.get("/profile/export")
@limiter.limit("5/hour")
def export_data(request: Request, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    """Data portability: everything we hold about the user, with bank numbers masked. No raw BVN/NIN exists to export."""
    uid = user["id"]

    def rows(sql):
        return conn.execute(sql, (uid,)).fetchall()
    data = {
        "exported_at": datetime.utcnow().isoformat() + "Z",
        "profile": rows("SELECT id, email, first_name, last_name, country, phone, expected_salary_day, created_at FROM users WHERE id=%s")[0],
        "kyc": rows("SELECT provider, id_type, id_masked, overall_status, updated_at FROM kyc WHERE user_id=%s"),
        "salary_account": rows("SELECT bank_name, account_number, account_name FROM salary_accounts WHERE user_id=%s"),
        "wallets": rows("SELECT id, name, category, target_minor, description, created_at, deleted_at FROM wallets WHERE user_id=%s"),
        "beneficiaries": [{**b, "account_number": "******" + b["account_number"][-4:]} for b in
                          rows("SELECT id, name, category, bank_name, account_number, account_name, created_at, deleted_at FROM beneficiaries WHERE user_id=%s")],
        "split_rules": rows("SELECT id, name, method, value, priority, status, created_at, deleted_at FROM split_rules WHERE user_id=%s"),
        "transactions": rows("SELECT reference, type, status, amount_minor, description, created_at FROM transactions WHERE user_id=%s ORDER BY created_at"),
        "notifications": rows("SELECT type, title, body, created_at FROM notifications WHERE user_id=%s ORDER BY created_at"),
    }
    audit("data_exported", request, actor_id=uid, conn=conn)
    import json
    return Response(json.dumps(data, default=str, indent=2), media_type="application/json",
                    headers={"Content-Disposition": 'attachment; filename="paysplit-my-data.json"'})
