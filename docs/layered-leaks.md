# Layered leaks (v0.6a, unreleased)

`deception.layers: true` adds observational layers to enabled D3 decoys. The
default is off: D3 keeps its existing response bytes, the new paths fall through
to the host application, and their explicit robots Disallow entries are absent.
Enabling layers preserves the default detect mode and does not enable trap or maze.

| Layer | Default path | Canary placement |
| --- | --- | --- |
| 1 | `/internal/ops-notes` | Existing D3 password and API key placements |
| 2 | `/internal/ops-notes/backup-index` | `deception:L2:/internal/ops-notes/backup-index#token` |
| 3 | `/internal/ops-notes/backup-index/credentials` | `deception:L3:/internal/ops-notes/backup-index/credentials#token` |

L1 includes a low-value nofollow link to L2; L2 links to L3. Each layer accepts
GET/HEAD, uses noindex/nofollow/noarchive, and has an independently registered
inert canary. L3 contains synthetic placeholders, sets no cookie, and issues no
session. The new layers contain no callback URLs; L1 retains the existing D3
callback behavior when explicitly configured. Each body is capped at 8 KiB and
covered by placement lint.

Layers require no prior visit or session: a standalone L3 visit alerts immediately.
They are observations, not access control. `decoy_hit` events retain `decoy.id: D3`
and add `deception.layer` (1, 2, or 3); each corresponding `canary_replay` carries
the layer of its placement, regardless of the replay request path. Existing event
names and D2/D5 rejection behavior are unchanged. With persona enabled, all three
layers share its metadata and `persona.id`; otherwise they use existing fake-data
fields. Verified crawlers and allowlisted clients bypass the bodies as for D3.

L2/L3 use the fixed paths above even when D3 has custom paths. Existing D3 aliases
are L1. Disabling D3 through `decoys.enabled` also disables its added layers.
Operator decoy paths take precedence: a new layer is omitted if its path matches
any configured D1–D5 path, or lies in a D2 subtree. A hint is added only when its
destination layer is registered. Registered layers join the existing decoy robots
Disallow list for the existing robots integration.
