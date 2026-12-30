import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryAdmission } from "./memory.js";

describe("MemoryAdmission", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  interface Overrides {
    maxSessions?: number;
    visitorMaxSessions?: number;
    queueMax?: number;
    queueTimeoutMs?: number;
  }
  const make = (overrides: Overrides = {}) => {
    let bound = 0;
    const store = new MemoryAdmission(
      overrides.maxSessions ?? 2,
      () => bound,
      overrides.visitorMaxSessions ?? 1,
      overrides.queueMax ?? 3,
      overrides.queueTimeoutMs ?? 120_000,
    );
    return { store, setBound: (n: number) => (bound = n) };
  };

  it("admits while capacity lasts, then queues", async () => {
    const { store, setBound } = make({ maxSessions: 1 });
    setBound(0);
    await expect(store.tryAcquire("v1")).resolves.toEqual({ verdict: "admit" });
    setBound(1);
    await expect(store.tryAcquire("v2")).resolves.toEqual({ verdict: "queue" });
  });

  it("rejects when the visitor already holds its budget", async () => {
    const { store } = make();
    await store.tryAcquire("v1");
    await expect(store.tryAcquire("v1")).resolves.toEqual({
      verdict: "reject",
      code: "visitor_limit",
    });
  });

  it("rejects with queue_full when the waiting room is full", async () => {
    const { store, setBound } = make({ maxSessions: 1, queueMax: 1 });
    setBound(0);
    await store.tryAcquire("a"); // admitted while free
    setBound(1);
    await expect(store.tryAcquire("b")).resolves.toEqual({ verdict: "queue" });
    await store.enqueue("b"); // caller-side: queue verdict → enqueue
    await expect(store.tryAcquire("c")).resolves.toEqual({
      verdict: "reject",
      code: "queue_full",
    });
  });

  it("grants a queued visitor when capacity frees", async () => {
    const { store, setBound } = make({ maxSessions: 1 });
    setBound(1);
    await store.tryAcquire("a"); // holds the slot
    const handle = await store.enqueue("b");
    const granted = handle.granted();
    setBound(0);
    store.release("a");
    await expect(granted).resolves.toBe("granted");
    await expect(store.tryAcquire("b")).resolves.toEqual({
      verdict: "reject",
      code: "visitor_limit",
    }); // the grant charged b's budget
  });

  it("cancels a queued entry", async () => {
    const { store, setBound } = make({ maxSessions: 1 });
    setBound(1);
    const handle = await store.enqueue("b");
    const granted = handle.granted();
    handle.cancel();
    await expect(granted).resolves.toBe("canceled");
    expect(store.queueDepth()).toBe(0);
  });

  it("times a queued entry out after queueTimeoutMs", async () => {
    const { store, setBound } = make({ maxSessions: 1, queueTimeoutMs: 60_000 });
    setBound(1);
    const handle = await store.enqueue("b");
    const granted = handle.granted();
    vi.advanceTimersByTime(60_001);
    await expect(granted).resolves.toBe("timeout");
    expect(store.queueDepth()).toBe(0);
  });

  it("rotates a queued visitor whose budget vanished, granting later entries", async () => {
    const { store, setBound } = make({ maxSessions: 2, visitorMaxSessions: 1 });
    setBound(2);
    await store.tryAcquire("x");
    await store.tryAcquire("y");
    const hB = await store.enqueue("b");
    const hC = await store.enqueue("c");
    const grantedB = hB.granted();
    const grantedC = hC.granted();
    // b's budget fills behind its back: with the fake capacity dropped the
    // direct acquire charges b while it sits in the queue.
    setBound(1);
    await store.tryAcquire("b");
    store.release("x");
    await expect(grantedC).resolves.toBe("granted");
    vi.advanceTimersByTime(120_001);
    await expect(grantedB).resolves.toBe("timeout"); // b rotated, never granted
  });

  it("fires depth listeners on enqueue and settle", async () => {
    const { store, setBound } = make({ maxSessions: 1 });
    setBound(1);
    const depths: number[] = [];
    store.onDepthChange(() => depths.push(store.queueDepth()));
    await store.enqueue("b");
    const handle = await store.enqueue("c");
    handle.cancel();
    expect(depths).toEqual([1, 2, 1]);
  });
});
