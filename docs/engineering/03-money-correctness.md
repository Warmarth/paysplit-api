# 3. Money correctness, idempotency and concurrency

## Integer kobo, never floats
- **What:** all amounts are `BIGINT` kobo. Percentages are basis points (10% = 1000). Monnify's naira amounts are parsed with `Decimal` and rejected if they have fractional kobo. The UI formats money with integer maths only (`web/lib/format.ts`).
- **Interview answer:** "Floats can't represent 0.1 exactly, so money is integers end to end."

## Split algorithm (PRD FR-15/19)
- **Where:** `app/services/split_engine.py`, `app/services/splits.py`.
- **Rules:**
  - Strict priority order (1 first); ties go to the earlier-created rule.
  - Percentages are calculated on the **original salary**.
  - A rule that can't be fully funded is **skipped, never part-paid**, and later rules still run.
  - Amounts are rounded down, so the app can't over-allocate; leftover kobo stays in the salary account.
  - The plan is capped by the salary account's **current ledger balance**.
- **Statuses:** SUCCESSFUL, PARTIALLY_COMPLETED, FAILED or PENDING, worked out from the items.
- **Worked example:** ₦600k salary → 10% tithe ₦60k, Mum ₦100k, Brother ₦50k, Savings ₦200k → ₦190k left (covered by a test).

## "Never twice" guarantees
| Risk | Guard | Where |
|---|---|---|
| Webhook replayed | `provider_events UNIQUE(provider, event_id)`; salary credit keyed on the provider reference | `routers/webhooks.py`, `services/payins.py` |
| Salary split twice (AUTO vs Run Now vs retry) | `UNIQUE(salary_txn_id)` plus a per-user row lock (`SELECT … FOR NO KEY UPDATE`) | `services/splits.py` |
| Double-click "move to salary" | client sends one idempotency key per confirmation screen | `routers/destinations.py` |
| Beneficiary paid twice | PaySplit reference is sent as Paystack's transfer reference (Paystack rejects duplicates), plus reconcile before retry | `services/transfers.py` |
| Run Now on the wrong salary | confirm names a specific `salary_transaction_id` from the preview | `routers/rules.py` |

## Concurrency control
- **Row locks** on the user (`FOR NO KEY UPDATE`) serialise splits per user without blocking foreign-key checks.
- Ledger accounts are locked in a stable order and balances re-checked inside the transaction, so there are **no overdrafts**.
- `FOR UPDATE SKIP LOCKED` lets several workers process pending transfers and emails without stepping on each other.

## Commit first, then call the provider
- **What:** a beneficiary transfer's ledger entries are posted as PENDING inside the split transaction. The Paystack call happens **after commit** (background task), and money only leaves when the split is durably recorded.
- **Why:** a crash can't leave a payment sent with no record, or a record with money double-committed.

## Reversal, not edit
- **What:** a failed or reversed transfer posts a REVERSAL transaction that returns the money to the salary account. The original is marked FAILED or REVERSED. Final states never move backwards (a late "success" after "failed" is ignored).

## Statements reconcile
- **What:** before rendering, the statement asserts `opening + money in − money out = closing` against the ledger.
- **Where:** `app/services/documents.py`.
