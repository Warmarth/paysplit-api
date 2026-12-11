# Tool choices and why

Constraints that drove every choice: **free tier only**, **real sandboxes (no mocks)**, a **one-week timebox**, and a
product where **money correctness and auditability** matter more than anything else.

## Languages and frameworks

| Tool | Used for | Why |
|---|---|---|
| **Python 3.12 + FastAPI** | API | Typed request models (Pydantic) give input validation and an **OpenAPI contract for free**, which the scope calls the backbone of the project. Sync handlers with explicit DB transactions keep money code easy to reason about. |
| **PostgreSQL** (psycopg 3, raw SQL) | Data + ledger | Money rules are enforced **in the database**, not only in code: a deferred constraint trigger rejects unbalanced transactions, another makes ledger entries immutable, `UNIQUE` constraints make webhooks, salary credits and splits idempotent, and row locks prevent overdrafts. Raw SQL (no ORM) keeps every query visible and reviewable. |
| **Next.js 15 (App Router) + TypeScript** | Web app | One framework for routing and a **same-origin proxy** (`rewrites`) so the session cookie is first-party and no API URL or secret ships to the browser. TypeScript catches API-shape mistakes at build time. |
| **Tailwind CSS v4** | Styling | Fast to build a consistent design system (brand tokens in `globals.css`), with visible focus styles and reduced-motion support. |
| **SWR** | Data fetching | Caching, revalidate-on-focus and polling for pending splits and transfers, with very little code. |
| **lucide-react** | Icons | Free and tree-shakable. Icons are always `aria-hidden` next to text labels. |

## Sandboxes and providers

| Tool | Used for | Why |
|---|---|---|
| **Paystack (test mode)** | Dedicated virtual (salary) accounts, bank list, account-name resolve, transfer recipients, transfers, transfer webhooks, hosted checkout for admin pay-ins | Nigerian-native, free test mode, and one provider covers both pay-in and payout. Its transfer `reference` is enforced unique, which gives provider-side idempotency on top of ours. Signed webhooks (HMAC-SHA512) let me confirm money only from the provider's record of truth. |
| **Dojah (sandbox)** | BVN/NIN lookup + selfie match + liveness | One API covers both mandatory KYC stages for Nigeria, with a free sandbox. It sits behind a provider-independent KYC state machine (`NOT_STARTED … APPROVED / REVERIFY_REQUIRED`), so another region's adapter can plug in. |
| **Monnify (sandbox)** | Alternative salary-account rail (kept, not default) | Built first. Kept behind the same port to show the payment rail is swappable. |
| **Resend / Brevo** | Transactional email | Free tiers with simple HTTP APIs. The sender is chosen by whichever key is set, so either works. Sent through an outbox so a provider outage only delays mail. |

## Hosting and operations

| Tool | Used for | Why |
|---|---|---|
| **Neon** | Managed Postgres | Free, serverless Postgres 16 with branching. Same engine as local and CI, so the triggers behave identically. |
| **Render** | API hosting | Free Python web service, Blueprint (`render.yaml`) for reproducible config, health checks, generated secrets. |
| **Vercel** | Web hosting | Free, first-class Next.js support. The `/api` rewrite runs at the edge. |
| **GitHub Actions** | CI (pytest against real Postgres, TypeScript check, production build) and a 15-minute cron | Free. The cron wakes the free Render instance so transfer reconciliation and reminders run even when nobody is using the app. |
| **Sentry** (optional, free) | Error tracking | Enabled by setting `SENTRY_DSN`. `send_default_pii=False`. |
| **Structured JSON logs + request IDs** | Observability | Every request logs method, path, status and latency with an `X-Request-ID`, never bodies or PII. |
| **pytest** | Tests | 107 tests, including an end-to-end money flow: the PRD's ₦600k example, insufficient funds, replayed webhooks, failed/reversed transfers, reconcile-before-retry, double-run guards, ownership isolation, and statements reconciling with the ledger. |
| **ReportLab** | PDF receipts and statements | Pure-Python and free, so it needs no headless browser on a free host. |

## Key trade-offs

- **Split trigger = confirmed salary, not the calendar.** The PRD forbids splitting because a date arrived, so "automatic" means
  "when Paystack confirms the salary". The expected date only drives the dashboard and reminders. Provider webhook retries
  give missed-run recovery, and `UNIQUE(salary_txn_id)` guarantees one split per salary.
- **Beneficiary transfers commit in the ledger first, then call the provider after commit.** The funds can't be double-allocated
  while the bank decides, and a failure is undone by a REVERSAL entry rather than by editing history.
- **In-process scheduler + advisory lock instead of a queue service.** No free managed queue was needed. The lock makes it
  single-flight, and every step is idempotent, so a missed or duplicated tick is harmless.
- **Admin test pay-in through Paystack checkout.** Paystack test mode can't fund a virtual account through the API. Checkout still
  produces a real signed `charge.success` webhook, so the demo uses the same confirmation path as production; nothing is credited
  from the admin's click alone.
