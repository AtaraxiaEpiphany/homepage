#!/bin/sh
# Dev loop for the k8s deployment on minikube:
#   1. build worker + control-plane images (rootless podman)
#   2. load them into the minikube node
#   3. copy the seccomp allowlist where the kubelet expects it
#   4. apply the dev overlay (needs --load-restrictor for ../content refs)
#   5. wait for rollouts
#
# Prereqs: minikube running with the ingress addon
#   minikube addons enable ingress
# and secrets created once:
#   kubectl -n tulip create secret generic tulip-secrets \
#     --from-literal=ws-token="$WS_TOKEN" --from-literal=ops-token="$OPS_TOKEN"
set -eu

echo "==> building images"
pnpm run build:worker-image
podman build --network host -f container/Dockerfile.control-plane -t homepage-control-plane:dev .

echo "==> loading into minikube (podman store → tarball: minikube cannot read rootless podman directly)"
podman save -o /tmp/homepage-worker.tar homepage-worker:dev
podman save -o /tmp/homepage-cp.tar homepage-control-plane:dev
minikube image load /tmp/homepage-worker.tar
minikube image load /tmp/homepage-cp.tar
rm -f /tmp/homepage-worker.tar /tmp/homepage-cp.tar

echo "==> installing the seccomp allowlist on the node"
minikube ssh "sudo mkdir -p /var/lib/kubelet/seccomp"
minikube cp container/seccomp/worker.json /tmp/worker.json
minikube ssh "sudo mv /tmp/worker.json /var/lib/kubelet/seccomp/worker.json"

echo "==> applying k8s/overlays/dev"
kubectl kustomize k8s/overlays/dev --load-restrictor=LoadRestrictionsNone | kubectl apply -f -

echo "==> best-effort ClusterIssuer (needs cert-manager CRDs)"
kubectl apply -f k8s/base/issuer.yaml || echo "cert-manager CRDs absent — enable with: minikube addons enable cert-manager"

echo "==> rollout status"
kubectl -n tulip rollout status deployment/control-plane
kubectl -n tulip rollout status deployment/homepage-worker

echo "==> reclaiming build caches (host disk is small)"
# podman build leaves per-stage dangling images ~1.3GB each; plain
# `image prune -f` does not touch them.
podman images -a --filter dangling=true --format '{{.ID}}' | xargs -r podman rmi -f
podman container prune -f
# dangling layers inside the node only; images with running pods survive
minikube ssh "sudo crictl rmi --prune" 2>/dev/null || true
df -h /mnt/vdb | tail -1

echo "==> done. Front the ingress with: minikube service -n ingress-nginx ingress-nginx-controller --url"
