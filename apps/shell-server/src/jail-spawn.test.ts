import { describe, expect, it } from "vitest";
import { jailLoginArgs, strayKillArgs } from "./jail-spawn.js";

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
