-- Additive industry-reference templates for the authenticated workbench.
-- Payloads must already be industry_reference. Do not store raw employer files or source prices.
CREATE TABLE IF NOT EXISTS industry_reference_templates (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json))
);
CREATE INDEX IF NOT EXISTS industry_reference_role ON industry_reference_templates(role);
