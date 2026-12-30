# ADR 0003 — Control-plane drives the worker autoscaler

Status: Accepted · Date: 2026-12-30

## Context

Idle shells make CPU a useless HPA signal; KEDA would install an operator
(~2 pods) on a 7.8G host for one queue-depth metric. The waiting room
already centralizes demand in redis.

## Decision

A small control-plane service owns the admission HTTP surface
(`/api/admit`, `/api/queue/:ticket`, `/api/hosts`) and a scaler loop:
when waiting tickets exist or sessions-per-worker crosses a ceiling, it
patches the worker Deployment replicas via `@kubernetes/client-node`,
bounded by configured min/max. Scale-down safety: only scale down when at
least one worker reports `bound == 0` (or via the
`controller.kubernetes.io/pod-deletion-cost` annotation = current bound).

Aggregate capacity: `RedisAdmission` is per-host by design; the
control-plane constructs it with an aggregate capacity function (sum of
`bound` across fresh `hp:hosts` records) and stamps grants with `u=null`.

## Consequences

- Zero extra operator pods; the scaler is ~50 lines against a queue the
  control-plane already watches.
- Metrics-server HPA remains available as a secondary signal but is not
  wired by default.
- The scaler is a custom component — it inherits the correctness burden
  of the aggregate-capacity semantics documented above.
