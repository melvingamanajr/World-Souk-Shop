# Private EKS pilot

The Helm chart exposes the marketplace API through a private ClusterIP service on port 3000. A private TLS proxy supplies the browser-facing origin. SQLite is the default. PostgreSQL supports multiple API replicas and a separate outbox relay Deployment.

## Prerequisites

- Provision the private [Terraform foundation](../terraform/README.md). Use a Kubernetes context for the selected private EKS cluster and an operator with the necessary namespace permissions. Use the `wss` namespace for the Terraform-created relay identity.
- Build and publish the API and, if needed, the `outbox` image to the account's image registry. Reference the published image digests in the pilot values. Worker nodes need permission and network access to pull the images.
- Provision the MFA Secret in `wss`. Its `key` entry must contain the base64 encoding of 32 random bytes without a line ending. Back up the key independently of the database and restrict Kubernetes Secret access. [Operator MFA setup](../../README.md#operator-mfa)
- Set up a private TLS reverse proxy or ingress managed by the platform team. Point its upstream to the ClusterIP service and set `api.publicOrigin` to the exact HTTPS origin users open. The chart exposes no public load balancer or ingress.

## SQLite settings

Provision an encrypted gp3 PVC with `ReadWriteOncePod` and a `Retain` storage class. Use an existing EBS CSI add-on or set `enable_pilot_ebs_csi = true` in the Terraform values. Set `storage.existingClaim` to the PVC name. The API uses one replica with a `Recreate` strategy. Upgrades briefly interrupt service while the old Pod releases the volume. [Example storage manifests](storage.example.yaml) · [Kubernetes access modes](https://kubernetes.io/docs/concepts/storage/persistent-volumes/#access-modes)

The optional relay runs as a sidecar and shares the SQLite volume. In this mode both containers use the `wss-outbox` service account and share access to its AWS credentials. [EKS Pod Identity credential isolation](https://docs.aws.amazon.com/eks/latest/userguide/pod-identities.html)

## PostgreSQL settings

Provision a private PostgreSQL database reachable from EKS and apply the migrations with a dedicated migration credential before starting the release. Create a Kubernetes Secret for the API with a `url` key containing its connection URL. For the relay, create a separate Secret containing the connection URL for the limited PostgreSQL relay role. Use certificate and hostname verification. If a private CA is required, make its PEM bundle available in a ConfigMap under `ca.crt`. The API and relay load the CA at startup. Restart both workloads after rotating the CA or credentials. [PostgreSQL migrations](../README.md#postgresql) · [Relay database privileges](../README.md#postgresql-outbox)

Set the following values in addition to the API image, MFA Secret, and proxy origin from the sample. `database.caConfigMap` is optional. When the relay is enabled, also set its image, broker, and region from the sample.

```yaml
api:
  replicas: 2

database:
  backend: postgres
  apiSecret: wss-api-postgres
  caConfigMap: wss-postgres-ca

relay:
  enabled: true
  databaseSecret: wss-relay-postgres
```

The PostgreSQL API uses rolling updates with its own service account. The outbox runs as a separate single-replica Deployment using `wss-outbox` and the Terraform scoped MSK producer role. Both connect to the same PostgreSQL database under their respective roles. Switching the backend selects a different datastore. Plan and reconcile any SQLite data import before cutover. [Kubernetes Deployment strategies](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#strategy)

## Render and deploy

Copy [the sample values](values.example.yaml) to `values.local.yaml` and set the image, origin, secrets, and selected database settings. Enable the relay only after the event topic exists. Copy its broker, region, and topic from the [Terraform output](../terraform/README.md#create-the-event-topic).

```sh
helm lint infra/eks/pilot --strict -n wss -f infra/eks/values.local.yaml
helm template world-souk infra/eks/pilot -n wss -f infra/eks/values.local.yaml
```

Review the rendered resources and destination cluster before rolling out the release. After installation, wait for the API Deployment to report ready, then provision the operator from a private TTY.

```sh
helm upgrade --install world-souk infra/eks/pilot -n wss -f infra/eks/values.local.yaml --wait
kubectl -n wss rollout status deployment/world-souk
kubectl -n wss exec -it deploy/world-souk -c api -- node scripts/bootstrap-admin.mjs --email operator@example.test --name 'Marketplace Operator'
kubectl -n wss exec -it deploy/world-souk -c api -- node scripts/enroll-operator-mfa.mjs --email operator@example.test
```

For a PostgreSQL release with the relay enabled, check its separate rollout.

```sh
kubectl -n wss rollout status deployment/world-souk-outbox
```

The API readiness probe checks database access. The relay checks its processing heartbeat independently so a broker outage can accumulate durable events while the API remains available. Check the worker logs and status and investigate a growing backlog. [Kafka operations](../README.md#kafka-event-delivery)

Before changing the image or database schema, take a verified backup and retain the matching MFA key. Test restoration before deploying the release. Schema changes require a database recovery plan independent of Helm image and configuration rollback.
