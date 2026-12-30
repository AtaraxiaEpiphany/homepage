import Fastify from "fastify";
import cors from "@fastify/cors";
import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import { setHeaderOptions, type AppsV1Api } from "@kubernetes/client-node";
import {
  createOpsGuard,
  createRateLimiter,
  effectiveBound,
  incCounter,
  RedisAdmission,
  sanitizeVisitor,
  socketIp,
  targetReplicas,
  GRANT_TTL_MS,
  HOSTS_KEY,
  HOST_STALE_MS,
  QUEUE_KEY,
  TICKET_KEY,
  type HostRecord,
} from "@homepage/server-core";
import { config } from "./config.js";

const app = Fastify({ logger: true, bodyLimit: 1024 * 1024, trustProxy: config.trustProxy });
const rateLimiter = createRateLimiter({
  createRatePerMin: config.createRatePerMin,
  createRateBurst: config.createRateBurst,
  authMaxFailures: 5,
  authLockoutMs: 60_000,
  maxWsPerIp: 8,
});
const opsGuard = createOpsGuard(config.opsToken);

const redis = createClient({ url: config.brokerRedisUrl });
await redis.connect();

/**
 * Aggregate admission view: `bound` is the sum of fresh worker heartbeats,
 * refreshed each reconcile tick and read synchronously by the admission
 * store (whose capacity hook is sync by contract). The store's cap is the
 * worst-case fleet; the capacity hook adds the shortfall of unscheduled
 * replicas (effectiveBound) so admission queues at the CURRENT fleet's
 * capacity — the scaler grows the fleet when waiters appear, and the
 * shortfall shrinks as replicas schedule. Grants are unpinned (u: null —
 * same public origin via the ingress); the redeeming worker charges its own
 * local capacity.
 */
let aggregateBound = 0;
let currentReplicas = config.scalerMinReplicas;
const admission = new RedisAdmission(
  redis,
  config.scalerMaxReplicas * config.workerMaxSessions,
  () =>
    effectiveBound({
      bound: aggregateBound,
      replicas: currentReplicas,
      maxReplicas: config.scalerMaxReplicas,
      maxSessions: config.workerMaxSessions,
    }),
  config.visitorMaxSessions,
  config.queueMax,
  config.queueTimeoutMs,
  "control-plane",
  null,
);

// k8s API is optional (local dev without a cluster): the scaler degrades to
// observation-only, admission keeps working.
let scale: AppsV1Api | null = null;
try {
  const { KubeConfig, AppsV1Api } = await import("@kubernetes/client-node");
  const kc = new KubeConfig();
  kc.loadFromDefault();
  scale = kc.makeApiClient(AppsV1Api);
} catch (err) {
  app.log.warn({ err }, "k8s API unavailable — scaler disabled, admission only");
}

const readFleet = async (): Promise<{ bound: number; minBound: number; freshCount: number }> => {
  const all = await redis.hGetAll(HOSTS_KEY);
  const now = Date.now();
  let bound = 0;
  let minBound = Number.MAX_SAFE_INTEGER;
  let freshCount = 0;
  for (const raw of Object.values(all)) {
    try {
      const rec = JSON.parse(raw) as HostRecord;
      if (now - rec.ts < HOST_STALE_MS) {
        freshCount += 1;
        bound += Math.max(0, rec.bound);
        minBound = Math.min(minBound, Math.max(0, rec.bound));
      }
    } catch {
      // skip malformed heartbeats
    }
  }
  return { bound, minBound: freshCount === 0 ? 0 : minBound, freshCount };
};

const reconcile = async (): Promise<void> => {
  try {
    const { bound, minBound } = await readFleet();
    aggregateBound = bound;
    if (scale === null) return;
    const waiting = await redis.lLen(QUEUE_KEY);
    const dep = await scale.readNamespacedDeployment({
      name: config.workerDeployment,
      namespace: config.namespace,
    });
    const replicas = dep.status?.replicas ?? dep.spec?.replicas ?? 1;
    currentReplicas = replicas;
    const target = targetReplicas({
      waiting,
      bound,
      minHostBound: minBound,
      replicas,
      min: config.scalerMinReplicas,
      max: config.scalerMaxReplicas,
      maxSessions: config.workerMaxSessions,
    });
    if (target !== replicas) {
      incCounter("scaler_patches_total", { direction: target > replicas ? "up" : "down" });
      await scale.patchNamespacedDeploymentScale(
        {
          name: config.workerDeployment,
          namespace: config.namespace,
          body: {
            metadata: { name: config.workerDeployment, namespace: config.namespace },
            spec: { replicas: target },
          },
        },
        // The generated patch serializer would negotiate json-patch, which an
        // object body is not — force the scale-subresource merge type.
        setHeaderOptions("Content-Type", "application/strategic-merge-patch+json"),
      );
      app.log.info({ from: replicas, to: target, waiting, bound }, "scaler patched replicas");
    }
  } catch (err) {
    incCounter("scaler_errors_total");
    app.log.warn({ err }, "scaler reconcile failed");
  }
};

