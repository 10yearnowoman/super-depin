-- Additive schema for new Cloudflare Pages submissions. Existing local SQLite records are not imported.
CREATE TABLE IF NOT EXISTS assessment_submissions (
  submission_id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL UNIQUE,
  submission_key TEXT NOT NULL UNIQUE,
  access_code_digest TEXT NOT NULL UNIQUE,
  record_cipher TEXT NOT NULL,
  instrument_version TEXT NOT NULL,
  consent_version TEXT NOT NULL,
  consent_at INTEGER NOT NULL,
  submitted_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS assessment_submitted_at ON assessment_submissions(submitted_at DESC);

CREATE TABLE IF NOT EXISTS assessment_access_audit (
  audit_id TEXT PRIMARY KEY,
  event TEXT NOT NULL,
  submission_id TEXT,
  actor_kind TEXT NOT NULL CHECK(actor_kind IN ('student','employee')),
  actor_id TEXT,
  corp_id TEXT,
  occurred_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS assessment_audit_employee_time ON assessment_access_audit(corp_id,actor_id,occurred_at DESC);

-- The unauthenticated student endpoint accepts fresh submissions; idempotency alone cannot limit random UUID spam.
CREATE TABLE IF NOT EXISTS assessment_submit_limits (
  ip_key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 20),
  PRIMARY KEY(ip_key,window_start)
);
CREATE INDEX IF NOT EXISTS assessment_submit_limit_window ON assessment_submit_limits(window_start);

CREATE TABLE IF NOT EXISTS assessment_resolve_limits (
  corp_id TEXT NOT NULL,
  employee_user_id TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 30),
  PRIMARY KEY(corp_id,employee_user_id,window_start)
);
CREATE INDEX IF NOT EXISTS assessment_resolve_limit_window ON assessment_resolve_limits(window_start);
