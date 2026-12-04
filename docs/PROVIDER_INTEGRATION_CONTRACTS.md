# Provider integration contracts (proposal)

**State:** Design guidance only. No external provider is selected, and these adapters are not implemented. Keep the local demo's simulated payment and settlement behavior separate from production integrations. Do not enable non-demo checkout until the chosen payment flow has been implemented and verified.

## Payment

The application should depend on a provider-neutral payment contract rather than provider SDK calls in commerce routes. A candidate contract needs operations to:

- Create or authorize a payment for a server-calculated order total and currency, using an application-generated idempotency key.
- Capture an authorized payment, and cancel or void an authorization when an order cannot be fulfilled.
- Request a refund with an amount and reason, and return a stable provider reference and normalized status.
- Verify webhook authenticity before translating provider events into idempotent application events.

The adapter must not accept client-supplied prices as authoritative, store card numbers or security codes, or mark an order paid based only on a browser redirect. Define reconciliation behavior for duplicate, delayed, and out-of-order provider events before launch. Select a hosted/tokenized flow and confirm PCI scope with the payment provider and qualified reviewers.

## Carrier and shipment tracking

A carrier adapter should normalize provider operations for shipment creation or label purchase, cancellation, tracking lookup, and verified tracking webhooks. Map carrier-specific status codes to the existing shipment milestones and preserve the provider event ID, occurrence time, and raw status for support diagnostics under a documented retention policy. Reject duplicate events safely and do not allow unverified callbacks to advance a shipment to delivered.

Quotes, duties, customs documents, tracking service levels, and supported countries need explicit corridor requirements before implementation. The current demo's administrator-entered waybill and freight milestones are local workflow tools, not a carrier integration.

## Password recovery email

The account recovery flow needs a separate design before adding email delivery. A future mailer contract should accept a destination and a rendered, short-lived recovery message, return a delivery reference, and avoid logging the message token or sensitive account data. The application should create high-entropy single-use tokens, store only a hash, expire and revoke them on use, throttle requests, return non-enumerating responses, and revoke existing sessions after a successful reset.

Choose an email delivery provider and domain configuration only after defining verification, abuse handling, delivery monitoring, and retention. Do not send credentials or recovery codes by email.

## Acceptance checks before enabling a provider

- Provider and operating-region approval is recorded; credentials are stored in the target secret manager, never in source control or `.env.example`.
- Timeouts, retries, idempotency, duplicate/out-of-order events, and provider outages have deterministic behavior and automated tests.
- Webhook signatures, replay protection, secret rotation, and audit events are verified.
- Sandbox integration tests and reconciliation procedures pass; failure and refund paths are covered.
- Privacy, retention, tax/customs, payment scope, support ownership, and incident procedures are reviewed for the selected operating corridor.
