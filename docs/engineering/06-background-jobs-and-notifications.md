# 6. Background jobs and notifications

## Scheduler
- **What:** a daemon thread ticks every 30 s. Each tick reconciles pending transfers, confirms stranded admin pay-ins, sends "salary expected tomorrow" reminders and 1st-of-month summaries, and flushes the email outbox.
- **Single-flight:** a **Postgres advisory lock** (`pg_try_advisory_lock`) means only one instance runs a tick, even with several servers.
- **Idempotent steps:** a missed or repeated tick is harmless.
- **Free-tier wake-up:** a GitHub Actions cron calls `POST /internal/tick` (protected by `CRON_SECRET`, constant-time compare) every 15 minutes.
- **Where:** `app/jobs.py`, `app/main.py`, `.github/workflows/ci.yml`.

## Split trigger design
- The split is triggered by the **confirmed salary**, not the calendar, because PRD FR-08 forbids splitting just because the date arrived. The expected date only drives reminders and the "salary awaited" banner.

## Email outbox
- **What:** notifications are written in the **same transaction** as the event, with `email_status = PENDING`. They're emailed after commit, and retried by the scheduler.
- **Why:** a rolled-back event never sends an email, and an email outage only delays delivery.
- **Interview answer:** "Transactional outbox: the email is part of the commit, delivery is eventually consistent."

## Notification design
- `dedupe_key UNIQUE`: one notification per event, even on retries.
- **Optional vs mandatory:** users can switch off salary, split, receipt, summary and reminder emails. Security, KYC, failed-transfer and insufficient-funds alerts are always sent.
- **Where:** `app/services/notify.py`.
