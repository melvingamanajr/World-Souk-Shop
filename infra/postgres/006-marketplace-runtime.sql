CREATE VIEW wss.marketplace_runtime AS SELECT 1 AS version;

-- Appends require the dedicated writer role and advisory aggregate lock.
REVOKE EXECUTE ON FUNCTION wss.record_outbox_event(text, uuid, jsonb) FROM PUBLIC;
