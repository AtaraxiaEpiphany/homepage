import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WarmPool } from "./pool.js";
import type { Session } from "./session.js";

/** Minimal duck-typed Session: only what WarmPool touches. */
function fakeSession() {
  const s = {
    pooledAt: null as number | null,
    onPooledExit: null as (() => void) | null,
    exited: false,
    kill() {
      s.exited = true;
    },
  };
  return s as unknown as Session;
}

describe("WarmPool", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const make = (opts: {
    size: number;
    maxSessions?: number;
    ttlMs?: number;
    bound?: () => number;
    queueDepth?: () => number;
  }) => {
    const spawned: Session[] = [];
    const pool = new WarmPool(
      opts.size,
      () => {
        const s = fakeSession();
        spawned.push(s);
        return s;
      },
      opts.bound ?? (() => 0),
      {
        maxSessions: opts.maxSessions ?? 8,
        poolShellTtlMs: opts.ttlMs ?? 600_000,
      },
    );
    return { pool, spawned };
  };

  it("fills toward size while capacity allows", () => {
    const { pool, spawned } = make({ size: 3, maxSessions: 8 });
    pool.fill();
    expect(spawned).toHaveLength(3);
    expect(pool.reserved()).toBe(3);
  });

  it("stops at the bound + reserved + queue < maxSessions invariant", () => {
    const { pool, spawned } = make({ size: 3, maxSessions: 4, bound: () => 2 });
    pool.fill();
    expect(spawned).toHaveLength(2);
  });

  it("shrinks warm spares when queued visitors outrank them", () => {
    const { pool, spawned } = make({ size: 2, maxSessions: 8, bound: () => 5 });
    pool.fill(); // 5 + 2 ready < 8 → two warm spares
    expect(spawned).toHaveLength(2);
    pool.queueDepth = () => 2; // waiting room fills: 5 + 2 + 2 > 8
    pool.fill();
    expect(spawned[1]!.exited).toBe(true); // shed from the tail
    expect(spawned[0]!.exited).toBe(false);
    expect(pool.reserved()).toBe(1);
  });

  it("take() hands a shell out once and refills asynchronously", () => {
    const { pool, spawned } = make({ size: 1 });
    pool.fill();
    const first = pool.take();
    expect(first).not.toBeNull();
    expect(pool.take()).toBeNull();
    vi.advanceTimersByTime(1); // flush fillAsync
    expect(spawned).toHaveLength(2); // refilled
  });

  it("refills after a pooled shell dies young, on a delay", () => {
    const { pool, spawned } = make({ size: 1 });
    pool.fill();
    const s = spawned[0]!;
    s.onPooledExit?.(); // died while pooled, livedMs ≈ 0
    vi.advanceTimersByTime(1);
    expect(spawned).toHaveLength(1); // no immediate respawn
    vi.advanceTimersByTime(2_001);
    expect(spawned).toHaveLength(2); // delayed refill
  });

  it("churns shells past the TTL and refills", () => {
    const { pool, spawned } = make({ size: 1, ttlMs: 60_000 });
    pool.fill();
    expect(spawned).toHaveLength(1);
    // sweeps run at 30s/60s/90s; the shell goes stale once a sweep's cutoff
    // (now - 60s) moves past pooledAt — the 90s sweep
    vi.advanceTimersByTime(91_000);
    expect(spawned[0]!.exited).toBe(true);
    expect(spawned).toHaveLength(2);
  });

  it("dispose kills every ready shell and stops refilling", () => {
    const { pool, spawned } = make({ size: 2 });
    pool.fill();
    pool.dispose();
    expect(spawned.every((s) => s.exited)).toBe(true);
    pool.fill();
    expect(spawned).toHaveLength(2); // disposed → no more spawns
  });
});
