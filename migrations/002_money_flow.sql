-- PaySplit 002: columns the split / transfer / notification flows need.

-- Traceability: every money movement links back to its split, rule and destination.
ALTER TABLE transactions
  ADD COLUMN description     TEXT,
  ADD COLUMN wallet_id       UUID REFERENCES wallets(id),
  ADD COLUMN beneficiary_id  UUID REFERENCES beneficiaries(id),
  ADD COLUMN execution_id    UUID REFERENCES split_executions(id),
  ADD COLUMN rule_id         UUID REFERENCES split_rules(id),
  ADD COLUMN fee_minor       BIGINT NOT NULL DEFAULT 0 CHECK (fee_minor >= 0),
  ADD COLUMN attempts        INT NOT NULL DEFAULT 0,          -- provider send attempts (recorded before each call)
  ADD COLUMN last_attempt_at TIMESTAMPTZ,
  ADD COLUMN is_test         BOOLEAN NOT NULL DEFAULT false;  -- admin-initiated test pay-ins
CREATE INDEX ON transactions (status, type) WHERE status = 'PENDING';
CREATE INDEX ON transactions (wallet_id) WHERE wallet_id IS NOT NULL;
CREATE INDEX ON transactions (beneficiary_id) WHERE beneficiary_id IS NOT NULL;
CREATE UNIQUE INDEX transactions_reference_lower ON transactions (lower(reference));

ALTER TABLE beneficiaries ADD COLUMN account_name_verified BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX ON beneficiaries (user_id) WHERE deleted_at IS NULL;
CREATE INDEX ON wallets (user_id) WHERE deleted_at IS NULL;
CREATE INDEX ON split_rules (user_id) WHERE deleted_at IS NULL;

-- Email outbox: NULL = in-app only, PENDING = to send, SENT / FAILED once tried.
ALTER TABLE notifications ADD COLUMN email_status TEXT, ADD COLUMN emailed_at TIMESTAMPTZ;
CREATE INDEX ON notifications (created_at) WHERE email_status = 'PENDING';

ALTER TABLE admin_payins ADD COLUMN authorization_url TEXT, ADD COLUMN reference TEXT UNIQUE;
