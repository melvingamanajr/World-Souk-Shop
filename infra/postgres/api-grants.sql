-- psql -v api_role=your_marketplace_login --file infra/postgres/api-grants.sql
GRANT USAGE ON SCHEMA wss TO :"api_role";

GRANT SELECT, INSERT ON wss.users, wss.manufacturers, wss.freight_partners, wss.products,
    wss.pools, wss.orders, wss.product_reorder_settings, wss.shipments, wss.freight_remittances,
    wss.membership_applications, wss.operator_mfa TO :"api_role";
-- The runtime API only needs to update these fields. Keep role, inventory,
-- shipment, settlement, and MFA updates constrained to their domain columns.
REVOKE UPDATE ON wss.users, wss.manufacturers, wss.freight_partners, wss.products,
    wss.pools, wss.orders, wss.product_reorder_settings, wss.shipments,
    wss.freight_remittances, wss.membership_applications, wss.operator_mfa FROM :"api_role";
GRANT UPDATE (password_hash, role, manufacturer_id, freight_partner_id) ON wss.users TO :"api_role";
GRANT UPDATE (name, country, verified) ON wss.manufacturers, wss.freight_partners TO :"api_role";
GRANT UPDATE (retail_price_cents, wholesale_price_cents, wholesale_min, group_price_cents, unit_cost_cents,
    quantity_available) ON wss.products TO :"api_role";
GRANT UPDATE (committed_quantity, status) ON wss.pools TO :"api_role";
GRANT UPDATE (status, updated_at) ON wss.orders, wss.shipments TO :"api_role";
GRANT UPDATE (reorder_point, updated_at) ON wss.product_reorder_settings TO :"api_role";
GRANT UPDATE (status, settled_at, settled_by) ON wss.freight_remittances TO :"api_role";
GRANT UPDATE (screened_at, screening_version, screening_checks, status, reviewer_id, review_note, reviewed_at,
    verification_confirmed) ON wss.membership_applications TO :"api_role";
GRANT UPDATE (secret_envelope, last_used_step, enrolled_at_ms) ON wss.operator_mfa TO :"api_role";
GRANT SELECT, INSERT ON wss.privacy_requests, wss.affiliate_codes, wss.order_items, wss.production_batches,
    wss.shipment_events, wss.membership_submission_keys TO :"api_role";
GRANT SELECT, INSERT, DELETE ON wss.sessions TO :"api_role";
GRANT SELECT, INSERT, DELETE ON wss.auth_login_windows, wss.operator_mfa_recovery TO :"api_role";
GRANT UPDATE (attempts, expires_at_ms) ON wss.auth_login_windows TO :"api_role";
GRANT UPDATE (consumed_at_ms) ON wss.operator_mfa_recovery TO :"api_role";
GRANT INSERT ON wss.auth_audit, wss.operator_mfa_audit TO :"api_role";
GRANT USAGE ON SEQUENCE wss.operator_mfa_audit_id_seq TO :"api_role";

GRANT INSERT ON wss.event_outbox TO :"api_role";
GRANT SELECT (id) ON wss.event_outbox TO :"api_role";
GRANT USAGE ON SEQUENCE wss.event_outbox_sequence_seq TO :"api_role";
GRANT EXECUTE ON FUNCTION wss.record_outbox_event(text, uuid, jsonb) TO :"api_role";
