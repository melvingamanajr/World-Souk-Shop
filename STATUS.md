# World Souk & Shop Project Status

**Status date: 4 December 2026.** The repository contains a locally runnable marketplace, SQLite demo, shared SQLite/PostgreSQL business logic, Kafka outbox delivery, and deployment templates. No live AWS deployment or production provider integration is verified by this repository status.

## Current local product

- Shopper, manufacturer, freight partner, and administrator workflows are implemented in the local demo. The demo uses fictional businesses and simulated checkout and settlement.
- The demo seeds 30 sample products across home, apparel, personal care, and electronics, plus four local test logins configured through `.env`. The catalog and account seeding is safe to rerun against an existing demo database.
- The non-demo API uses PostgreSQL when configured. A fresh non-demo database does not contain a seeded catalog; live checkout remains disabled until a payment provider is integrated.
- The full Node suite passed on 4 December 2026: 39 tests, including demo seeding upgrades, four local account roles, catalog availability, and rejection of demo accounts by a non-demo service. The current Chromium smoke passed on 4 December against the 30-item catalog and covered shopping, shipment tracking, account controls, membership review, operator MFA, keyboard focus, and desktop/mobile layouts.

## Phase 1 foundations

| Workstream | Delivered | Verification status |
| --- | --- | --- |
| AWS infrastructure | Terraform for private EKS, MSK Serverless, scoped IAM roles, and optional EBS CSI. Helm pilot supports SQLite with a sidecar or PostgreSQL API replicas with a separate relay identity. [Terraform runbook](infra/terraform/README.md) · [Helm pilot](infra/eks/README.md) | On 4 December, Terraform 1.14.1 formatting, validation, and both mocked tests passed. Helm 4.3.1 lint and three deployment renders passed. No AWS account deployment or plan is recorded. |
| Kafka delivery | SQLite and PostgreSQL outboxes with acknowledgement tracking, retries, lease recovery, and MSK IAM support. PostgreSQL writes business events in the same transaction. The pinned KafkaJS client receives a version-checked idle-timer patch. [Kafka runbook](infra/README.md#kafka-event-delivery) | Kafka transport tests passed 3/3. The patched broker smoke passed three consecutive runs without the upstream idle-timer warning. PostgreSQL outbox integration passed against Kafka, covering rollback, retry, lease, and broker acknowledgement. The outbox Docker image built successfully. Live MSK/IAM delivery is pending. |
| Authentication | Scrypt passwords, account throttling, password changes, session revocation, administrator bootstrap, encrypted operator MFA seeds, and single-use recovery codes. [Operator setup](README.md#operator-mfa) | Automated and Chromium checks were recorded as passing on 25 November 2026. The latest local test also covers sign-in for the four seeded demo test roles. |
| Membership screening | Recorded screening checks, retry-safe applications, reviewer attestation, role provisioning, and session revocation on role change. [Membership workflow](README.md#authentication-and-membership) | Automated and Chromium checks were recorded as passing on 25 November 2026. |
| PostgreSQL API and migrations | Shared business logic, six checksum-tracked PostgreSQL migrations, and column-scoped runtime update grants. [PostgreSQL API setup](infra/README.md#postgresql-api) | Connection tests passed 2/2; the PostgreSQL outbox integration and two-API marketplace smoke passed on 4 December against a disposable local PostgreSQL 16 container. The API smoke verifies the runtime role cannot rewrite a user email. The 25 November native PostgreSQL 16.16 run also passed. |

The 25 November report recorded 35 passing automated tests and Chromium smoke coverage for checkout, shipment tracking, MFA, membership approval, keyboard navigation, and desktop/mobile layouts. The full Node suite, browser smoke, and PostgreSQL/Kafka integrations were rerun on 4 December. See [Verification and operations](README.md#verification-and-operations) for how to rerun checks.

## Launch work still open

- **Production deployment:** Review an account-specific Terraform plan using the target AWS account, region, VPC, private subnets, and state backend. Provision and verify EKS, PostgreSQL, and MSK; verify deployment, monitoring, backup/restore, and recovery in that environment.
- **Provider integrations:** No live payment, carrier, or password-recovery email provider has been selected. The non-demo checkout is disabled, and there is no production carrier tracking or password-recovery flow. Proposed adapter boundaries and security requirements are in [Provider integration contracts](docs/PROVIDER_INTEGRATION_CONTRACTS.md); provider selection and implementation are pending.
- **Performance and data:** A dependency-free, loopback-only API performance smoke script is available with `npm run perf:smoke`; it reports request rate, failures, and latency percentiles. A one-second, two-worker local catalog smoke run returned zero failures on 4 December. This is not a capacity benchmark. Benchmark the PostgreSQL shared write lock at expected traffic, and rehearse import/restore and decide whether reporting needs a separate analytics pipeline.
- **Release assurance:** The full Node suite passed 39/39 and the current Chromium smoke passed on 4 December. Verify hosted CI, scan production dependencies and images, perform a security review, and complete a manual screen-reader, contrast, zoom/reflow, and WCAG 2.1 AA audit.
- **Regional and legal readiness:** Choose the first operating corridor and verify local entity, contracts, consumer disclosures, currency, tax/customs handling, retention, privacy request fulfillment, and escalation ownership with appropriate legal and operations reviewers. This repository does not establish legal or compliance sign-off.
- **Release coordination:** Assign owners and target dates to the launch backlog and rehearse deployment, rollback, backup restoration, and incident response before accepting real accounts or funds.

See the [release readiness checklist](docs/RELEASE_READINESS.md) and [launch backlog](README.md#launch-backlog).
