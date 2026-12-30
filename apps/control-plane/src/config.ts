const int = (name: string, fallback: number): number => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

/**
 * Control-plane config. Admission state lives in redis (BROKER_REDIS_URL is
 * mandatory here — without shared state there is nothing to control).
 */
export const config = {
  port: int("CP_PORT", 8788),
  /** Loopback by default like the worker; the ingress fronts it in k8s. */
  host: process.env.CP_HOST ?? "127.0.0.1",
  brokerRedisUrl: process.env.BROKER_REDIS_URL ?? "",
  opsToken: process.env.OPS_TOKEN ?? "",
  corsOrigins: (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  /** Worker fleet the scaler drives. */
  namespace: process.env.K8S_NAMESPACE ?? "tulip",
  workerDeployment: process.env.WORKER_DEPLOYMENT ?? "homepage-worker",
  scalerMinReplicas: int("SCALER_MIN_REPLICAS", 1),
  scalerMaxReplicas: int("SCALER_MAX_REPLICAS", 2),
  /** Sessions one worker hosts (must match the worker Deployment budget). */
  workerMaxSessions: int("WORKER_MAX_SESSIONS", 8),
  /** Waiting-room shape mirrored from the worker defaults. */
  visitorMaxSessions: int("VISITOR_MAX_SESSIONS", 1),
  queueMax: int("QUEUE_MAX", 8),
  queueTimeoutMs: int("QUEUE_TIMEOUT_MS", 120_000),
  /** Reconciler cadence — redis reads are cheap, k8s patches are rare. */
  scalerIntervalMs: int("SCALER_INTERVAL_MS", 5_000),
  /** Per-IP abuse floor for the public admission surface. */
  createRatePerMin: int("CREATE_RATE_PER_MIN", 6),
  createRateBurst: int("CREATE_RATE_BURST", 6),
  rateLimitDisabled: process.env.RATE_LIMIT_DISABLED === "1",
  /**
   * Trust the ingress chain for the abuse floor's IP key (see the worker's
   * TRUST_PROXY) — the control-plane serves the public admission surface.
   */
  trustProxy: process.env.TRUST_PROXY === "1" ? (address: string, hop: number) => hop === 0 : false,
};

if (config.brokerRedisUrl === "") {
  throw new Error("BROKER_REDIS_URL is required — the control-plane is broker mode only");
}
