# Spec — tulip visitor sandbox (end state)

Status: implemented · Date: 2026-12-30 · Source: RFC 0001 + ADRs 0001-0005

## Threat model

Adversary: an anonymous stranger with a full interactive zsh (fzf, bat,
git, the demo tour) inside a browser terminal. They may run arbitrary CPU
and memory load, fork bombs, filesystem attacks against their own home,
attempts to escape the namespace, and hostile inputs to every HTTP/WS
surface. Out of scope: kernel 0days (closed by gVisor where installed),
physical access, the operator's own server processes.

## Boundary layers (outermost first)

1. **Worker pod** — k8s Deployment, `localhost/homepage-worker`, one
   worker hosts ≤8 jailed sessions. securityContext: readOnlyRootFilesystem,
   allowPrivilegeEscalation=false, exactly the 8-cap set (SYS_ADMIN,
   CHOWN, DAC_OVERRIDE, FOWNER, FSETID, SETUID, SETGID, KILL), Localhost
   seccomp profile (`/var/lib/kubelet/seccomp/worker.json` — 410-syscall
   allowlist, defaultAction EPERM; mount/unshare permitted for the jail
   builder). resources: 1.5Gi mem / 1 CPU limit, 500m/1.5Gi requests.
   Writable paths: tmpfs `/var/lib/sessions` (512Mi) + `/tmp` (256Mi).
2. **Per-session jail** — `jail-login <uid>`: unshare
   mount+pid+ipc (`--propagation=unchanged` trick), throwaway home+tmp
   under the sessions tmpfs, content re-bound read-only, other tenants
   hidden by a tmpfs over `/var/lib/sessions`, then
   `setpriv --no-new-privs --reuid=tulipjN --clear-groups` with rlimits
   (1GB address space — 512MB kills fzf — 64 procs, 128 fds, 32MB file
   writes). Sessions hold **zero effective capabilities**; mount(2) fails
   at the cap check regardless of the seccomp verdict.
3. **AppArmor** — best-effort (`container/apparmor/worker.profile`);
   seccomp + caps are the enforced gate (ADR 0005).
4. **gVisor (optional)** — RuntimeClass `gvisor` +
   `overlays/gvisor`: user-space kernel closes the same-kernel 0day class;
   interactive shells are low-syscall so the overhead stays invisible.

## Resource ceilings (host survival)

| Level | Limit |
|---|---|
| jail | 1GB address space, 64 procs, 128 fds, 32MB file write |
| worker pod | 1.5Gi memory / 1 CPU (hard cgroup limits) |
| fleet | replicas ≤ SCALER_MAX_REPLICAS (admission caps at current fleet × 8) |
| per visitor | VISITOR_MAX_SESSIONS (1 prod) |
| per IP | create 6/min, lockout on auth spam, MAX_WS_PER_IP |

A runaway session hits its own wall before the worker's; the worker's
limit is the hard guarantee that the host survives any fleet size.

## Failure semantics

- **Session dies** (shell exit): uid swept with `pkill -KILL -U <uid>`
  before the free-list reuses it.
- **Worker dies** (OOM, reschedule): its sessions die with it; clients
  reconnect through the shared waiting room onto another worker
  (verified live).
- **Control-plane sees demand** (waiting tickets): it patches worker
  replicas up; when a full worker-slot is idle it patches down
  (verified live, both directions).
- **Redis down**: admission fails closed (`server_full`); no shell
  without shared state.
- **Content edits**: ConfigMap apply, no image rebuild (verified live).

## Verification ledger

- `pnpm run lint && pnpm run test` — 51/51 unit (TDD red→green per change).
- Browser e2e 12/12 in headless Chrome against the live k8s stack.
- Jail smoke: tulipj0 identity, hidden sessions tmpfs, ro content
  re-bind, NoNewPrivs=1, tightened rlimits — under the explicit seccomp
  allowlist.
- Scaler: replicas 1→2 (waiting=1, bound=8) and 2→1 (demand fell) patched
  by the control-plane.
- Worker death: pod force-deleted mid-session; replacement admitted fresh
  sessions.
- gVisor: overlay validated by kustomize build; live runsc blocked on
  host network (GCS unreachable).
