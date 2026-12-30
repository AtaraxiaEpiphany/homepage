# RFC 0001 — Sandbox architecture: harden → collapse → k8s → (gVisor)

Status: Implemented (phases 0-3; phase 4 overlay shipped, live runsc blocked on host network) · Date: 2026-12-30 · Owner: tulip

## Problem

Every visitor of the site gets a real zsh. The shipped design — one shared
box container hosting per-session jails via `docker exec` + `jail-login` —
works, but:

- the box runs with `seccomp=unconfined` and `apparmor=unconfined`, holding
  eight capabilities including SYS_ADMIN outside any user namespace;
- the architecture is welded to a docker CLI and a single host, so
  concurrency is capped by one machine's admission numbers;
- the visitor-facing ask ("sandbox for every request user") plus the host
  ask ("never destroy my machine when many requests arrive") are met by
  accident of the box caps rather than by explicit, testable boundaries.

## Decisions (grilled, one AskUserQuestion each)

1. Toolchain: pnpm + vitest + eslint (repo had npm workspaces, no tests,
   no lint).
2. Boundary: harden the namespace stack now; gVisor later behind a flag.
3. Scale: as many sessions as the host survives; hard per-worker +
   per-jail ceilings carry the protection.
4. Shape: stateless **worker pods** — one worker hosts many jailed
   sessions and scales horizontally.
5. Box collapse: the worker container hosts jails directly (no docker
   exec, no box layer, no outer runtime dependency at runtime).
6. Budgets: worker pod 1.5G mem / 1 CPU; 8 sessions per worker; per-jail
   address space stays at 1GB (512MB kills fzf — see jail-login:68-70);
   procs/fds/writes tighten.
7. Autoscaler: the control-plane watches the redis waiting-room queue and
   patches the worker Deployment replicas. No KEDA.
8. Worker death: sessions die with the worker; clients reconnect fresh
   through the waiting room (throwaway philosophy preserved).
9. Content: read-only ConfigMap volume into worker pods.
10. Ingress: ingress-nginx + cert-manager terminate TLS in-cluster.

## Requirements (EARS)

- REQ-001 (Ubiquitous) — The worker container shall run under a seccomp
  allowlist profile that denies every syscall not required by the node
  runtime, the jail builder, and the session shell surface.
- REQ-002 (Ubiquitous) — The worker container shall hold exactly the
  capability set SYS_ADMIN, CHOWN, DAC_OVERRIDE, FOWNER, FSETID, SETUID,
  SETGID, KILL and no others.
- REQ-003 (Ubiquitous) — The worker pod shall run with a memory limit of
  1.5G and a CPU limit of 1.0.
- REQ-004 (Ubiquitous) — The worker shall cap live sessions at 8.
- REQ-005 (State-driven) — While a session jail runs, the session process
  shall execute under zero effective capabilities and no-new-privs.
- REQ-006 (Event-driven) — When a visitor requests a shell, the worker
  shall hand out a warm pooled jail or spawn a cold jail without
  invoking any outer container runtime CLI.
- REQ-007 (Event-driven) — When the control-plane observes waiting-room
  tickets and worker headroom, it shall patch the worker Deployment
  replicas within one scaler tick, bounded by configured min/max.
- REQ-008 (Unwanted) — If a worker pod dies, then live sessions on it
  shall terminate with it, and reconnecting clients shall be re-admitted
  through the shared waiting room onto another worker.
- REQ-009 (Unwanted) — If a jail uid is released, then the worker shall
  sweep that uid's processes before the uid returns to the free list.
- REQ-010 (Optional) — Where the gVisor RuntimeClass is installed, the
  worker overlay shall set `runtimeClassName: gvisor` without code
  changes.

## Phased shape

- Phase 0 — toolchain (pnpm, vitest, eslint). Done.
- Phase 1 — collapse the box: server spawns `jail-login` directly;
  worker image merges shell stack + Node + server. Done.
- Phase 2 — hardening: seccomp allowlist, AppArmor (best-effort),
  no-new-privs jails, tightened rlimits via config.
- Phase 3 — k8s: worker/control-plane/redis/ingress/cert-manager
  manifests, admission extraction, control-plane scaler.
- Phase 4 — gVisor RuntimeClass overlay.

ADRs: 0001-collapse-box-into-worker, 0002-worker-pods-many-sessions,
0003-control-plane-scaler, 0004-content-configmap,
0005-seccomp-apparmor-hardening.
