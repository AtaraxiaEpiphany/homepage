import { describe, expect, it } from "vitest";
import { createUidLease } from "./uid-lease.js";

describe("createUidLease", () => {
  it("leases uids in order from the base", () => {
    const l = createUidLease(10000, 3);
    expect(l.lease()).toBe(10000);
    expect(l.lease()).toBe(10001);
    expect(l.lease()).toBe(10002);
  });

  it("throws when exhausted", () => {
    const l = createUidLease(10000, 2);
    l.lease();
    l.lease();
    expect(() => l.lease()).toThrow("no free jail uids");
  });

  it("recycles a released uid into the free list", () => {
    const l = createUidLease(10000, 2);
    const a = l.lease();
    l.lease();
    l.release(a);
    expect(l.lease()).toBe(a);
  });

  it("ignores double release", () => {
    const l = createUidLease(10000, 2);
    const a = l.lease();
    l.release(a);
    l.release(a);
    // double release must not create a second free slot: exactly two leases
    // succeed (the recycled one plus the untouched other), the third throws.
    l.lease();
    l.lease();
    expect(() => l.lease()).toThrow("no free jail uids");
  });

  it("release of an unknown uid is a no-op that cannot exceed capacity", () => {
    const l = createUidLease(10000, 1);
    l.release(424242);
    expect(() => {
      l.lease();
      l.lease();
    }).toThrow("no free jail uids");
  });
});
