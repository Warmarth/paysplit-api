"""Background scheduler: one tick every JOB_INTERVAL seconds, in a daemon thread.

A Postgres advisory lock makes each tick single-flight across processes/instances, so scaling
the API out never double-processes. Every step is idempotent on its own, so a missed or
repeated tick is harmless.

Ticks:
- reconcile/send pending beneficiary transfers (never-sent, or stale with an unknown outcome)
- send queued emails (notification outbox)
- remind users 1 day before their expected salary date (once per month)
- monthly split summary on the 1st (once per month)
"""
import logging
import threading
from datetime import date, timedelta

from .clients import get_payments
from .db import pool
from .services.notify import flush_emails, naira, notify
from .services.profile import next_expected_salary_date
from .services.transfers import dispatch_pending

log = logging.getLogger("jobs")
JOB_INTERVAL = 30
LOCK_KEY = 815_022  # arbitrary, app-wide


def reminders_and_summaries(today: date | None = None) -> int:
    today = today or date.today()
    created = 0
    with pool.connection() as conn:
        for user in conn.execute("SELECT u.id, u.expected_salary_day FROM users u JOIN salary_accounts s ON s.user_id=u.id "
                           "WHERE u.expected_salary_day IS NOT NULL").fetchall():
            nxt = next_expected_salary_date(user["expected_salary_day"], today)
            if nxt == today + timedelta(days=1):
                created += notify(conn, user["id"], "SALARY_REMINDER", "Salary expected tomorrow",
                            "Your salary is expected tomorrow. Your active split rules will run when it arrives.",
                            f"reminder:{user['id']}:{nxt:%Y-%m}")
        if today.day == 1:
            first_prev = (today - timedelta(days=1)).replace(day=1)
            for summary in conn.execute("""SELECT user_id, count(*) AS runs, SUM(salary_minor)::bigint AS salary, SUM(allocated_minor)::bigint AS allocated
                                  FROM split_executions WHERE created_at >= %s AND created_at < %s GROUP BY user_id""",
                               (first_prev, today)).fetchall():
                created += notify(conn, summary["user_id"], "MONTHLY_SUMMARY", f"Your {first_prev:%B} split summary",
                            f"{summary['runs']} split(s) ran on {naira(summary['salary'])} of salary; {naira(summary['allocated'])} was allocated.",
                            f"summary:{summary['user_id']}:{first_prev:%Y-%m}")
    return created


def reconcile_payins() -> int:
    """Catches admin pay-ins whose Paystack webhook never arrived (wrong URL, outage)."""
    from .routers.admin import reconcile_payin
    credited = 0
    with pool.connection() as conn:
        for payin in conn.execute("SELECT * FROM admin_payins WHERE status='SUBMITTED' AND created_at > now() - interval '1 day' "
                           "AND created_at < now() - interval '1 minute' ORDER BY created_at LIMIT 20").fetchall():
            try:
                with conn.transaction():
                    if reconcile_payin(conn, get_payments(), payin) == "credited":
                        credited += 1
            except Exception:
                log.exception("pay-in reconcile failed for %s", payin["id"])
    return credited


def tick() -> dict:
    with pool.connection() as c:
        got = c.execute("SELECT pg_try_advisory_lock(%s) AS ok", (LOCK_KEY,)).fetchone()["ok"]
        if not got:
            return {"skipped": "another instance holds the lock"}
        try:
            out = {"transfers": dispatch_pending(get_payments(), older_than_s=120)}
            out["payins"] = reconcile_payins()
            out["reminders"] = reminders_and_summaries()
            out["emails"] = flush_emails()
            return out
        finally:
            c.execute("SELECT pg_advisory_unlock(%s)", (LOCK_KEY,))


def _loop(stop: threading.Event) -> None:
    while not stop.wait(JOB_INTERVAL):
        try:
            tick()
        except Exception:
            log.exception("scheduler tick failed")


def start() -> threading.Event:
    stop = threading.Event()
    threading.Thread(target=_loop, args=(stop,), daemon=True, name="paysplit-jobs").start()
    return stop
