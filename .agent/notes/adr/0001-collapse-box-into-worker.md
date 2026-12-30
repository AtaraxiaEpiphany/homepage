# ADR 0001 — Collapse the box container into the worker image

Status: Accepted · Date: 2026-12-30

## Context

The server ran on the host and exec'd into one persistent box container
(`homepage-shell-box`) per session: `docker exec` + `jail-login`. That
wired the server to a docker CLI, kept `seccomp=unconfined` on the box,
and paid an exec-transport hop for every session.

## Decision

The server runs inside the sandbox-hosting container (the **worker**).
Jails spawn as direct node-pty children (`jail-login <uid>`); stray sweeps
are plain `pkill` children. `box.ts`, `BOX_RUN_FLAGS`, and `boxExecFlags`
are deleted. The worker image = shell stack + Node 22 + the deployed
server package (tsx runtime — `@homepage/shared` exports TS source).

## Consequences

- One maintained runtime image instead of two mental models.
- No outer container CLI dependency at runtime; the container-level
  seccomp profile now applies to session processes too.
- Isolation does not regress: the server already held equivalent power
  through the exec hop; sessions still hold zero caps after setpriv.
- `npm run dev:server` on a bare host no longer creates a sandbox — the
  server requires a container context with the eight-cap set.
