# PaySplit

PaySplit routes a salary into savings wallets and transfers to other people, using rules the user sets up once.
Each verified user gets a dedicated salary account. When salary lands there, PaySplit runs the user's active
rules in priority order, keeps the remainder in the salary account, and records every naira in a double-entry ledger.

| | |
|---|---|
| **Live app** | https://paysplitapp.vercel.app |
| **Demo video** | [Watch on Google Drive](https://drive.google.com/file/d/1eg1_PnbIs8n5KMqsZZspzAxX9hEuEQiv/view?usp=sharing) |
| **Tool choices** | [docs/TOOLS.md](https://github.com/Warmarth/paysplit-api/blob/main/docs/TOOLS.md) |
| **API docs** | https://paysplit-api-v12z.onrender.com/docs (free tier: first load after idle can take about a minute) |

- **API:** FastAPI + PostgreSQL (`app/`), OpenAPI at `/docs` (exported to [`docs/openapi.json`](docs/openapi.json))
- **Web:** Next.js 15 + Tailwind (`web/`), user app + admin console
- **Integrations (all real sandboxes):** Paystack test mode (virtual accounts, bank lookup, transfers, webhooks, checkout),
  Dojah sandbox (BVN/NIN + selfie match + liveness), Resend/Brevo (email)
- **Tool choices and reasoning:** [`docs/TOOLS.md`](docs/TOOLS.md)

---

## Run it locally

Requirements: Python 3.12+, Node 20+, PostgreSQL 14+.

```bash
# API
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env              # set DATABASE_URL, JWT_SECRET, PAYSTACK_SECRET_KEY, DOJAH_*, BREVO_API_KEY, EMAIL_FROM
python -m app.migrate             # applies migrations/*.sql once each
uvicorn app.main:app --reload     # http://localhost:8000/docs

# Web (second terminal)
cd web
cp .env.example .env.local        # API_URL=http://localhost:8000
npm install && npm run dev        # http://localhost:3000

# An admin (admins can't self-register)
ADMIN_PASSWORD='Str0ngAdminPass' python -m scripts.create_admin admin@example.com Ada Admin
```

Without an email key, verification codes are printed in the API log (dev only).

To mark an email verified by hand, or to create a ready-to-use test user (for example while email is down):
```bash
python -m scripts.verify_email someone@example.com
DEMO_PASSWORD='Str0ngPassw0rd1' python -m scripts.verify_email someone@example.com --create First Last
```
To run these against the live database from your laptop (Render's Shell is paid-only), put the Neon URL in front:
`DATABASE_URL='<neon-url>' JWT_SECRET=x python -m scripts.create_admin …`

**Email with Brevo:** use an *API* key (API keys tab, not SMTP), verify the sender address, set
`EMAIL_FROM='PaySplit <that-address>'`, and turn off **Security → Authorised IPs** blocking, because Render has no fixed IP.

### Tests

```bash
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/paysplit_test pytest      # 109 tests
cd web && npx tsc --noEmit && npm run build
```
### Reviewers

**Reviewer access (sandbox only):** 
```
admin login `reviewer@yourmail.com` / `Str0ngPassw0rd1`.
Users sign up on the live app; 
KYC test numbers are BVN `22222222222` or NIN `70123456789`.
All money is Paystack test mode.
```


The tests run against a real Postgres, because the database triggers (balanced, immutable ledger) are part of what is tested.
**They DROP and recreate the `public` schema of that database**, so use a throwaway one. CI runs both suites on every push.

---

## Deploy (all free tiers)

| Piece | Host | Notes |
|---|---|---|
| Database | **Neon** | Copy the pooled connection string, add `?sslmode=require` |
| API | **Render** (Blueprint: `render.yaml`) | Runs migrations on start; health check `/health` |
| Web | **Vercel** (root directory `web`) | Env `API_URL=https://<render-app>.onrender.com` |
| Webhooks | Paystack dashboard → Settings → API Keys & Webhooks | `https://<render-app>.onrender.com/webhooks/paystack` |
| Scheduler | GitHub Actions cron in `ci.yml` | Calls `POST /internal/tick` every 15 min (secrets `API_URL`, `CRON_SECRET`) so a sleeping free instance still reconciles transfers |

On Render set `FRONTEND_ORIGIN` to the Vercel URL, plus your `PAYSTACK_SECRET_KEY`, `DOJAH_APP_ID`, `DOJAH_SECRET_KEY`,
`BREVO_API_KEY`, `EMAIL_FROM` and `DATABASE_URL`. `JWT_SECRET` and `CRON_SECRET` are generated.

---

## How it works

```
 Employer / admin test pay-in
            │  (Paystack charge.success, HMAC-SHA512 signed)
            ▼
 /webhooks/paystack ─► provider_events (dedupe) ─► credit_salary ─► ledger: PROVIDER_CASH → SALARY
                                                        │
                                                        ▼
                                         splits.execute (AUTO, once per salary payment)
                                     ┌──────────────────┴──────────────────┐
                           wallet rule: SALARY → WALLET          beneficiary rule: SALARY → EXTERNAL_PAYOUT
                           (internal, settles at once)            (PENDING; sent to Paystack after commit)
                                                                           │
                                         transfer.success ◄── Paystack ──► transfer.failed / reversed
                                         (mark SUCCESS)                    (REVERSAL: money back to SALARY)
```

### Money correctness
- **Integer kobo everywhere.** Percentages are basis points (10% = 1000). Paystack amounts are already kobo; Monnify
  naira amounts are parsed as `Decimal` and rejected if they contain fractional kobo. The UI formats with integer maths only.
- **Double-entry ledger.** Every transaction's signed entries sum to zero, checked in Python and by a deferred Postgres
  constraint trigger. Entries can't be updated or deleted (trigger). Balances are always derived (`SUM`), never stored.
  Statements assert `opening + in − out = closing` against the ledger before rendering.
- **No overdrafts.** Salary and wallet accounts are row-locked in a stable order and re-checked inside the transaction.
- **Allocation rules (PRD FR-15/19).** Strict priority order (1 first). Equal priorities go to the earlier-created rule.
  Percentages use the original salary. A rule that can't be fully funded from what's left is skipped and recorded
  with the requested and available amounts, never partly paid. Later rules still run. Percentages are floored, so
  rounding can never over-allocate; leftover kobo stays in the salary account. Active percentage rules can't exceed 100%.

### Never twice
- **Webhooks:** stored once per `(provider, event_id)`. The salary credit's idempotency key is the provider reference,
  so a replayed event can't credit twice.
- **Splits:** `split_executions.salary_txn_id` is `UNIQUE`, and execution takes a per-user row lock, so AUTO, Run Now
  and webhook retries can't split the same salary twice. Run Now previews first and confirms against a specific salary payment.
- **Transfers:** the PaySplit transaction reference is sent as Paystack's transfer reference (Paystack rejects duplicates).
  The attempt is recorded *before* calling Paystack. If the outcome is unknown (timeout/5xx), the next attempt first asks
  Paystack what happened (reconcile-before-retry) and never blindly resends. A clear 4xx rejection or a `transfer.failed`/`reversed`
  webhook posts a REVERSAL that returns the money to the salary account. History is never edited.
  Final states don't regress (a late `success` after `failed` is ignored).
- **Wallet → salary moves:** the client sends one idempotency key per confirmation screen.

### Scheduling
"Automatic on a pay cycle" is **triggered by the confirmed salary**, not by the calendar (PRD FR-08 forbids splitting just
because the expected date arrived). If the split fails, the whole webhook rolls back and Paystack's retry re-runs it; that's
the missed-run recovery. A background scheduler (thread + Postgres advisory lock, so it's single-flight across instances) reconciles pending
transfers, flushes the email outbox, sends "salary expected tomorrow" reminders and monthly summaries. On free hosting a
GitHub Actions cron wakes it every 15 minutes.

### Security
- HTTP-only, `Secure`, `SameSite=Lax` cookie JWT. The web app proxies `/api/*` to the API, so the cookie is first-party
  and **no API URL or secret ever reaches the browser**.
- argon2 password hashing; constant-time login (dummy hash) with no account enumeration; keyed-hash 6-digit codes (15 min, single use).
- Rate limits on auth, KYC, lookups, Run Now, statements and admin pay-ins. New-network sign-in and password-change alerts.
- Authorization: every query is scoped to the signed-in user. Admin routes require `role=ADMIN`, and admins are created only by script.
  **KYC is enforced on the backend** for activating rules, running splits and moving money; unverified users can still configure drafts.
- PII: the full BVN/NIN and the selfie are never stored (masked tail only). Beneficiary account numbers are masked in every response.
  Logs are structured JSON without bodies or PII. Validation errors never echo input.
- Webhooks are HMAC-SHA512 verified over the raw body, and refused outright if the secret isn't configured.
- An audit log records logins, KYC, rule changes, money movement, statement downloads, admin views and pay-ins.

### Provider-agnostic core
`app/providers/__init__.py` defines `PaymentProvider` and `VerificationProvider` ports plus a region router.
`app/providers/paystack.py` is the payment adapter, and Dojah is the Nigerian verification adapter (Monnify is kept as an alternative
salary-account rail). The split engine (`services/split_engine.py`) is pure. The ledger, splits and scheduler never import a vendor SDK.

### Notifications
In-app notifications plus an **email outbox**: rows are written in the same transaction as the event, and emails are sent after
commit (and retried by the scheduler). A rolled-back event never sends an email, and an email outage only delays delivery.
Events covered: welcome, verification result, salary received, split completed/partial/failed, insufficient funds, transfer
receipt, transfer failed, new sign-in, password changed, salary-expected reminder and monthly summary. Users can switch off
optional emails; security and failure alerts are always sent.

---

## Demo walkthrough (sandbox)

1. Register → verify email → add country (Nigeria) and phone.
2. KYC: a Dojah sandbox BVN/NIN with a camera selfie (with `KYC_NAME_MATCH=false` for sandbox identities). On approval a
   Paystack test virtual account is created and shown with a copy button.
3. Create wallets (Savings ₦200k target, Tithe) and beneficiaries (bank lookup resolves the account name), then rules:
   Tithe 10% (P1), Mum ₦100,000 (P2), Brother ₦50,000 (P3), Savings ₦200,000 (P4). Activate them.
4. Admin console (`/admin/login`) → pick the user → **Test salary pay-in** ₦600,000 → pay on Paystack checkout with a test card.
5. Paystack's signed webhook credits the salary and the split runs: ₦60k + ₦200k to wallets, ₦100k + ₦50k transferred,
   ₦190k remains. Watch the admin run page and the user's dashboard, history, receipts and PDF/CSV statement update.
6. Pay in ₦150,000 to see skipped rules (`PARTIALLY_COMPLETED`), or try Run Now for salary that arrived before rules were active.

## Known limits / next steps
- Paystack test mode can't pay into a virtual account through the API, so the admin pay-in uses Paystack checkout; it still
  exercises the real signed `charge.success` webhook path.
- Only the Nigerian KYC adapter is implemented. International users can configure but not verify (shown clearly in the UI).
- MFA, an encryption-at-rest wrapper for beneficiary account numbers, and statement period presets are not built yet.
