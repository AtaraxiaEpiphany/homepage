import { describe, expect, it } from "vitest";
import { targetReplicas } from "./scaler.js";

const base = { min: 1, max: 3, maxSessions: 8 };

describe("targetReplicas", () => {
  it("scales up when visitors are waiting and headroom under max", () => {
    expect(targetReplicas({ ...base, waiting: 1, bound: 8, replicas: 1 })).toBe(2);
  });

  it("holds at max even with waiting visitors", () => {
    expect(targetReplicas({ ...base, waiting: 5, bound: 24, replicas: 3 })).toBe(3);
  });

  it("scales down only when everything fits one fewer worker", () => {
    expect(targetReplicas({ ...base, waiting: 0, bound: 4, replicas: 2 })).toBe(1);
  });

  it("does not scale down below min", () => {
    expect(targetReplicas({ ...base, waiting: 0, bound: 0, replicas: 1 })).toBe(1);
  });

  it("holds steady when load fills the current fleet", () => {
    // 12 bound + 0 waiting against 2 workers × 8 = 16: no scale-down, no demand
    expect(targetReplicas({ ...base, waiting: 0, bound: 12, replicas: 2 })).toBe(2);
  });

  it("treats waiting visitors as demand regardless of current bound", () => {
    expect(targetReplicas({ ...base, waiting: 1, bound: 0, replicas: 1 })).toBe(2);
  });

  it("clamps replicas up to max and down to min before comparing", () => {
    expect(targetReplicas({ ...base, waiting: 1, bound: 0, replicas: 5 })).toBe(3);
    expect(targetReplicas({ ...base, waiting: 0, bound: 0, replicas: 0 })).toBe(1);
  });
});
