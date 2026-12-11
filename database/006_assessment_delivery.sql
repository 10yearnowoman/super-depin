-- Apply to the assessment CRM_DB. A student enters this list after code verification.
CREATE TABLE IF NOT EXISTS assessment_delivery (
  id TEXT PRIMARY KEY,
  record_cipher TEXT NOT NULL,
  summary_cipher TEXT NOT NULL,
  draft_cipher TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS assessment_delivery_recent ON assessment_delivery(updated_at DESC, id);
CREATE TABLE IF NOT EXISTS assessment_delivery_versions (
  id TEXT NOT NULL REFERENCES assessment_delivery(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  published_at INTEGER NOT NULL,
  draft_cipher TEXT NOT NULL,
  PRIMARY KEY (id, revision)
);
