-- REVIEW ONLY. Do not apply to production without identity/authorization configuration.
-- No source-price, customer profile, contact or cost columns.
CREATE TABLE IF NOT EXISTS private_jobs (
 id TEXT PRIMARY KEY,
 pool TEXT NOT NULL CHECK(pool IN ('all','media')),
 company TEXT NOT NULL,
 title TEXT NOT NULL,
 industry TEXT NOT NULL,
 project TEXT NOT NULL,
 source_record_id TEXT NOT NULL,
 source TEXT NOT NULL,
 payload_json TEXT NOT NULL CHECK(json_valid(payload_json))
);
CREATE INDEX IF NOT EXISTS private_jobs_pool ON private_jobs(pool,company,title);
