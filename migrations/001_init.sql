-- PaySplit 001_init.sql  (PostgreSQL 14+)
-- Conventions: money = BIGINT minor units (kobo); percentages = basis points (10% = 1000);
-- ledger is signed + immutable; balances are derived, never stored.

-- ---------- enums ----------
CREATE TYPE user_role        AS ENUM ('USER', 'ADMIN');
CREATE TYPE kyc_status       AS ENUM ('NOT_STARTED','IN_PROGRESS','PENDING_REVIEW','ACTION_REQUIRED','APPROVED','REJECTED','REVERIFY_REQUIRED');
CREATE TYPE token_purpose    AS ENUM ('EMAIL_VERIFY','PASSWORD_RESET');
CREATE TYPE account_type     AS ENUM ('SALARY','WALLET','PROVIDER_CASH','EXTERNAL_PAYOUT','FEES');
CREATE TYPE txn_type         AS ENUM ('SALARY_IN','WALLET_ALLOCATION','BENEFICIARY_TRANSFER','WALLET_TO_SALARY','FEE','REVERSAL');
CREATE TYPE txn_status       AS ENUM ('PENDING','SUCCESS','FAILED','REVERSED');
CREATE TYPE alloc_method     AS ENUM ('FIXED','PERCENTAGE');
CREATE TYPE rule_status      AS ENUM ('DRAFT','ACTIVE','PAUSED');
CREATE TYPE exec_trigger     AS ENUM ('AUTO','MANUAL');
CREATE TYPE exec_status      AS ENUM ('PENDING','SUCCESSFUL','PARTIALLY_COMPLETED','FAILED');
CREATE TYPE item_status      AS ENUM ('PENDING','SUCCESS','FAILED','SKIPPED_INSUFFICIENT_FUNDS','SKIPPED_OTHER');

