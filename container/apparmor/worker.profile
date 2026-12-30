#include <tunables/global>

# tulip worker — best-effort AppArmor layer (see .agent/notes/adr/0005).
# seccomp + the capability boundary are the enforced gate; this profile is
# wired into the k8s pod securityContext where the runtime supports it and
# documented for hosts where apparmor_parser is available. Load with:
#   sudo apparmor_parser -r container/apparmor/worker.profile
# and reference it as "tulip-worker".

profile tulip-worker flags=(attach_disconnected,mediate_deleted) {
  #include <abstractions/base>
  #include <abstractions/nameservice>

  # The server runs as root in-container (jail builder) and drops every
  # session to a tulipjN uid. Writable paths are the session tmpfs and /tmp.
  /var/lib/sessions/** rwklx,
  /tmp/** rwklx,

  # Read-only rootfs: the shell stack, node runtime, server sources.
  /usr/** r,
  /bin/** r,
  /sbin/** r,
  /lib/** r,
  /lib64/** r,
  /opt/** r,
  /etc/** r,
  /srv/server/** r,
  /home/tulip/content/** r,
  /dev/tty rw,
  /dev/pts/** rw,
  /proc/** r,
  /sys/fs/cgroup/** r,

  # Jail-builder needs: mount/unshare family for root only (caps carry the
  # split), then the session holds zero caps.
  mount,
  umount,
  pivot_root,
  capability sys_admin,
  capability chown,
  capability dac_override,
  capability fowner,
  capability fsetid,
  capability setuid,
  capability setgid,
  capability kill,

  # Deny the obvious exfil/hardware channels.
  deny network packet,
  deny /dev/mem rwklx,
  deny /dev/kmem rwklx,
}
