# ADR 0002 — Worker pods host many jailed sessions

Status: Accepted · Date: 2026-12-30

## Context

Scaling shapes considered: pod-per-session (strongest boundary, ~hundreds
of MB per guest, kills density on the 2-CPU/7.8G host), microVM-per-session
(needs KVM, custom orchestration), keep-box-and-stream-exec (extra hop
survives into k8s). The owner asked for stateless worker pods: one worker
supports many sessions, workers scale horizontally.

## Decision

One worker = one pod = the sandbox host for up to 8 jailed sessions
(1.5G mem / 1 CPU per worker). Sessions die with the worker; clients
reconnect through the shared waiting room. Per-worker namespaces make the
tulipjN uid ranges independent across workers. gVisor later lands as a
RuntimeClass on the same pods — no code change.

## Consequences

- Density: two workers fit the local host; scale-out means more hosts
  behind the same ingress (the broker-mode machinery already anticipates
  this).
- The throwaway-session philosophy is load-bearing: nothing persists a
  worker death, so no resurrection machinery exists.
- Pod resource limits + per-jail rlimits are the two enforcement layers;
  a runaway session hits its own wall before the worker's.
