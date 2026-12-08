# PaySplit API (FastAPI + Postgres)

## Setup
```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # set DATABASE_URL and JWT_SECRET
python -m app.migrate           # applies migrations/*.sql once each
uvicorn app.main:app --reload   # docs at /docs
```

## Tests (need a real Postgres; the ledger triggers are part of what is tested)
```bash
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/paysplit_test pytest
```
Warning: tests DROP and recreate the `public` schema of that database. Use a throwaway DB.

## Design notes
- Money is integer kobo. The ledger is signed, balanced (DB deferred trigger), immutable, and balances are derived.
- `post_transaction` is idempotent on `idempotency_key` and row-locks accounts to block overdrafts.
- Auth: HTTP-only cookie JWT, argon2 hashing, keyed-hash 6-digit codes (15 min, single use), rate limits,
  no account enumeration, audit log for auth events.
- Frontend: proxy `/api/*` to this service via Next.js rewrites so the cookie is first-party.
- Admin users are created by script (Day 4); `POST /auth/admin/login` already enforces role.
