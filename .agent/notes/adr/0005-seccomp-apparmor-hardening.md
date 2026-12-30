# ADR 0005 — Seccomp allowlist is the gate; AppArmor is best-effort

Status: Accepted · Date: 2026-12-30

## Context

The box ran `seccomp=unconfined` + `apparmor=unconfined` because the jail
builder needs mount(2) and docker-default profiles deny it outright. This
environment has no passwordless sudo, so loading a host AppArmor profile
is not generally available; minikube's kubelet uses the host kernel.

## Decision

- A container-level **seccomp allowlist** (`container/seccomp/worker.json`)
  replaces unconfined: default deny, allowlist covering node + zsh + the
  jail builder (mount family, unshare, setns, clone, capset) + the session
  surface. seccomp cannot discriminate uid, so the root-vs-session split
  rides the capability boundary.
- **AppArmor** (`container/apparmor/worker.profile`) ships as a
  best-effort layer: profile written and documented, wired into the pod
  securityContext where supported, but seccomp + caps are the enforced
  gate here.
- **no-new-privs** at every jail: `setpriv --no-new-privs` so a session
  process can never regain caps via setuid binaries.
- Per-jail rlimits: address space stays 1GB (512MB kills fzf's Go
  runtime reservation — jail-login:68-70), procs 64, fds 128, file
  writes 32MB; values parse from env with defaults.
- Landlock: future work, not scheduled — it is a layer, not a boundary.

## Consequences

- Kernel syscall surface for every process in the worker shrinks from
  ~450 syscalls to the allowlist.
- Sessions hold zero effective capabilities; mount(2) fails EPERM at the
  cap check regardless of the seccomp verdict.
- If a hostile process ever gains root in the worker, the blast radius is
  the worker's namespace + the eight caps inside the container boundary;
  the seccomp allowlist still binds it.
