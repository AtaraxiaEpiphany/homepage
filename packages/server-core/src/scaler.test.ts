import { describe, expect, it } from "vitest";
import { targetReplicas, effectiveBound } from "./scaler.js";

const base = { min: 1, max: 3, maxSessions: 8 };

describe("targetReplicas", () => {
  it("scales up when visitors are waiting and headroom under max", () => {
    expect(targetReplicas({ ...base, waiting: 1, bound: 8, replicas: 1 })).toBe(2);
  });

  it("holds at max even with waiting visitors", () => {
    expect(targetReplicas({ ...base, waiting: 5, bound: 24, replicas: 3 })).toBe(3);
  });

  it("scales down only when everything fits one fewer worker", () => {
    expect(targetReplicas({ ...base, waiting: 0, bound: 4, replicas: 2, minHostBound: 0 })).toBe(1);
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

describe("effectiveBound", () => {
  const maxSessions = 8;

  it("adds the shortfall of unscheduled replicas so admission queues at current fleet capacity", () => {
    // 1 live worker (bound 3), fleet worst case 2: 3 + 8 = 11 — a 16-cap
    // store queues when bound reaches 8 (current fleet), not 16.
    expect(effectiveBound({ bound: 3, replicas: 1, maxReplicas: 2, maxSessions })).toBe(11);
  });

  it("is plain bound once the fleet is fully scheduled", () => {
    expect(effectiveBound({ bound: 16, replicas: 2, maxReplicas: 2, maxSessions })).toBe(16);
  });

  it("never subtracts (more scheduled replicas than worst case clamp)", () => {
    expect(effectiveBound({ bound: 5, replicas: 3, maxReplicas: 2, maxSessions })).toBe(5);
  });
});

describe("targetReplicas scale-down guard (minHostBound)", () => {
  const maxSessions = 8;

  it("refuses scale-down while every worker holds sessions", () => {
    // 2 workers, 4 bound on each: aggregate fits 1 worker (4 <= 8) but k8s
    // picks the pod to delete arbitrarily — a busy one dies mid-session.
    expect(
      targetReplicas({ waiting: 0, bound: 8, replicas: 2, min: 1, max: 3, maxSessions, minHostBound: 4 }),
    ).toBe(2);
  });

  it("allows scale-down once some worker is fully idle", () => {
    expect(
      targetReplicas({ waiting: 0, bound: 8, replicas: 2, min: 1, max: 3, maxSessions, minHostBound: 0 }),
    ).toBe(1);
  });
});
