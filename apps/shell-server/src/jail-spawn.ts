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

export interface JailRlimits {
  /** RLIMIT_AS in KB (1GB keeps fzf's Go arena reservations alive). */
  asKb: number;
  /** RLIMIT_NPROC — per-uid, and the lease makes that per-session. */
  procs: number;
  /** RLIMIT_NOFILE. */
  fds: number;
  /** RLIMIT_FSIZE in KB — caps a single file write. */
  fileKb: number;
}

/** Env form jail-login reads (see container/jail/jail-login). */
export const jailRlimitEnv = (r: JailRlimits): Record<string, string> => ({
  JAIL_RLIMIT_AS_KB: String(r.asKb),
  JAIL_RLIMIT_PROCS: String(r.procs),
  JAIL_RLIMIT_FDS: String(r.fds),
  JAIL_RLIMIT_FILE_KB: String(r.fileKb),
});

const SESSION_ENV_KEYS = [
  "PATH",
  "LANG",
  "TZ",
  "ZDOTDIR",
  "ZIM_HOME",
  "ZIM_CONFIG_FILE",
  "BAT_CONFIG_PATH",
  "TERM_PROGRAM",
] as const;

/**
 * Env for the session pty — a WHITELIST, never a spread of process.env: the
 * server process holds WS_TOKEN/OPS_TOKEN/BROKER_REDIS_URL, and anything
 * spread here lands in every visitor's zsh (`env`, /proc/self/environ).
 * TERM/COLORTERM are forced for the terminal contract (session.ts).
 */
export const sessionEnv = (
  base: NodeJS.ProcessEnv,
  rlimits: JailRlimits,
): Record<string, string> => {
  const env: Record<string, string> = { ...jailRlimitEnv(rlimits) };
  for (const key of SESSION_ENV_KEYS) {
    const v = base[key];
    if (v !== undefined) env[key] = v;
  }
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  return env;
};