-- ---------- identity ----------
CREATE TABLE users (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email              TEXT   NOT NULL UNIQUE CHECK (email = lower(email)),  -- normalize in app
  password_hash      TEXT   NOT NULL,
  first_name         TEXT   NOT NULL,
  last_name          TEXT   NOT NULL,
  role               user_role NOT NULL DEFAULT 'USER',
  email_verified_at  TIMESTAMPTZ,
  country            CHAR(2),
  phone              TEXT,
  expected_salary_day SMALLINT CHECK (expected_salary_day BETWEEN 1 AND 31),
  notif_prefs        JSONB NOT NULL DEFAULT '{}',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE email_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     token_purpose NOT NULL,
  token_hash  TEXT NOT NULL,                 -- store a hash, never the raw token/code
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON email_tokens (user_id, purpose);

-- Never store raw BVN/NIN: keep provider reference + masked tail only.
CREATE TABLE kyc (
  user_id          UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL,
  id_type          TEXT,                     -- BVN | NIN | PASSPORT ...
  id_masked        TEXT,                     -- e.g. *******1234
  identity_status  kyc_status NOT NULL DEFAULT 'NOT_STARTED',
  liveness_status  kyc_status NOT NULL DEFAULT 'NOT_STARTED',
  overall_status   kyc_status NOT NULL DEFAULT 'NOT_STARTED',
  provider_ref     TEXT,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- ledger ----------
-- Convention: user accounts (SALARY/WALLET) hold positive balances; the mirror side
-- lives on system accounts (PROVIDER_CASH goes negative on pay-in).
CREATE TABLE ledger_accounts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID REFERENCES users(id),     -- NULL for system accounts
  type        account_type NOT NULL,
  currency    CHAR(3) NOT NULL DEFAULT 'NGN',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- exactly one salary account per user
CREATE UNIQUE INDEX one_salary_account_per_user ON ledger_accounts (user_id) WHERE type = 'SALARY';

-- Salary account details from the provider (virtual account)
CREATE TABLE salary_accounts (
  account_id      UUID PRIMARY KEY REFERENCES ledger_accounts(id),
  user_id         UUID NOT NULL UNIQUE REFERENCES users(id),
  status          TEXT NOT NULL DEFAULT 'PENDING',   -- PENDING | ACTIVE | FAILED
  bank_name       TEXT,
  account_number  TEXT UNIQUE,
  account_name    TEXT,
  provider_ref    TEXT
);

CREATE TABLE transactions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference        TEXT NOT NULL UNIQUE,              -- user-facing reference
  idempotency_key  TEXT NOT NULL UNIQUE,              -- salary: provider event/payment ref; payout: exec_item id
  user_id          UUID NOT NULL REFERENCES users(id),
  type             txn_type NOT NULL,
  status           txn_status NOT NULL DEFAULT 'PENDING',
  amount_minor     BIGINT NOT NULL CHECK (amount_minor > 0),
  currency         CHAR(3) NOT NULL DEFAULT 'NGN',
  source_account_id UUID REFERENCES ledger_accounts(id),
  dest_account_id   UUID REFERENCES ledger_accounts(id),
  provider_ref     TEXT,
  reverses_id      UUID REFERENCES transactions(id),
  failure_reason   TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON transactions (user_id, created_at DESC);
CREATE INDEX ON transactions (user_id, type, status);

-- Signed entries. Every transaction's entries must sum to 0.
-- Payouts post entries at initiation (funds committed); failure posts a REVERSAL transaction.
CREATE TABLE ledger_entries (
  id             BIGSERIAL PRIMARY KEY,
  transaction_id UUID NOT NULL REFERENCES transactions(id),
  account_id     UUID NOT NULL REFERENCES ledger_accounts(id),
  amount_minor   BIGINT NOT NULL CHECK (amount_minor <> 0),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON ledger_entries (account_id);
CREATE INDEX ON ledger_entries (transaction_id);

-- immutable
CREATE FUNCTION forbid_ledger_mutation() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'ledger_entries are immutable'; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER ledger_entries_immutable
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();

-- balanced (checked at commit, so all legs can be inserted first)
CREATE FUNCTION check_txn_balanced() RETURNS trigger AS $$
DECLARE s BIGINT;
BEGIN
  SELECT COALESCE(SUM(amount_minor),0) INTO s FROM ledger_entries WHERE transaction_id = NEW.transaction_id;
  IF s <> 0 THEN
    RAISE EXCEPTION 'transaction % is unbalanced (sum=%)', NEW.transaction_id, s;
  END IF;
  RETURN NULL;
END; $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER ledger_balanced
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_txn_balanced();

-- balances are derived from the ledger
CREATE VIEW account_balances AS
  SELECT account_id, COALESCE(SUM(amount_minor),0)::BIGINT AS balance_minor
  FROM ledger_entries GROUP BY account_id;

-- ---------- destinations ----------
CREATE TABLE wallets (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id),
  account_id    UUID NOT NULL UNIQUE REFERENCES ledger_accounts(id),
  name          TEXT NOT NULL,
  category      TEXT NOT NULL,
  target_minor  BIGINT CHECK (target_minor > 0),     -- informational only
  description   TEXT,
  deleted_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE beneficiaries (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL REFERENCES users(id),
  name                TEXT NOT NULL,
  category            TEXT NOT NULL,
  bank_code           TEXT NOT NULL,
  bank_name           TEXT NOT NULL,
  account_number      TEXT NOT NULL,                 -- encrypt at app level; mask in API responses
  account_name        TEXT,
  narration           TEXT,
  provider_recipient  TEXT,
  deleted_at          TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- rules ----------
-- value: FIXED => kobo, PERCENTAGE => basis points (1..10000)
CREATE TABLE split_rules (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users(id),
  name           TEXT NOT NULL,
  wallet_id      UUID REFERENCES wallets(id),
  beneficiary_id UUID REFERENCES beneficiaries(id),
  method         alloc_method NOT NULL,
  value          BIGINT NOT NULL CHECK (value > 0),
  priority       SMALLINT NOT NULL CHECK (priority BETWEEN 1 AND 10),
  status         rule_status NOT NULL DEFAULT 'DRAFT',
  deleted_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((wallet_id IS NULL) <> (beneficiary_id IS NULL)),            -- exactly one destination
  CHECK (method <> 'PERCENTAGE' OR value <= 10000)
);
-- one (live) rule per destination
CREATE UNIQUE INDEX one_rule_per_wallet      ON split_rules (wallet_id)      WHERE wallet_id IS NOT NULL      AND deleted_at IS NULL;
CREATE UNIQUE INDEX one_rule_per_beneficiary ON split_rules (beneficiary_id) WHERE beneficiary_id IS NOT NULL AND deleted_at IS NULL;

-- ---------- executions ----------
-- UNIQUE(salary_txn_id): a salary payment is split exactly once, whether AUTO or MANUAL.
CREATE TABLE split_executions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id),
  salary_txn_id     UUID NOT NULL UNIQUE REFERENCES transactions(id),
  trigger           exec_trigger NOT NULL,
  status            exec_status NOT NULL DEFAULT 'PENDING',
  salary_minor      BIGINT NOT NULL CHECK (salary_minor > 0),
  allocated_minor   BIGINT NOT NULL DEFAULT 0,
  remaining_minor   BIGINT,
  triggered_by      UUID REFERENCES users(id),        -- user (manual) or admin (test pay-in)
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at      TIMESTAMPTZ
);
CREATE INDEX ON split_executions (user_id, created_at DESC);

CREATE TABLE execution_items (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  execution_id    UUID NOT NULL REFERENCES split_executions(id),
  rule_id         UUID NOT NULL REFERENCES split_rules(id),
  rule_snapshot   JSONB NOT NULL,                     -- rule + destination as it was at run time
  priority        SMALLINT NOT NULL,
  requested_minor BIGINT NOT NULL,
  available_minor BIGINT NOT NULL,
  allocated_minor BIGINT NOT NULL DEFAULT 0,
  status          item_status NOT NULL DEFAULT 'PENDING',
  reason          TEXT,
  transaction_id  UUID REFERENCES transactions(id),
  UNIQUE (execution_id, rule_id)
);

-- ---------- provider events, admin, audit, notifications ----------
CREATE TABLE provider_events (
  id            BIGSERIAL PRIMARY KEY,
  provider      TEXT NOT NULL,
  event_id      TEXT NOT NULL,
  event_type    TEXT NOT NULL,
  payload       JSONB NOT NULL,
  received_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at  TIMESTAMPTZ,
  UNIQUE (provider, event_id)                         -- dedupes replayed webhooks
);

CREATE TABLE admin_payins (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id        UUID NOT NULL REFERENCES users(id),
  user_id         UUID NOT NULL REFERENCES users(id),
  amount_minor    BIGINT NOT NULL CHECK (amount_minor > 0),
  provider_ref    TEXT UNIQUE,
  status          TEXT NOT NULL DEFAULT 'SUBMITTED',  -- SUBMITTED | CONFIRMED | FAILED
  transaction_id  UUID REFERENCES transactions(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id           BIGSERIAL PRIMARY KEY,
  actor_id     UUID REFERENCES users(id),
  action       TEXT NOT NULL,
  entity_type  TEXT,
  entity_id    TEXT,
  metadata     JSONB NOT NULL DEFAULT '{}',           -- never put PII/secrets here
  ip           INET,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_log (actor_id, created_at DESC);

CREATE TABLE notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id),
  type        TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  dedupe_key  TEXT UNIQUE,                            -- one notification per event
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON notifications (user_id, created_at DESC);

-- ---------- system accounts ----------
INSERT INTO ledger_accounts (type) VALUES ('PROVIDER_CASH'), ('EXTERNAL_PAYOUT'), ('FEES');
