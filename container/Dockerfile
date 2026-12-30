# syntax=docker/dockerfile:1
# Worker image: the sandbox host AND the shell-server in one container.
# The server runs INSIDE the jail-hosting container (jails spawn as direct
# children — see container/jail/jail-login), so this image layers the Node
# runtime and the compiled server on top of the daily-driver shell stack.
#
# Stage build: pnpm workspace install + `pnpm deploy` of the shell-server
# with production deps (tsx is a runtime dep — @homepage/shared exports TS
# source, and the server imports it live).
FROM node:22-bookworm-slim AS build
# node-gyp needs python3 + a C++ toolchain to build node-pty's binding.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /repo
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY apps/shell-server/package.json apps/shell-server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/server-core/package.json packages/server-core/
RUN pnpm install --frozen-lockfile
COPY apps/shell-server/ apps/shell-server/
COPY packages/shared/ packages/shared/
COPY packages/server-core/ packages/server-core/
RUN pnpm deploy --legacy --filter @homepage/shell-server --prod /srv/server

# ubuntu:24.04 — glibc base keeps the vendored gnu builds (eza) working;
# alpine/musl would not. Package and binary installation lives in
# container/scripts/ (netshoot-style: thin declarative Dockerfile, COPY a
# script and run it) so the toolchain stays reviewable and cache-friendly:
# each script is its own layer, so bumping fzf below doesn't redo apt.
FROM ubuntu:24.04

# Build-time knobs, passed to the scripts as environment variables.
ARG UBUNTU_MIRROR=mirrors.aliyun.com
ARG MIRROR_PROTOCOL=http
ARG FZF_VERSION=0.67.0
ARG EZA_VERSION=v0.23.5
ARG BAT_VERSION=v0.26.1
# BuildKit sets TARGETARCH itself (fzf tarball flavor in install-utils.sh).
ARG TARGETARCH
ARG ZIMFW_URL=https://github.com/zimfw/zimfw/releases/latest/download/zimfw.zsh

ENV DEBIAN_FRONTEND=noninteractive \
    TZ=Asia/Shanghai \
    LANG=C.UTF-8

# Point apt at a fast mirror (the linuxmirrors project script — understands
# noble's deb822 ubuntu.sources, covers the security suite, enables universe).
COPY container/scripts/apt-mirror.sh /tmp/apt-mirror.sh
RUN chmod +x /tmp/apt-mirror.sh && /tmp/apt-mirror.sh

# System packages, pinned fzf/eza binaries, fd/bat shims, layer cleanup.
COPY container/scripts/install-utils.sh /tmp/install-utils.sh
RUN chmod +x /tmp/install-utils.sh && /tmp/install-utils.sh

# Node runtime for the shell-server: copy the self-contained binary straight
# out of the official image instead of wiring a nodesource apt repo.
COPY --from=build /usr/local/bin/node /usr/local/bin/node

# tmux: user's daily config, vendored system-wide (HOME is an ephemeral tmpfs
# at runtime, so ~/.tmux.conf would not survive).
COPY dotfiles/tmux/tmux.conf /etc/tmux.conf
COPY dotfiles/tmux/theme-dark.conf dotfiles/tmux/theme-light.conf /etc/tmux/
RUN chmod -R a+rX /etc/tmux.conf /etc/tmux

# Non-root shell user "tulip" (uid 1000) — ubuntu:24.04 ships an 'ubuntu'
# user at that uid; drop it and reuse it. The tulipjN accounts name the
# per-session jail uids (10000..10031) that jail-login's setpriv drops to —
# they own no files and have no shell; passwd entries just make `ls -l`/
# `whoami` inside a jail human-readable.
RUN userdel -r ubuntu 2>/dev/null; useradd -m -u 1000 -s /usr/bin/zsh tulip \
 && i=0; while [ "$i" -lt 32 ]; do \
      useradd -M -u $((10000 + i)) -s /usr/sbin/nologin "tulipj$i" || exit 1; \
      i=$((i + 1)); \
    done

# zimfw headless install: download once, run `init` (≡ install, but startup-
# tailored) against .zimrc → /opt/zim/init.zsh + 14 modules.
# .zimrc is copied alone first so later dotfiles edits don't re-run this layer.
ENV ZIM_HOME=/opt/zim \
    ZIM_CONFIG_FILE=/opt/dotfiles/.zimrc \
    ZDOTDIR=/opt/dotfiles \
    BAT_CONFIG_PATH=/opt/dotfiles/bat/config
COPY dotfiles/.zimrc /opt/dotfiles/.zimrc
RUN mkdir -p "$ZIM_HOME" \
 && curl -fsSL --retry 3 -o "$ZIM_HOME/zimfw.zsh" "$ZIMFW_URL" \
 && zsh -c 'source ${ZIM_HOME}/zimfw.zsh init' \
 && zsh -c 'source ${ZIM_HOME}/init.zsh'

# The rest of the config (rc files, welcome screen, shell functions).
COPY dotfiles/ /opt/dotfiles/
RUN chmod -R a+rX /opt/dotfiles

# The per-session jail entrypoint. The worker runs as root (the jail mounts
# need CAP_SYS_ADMIN; jail-login drops to the session uid via setpriv before
# the shell execs), so no USER directive here.
COPY container/jail/jail-login /usr/local/sbin/jail-login
RUN chmod 755 /usr/local/sbin/jail-login

# The shell-server: deployed workspace package with production node_modules
# (node-pty's native binding is built in the build stage, linux/glibc).
ENV CONTENT_DIR=/home/tulip/content \
    NODE_ENV=production
COPY --from=build /srv/server /srv/server
WORKDIR /srv/server

EXPOSE 8787

# Root by necessity (jail builder); every session drops to its tulipjN uid.
CMD ["node_modules/.bin/tsx", "src/index.ts"]
