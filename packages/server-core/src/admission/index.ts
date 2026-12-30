import type { RedisClientType } from "redis";
import { MemoryAdmission } from "./memory.js";
import { RedisAdmission } from "./redis.js";
import type { AdmissionStore } from "./types.js";

export interface AdmissionOptions {
  /** Empty string = single-host memory store; else redis broker mode. */
  redisUrl: string;
  maxSessions: number;
  capacityUsed: () => number;
  visitorMaxSessions: number;
  queueMax: number;
  queueTimeoutMs: number;
  /** Broker mode: this host's presence id and public WS base URL. */
  hostId: string;
  hostPublicUrl: string | null;
}

export interface AdmissionComponents {
  store: AdmissionStore;
  /** Non-null in broker mode — broker routes share the connection. */
  redis: RedisClientType | null;
}

/**
 * Admission factory, dependency-free of any specific app config. BROKER
 * (redis) mode hands back the connection for the broker endpoints; memory
 * mode returns null.
 */
export async function createAdmission(opts: AdmissionOptions): Promise<AdmissionComponents> {
  if (opts.redisUrl !== "") {
    const { createClient } = await import("redis");
    const redis = createClient({ url: opts.redisUrl });
    await redis.connect();
    return {
      store: new RedisAdmission(
        redis,
        opts.maxSessions,
        opts.capacityUsed,
        opts.visitorMaxSessions,
        opts.queueMax,
        opts.queueTimeoutMs,
        opts.hostId,
        opts.hostPublicUrl,
      ),
      redis,
    };
  }
  return {
    store: new MemoryAdmission(
      opts.maxSessions,
      opts.capacityUsed,
      opts.visitorMaxSessions,
      opts.queueMax,
      opts.queueTimeoutMs,
    ),
    redis: null,
  };
}

export type {
  AdmissionStore,
  QueueHandle,
  AcquireVerdict,
  QueueOutcome,
  RedeemResult,
} from "./types.js";
