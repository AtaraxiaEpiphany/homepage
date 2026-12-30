import { config } from "./config.js";
import { createUidLease } from "./uid-lease.js";

/**
 * Configured lease over the image's jail uid range (tulipjN,
 * base..base+slots-1, fixed at image build time via passwd entries).
 * Mechanics live in uid-lease.ts (pure, unit-tested).
 */
const lease = createUidLease(config.jailUidBase, config.jailUidSlots);

export const leaseUid: () => number = lease.lease;
export const releaseUid: (uid: number) => void = lease.release;
