import { describe, expect, it } from "vitest";
import { effectiveTimeouts } from "./timeout-policy.js";

describe("effectiveTimeouts", () => {
  const maxGrace = 30_000;
  const minGrace = 5_000;
  const maxIdle = 30 * 60_000;
  const minIdle = 180_000;

  it("returns the maxima at zero utilization", () => {
    const t = effectiveTimeouts(0, 8, maxGrace, minGrace, maxIdle, minIdle);
    expect(t).toEqual({ graceMs: maxGrace, idleMs: maxIdle });
  });

  it("returns the maxima at exactly half utilization", () => {
    const t = effectiveTimeouts(4, 8, maxGrace, minGrace, maxIdle, minIdle);
    expect(t).toEqual({ graceMs: maxGrace, idleMs: maxIdle });
  });

  it("returns the floors at full saturation", () => {
    const t = effectiveTimeouts(8, 8, maxGrace, minGrace, maxIdle, minIdle);
    expect(t).toEqual({ graceMs: minGrace, idleMs: minIdle });
  });

  it("lerps linearly between half and full utilization", () => {
    // u = 0.75 → k = 0.5 → midpoint between max and min
    const t = effectiveTimeouts(6, 8, maxGrace, minGrace, maxIdle, minIdle);
    expect(t.graceMs).toBe((maxGrace + minGrace) / 2);
    expect(t.idleMs).toBe((maxIdle + minIdle) / 2);
  });

  it("clamps to the floors when over capacity", () => {
    const t = effectiveTimeouts(99, 8, maxGrace, minGrace, maxIdle, minIdle);
    expect(t).toEqual({ graceMs: minGrace, idleMs: minIdle });
  });

  it("never divides by zero at max=0", () => {
    const t = effectiveTimeouts(0, 0, maxGrace, minGrace, maxIdle, minIdle);
    expect(t).toEqual({ graceMs: maxGrace, idleMs: maxIdle });
  });
});
