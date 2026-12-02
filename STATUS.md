# World Souk & Shop Project Status

The Phase 1 foundations and PostgreSQL API runtime are in place and verified locally as of 25 November 2026. The SQLite demo remains available. AWS provisioning and live MSK verification are pending.

## Phase 1 Foundations

| Workstream | Delivered | Verification |
| --- | --- | --- |
| AWS infrastructure | Terraform for private EKS, MSK Serverless, scoped IAM roles, and optional EBS CSI. The Helm pilot supports one SQLite API replica with a sidecar, or PostgreSQL API replicas with a separate relay identity. [Terraform runbook](infra/terraform/README.md) · [Helm pilot](infra/eks/README.md) | Terraform validation and two mocked tests passed. Helm lint and rendering passed in both storage modes, with and without the relay. |
| Kafka delivery | SQLite and PostgreSQL outboxes with acknowledgement tracking, retries, lease recovery, and MSK IAM support. The PostgreSQL API records its business events in the same transaction as its writes. [Kafka runbook](infra/README.md#kafka-event-delivery) | Apache Kafka 4.1.2 acknowledged local deliveries from both outbox backends. Native PostgreSQL testing also verified rollback, retries, and that the API role cannot acknowledge events. |
| Authentication | Operator MFA with encrypted authenticator seeds, single-use recovery codes, and verified sessions. The account controls include bootstrap, throttling, password changes, and session revocation. [Operator setup](README.md#operator-mfa) | Automated tests verified replay protection, recovery, and admin access. Chromium exercised the MFA prompt and entry to the operations workspace. |
| Membership pre-screening | Recorded checks for all three tiers, safe submission retries, and reviewer attestation before granting business roles. [Membership workflow](README.md#authentication-and-membership) | Tests covered screening, duplicate submissions, legacy applications, and session revocation after approval. Chromium exercised a manufacturer application through approval and sign-in. |
| PostgreSQL API and migrations | Shared SQLite and PostgreSQL business logic, six checksum-tracked PostgreSQL migrations, and scoped runtime grants. [PostgreSQL API setup](infra/README.md#postgresql-api) | Native PostgreSQL 16.16 passed the migration, relay, and two-API smoke tests for MFA, membership, catalog, stock contention, checkout retries, pools, freight, and outbox writes. |

The full suite passed 35 automated tests. Chromium checked the SQLite demo's checkout, shipment tracking, MFA, membership approval, keyboard navigation, and desktop and mobile layouts. [Run the demo](README.md#run-the-demo)

## Deployment and later phases

- Review an account-specific Terraform plan using the intended AWS account, region, VPC, private subnets, and state backend. Live EKS, managed PostgreSQL and MSK, container builds, Docker Compose, and hosted CI still need verification.
- Provision the target database and rehearse rollback, restoration, and any existing-data import. The PostgreSQL API uses a shared write lock across replicas, so measure write throughput at the intended traffic level. Kafka delivery is at least once and consumers deduplicate by event ID. [Data and event contract](infra/README.md)
- Live payments, customs and tax, carrier integrations, password recovery, and release audits remain in the [launch backlog](README.md#launch-backlog).
