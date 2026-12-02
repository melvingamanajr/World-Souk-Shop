{{- define "world-souk-pilot.postgres-env" -}}
- name: WSS_POSTGRES_URL
  valueFrom:
    secretKeyRef:
      name: {{ .secret | quote }}
      key: url
- name: WSS_POSTGRES_TLS
  value: verify-full
{{- if .ca }}
- name: WSS_POSTGRES_CA_FILE
  value: /etc/wss-postgres/ca.crt
{{- end }}
{{- end }}

{{- define "world-souk-pilot.postgres-ca-mount" -}}
- name: database-ca
  mountPath: /etc/wss-postgres
  readOnly: true
{{- end }}

{{- define "world-souk-pilot.postgres-ca" -}}
- name: database-ca
  configMap:
    name: {{ . | quote }}
    items:
      - key: ca.crt
        path: ca.crt
{{- end }}

{{- define "world-souk-pilot.relay-tmp" -}}
- name: relay-tmp
  emptyDir:
    sizeLimit: 32Mi
{{- end }}

{{- define "world-souk-pilot.relay-container" -}}
- name: outbox
  image: {{ required "Set relay.image when enabling the relay" .relay.image | quote }}
  securityContext:
    allowPrivilegeEscalation: false
    readOnlyRootFilesystem: true
    capabilities:
      drop: [ALL]
  env:
    {{- if .postgres }}
    {{- include "world-souk-pilot.postgres-env" (dict "secret" .secret "ca" .ca) | nindent 4 }}
    {{- else }}
    - name: WSS_DB
      value: /data/world-souk.sqlite
    {{- end }}
    - name: WSS_KAFKA_SECURITY
      value: iam
    - name: WSS_KAFKA_BROKERS
      value: {{ required "Set relay.brokers to the private MSK bootstrap brokers" .relay.brokers | quote }}
    - name: WSS_KAFKA_AWS_REGION
      value: {{ required "Set relay.region to the MSK region" .relay.region | quote }}
    - name: WSS_KAFKA_TOPIC
      value: {{ .relay.topic | quote }}
    - name: WSS_OUTBOX_HEALTH_FILE
      value: /tmp/wss-outbox-alive
  startupProbe:
    exec:
      command: [node, src/outbox-worker.mjs, --health]
    periodSeconds: 5
    failureThreshold: 24
  livenessProbe:
    exec:
      command: [node, src/outbox-worker.mjs, --health]
    periodSeconds: 30
    timeoutSeconds: 5
  resources: {{- toYaml .relay.resources | nindent 4 }}
  volumeMounts:
    {{- if not .postgres }}
    - name: data
      mountPath: /data
    {{- else if .ca }}
    {{- include "world-souk-pilot.postgres-ca-mount" . | nindent 4 }}
    {{- end }}
    - name: relay-tmp
      mountPath: /tmp
{{- end }}
