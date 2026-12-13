# PaySplit: engineering catalogue

The engineering techniques used in PaySplit, grouped by layer. Each entry says **what** it is, **where** it lives in the code, **why** it matters, and gives a one-line **interview answer**.

| # | File | Layer |
|---|---|---|
| 1 | [01-architecture.md](01-architecture.md) | Backend structure and design patterns |
| 2 | [02-database-and-ledger.md](02-database-and-ledger.md) | PostgreSQL schema, constraints and the double-entry ledger |
| 3 | [03-money-correctness.md](03-money-correctness.md) | Money handling, the split engine, idempotency and concurrency |
| 4 | [04-integrations.md](04-integrations.md) | Paystack, Dojah and Brevo: adapters, webhooks, retries and fallbacks |
| 5 | [05-security-and-privacy.md](05-security-and-privacy.md) | Auth, access control, KYC gating, PII and rate limits |
| 6 | [06-background-jobs-and-notifications.md](06-background-jobs-and-notifications.md) | Scheduler, reconciliation and the email outbox |
| 7 | [07-frontend.md](07-frontend.md) | Next.js app, proxy, design system and accessibility |
| 8 | [08-testing-ci-deployment.md](08-testing-ci-deployment.md) | Tests, CI, hosting and observability |
| 9 | [09-trade-offs-and-next-steps.md](09-trade-offs-and-next-steps.md) | Choices made, their costs, and what you'd do next |

**How to use this in an interview:** pick one entry per question. Say what you did, why, and the trade-off. The "Interview answer" line in each entry is a ready-made starting sentence.
