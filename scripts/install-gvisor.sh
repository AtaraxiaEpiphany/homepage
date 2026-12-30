#!/bin/sh
# Install the gVisor runsc shim on the minikube node (phase 4, RFC 0001).
# Network note: the gvisor releases bucket must be reachable from THIS host;
# where GCS is blocked, download the two artifacts on a machine that can and
# scp them to /tmp before running this script:
#   https://storage.googleapis.com/gvisor/releases/release/latest/x86_64/runsc
#   https://storage.googleapis.com/gvisor/releases/release/latest/x86_64/containerd-shim-runsc-v1
set -eu
[ -f /tmp/runsc ] || curl -fsSL -o /tmp/runsc \
  "https://storage.googleapis.com/gvisor/releases/release/latest/x86_64/runsc"
[ -f /tmp/containerd-shim-runsc-v1 ] || curl -fsSL -o /tmp/containerd-shim-runsc-v1 \
  "https://storage.googleapis.com/gvisor/releases/release/latest/x86_64/containerd-shim-runsc-v1"
chmod +x /tmp/runsc /tmp/containerd-shim-runsc-v1

minikube cp /tmp/runsc /tmp/runsc
minikube cp /tmp/containerd-shim-runsc-v1 /tmp/containerd-shim-runsc-v1
minikube ssh "sudo install -o root -g root -m 0755 /tmp/runsc /usr/local/bin/runsc \
  && sudo install -o root -g root -m 0755 /tmp/containerd-shim-runsc-v1 /usr/local/bin/containerd-shim-runsc-v1"

# Register the runsc handler in the node's containerd and restart it.
minikube ssh "sudo sed -i 's|\[plugins.\"io.containerd.grpc.v1.cri\"\]|[plugins.\"io.containerd.grpc.v1.cri\"]\n  [plugins.\"io.containerd.grpc.v1.cri\".containerd]\n    [plugins.\"io.containerd.grpc.v1.cri\".containerd.runtimes]\n      [plugins.\"io.containerd.grpc.v1.cri\".containerd.runtimes.runsc]\n        runtime_type = \"io.containerd.runc.v2\"\n        [plugins.\"io.containerd.grpc.v1.cri\".containerd.runtimes.runsc.options]\n          TypeUrl = \"io.containerd.runc.v2\"| /etc/containerd/config.toml"
minikube ssh "sudo systemctl restart containerd || sudo service containerd restart"

echo "gvisor installed — apply k8s/overlays/gvisor to route worker pods through runsc"
