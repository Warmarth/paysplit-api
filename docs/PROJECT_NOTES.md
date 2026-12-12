# PaySplit — project notes

Everything from our working session in one place: how the backend is built, how the screens compare with Figma, the gaps in the PRD, how to test, and the setup gotchas we hit.

---

## 1. How the backend is built (interview answers)

**Framework:** FastAPI (Python 3.12) with PostgreSQL, using psycopg 3 and raw SQL. There's no ORM.

**Not an app factory.** `app/main.py` creates one module-level `app = FastAPI(...)`. A `lifespan` hook opens the database pool and starts the background scheduler.

**Not the repository pattern.** There's no separate repository layer; the services run SQL directly. The style is:

| Layer | Where | What it does |
|---|---|---|
| Routers (HTTP layer) | `app/routers/` | Thin. Validate input with Pydantic models and get the DB connection, signed-in user, admin role and KYC check through FastAPI dependency injection (`app/deps.py`). |
| Services (business logic) | `app/services/` | Ledger, splits, transfers, pay-ins, KYC, notifications, statements. |
| Ports and adapters ("hexagonal") | `app/providers/` | `PaymentProvider` and `VerificationProvider` interfaces, plus a region router. Paystack, Dojah and Monnify are adapters, so the core never imports a vendor. |
| Pure domain logic | `app/services/split_engine.py` | Plans a split with no database or network, so it's easy to unit test. |
| Database rules | `migrations/*.sql` | Postgres enforces the money rules itself (see below). |

**Patterns worth naming in an interview:**
- **Double-entry ledger.** Every transaction's entries sum to zero, enforced by a Postgres trigger. Entries can't be edited or deleted, and balances are always calculated, never stored.
- **Integer kobo.** Money is never a float. Percentages are basis points (10% = 1000).
- **Idempotency keys and UNIQUE constraints.** A webhook replay can't credit twice, a salary payment can't be split twice, and a "move to salary" click can't run twice.
- **Reconcile before retry.** A transfer with an unknown outcome is checked with Paystack before anything is resent.
- **Reversal instead of edit.** A failed transfer is undone by a new REVERSAL entry; history is never changed.
- **Email outbox.** Notifications are written in the same transaction and emailed after commit, so a rolled-back event never sends an email.
- **Background scheduler with a Postgres advisory lock.** It runs as one instance at a time, even across servers.
- **Webhook security.** HMAC-SHA512 signature over the raw body, and every event is stored once.
- **Each request is one database transaction**, committed by the `get_conn` dependency.

**Tests:** 109 pytest tests against a real Postgres, including the end-to-end money flow. They run in GitHub Actions on every push.

**Frontend:** Next.js 15 (App Router) with TypeScript, Tailwind v4 and SWR. `/api/*` is proxied to FastAPI, so the login cookie stays first-party and no secrets reach the browser.

---

## 2. Figma vs the live app

About 60 web screens in 14 sections. Only the screens marked ✓ were compared side by side with the design; the rest use the same style (colours, Inter font, top menu, cards, tables) but weren't checked screen by screen.

