{{- define "agent-guard.fullname" -}}
{{- trimSuffix "-" (trunc 63 (printf "%s-%s" .Release.Name .Chart.Name)) -}}
{{- end }}

{{- define "agent-guard.selector" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ quote .Release.Name }}
{{- end }}

{{- define "agent-guard.labels" -}}
{{ include "agent-guard.selector" . }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/version: {{ quote .Chart.AppVersion }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end }}

{{- define "agent-guard.port" -}}
{{- if eq .Values.workloadMode "proxy" -}}
{{ int .Values.proxy.port }}
{{- else -}}
{{ int .Values.decoyHost.port }}
{{- end -}}
{{- end }}

{{- define "agent-guard.validate" -}}
{{- if not (or (eq .Values.workloadMode "proxy") (eq .Values.workloadMode "decoy-host")) }}
{{- fail "workloadMode must be proxy or decoy-host" }}
{{- end }}
{{- range list .Values.ingress.enabled .Values.networkPolicy.enabled .Values.alerts.webhook.enabled .Values.service.allowExternalServiceType }}
{{- if not (kindIs "bool" .) }}
{{- fail "exposure and webhook switches must be booleans" }}
{{- end }}
{{- end }}
{{- if and .Values.networkPolicy.enabled (not .Values.networkPolicy.ingressFrom) }}
{{- fail "networkPolicy.ingressFrom must specify peers" }}
{{- end }}
{{- if not (trim .Values.secret.existingSecret) }}
{{- fail "secret.existingSecret is required" }}
{{- end }}
{{- if or (eq .Values.image.tag "latest") (not (regexMatch "^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$" .Values.image.tag)) }}
{{- fail "image.tag must be a nonempty tag other than latest" }}
{{- end }}
{{- if eq .Values.workloadMode "proxy" }}
{{- if not (regexMatch "^https?://([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?([.][a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*|\\[[0-9a-fA-F:]+\\])(:[0-9]{1,5})?$" .Values.proxy.upstream) }}
{{- fail "proxy.upstream must be an HTTP(S) origin without credentials, path, query or fragment" }}
{{- end }}
{{- if gt (int (trimPrefix ":" (regexFind ":[0-9]+$" .Values.proxy.upstream))) 65535 }}
{{- fail "proxy.upstream port exceeds 65535" }}
{{- end }}
{{- if .Values.proxy.timeoutMs }}
{{- if or (not (regexMatch "^[0-9]+$" (toString .Values.proxy.timeoutMs))) (lt (int .Values.proxy.timeoutMs) 1) (gt (int .Values.proxy.timeoutMs) 2147483647) }}
{{- fail "proxy.timeoutMs must be in 1..2147483647" }}
{{- end }}
{{- end }}
{{- else }}
{{- if or (not (regexMatch "^[0-9]+$" (toString .Values.decoyHost.maxConnections))) (lt (int .Values.decoyHost.maxConnections) 1) (gt (int .Values.decoyHost.maxConnections) 4096) }}
{{- fail "decoyHost.maxConnections must be in 1..4096" }}
{{- end }}
{{- if or (not (regexMatch "^[0-9]+$" (toString .Values.decoyHost.maxTcpConnections))) (lt (int .Values.decoyHost.maxTcpConnections) 1) (gt (int .Values.decoyHost.maxTcpConnections) 1024) }}
{{- fail "decoyHost.maxTcpConnections must be in 1..1024" }}
{{- end }}
{{- if .Values.proxy.upstream }}
{{- fail "proxy.upstream is forbidden for decoy-host" }}
{{- end }}
{{- if not (regexMatch "^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$" .Values.decoyHost.registryKey) }}
{{- fail "decoyHost.registryKey must be a single file name" }}
{{- end }}
{{- if and .Values.decoyHost.callbackBase (not (regexMatch "^https://[^@?#\\s]+$" .Values.decoyHost.callbackBase)) }}
{{- fail "decoyHost.callbackBase requires HTTPS without credentials, query or fragment" }}
{{- end }}
{{- end }}
{{- $port := include "agent-guard.port" . }}
{{- if or (lt (int $port) 1) (gt (int $port) 65535) }}
{{- fail "HTTP port must be in 1..65535" }}
{{- end }}
{{- if and (eq .Values.workloadMode "decoy-host") .Values.decoyHost.tcpBannerPort }}
{{- $banner := int .Values.decoyHost.tcpBannerPort }}
{{- if or (lt $banner 1) (gt $banner 65535) (eq $banner (int $port)) }}
{{- fail "decoyHost.tcpBannerPort requires a distinct valid port" }}
{{- end }}
{{- end }}
{{- range .Values.trustedProxies }}
{{- if not (regexMatch "^[0-9a-fA-F:.]+/[0-9]{1,3}$" .) }}
{{- fail "trustedProxies must contain CIDR strings" }}
{{- end }}
{{- end }}
{{- if ne .Values.service.type "ClusterIP" }}
{{- if not (and (or (eq .Values.service.type "NodePort") (eq .Values.service.type "LoadBalancer")) (eq .Values.service.allowExternalServiceType true)) }}
{{- fail "service.type requires ClusterIP or explicit allowExternalServiceType for NodePort or LoadBalancer" }}
{{- end }}
{{- end }}
{{- if .Values.ingress.enabled }}
{{- if not (trim .Values.ingress.host) }}
{{- fail "ingress.host is required for TLS" }}
{{- end }}
{{- if not (trim .Values.ingress.tlsSecretName) }}
{{- fail "ingress.tlsSecretName is required for TLS" }}
{{- end }}
{{- end }}
{{- if and .Values.alerts.webhook.enabled (not (regexMatch "^https://[^@?#\\s]+$" .Values.alerts.webhook.url)) }}
{{- fail "alerts.webhook.url requires HTTPS without credentials, query or fragment" }}
{{- end }}
{{- if .Values.configJson }}
{{- $config := fromJson .Values.configJson }}
{{- if or (hasKey $config "Error") (ne (get $config "mode") "detect") }}
{{- fail "configJson must be a JSON object in detect mode" }}
{{- end }}
{{- $json := toJson $config }}
{{- $public := regexReplaceAll `"(secret|projectSeed)":"\$\{AG_(CANARY_SECRET|PROJECT_SEED|WEBHOOK_SECRET)\}"` $json "" }}
{{- if regexMatch `(?i)"trap"|"[^"]*(secret|seed|password|token|api[_-]?key|private[_-]?key|credential)[^"]*":` $public }}
{{- fail "configJson forbids trap and inline secrets, use environment references" }}
{{- end }}
{{- end }}
{{- end }}
