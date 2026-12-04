# Release readiness checklist

This checklist records repository-known release gates. An unchecked item is open or has no current evidence in the repo. No production release or compliance sign-off is represented here. Assign an owner, evidence link, and date for each gate before treating it as complete.

## Product and provider decisions

- [ ] Confirm the first operating corridor, legal entity, currency, service commitments, and pilot success measures.
- [ ] Select payment, carrier, and password-recovery email providers. Review the proposed [provider contracts](PROVIDER_INTEGRATION_CONTRACTS.md) and adapt them to provider behavior.
- [ ] Define production product/factory onboarding and data import; validate catalog and inventory records before migration.

## Engineering and operations

- [ ] Review a Terraform plan against the target AWS account, region, network, IAM, and remote state.
- [ ] Provision and verify the target EKS, PostgreSQL, and MSK services; record the deployment, health, and rollback evidence.
- [ ] Run the full Node test suite, PostgreSQL integration suite, Kafka integration suite, Terraform checks, Helm checks, and container build on the release commit.
- [x] Run the browser smoke test on current code and verify the four demo workflows after changes to the local demo. Chromium passed on 4 December 2026; see [STATUS.md](../STATUS.md).
- [ ] Benchmark the API and PostgreSQL at expected traffic; record latency, throughput, error rate, and capacity limits.
- [ ] Rehearse backup restoration, database migration recovery, event relay recovery, and incident escalation using target-environment procedures.
- [ ] Verify secret provisioning and rotation, including database credentials and the operator MFA encryption key. Confirm production credentials are absent from the image and repository.

## Security, privacy, and accessibility

- [ ] Review dependencies, container image, infrastructure permissions, authentication, authorization, webhook handling, and logging for release security.
- [ ] Agree privacy, retention, export/correction/erasure fulfillment, support, and breach response procedures with the responsible reviewers for the launch region.
- [ ] Confirm payment-provider PCI scope and local tax/customs and consumer disclosure requirements with qualified reviewers.
- [ ] Complete manual keyboard, screen-reader, high-contrast, zoom/reflow, and WCAG 2.1 AA review; track and resolve findings.

## Release coordination

- [ ] Assign an owner and target date to each open gate and launch backlog item.
- [ ] Record release version, change summary, deployment window, rollback trigger, support contact, and post-deployment checks.
- [ ] Capture explicit technical, operational, product, and applicable legal/compliance approvals before using real accounts or funds.

The project status and its historical verification dates are tracked in [STATUS.md](../STATUS.md). The checks recorded there do not close a gate above unless current evidence is linked and reviewed.
