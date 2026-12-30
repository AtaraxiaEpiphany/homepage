#!/bin/sh
# Run the worker container for local e2e / manual use (rootless podman).
#   RATE_LIMIT_DISABLED=1 VISITOR_MAX_SESSIONS=3 REATTACH_GRACE_MS=3000 \
#     pnpm run run:worker
set -eu
IMAGE="${WORKER_IMAGE:-homepage-worker:dev}"
# The server must bind 0.0.0.0 inside the container for the port mapping to
# work, and the fail-closed guard refuses a wide bind without WS_TOKEN — so
# local runs are private mode by construction. Start vite with the same
# value in VITE_WS_TOKEN so the frontend authenticates its first frame.
WS_TOKEN="${WS_TOKEN:?set WS_TOKEN (the container binds 0.0.0.0, so private mode is required)}"
exec podman run --rm --name homepage-worker-e2e \
  -p "${HOST_PORT:-18787}:8787" \
  -v "$(pwd)/content:/home/tulip/content:ro" \
  --cap-add SYS_ADMIN --cap-add CHOWN --cap-add DAC_OVERRIDE \
  --cap-add FOWNER --cap-add FSETID --cap-add SETUID --cap-add SETGID \
  --cap-add KILL \
  --security-opt seccomp="$(pwd)/container/seccomp/worker.json" \
  --tmpfs /var/lib/sessions:rw,nosuid,size=512m,mode=755 \
  -e WS_PORT=8787 \
  -e WS_HOST=0.0.0.0 \
  -e WS_TOKEN="$WS_TOKEN" \
  -e OPS_TOKEN \
  -e RATE_LIMIT_DISABLED \
  -e VISITOR_MAX_SESSIONS \
  -e REATTACH_GRACE_MS \
  -e MAX_SESSIONS \
  -e IDLE_TIMEOUT_MS \
  "$IMAGE"
