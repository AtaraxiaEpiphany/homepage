import { describe, expect, it } from "vitest";
import { jailLoginArgs, jailRlimitEnv, sessionEnv, strayKillArgs } from "./jail-spawn.js";

describe("jailLoginArgs", () => {
  it("spawns the image-baked jail-login with the leased uid", () => {
    expect(jailLoginArgs(10007)).toEqual(["/usr/local/sbin/jail-login", "10007"]);
  });

  it("passes any leased uid through unchanged (validation lives in jail-login)", () => {
    expect(jailLoginArgs(999)).toEqual(["/usr/local/sbin/jail-login", "999"]);
  });
});

describe("strayKillArgs", () => {
  it("sweeps one uid with pkill", () => {
    expect(strayKillArgs(10003)).toEqual(["pkill", "-KILL", "-U", "10003"]);
  });
});

describe("jailRlimitEnv", () => {
  it("maps each rlimit to its JAIL_RLIMIT_* env name as strings", () => {
    expect(
      jailRlimitEnv({ asKb: 1048576, procs: 64, fds: 128, fileKb: 32768 }),
    ).toEqual({
      JAIL_RLIMIT_AS_KB: "1048576",
      JAIL_RLIMIT_PROCS: "64",
      JAIL_RLIMIT_FDS: "128",
      JAIL_RLIMIT_FILE_KB: "32768",
    });
  });
});

describe("sessionEnv", () => {
  it("builds a minimal env: no secrets from the server environment leak in", () => {
    const env = sessionEnv(
      { WS_TOKEN: "s3cret", OPS_TOKEN: "ops3cret", BROKER_REDIS_URL: "redis://x", PATH: "/usr/bin" },
      { asKb: 1048576, procs: 64, fds: 128, fileKb: 32768 },
    );
    expect(env.WS_TOKEN).toBeUndefined();
    expect(env.OPS_TOKEN).toBeUndefined();
    expect(env.BROKER_REDIS_URL).toBeUndefined();
  });

  it("keeps the session runtime essentials and the rlimit vars", () => {
    const env = sessionEnv(
      { PATH: "/usr/bin:/bin", TERM: "xterm-256color", LANG: "C.UTF-8" },
      { asKb: 1048576, procs: 64, fds: 128, fileKb: 32768 },
    );
    expect(env).toMatchObject({
      PATH: "/usr/bin:/bin",
      TERM: "xterm-256color",
      COLORTERM: "truecolor",
      JAIL_RLIMIT_AS_KB: "1048576",
      JAIL_RLIMIT_PROCS: "64",
      JAIL_RLIMIT_FDS: "128",
      JAIL_RLIMIT_FILE_KB: "32768",
    });
  });
});
