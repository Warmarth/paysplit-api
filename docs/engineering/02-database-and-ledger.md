# 2. Database and the double-entry ledger

**Where:** `migrations/001_init.sql`, `migrations/002_money_flow.sql`, `app/migrate.py`, `app/services/ledger.py`.

## Double-entry ledger
- **What:** every money movement is a `transactions` row plus two or more `ledger_entries` whose signed amounts sum to zero. Accounts are SALARY, WALLET and system accounts (PROVIDER_CASH, EXTERNAL_PAYOUT).
- **Why:** money can't appear or disappear; every naira has a source and a destination, and an auditor can rebuild any balance.
- **Interview answer:** "Every transfer is a balanced set of entries, the same model banks use."

## The database enforces the money rules
- **Balanced transactions:** the deferred constraint trigger `ledger_balanced` (function `check_txn_balanced`) rejects any transaction whose entries don't sum to zero at commit.
- **Immutable history:** the trigger `ledger_entries_immutable` (function `forbid_ledger_mutation`) blocks UPDATE and DELETE on entries. Corrections are new REVERSAL transactions.
- **Derived balances:** a balance is `SUM(amount_minor)` of entries, never a stored column that could drift.
- **Interview answer:** "Even a bug in Python can't unbalance the books, because Postgres refuses the commit."

## Constraints as business rules
| Rule | Constraint |
|---|---|
| One salary account per user | partial unique index `one_salary_account_per_user` |
| One rule per wallet / beneficiary | partial unique indexes `one_rule_per_wallet`, `one_rule_per_beneficiary` (ignoring deleted rules) |
| A rule has exactly one destination | `CHECK ((wallet_id IS NULL) <> (beneficiary_id IS NULL))` |
| Percentage at most 100% | `CHECK (method <> 'PERCENTAGE' OR value <= 10000)` |
| Priority 1–10 | `CHECK (priority BETWEEN 1 AND 10)` |
| A salary payment is split once | `split_executions.salary_txn_id UNIQUE` |
| A webhook is processed once | `provider_events UNIQUE (provider, event_id)` |
| Money movement is idempotent | `transactions.idempotency_key UNIQUE` |
| One notification per event | `notifications.dedupe_key UNIQUE` |
| Positive amounts | `CHECK (amount_minor > 0)` |

## Soft deletes keep history
- **What:** wallets, beneficiaries and rules have `deleted_at`. Past transactions keep pointing at them.
- **Why:** history and statements stay complete after something is deleted.

## Snapshots
- **What:** each split item stores `rule_snapshot` (JSONB): the rule as it was when it ran.
- **Why:** editing a rule later doesn't rewrite what happened last month.

## Migrations
- **What:** plain `.sql` files applied once each, in order, by `python -m app.migrate`.
- **Why:** simple, reviewable, and the same on local, CI and Neon.

## Indexes for the hot paths
- Partial index on pending transactions, plus indexes on `wallet_id`, `beneficiary_id`, a unique `lower(reference)`, and the email outbox (`email_status = 'PENDING'`).
