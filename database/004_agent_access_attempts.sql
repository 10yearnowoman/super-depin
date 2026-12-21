-- Cross-isolate throttling for the existing Agent access-code login.
-- IP addresses are HMACed server-side; rows expire after the short lockout window.
CREATE TABLE IF NOT EXISTS agent_access_attempts (
  ip_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 5),
  reset_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_access_attempt_reset ON agent_access_attempts(reset_at);