| Figma section | Figma screens | Live page | Status |
|---|---|---|---|
| Landing page | [Landing page](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6239-53804) | — | Not built (app opens on login) |
| Authentication | [Login](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6016-25416) ✓ · [Sign up](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6016-25789) · [Forgot password](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6016-26064) · [Verify email / reset](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6026-26835) | [/login](https://paysplitapp.vercel.app/login) · [/register](https://paysplitapp.vercel.app/register) · [/forgot-password](https://paysplitapp.vercel.app/forgot-password) · [/verify-email](https://paysplitapp.vercel.app/verify-email) | Login matched; others share the same modal style |
| KYC | [Profile basics](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6096-31261) ✓ · [Identity](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6101-32131) · [Step](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6517-12778) · [Step](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6101-32361) · [Liveness](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6101-32605) · [Result](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6412-10465) · [Modal](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6101-33210) | [/onboarding](https://paysplitapp.vercel.app/onboarding) | Layout matched (stepper + form); inner steps in same style |
| Dashboard | [Main](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6003-23263) ✓ · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6170-43282) · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6170-43778) · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6517-11974) · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6510-11399) · [Modal](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6170-43191) · [Modal](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6170-44337) · [Financial panel](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6510-10395) | [/dashboard](https://paysplitapp.vercel.app/dashboard) | Main matched; variants/modals not individually checked |
| Setup checklist | [Step 1](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6113-34494) ✓ · [Step 2](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6138-36796) · [Step 3](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6142-38264) · [Step 4](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6148-38951) · [Step 5](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6156-39916) · [Step 6](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6142-37575) | [/dashboard](https://paysplitapp.vercel.app/dashboard) (checklist card) | Different: built as a checklist card, not the 5-step pop-up wizard |
| Split Rules | [List](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6057-29667) ✓ · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6170-42046) · [Add rule modal](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6170-42536) · [Edit rule modal](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6170-42779) · [Panel](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6170-43021) | [/rules](https://paysplitapp.vercel.app/rules) · [/rules/new](https://paysplitapp.vercel.app/rules/new) | List matched; add/edit is a page, not a pop-up |
| Transactions | [List](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6049-27749) ✓ · [Receipt](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6170-44388) · [Modal](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6517-13016) | [/transactions](https://paysplitapp.vercel.app/transactions) · /transactions/[id] | List matched; receipt is a detail page + PDF |
| My Wallet / Destinations | [Wallets](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6049-28190) ✓ · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6451-13405) · [Create wallet](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6170-44876) · [Modal](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6170-45279) · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6239-54200) · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6451-14445) · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6245-55273) · [Modal](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6245-55671) | [/destinations](https://paysplitapp.vercel.app/destinations) · [/wallets/new](https://paysplitapp.vercel.app/wallets/new) · /wallets/[id] | Wallets tab matched; create/detail pages in same style |
| Profile & Settings | [Settings](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6187-45479) · [Card](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6412-11313) | [/settings](https://paysplitapp.vercel.app/settings) | Not checked against design |
| Analytics | [Analytics](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6211-49392) | — | Not built |
| Admin login | [Admin login](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6640-7833) | [/admin/login](https://paysplitapp.vercel.app/admin/login) | Same modal style as user login |
| Admin overview | [Overview](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6464-17770) ✓ | [/admin](https://paysplitapp.vercel.app/admin) | Matched |
| Manage Users | [List](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6464-19586) · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6497-6526) · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6560-14249) · [User detail](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6560-15035) · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6560-16571) · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6634-6464) · [Variant](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6640-8085) | [/admin/users](https://paysplitapp.vercel.app/admin/users) · /admin/users/[id] | List in same style; detail/pay-in screens not checked |
| Admin settings | [Settings](https://www.figma.com/design/xXr5kGrv1qdEWlURD1p6Uu/PaySplit--Copy-?node-id=6464-20118) | [/admin/settings](https://paysplitapp.vercel.app/admin/settings) | Not checked against design |

**Landing page (added after this table was made):** built from the Figma hero (frame 6239:53804) and now the site's home page. Deliberate differences:
- The app store badges say "Coming soon", because there's no mobile app.
- "Blog" became "How it works", because there's no blog.
- Contact goes to the GitHub repo.
- The laptop picture is drawn in code (it shows the real dashboard), because Figma images can't be downloaded here.

**Still different from Figma:** Analytics isn't built. The setup checklist is a card instead of the pop-up wizard, and adding or editing a rule happens on a page instead of in a pop-up.

---

## 3. Gaps the PRD didn't cover (and what was decided)

| # | Gap | Decision in this build |
|---|---|---|
| 1 | The scope asks for an automatic monthly split, but the PRD (FR-08) forbids splitting just because the date arrived | The split runs when the salary is confirmed; the expected date only drives reminders |
| 2 | More than one payment in a month (bonus, second salary) | Each confirmed payment is split once, on its own |
| 3 | Rounding fractions of a kobo | Rounded down; the leftover stays in the salary account, so the app never over-allocates |
| 4 | Who pays Paystack's transfer fees | Not decided. There's a `fee_minor` field, but no fee is charged yet |
| 5 | Retry limits for failed transfers | Check with Paystack before retrying, give up after 5 attempts, then refund with a reversal |
| 6 | Deleting a wallet or beneficiary that has a rule | Its rule is removed too and history is kept; a wallet must be empty first |
| 7 | Fixed amounts above the salary, or percentages above 100% | Active percentages are capped at 100%; rules that can't be fully paid are skipped, never part-paid |
| 8 | Run Now racing an automatic split | One split per salary payment (database UNIQUE) plus a per-user lock |
| 9 | Users outside Nigeria | They can set things up but can't verify, and the UI says so |
| 10 | Testing pay-ins without real money (Paystack test mode can't fund a virtual account) | Paystack test checkout, plus a sandbox-only salary account fallback |
| 11 | Email provider as a single point of failure | Outbox with retries; a server-shell script verifies a user by hand |
| 12 | Account deletion (Nigeria's data protection law, NDPR) | Not built. Data export exists |

---

## 4. Testing checklist (live site)

1. **Sign-up and login:** a weak password is blocked, the email code arrives, a wrong password gives a generic error, and password reset works.
2. **KYC:** Nigeria plus phone, then Dojah sandbox BVN `22222222222` (11 twos) and a selfie in good light. On approval a salary account number appears. Before approval, activating a rule is blocked but saving a draft works.
3. **Destinations and rules:** wallets with targets; a beneficiary whose account name fills in by itself (or a typed name in sandbox); rules Tithe 10% (P1), Mum ₦100k (P2), Brother ₦50k (P3), Savings ₦200k (P4). A second rule for the same destination is refused, and so are percentages above 100%.
4. **Admin pay-in:** `/admin/login` → Manage Users → **Pay salary** ₦600,000 → Paystack checkout → card `4084 0840 8408 4081`, any future expiry, CVV `408`, PIN `0000` / OTP `123456` if asked. If it stays "Waiting for Paystack", click **Check payment status with Paystack**. Expected result: ₦60k + ₦200k to wallets, ₦100k + ₦50k transfers, ₦190k left.
5. **Records:** the dashboard, split history, transactions, receipt PDF and statement PDF/CSV all agree.
6. **Insufficient funds:** pay in ₦150,000 and the split shows *Partially completed*, with skipped rules.
7. **Mobile and isolation:** layouts work on a phone, and two users can't see each other's data.

---

## 5. Setup notes and gotchas we hit

**Live URLs:** web `https://paysplitapp.vercel.app` (use the Domains link from Vercel's project overview), API `https://paysplit-api-v12z.onrender.com`.

**Render free tier:**
- The server sleeps when idle, so the first request can take 30–60 s. Open `/health` a minute before a demo.
- The Shell tab is paid-only, so run scripts from your laptop against the Neon database instead.

**Create an admin:**
```bash
DATABASE_URL='<neon-url>' JWT_SECRET=x ADMIN_PASSWORD='YourStr0ngPass1' python -m scripts.create_admin you@example.com First Last
```

**Verify a user's email by hand, or create a test user:**
```bash
DATABASE_URL='<neon-url>' JWT_SECRET=x python -m scripts.verify_email someone@example.com
DATABASE_URL='<neon-url>' JWT_SECRET=x DEMO_PASSWORD='Str0ngPassw0rd1' python -m scripts.verify_email someone@example.com --create First Last
```

**Brevo email:**
- Use an **API key** (API keys & MCP tab), not an SMTP key.
- Turn off **Security → Authorised IPs** blocking, because Render has no fixed IP.
- Verify the sender address.
- `EMAIL_FROM` = `PaySplit <verified@address>`.

**Paystack (Test mode):** Test Webhook URL = `https://paysplit-api-v12z.onrender.com/webhooks/paystack`. If transfers fail, the test balance is empty; the money is refunded automatically.

**KYC strictness (Render environment):**
- `KYC_SELFIE_THRESHOLD=50`
- `KYC_MIN_LIVENESS=40`
- `KYC_NAME_MATCH=false`

These are for the sandbox demo only.

**Sandbox fallbacks (only with an `sk_test_` key):** a "PaySplit Test Account (sandbox)" salary account (number starts with `99`) if Paystack can't open a virtual account, and a typed beneficiary name, saved as unverified, if the bank lookup is rate-limited.

**Git:** run `git config pull.rebase true` once. If your local copy diverges and you don't need your local commit: `git reset --hard origin/main`.

---

## 6. Other docs in the repo

- `README.md`: setup, deploy, architecture, money correctness, security
- `docs/TOOLS.md`: tool choices and why
- `docs/DEMO_SCRIPT.md`: the 4½-minute video script
- `docs/openapi.json`: the API contract
