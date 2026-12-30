# ADR 0004 — Content ships as a read-only ConfigMap

Status: Accepted · Date: 2026-12-30

## Context

`content/` (markdown served to `open`, replay.cast, motd) must reach every
worker pod read-only. README promises content edits need no image rebuild;
baking content into the image would break that promise and add an image
build to CI.

## Decision

content/ ships as a read-only ConfigMap volume mounted at
`/home/tulip/content` in every worker pod. Content edits = `kubectl apply`
(or regenerate the ConfigMap), no image rebuild.

## Consequences

- ConfigMap limits apply (~1MiB per file) — fine for markdown and the
  asciinema cast; oversized content would need a PVC instead.
- The mount collides with nothing: the image's WORKDIR is
  `/home/tulip/content` and dotfiles stay at `/opt/dotfiles`.
- `/api/file*` and the jail's content re-bind keep working because the
  mount lands at the same path the jail-login expects.
