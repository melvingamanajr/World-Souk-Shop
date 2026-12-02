-- psql -v api_role=your_marketplace_login --file infra/postgres/api-grants.sql
GRANT USAGE ON SCHEMA wss TO :"api_role";

GRANT SELECT, INSERT, UPDATE ON wss.users, wss.manufacturers, wss.freight_partners, wss.products,
    wss.pools, wss.orders, wss.product_reorder_settings, wss.shipments, wss.freight_remittances,
    wss.membership_applications, wss.operator_mfa TO :"api_role";
GRANT SELECT, INSERT ON wss.privacy_requests, wss.affiliate_codes, wss.order_items, wss.production_batches,
    wss.shipment_events, wss.membership_submission_keys TO :"api_role";
GRANT SELECT, INSERT, DELETE ON wss.sessions TO :"api_role";
GRANT SELECT, INSERT, UPDATE, DELETE ON wss.auth_login_windows, wss.operator_mfa_recovery TO :"api_role";
GRANT INSERT ON wss.auth_audit, wss.operator_mfa_audit TO :"api_role";
GRANT USAGE ON SEQUENCE wss.operator_mfa_audit_id_seq TO :"api_role";

GRANT INSERT ON wss.event_outbox TO :"api_role";
GRANT SELECT (id) ON wss.event_outbox TO :"api_role";
GRANT USAGE ON SEQUENCE wss.event_outbox_sequence_seq TO :"api_role";
GRANT EXECUTE ON FUNCTION wss.record_outbox_event(text, uuid, jsonb) TO :"api_role";
