"""Split execution: turns a confirmed salary payment into wallet allocations and beneficiary transfers.

Guarantees
- A salary payment is split at most once: split_executions.salary_txn_id is UNIQUE, and
  the insert happens under a per-user row lock, so AUTO, MANUAL and webhook replays race safely.
- Only ACTIVE rules on live destinations run, and only for a KYC-approved user.
- The plan is capped by the salary account's current ledger balance, so allocations can
  never exceed money that is really there.
- Wallet allocations are internal and settle immediately. Beneficiary transfers post their
  ledger entries as PENDING at initiation (funds committed); the provider call happens after
  commit (transfers.dispatch), and a failure posts a REVERSAL rather than editing history.
"""
from psycopg.types.json import Jsonb

from .kyc import get_status
from .ledger import Entry, get_balance, post_transaction, system_account
from .notify import naira, notify
from .split_engine import SplitRule, plan_split


class SplitError(Exception):
    def __init__(self, code: str, message: str, status: int = 409):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def salary_account_id(conn, user_id):
    row = conn.execute("SELECT account_id FROM salary_accounts WHERE user_id = %s", (user_id,)).fetchone()
    return row["account_id"] if row else None


def active_rules(conn, user_id) -> list[dict]:
    return conn.execute(
        """SELECT r.id, r.name, r.method, r.value, r.priority, r.created_at, r.wallet_id, r.beneficiary_id,
                  w.name AS wallet_name, w.account_id AS wallet_account_id, w.category AS wallet_category,
                  b.name AS beneficiary_name, b.bank_name, b.account_number, b.provider_recipient,
                  b.category AS beneficiary_category
           FROM split_rules r
           LEFT JOIN wallets w ON w.id = r.wallet_id AND w.deleted_at IS NULL
           LEFT JOIN beneficiaries b ON b.id = r.beneficiary_id AND b.deleted_at IS NULL
           WHERE r.user_id = %s AND r.status = 'ACTIVE' AND r.deleted_at IS NULL
             AND (w.id IS NOT NULL OR b.id IS NOT NULL)
           ORDER BY r.priority, r.created_at, r.id""",
        (user_id,),
    ).fetchall()


def unsplit_salary(conn, user_id) -> dict | None:
    """The oldest confirmed salary payment that has never been split."""
    return conn.execute(
        """SELECT t.id, t.amount_minor, t.reference, t.created_at FROM transactions t
           WHERE t.user_id = %s AND t.type = 'SALARY_IN' AND t.status = 'SUCCESS'
             AND NOT EXISTS (SELECT 1 FROM split_executions e WHERE e.salary_txn_id = t.id)
           ORDER BY t.created_at LIMIT 1""",
        (user_id,),
    ).fetchone()


def _engine_rules(rules: list[dict]) -> list[SplitRule]:
    return [SplitRule(str(r["id"]), r["method"], int(r["value"]), int(r["priority"]), r["created_at"].isoformat())
            for r in rules]


def preview(conn, user_id) -> dict:
    """What Run Now would do right now. Pure read: nothing is reserved."""
    salary = unsplit_salary(conn, user_id)
    rules = active_rules(conn, user_id)
    salary_ledger_id = salary_account_id(conn, user_id)
    if not salary or not salary_ledger_id:
        return {"eligible": False, "reason": "NO_UNSPLIT_SALARY", "items": [], "salary": None}
    available = get_balance(conn, salary_ledger_id)
    plan = plan_split(salary["amount_minor"], _engine_rules(rules), available) if rules else None
    by_id = {str(r["id"]): r for r in rules}
    return {
        "eligible": bool(rules),
        "reason": None if rules else "NO_ACTIVE_RULES",
        "salary": {"transaction_id": salary["id"], "reference": salary["reference"],
                   "amount_minor": salary["amount_minor"], "received_at": salary["created_at"]},
        "available_minor": available,
        "allocated_minor": plan.allocated_minor if plan else 0,
        "remaining_minor": plan.remaining_minor if plan else salary["amount_minor"],
        "items": [_preview_item(i, by_id[i.rule_id]) for i in plan.items] if plan else [],
    }


def _preview_item(i, rule) -> dict:
    return {"rule_id": i.rule_id, "rule_name": rule["name"], "priority": i.priority,
            "destination_type": "WALLET" if rule["wallet_id"] else "BENEFICIARY",
            "destination_name": rule["wallet_name"] or rule["beneficiary_name"],
            "method": rule["method"], "value": rule["value"],
            "requested_minor": i.requested_minor, "available_minor": i.available_minor,
            "allocated_minor": i.allocated_minor, "status": i.status, "reason": i.reason}


def _snapshot(rule: dict) -> dict:
    keep = ("name", "method", "value", "priority", "wallet_id", "beneficiary_id", "wallet_name", "wallet_category",
            "beneficiary_name", "bank_name", "beneficiary_category")
    snap = {k: (str(rule[k]) if k.endswith("_id") and rule[k] else rule[k]) for k in keep}
    if rule.get("account_number"):
        snap["account_masked"] = "******" + rule["account_number"][-4:]
    return snap


