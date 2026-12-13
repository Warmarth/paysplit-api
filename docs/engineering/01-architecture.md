# 1. Backend architecture

**Stack:** Python 3.12, FastAPI, PostgreSQL (psycopg 3), raw SQL with no ORM.

## Layered service architecture
- **What:** three layers. Routers are thin HTTP handlers, services hold the business logic, and SQL runs inside the services.
- **Where:** `app/routers/` (auth, profile, kyc, destinations, rules, records, admin, webhooks) and `app/services/` (ledger, splits, transfers, payins, kyc_flow, notify, documents).
- **Why:** routes stay readable and the money logic sits in one place, where it can be tested without HTTP.
- **Interview answer:** "Routers validate and authorise; services own the rules; the database enforces the invariants."

## Ports and adapters (hexagonal architecture)
- **What:** `PaymentProvider` and `VerificationProvider` interfaces, plus a region router (`payment_provider_for(country)`). Paystack, Dojah and Monnify are adapters behind them.
- **Where:** `app/providers/__init__.py`, `app/providers/paystack.py`, `app/services/dojah.py`, `app/services/monnify.py`.
- **Why:** the ledger, split engine and scheduler never import a vendor SDK. Changing providers, or adding another country, means adding an adapter, not rewriting the core.
- **Interview answer:** "The core depends on interfaces; vendors plug in at the edge, chosen by region."

## Pure domain function: the split engine
- **What:** `plan_split(salary, rules, available)` takes plain values and returns a plan. It has no database, network or clock.
- **Where:** `app/services/split_engine.py`.
- **Why:** the hardest business rules (priority order, percentages of the original salary, skip rather than part-pay, rounding) can be unit-tested exhaustively.
- **Interview answer:** "I kept the allocation algorithm pure so it's deterministic and trivially testable."

## Dependency injection for cross-cutting concerns
- **What:** FastAPI `Depends` supplies the database connection, the current user, the verified user, `require_role("ADMIN")`, `require_kyc_approved` and the payment provider.
- **Where:** `app/deps.py`, `app/db.py`, `app/clients.py`.
- **Why:** authorisation can't be forgotten in a handler, and tests replace providers with `app.dependency_overrides`.
- **Interview answer:** "Auth, KYC gates and providers are injected, so tests swap in fakes without monkey-patching."

## One request = one database transaction
- **What:** `get_conn` opens a pooled connection and commits when the request succeeds or rolls back when it fails.
- **Where:** `app/db.py`.
- **Why:** a request either fully happens or doesn't happen at all, so there are no half-written money movements.

## App setup (not an app factory)
- **What:** `app/main.py` creates a single module-level `app = FastAPI(...)`. A `lifespan` hook opens the pool and starts the scheduler.
- **Trade-off:** a factory (`create_app(settings)`) would make it easier to run several configs in one process; with one config it wasn't needed.

## Not the repository pattern
- **What:** services run parameterised SQL directly; there's no repository class per table.
- **Why:** money operations span several tables inside one transaction with row locks, and explicit SQL keeps that visible and reviewable.
- **Interview answer:** "With around 15 tables and transaction-heavy flows, explicit SQL in services was clearer than a repository layer. At scale I'd add SQLAlchemy Core or repositories."
