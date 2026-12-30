/**
 * Command builders for the collapsed worker shape: the server runs INSIDE
 * the sandbox-hosting container, so jails spawn as direct child processes
 * (`jail-login <uid>`) instead of `docker exec` hops. Pure — unit-tested in
 * jail-spawn.test.ts; session.ts consumes.
 */

const JAIL_LOGIN = "/usr/local/sbin/jail-login";

/** node-pty spawn args for one jailed session shell. */
export const jailLoginArgs = (uid: number): string[] => [JAIL_LOGIN, String(uid)];

/** Sweep one uid for processes orphaned by a dead exec client. */
export const strayKillArgs = (uid: number): string[] => [
  "pkill",
  "-KILL",
  "-U",
  String(uid),
];