def execute(conn, user_id, salary_txn_id, trigger: str, triggered_by=None) -> dict:
    """Runs the split for one salary payment. Returns {"execution_id", "created"}.

    Raises SplitError when the user may not split now (KYC, no rules, nothing to split).
    """
    conn.execute("SELECT 1 FROM users WHERE id = %s FOR NO KEY UPDATE", (user_id,))  # one split at a time per user
    existing = conn.execute("SELECT id FROM split_executions WHERE salary_txn_id = %s", (salary_txn_id,)).fetchone()
    if existing:
        return {"execution_id": existing["id"], "created": False}
    if get_status(conn, user_id)["overall_status"] != "APPROVED":
        raise SplitError("KYC_REQUIRED", "Complete identity verification to run splits.", 403)
    salary = conn.execute(
        "SELECT id, amount_minor FROM transactions WHERE id = %s AND user_id = %s AND type = 'SALARY_IN' AND status = 'SUCCESS'",
        (salary_txn_id, user_id),
    ).fetchone()
    if not salary:
        raise SplitError("NO_SALARY", "That salary payment can't be split.", 404)
    rules = active_rules(conn, user_id)
    if not rules:
        raise SplitError("NO_ACTIVE_RULES", "Activate at least one split rule first.")
    salary_ledger_id = salary_account_id(conn, user_id)
    available = get_balance(conn, salary_ledger_id)
    plan = plan_split(salary["amount_minor"], _engine_rules(rules), available)
    by_id = {str(r["id"]): r for r in rules}

    execution = conn.execute(
        "INSERT INTO split_executions (user_id, salary_txn_id, trigger, salary_minor, triggered_by) "
        "VALUES (%s,%s,%s,%s,%s) RETURNING id",
        (user_id, salary_txn_id, trigger, salary["amount_minor"], triggered_by),
    ).fetchone()
    ex_id = execution["id"]
    payout = system_account(conn, "EXTERNAL_PAYOUT")

    for item in plan.items:
        rule = by_id[item.rule_id]
        status, reason, txn_id, allocated = item.status, item.reason, None, item.allocated_minor
        if status == "SUCCESS" and rule["beneficiary_id"] and not rule["provider_recipient"]:
            status, reason, allocated = "SKIPPED_OTHER", "Beneficiary payout details are not set up", 0
        if status == "SUCCESS":
            common = dict(user_id=user_id, amount_minor=allocated, idempotency_key=f"split:{ex_id}:{rule['id']}",
                          source_account_id=salary_ledger_id, execution_id=ex_id, rule_id=rule["id"])
            if rule["wallet_id"]:
                posted = post_transaction(conn, type="WALLET_ALLOCATION", status="SUCCESS",
                                       entries=[Entry(salary_ledger_id, -allocated), Entry(rule["wallet_account_id"], allocated)],
                                       dest_account_id=rule["wallet_account_id"], wallet_id=rule["wallet_id"],
                                       description=f"Split to {rule['wallet_name']} wallet", **common)
            else:
                posted = post_transaction(conn, type="BENEFICIARY_TRANSFER", status="PENDING",
                                       entries=[Entry(salary_ledger_id, -allocated), Entry(payout, allocated)],
                                       dest_account_id=payout, beneficiary_id=rule["beneficiary_id"],
                                       description=f"Transfer to {rule['beneficiary_name']}", **common)
                status = "PENDING"
            txn_id = posted.transaction_id
        conn.execute(
            "INSERT INTO execution_items (execution_id, rule_id, rule_snapshot, priority, requested_minor, "
            "available_minor, allocated_minor, status, reason, transaction_id) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (ex_id, rule["id"], Jsonb(_snapshot(rule)), item.priority, item.requested_minor, item.available_minor,
             allocated, status, reason, txn_id),
        )
    if any(i.status == "SKIPPED_INSUFFICIENT_FUNDS" for i in plan.items):
        notify(conn, user_id, "INSUFFICIENT_FUNDS", "Some split rules were skipped",
               "Your salary didn't cover every rule, so the rules that couldn't be fully funded were skipped. "
               "Open the split to see which ones.", f"insufficient:{ex_id}")
    recompute(conn, ex_id)
    return {"execution_id": ex_id, "created": True}


def recompute(conn, ex_id) -> str:
    """Derives the execution status from its items (FR-19) and notifies on a final status once."""
    execution = conn.execute("SELECT * FROM split_executions WHERE id = %s FOR UPDATE", (ex_id,)).fetchone()
    items = conn.execute("SELECT status, allocated_minor FROM execution_items WHERE execution_id = %s", (ex_id,)).fetchall()
    st = [i["status"] for i in items]
    succeeded = sum(i["allocated_minor"] for i in items if i["status"] == "SUCCESS")
    committed = succeeded + sum(i["allocated_minor"] for i in items if i["status"] == "PENDING")
    if "PENDING" in st:
        status = "PENDING"
    elif st and all(s == "SUCCESS" for s in st):
        status = "SUCCESSFUL"
    elif "SUCCESS" in st:
        status = "PARTIALLY_COMPLETED"
    else:
        status = "FAILED"
    conn.execute(
        "UPDATE split_executions SET status=%s, allocated_minor=%s, remaining_minor=%s, "
        "completed_at = CASE WHEN %s <> 'PENDING' THEN COALESCE(completed_at, now()) END WHERE id=%s",
        (status, succeeded, execution["salary_minor"] - committed, status, ex_id),
    )
    if status != "PENDING":
        label = {"SUCCESSFUL": "completed", "PARTIALLY_COMPLETED": "partially completed", "FAILED": "failed"}[status]
        notify(conn, execution["user_id"], "SPLIT_RESULT", f"Salary split {label}",
               f"Your {naira(execution['salary_minor'])} salary split {label}: {naira(succeeded)} allocated, "
               f"{naira(execution['salary_minor'] - committed)} left in your salary account.",
               f"split:{ex_id}:{status}")
    return status


def auto_split(conn, user_id, salary_txn_id, triggered_by=None) -> dict | None:
    """Called when a salary is confirmed. Silently does nothing if the user isn't eligible yet
    (they can Run Now later); never raises for business reasons, so the pay-in itself still records."""
    try:
        return execute(conn, user_id, salary_txn_id, "AUTO", triggered_by)
    except SplitError:
        return None
