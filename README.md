# tulip

A full-page light terminal as the homepage, backed by a **real shell** (zsh + fzf + eza, running inside a disposable isolated jail) — not a command simulation. Visual style follows [jyy's homepage](https://jiangyy.github.io/): one 80-column rounded frame on `#fafafa`, Maple Mono, CRT scanlines + vignette + smudge, minimal purple/blue/gray prompt — except this shell is real.

## Features

- **Full-page terminal**: xterm.js ↔ WebSocket ↔ node-pty ↔ jailed zsh. Terminal shortcuts work as-is: Ctrl-R (fzf history search), Tab (fzf-tab completion), Ctrl-A/E line editing, and the rest of your muscle memory (Ctrl+P excepted — the page keeps it for the palette).
- **`open <path>`**: opens documents in-page. Markdown renders with GFM, mermaid diagrams, KaTeX math, and syntax-highlighted code; anything else shows as `<pre>` text. Bare `open` launches an fzf fuzzy picker with bat previews. Esc closes and returns focus to the terminal.
- **`cat` / `ll` / etc.**: the worker image ships bat, eza, fd, fzf, with aliases matching a daily-driver setup. bat auto-switches its syntax theme with the terminal background (Coldark-Cold on the light page, Coldark-Dark in dark mode).
- **`demo`**: AIGC-style typewriter tour of the basics. `Space` pauses/resumes, `q` or Ctrl-C quits.
- **`theme dark` / `theme light`**: swaps the page and terminal palette live, persists the choice in `localStorage` (defaults to the OS preference). Also in the command palette.
- **`?cmd=<line>` deep link**: runs one command line once the shell is online — e.g. `/?cmd=open%20hello.md`. Length-capped, newline-stripped, and typed into the same jailed shell as ordinary keystrokes, so it grants no extra authority.
- **`status`**: prints live worker stats (sessions, uptime, image) into the terminal via a JSON control frame; the shell stays stateless.
- **Ctrl+P / Ctrl+Shift+P / ⌘P / ⌘⇧P**: VS Code-style command palette — fuzzy-search commands and `content/` files, shows recently opened; Enter routes markdown to the viewer, commands go to the real shell. Bound at the page level, so it works without focusing the terminal first. The page keeps Ctrl+P for the palette, so shell previous-history lives on ↑ / Ctrl-R (inside the fzf picker, navigate with the arrows or Ctrl-J/K).
- **Welcome screen**: the motd doubles as the site's hero — one banner with the identity block and tagline, printed once per shell in English.
- When the backend is unreachable an offline overlay appears (startup hints + retry button), with exponential-backoff reconnects; reloading reattaches to a still-live session.
- **Concurrency ladder**: workers host every session as an isolated jail
  (direct spawn + uid lease instead of a container per request), and a warm
  pool pre-spawns jails so creates land fast; when capacity is full visitors
  queue in a waiting room (live position, fairness keyed by a per-browser
  token); per-IP floors throttle create spam, auth-failure lockout and
  connection caps; grace/idle timeouts tighten under saturation;
  `/api/metrics` exposes the counters. With k8s (see *Deployment*), a
  control-plane shares one redis waiting room across workers and patches the
  worker Deployment's replicas as demand rises and falls.
- **Demo replay fallback**: when the queue runs deep or admission rejects, the overlay plays `content/replay.cast` (asciinema v2, served from the content jail) into a small read-only terminal so waiting visitors see what the shell does; the cast is optional and deployments without one just skip it.

## Architecture

```
Browser (GitHub Pages, static)  apps/web          React 19 + Vite + @xterm/xterm
  │  WS  ws(s)://…/ws           JSON control frames + raw binary I/O frames
  │  HTTP /api/admit /api/queue waiting room (control-plane when k8s)
  │  HTTP /api/file /api/files  viewer content + file listing (same jail check)
  └─ OSC 7770                   `open` in the shell → in-page viewer
        │
Worker (pod or container)        shell-server (Node 22) INSIDE the sandbox host
  └─ jail-login per session      direct child process, no container CLI at runtime
        │
Jail (per session)               own pid/ipc/mount ns, uid tulipjN, throwaway
                                 home+tmp, rlimits, no-new-privs; zsh + fzf + eza + bat
```

Sandboxing: the worker container **is** the sandbox host — every session
spawns `/usr/local/sbin/jail-login <uid>` directly (no `docker exec`, no box
layer). Each jail gets its own pid/ipc/mount namespaces, a uid leased from
the `tulipjN` range (10000–10031), a throwaway home + `/tmp` wiped before
every spawn, the content directory re-bound read-only, other tenants' homes
hidden under a tmpfs, and rlimits (1GB address space, 64 procs, 128 fds,
32MB file writes) applied by `setpriv --no-new-privs` before the shell
execs — sessions hold zero capabilities. The worker runs under a seccomp
allowlist (410 syscalls; `container/seccomp/worker.json`), an AppArmor
profile ships best-effort (`container/apparmor/`), and pods can opt into
gVisor via `k8s/overlays/gvisor`. Path validation for `open` (jail + size
cap) happens twice — in the shell function and at the HTTP layer — so a
forged OSC gains nothing. Sessions are bound to a per-session secret issued
at create; the id alone grants nothing. Full threat model and budgets:
`.agent/notes/spec/sandbox.md`.

## Local development

Prerequisites: Node ≥ 22 (see `.nvmrc`) and podman (the server runs inside the
sandbox-hosting container — a bare-host `dev:server` cannot create jails).

```sh
pnpm install
pnpm run build:worker-image    # build homepage-worker:dev (a few minutes)
WS_TOKEN=dev-secret RATE_LIMIT_DISABLED=1 \
  VISITOR_MAX_SESSIONS=3 REATTACH_GRACE_MS=3000 \
  pnpm run run:worker           # worker container on :18787
VITE_WS_TOKEN=dev-secret SHELL_SERVER_PORT=18787 pnpm run dev:web
```

Open <http://localhost:5173/homepage/>. `pnpm run e2e` runs the browser
suite against that stack. `scripts/run-worker.sh` is the single place the
container flags live (caps, seccomp allowlist, tmpfs sessions).

Build notes:
- Image builds run with `--network host`: host networking inherits the host resolver, which matters on restricted networks where the bridge DNS is unreachable.
- apt sources are swapped at build time by the [linuxmirrors](https://linuxmirrors.cn) script (`ARG UBUNTU_MIRROR=mirrors.aliyun.com`, over plain http since apt verifies via GPG-signed Release files). The script rewrites noble's deb822 `ubuntu.sources` — mirror domain, security suite, and all components (`main restricted universe multiverse`; the base image ships `main` only) — in one maintained place instead of hand-rolled sed rules.
- Package and binary installation lives in `container/scripts/` (`apt-mirror.sh`, `install-utils.sh`), not inline in the Dockerfile — thin declarative layers, reviewable shell, and version pins (`FZF_VERSION`, `EZA_VERSION`) passed in as build args.
- `pnpm run build:worker-image` prunes dangling layers after each build — the image is ~600MB and the intermediates pile up fast on a small disk.

Configuration lives in `.env.example` (worker env: port, bind host, `WS_TOKEN`, session limits, idle reaping, etc.).

## Deployment

The frontend deploys to GitHub Pages (base `/homepage/`):

1. Push to `main`; GitHub Actions (`.github/workflows/deploy.yml`) builds and publishes.
2. In the repo's *Settings → Secrets and variables → Actions → Variables*, set the build vars:

   | Variable          | Purpose                                                                                                       |
   | ----------------- | ------------------------------------------------------------------------------------------------------------- |
   | `VITE_WS_URL`     | Worker WebSocket URL (e.g. `wss://…/ws`).                                                                     |
   | `VITE_API_URL`    | Matching HTTP base (e.g. `https://…`) for `/api/file*`, `/api/replay` and admission.                          |
   | `VITE_WS_TOKEN`   | Same value as the server's `WS_TOKEN` — private mode only; it ships in the bundle, so never for public sites.  |

The backend needs a container runtime with the jail capability set, so Pages
cannot host it — deploy the k8s stack (or run the worker container standalone
behind a wss-capable proxy). Two auth modes, unchanged:

- **Public mode** (default): `WS_TOKEN` unset. Every visitor gets a jailed shell. The server binds `127.0.0.1` and *refuses to start* on any wider `WS_HOST` without a token — put a local reverse proxy in front for TLS and public reachability.
- **Private mode**: `WS_TOKEN` set. Clients must send the token as the first WebSocket message (the legacy `?token=` query form is gone — it leaked the token into request logs); without it they see the offline overlay. Build the frontend with `VITE_WS_TOKEN` set to the same value. Caveat: that token is baked into the shipped JS bundle, so private mode only makes sense with private frontend hosting.

Without `VITE_WS_URL` the site still deploys and just shows the offline overlay.

### Kubernetes (workers + control-plane + autoscaler)

`k8s/` ships the full stack for a cluster with `kustomize` overlays
(`overlays/dev` for minikube, `overlays/gvisor` for the runsc boundary):

- **worker** — `localhost/homepage-worker` pods; the securityContext carries
  the jail capability set, the Localhost seccomp allowlist, a read-only
  rootfs with tmpfs `/var/lib/sessions` + `/tmp`, 1.5Gi/1 limits, and the
  content ConfigMap at `/home/tulip/content` (content edits = apply, no
  image rebuild).
- **control-plane** — owns `/api/admit`, `/api/queue/:ticket`, `/api/hosts`
  and the **autoscaler**: it reads the redis waiting-room queue plus worker
  heartbeats and patches the worker Deployment replicas (min/max via env).
  RBAC: only `deployments get` + `deployments/scale patch` in the namespace.
- **redis** — control plane only; session traffic never touches it.

```sh
minikube addons enable ingress
kubectl create namespace tulip
kubectl -n tulip create secret generic tulip-secrets \
  --from-literal=ws-token="$WS_TOKEN" --from-literal=ops-token="$OPS_TOKEN"
scripts/k8s-dev.sh             # build, load images, apply, rollouts, cache cleanup
```

Ingress route table: `/ws`, `/api/file*`, `/api/replay`, `/api/health`,
`/api/metrics` → worker; `/api/admit`, `/api/queue/:ticket`, `/api/hosts` →
control-plane. cert-manager issuers ship in `k8s/base/issuer.yaml` (needs
`minikube addons enable cert-manager` or a cluster with the CRDs). With the
ingress fronting visitors, set the worker's `TRUST_PROXY=1` (the dev overlay
defaults do) so the per-IP abuse floor keys on real client addresses.

## Deployment

The frontend deploys to GitHub Pages (base `/homepage/`):

1. Push to `main`; GitHub Actions (`.github/workflows/deploy.yml`) builds and publishes.
2. In the repo's *Settings → Secrets and variables → Actions → Variables*, set the build vars:

   | Variable          | Purpose                                                                                                       |
   | ----------------- | ------------------------------------------------------------------------------------------------------------- |
   | `VITE_WS_URL`     | Shell backend WebSocket URL (e.g. `wss://…/ws`); required unless only the broker is used.                      |
   | `VITE_API_URL`    | Matching HTTP base (e.g. `https://…`) for `/api/file*` and `/api/replay`.                                      |
   | `VITE_WS_TOKEN`   | Same value as the server's `WS_TOKEN` — private mode only; it ships in the bundle, so never for public sites.  |
   | `VITE_BROKER_URL` | Base URL of a broker-enabled host (`https://…`); enables the multi-host pre-flight. Optional — see below.       |

The backend is a host process (it needs `docker run`), so Pages cannot host it — run it on a Docker-capable machine behind a wss-capable reverse proxy. It has two auth modes:

- **Public mode** (default): `WS_TOKEN` unset. Every visitor gets a jailed shell. The server binds `127.0.0.1` and *refuses to start* on any wider `WS_HOST` without a token — put a local reverse proxy in front for TLS and public reachability.
- **Private mode**: `WS_TOKEN` set. Clients must send the token as the first WebSocket message (the legacy `?token=` query form is gone — it leaked the token into request logs); without it they see the offline overlay. Build the frontend with `VITE_WS_TOKEN` set to the same value. Caveat: that token is baked into the shipped JS bundle, so private mode only makes sense with private frontend hosting.

Without `VITE_WS_URL` the site still deploys and just shows the offline overlay.

### Broker mode (multi-host waiting room)

One host is a ceiling (`MAX_SESSIONS` per machine). To run several hosts behind
one public origin, point them all at a shared redis with `BROKER_REDIS_URL` —
each instance then joins the broker:

- **Capacity stays per-host.** Redis holds only the control plane: the global
  waiting-room queue (`hp:queue`), admission tickets (`hp:ticket:<t>`), visitor
  budgets (`hp:visitor:<id>`) and a presence heartbeat (`hp:hosts`, 5s tick, a
  host reads as gone after 15s). Session data-plane traffic stays
  client↔host WebSocket direct; session secrets never touch redis.
- **Any host drains when it has room.** A saturated host answers client
  preflights with a waiting-room ticket; whichever host finds local headroom
  next grants the ticket against *its own* capacity, stamping the ticket with
  its `HOST_PUBLIC_URL` (or none — clients then stay on the same public
  origin, which is what you want when a reverse proxy fronts all hosts).
- **The control plane is plain HTTP**: `POST /api/admit` →
  `{granted, ticket, endpoint}` or `{queued, ticket, position}`; the client
  then connects to the endpoint and opens its WS with `create{ticket}`, which
  the host redeems. `GET /api/queue/:ticket` polls position/grant;
  `GET /api/hosts` is an ops view of who is alive and how loaded. The two ops
  endpoints (`/api/hosts`, `/api/metrics`) are not public surface: they
  require `Authorization: Bearer <OPS_TOKEN>`, falling back to `WS_TOKEN`
  when `OPS_TOKEN` is unset. Set
  `CORS_ORIGINS` to the site's origin when you front the broker publicly —
  the API tightens from reflect-any to the allowlist the moment the variable
  is set.
- **Old clients keep working** unchanged: a WS `create` without a ticket falls
  back to the answering host's own hard cap and local waiting room.
- Dead hosts self-heal: their heartbeat ages out (≤20s), queue tickets expire,
  and leaked visitor-budget counters expire within an hour.

Locally, the two-host shape is:

```sh
docker run -d --rm -p 6399:6379 redis:7-alpine
BROKER_REDIS_URL=redis://127.0.0.1:6399 HOST_ID=a WS_PORT=8787 npm run start -w apps/shell-server
BROKER_REDIS_URL=redis://127.0.0.1:6399 HOST_ID=b WS_PORT=8788 npm run start -w apps/shell-server
```

The frontend's broker pre-flight (`VITE_BROKER_URL`) points at any
broker-enabled host; visitors then land on whichever host admits them,
and a page reload reattaches on the granting host directly. Without it,
direct-WS visitors still queue — just per-host.

## Content

Markdown files under `content/` are what `open` and the command palette can open. They are mounted read-only at runtime, so editing content needs no image rebuild.

## Explicitly out of scope (post-MVP)

Public-facing auth/TLS termination (reverse proxy territory), tmux session persistence, deep mobile adaptation. (Warm pools and the single-box bwrap jail architecture shipped — see the concurrency ladder in Features.)
