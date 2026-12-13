# 8. Testing, CI, deployment and observability

## Tests (pytest, 110)
- Run against a **real Postgres**, because the database triggers are part of what's tested.
- **End-to-end money flow:**
  - the PRD ₦600k example and insufficient funds;
  - webhook replay, and failed/reversed transfers with refunds;
  - reconcile-before-retry, and the Run Now double-run guard;
  - one rule per destination and the percentage cap;
  - idempotent wallet moves and ownership isolation;
  - statements reconciling with the ledger;
  - admin pay-in by webhook *and* by reconciliation;
  - sandbox fallbacks (and proof they're off in live mode).
- **Unit tests:** split engine ordering, rounding, caps and immutability of inputs.
- **Fakes, not mocks:** `FakePayments`, `FakeDojah` and `FakeMonnify` implement the provider interfaces and are injected with `dependency_overrides`.
- **Where:** `tests/`.

## CI (GitHub Actions)
- On every push: pytest against a Postgres 16 service container, plus `tsc --noEmit` and `next build` for the web app.
- A scheduled job wakes the API every 15 minutes (the scheduler tick).
- **Where:** `.github/workflows/ci.yml`.

## Deployment (free tiers)
- **Neon** Postgres, **Render** API (Blueprint `render.yaml`; migrations run on start; `/health` check; `--proxy-headers` so rate limits see real client IPs), **Vercel** web (root `web`).
- Secrets live only in Render and Vercel env vars; `.env.example` files document them.

## Observability
- **Structured JSON logs** with a request ID (`X-Request-ID`), method, path, status and latency, without bodies or PII.
- **Sentry**, optional, with `send_default_pii=False`.
- Clear operational log lines for email and provider failures.

## Docs
- `README.md` (setup, deploy, architecture), `docs/TOOLS.md` (tool choices), `docs/DEMO_SCRIPT.md`, `docs/PROJECT_NOTES.md`, `docs/openapi.json` (API contract).