const scalerTimer = setInterval(() => void reconcile(), config.scalerIntervalMs);
scalerTimer.unref();

await app.register(cors,
  config.corsOrigins.length > 0
    ? {
        origin: (origin, cb) =>
          cb(null, origin !== undefined && config.corsOrigins.includes(origin)),
      }
    : // No allowlist = fail closed: the admission surface is public and
      // cross-origin fetches from third-party pages could drain the shared
      // create bucket. Configure CORS_ORIGINS for the Pages origin.
      { origin: false },
);

app.get("/api/health", async () => ({ ok: true }));

/**
 * Preflight admission, mirroring the worker's broker route: the early
 * tryAcquire is the fast verdict; its budget charge is undone immediately —
 * the authoritative charge happens when a worker redeems the ticket.
 */
app.post("/api/admit", async (request, reply) => {
  incCounter("admit_requests_total");
  if (!config.rateLimitDisabled && !rateLimiter.hitCreate(socketIp(request)).ok) {
    incCounter("rejections_total", { code: "rate_limited" });
    return reply.code(429).send({ granted: false, error: "rate_limited" });
  }
  const body = (request.body ?? {}) as { visitor?: unknown };
  const visitor = sanitizeVisitor(body.visitor);

  const verdict = await admission.tryAcquire(visitor);
  if (verdict.verdict === "admit") {
    admission.release(visitor);
    const ticket = randomUUID();
    // p: null matters — on a failed redeem the store restores the ticket
    // with its original pin, and an absent field would restamp it onto the
    // worker that raced the redeem (globally-drainable → single-host).
    await redis.set(
      TICKET_KEY(ticket),
      JSON.stringify({ s: "admitted", v: visitor, p: null, u: null }),
      { PX: GRANT_TTL_MS },
    );
    return { granted: true, ticket, endpoint: null };
  }
  if (verdict.verdict === "queue") {
    // Unpinned global ticket: whichever worker drains next serves it.
    const ticket = randomUUID();
    await redis.rPush(QUEUE_KEY, ticket);
    await redis.set(
      TICKET_KEY(ticket),
      JSON.stringify({ s: "queued", v: visitor, p: null }),
      { PX: config.queueTimeoutMs },
    );
    const idx = await redis.lPos(QUEUE_KEY, ticket);
    return { granted: false, queued: true, ticket, position: (idx ?? -1) + 1 };
  }
  incCounter("rejections_total", { code: verdict.code ?? "server_full" });
  return reply.code(429).send({ granted: false, error: verdict.code ?? "server_full" });
});

app.get("/api/queue/:ticket", async (request, reply) => {
  const { ticket } = request.params as { ticket: string };
  if (!/^[\w-]{8,64}$/.test(ticket)) {
    return reply.code(404).send({ error: "ticket_unknown" });
  }
  const raw = await redis.get(TICKET_KEY(ticket));
  if (!raw) return reply.code(404).send({ error: "ticket_unknown" });
  let t: { s?: string; u?: string | null };
  try {
    t = JSON.parse(raw);
  } catch {
    return reply.code(404).send({ error: "ticket_unknown" });
  }
  if (t.s === "queued") {
    const idx = await redis.lPos(QUEUE_KEY, ticket);
    return { granted: false, queued: true, position: (idx ?? -1) + 1 };
  }
  if (t.s === "granted" || t.s === "admitted") {
    // The drain Lua stores "" when no public URL is configured — normalize
    // so clients see null (same origin via the ingress).
    return { granted: true, endpoint: t.u || null };
  }
  return reply.code(404).send({ error: "ticket_unknown" });
});

/** Ops view: which workers are alive and how loaded (freshness per record). */
app.get("/api/hosts", { preHandler: opsGuard }, async () => {
  const all = await redis.hGetAll(HOSTS_KEY);
  const now = Date.now();
  const hosts = Object.entries(all).map(([id, raw]) => {
    try {
      const rec = JSON.parse(raw) as HostRecord;
      return {
        id,
        url: rec.url ?? null,
        bound: rec.bound,
        max: rec.max,
        fresh: now - rec.ts < HOST_STALE_MS,
        ageSec: Math.round((now - rec.ts) / 1000),
      };
    } catch {
      return { id, url: null, bound: -1, max: -1, fresh: false, ageSec: -1 };
    }
  });
  hosts.sort((a, b) => a.id.localeCompare(b.id));
  const { bound, freshCount } = await readFleet();
  return { hosts, aggregateBound: bound, freshCount };
});

app.addHook("onClose", async () => {
  clearInterval(scalerTimer);
  await admission.dispose();
  await redis.quit().catch(() => {});
});

await app.listen({ port: config.port, host: config.host });
