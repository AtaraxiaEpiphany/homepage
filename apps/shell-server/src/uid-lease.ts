/**
 * Free-list uid lease, dependency-free. One uid per live session — bwrap
 * drops to it via setpriv, so kernel per-uid accounting (RLIMIT_NPROC,
 * process ownership) becomes per-session isolation for free. Release
 * happens only after the stray-kill completed, so a recycled uid never
 * inherits a live process. uid.ts wires this to the configured range.
 */
export interface UidLease {
  lease: () => number;
  release: (uid: number) => void;
  readonly size: number;
}

export function createUidLease(base: number, slots: number): UidLease {
  const free: number[] = [];
  for (let i = 0; i < slots; i++) free.push(base + i);

  return {
    lease(): number {
      const uid = free.shift();
      if (uid === undefined) {
        // Unreachable while slots >= maxSessions (the admission invariant
        // bounds live sessions); a spawn_failed refund is the honest answer
        // if ever hit.
        throw new Error("no free jail uids");
      }
      return uid;
    },
    release(uid: number): void {
      // Range-checked: a stray-kill refund of a foreign uid must never
      // smuggle an out-of-range uid into the free list.
      if (uid >= base && uid < base + slots && !free.includes(uid)) free.push(uid);
    },
    size: slots,
  };
}
