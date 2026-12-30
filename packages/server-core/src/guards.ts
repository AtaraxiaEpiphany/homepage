import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify";
import { createHash, timingSafeEqual } from "node:crypto";

/**
 * timingSafeEqual throws on length mismatches, and attacker-supplied strings
 * are arbitrary — compare fixed-size SHA-256 digests instead (same shape as
 * the WS first-frame check in ws.ts).
 */
const safeEqual = (a: string, b: string): boolean =>
  timingSafeEqual(
    createHash("sha256").update(a).digest(),
    createHash("sha256").update(b).digest(),
  );

/**
 * Gate for the ops-only endpoints (/api/hosts, /api/metrics): they disclose
 * topology (host ids, grant endpoints, live load) and operational counters,
 * so they are never part of the public client surface. Callers present the
 * shared secret as `Authorization: Bearer <token>`; no secret configured at
 * all = the dev posture (loopback-only server), where the data plane is
 * equally open.
 */
export const createOpsGuard =
  (opsToken: string): preHandlerHookHandler =>
  async (request: FastifyRequest, reply: FastifyReply) => {
    if (opsToken === "") return;
    const got = request.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? "";
    if (got === "" || !safeEqual(got, opsToken)) {
      return reply.code(401).send({ error: "unauthorized" });
    }
  };

/** Visitor tokens are opaque server-side; shape-check only. */
const VISITOR_RE = /^[\w-]{8,128}$/;

/** Same fairness key, same rules, for the WS and the HTTP preflight paths. */
export const sanitizeVisitor = (v: unknown): string | null =>
  typeof v === "string" && VISITOR_RE.test(v) ? v : null;

/**
 * Abuse-floor key. Without trustProxy this is the raw socket address — never
 * a forwarded header, so a spoofed X-Forwarded-For cannot dodge the floor.
 * With trustProxy (TRUST_PROXY=1, the k8s ingress shape) fastify resolves the
 * proxy chain and request.ip is the real client address; the port-forward/
 * ingress then collapses all visitors into one bucket, which is exactly
 * what the floor is NOT for.
 */
export const socketIp = (request: FastifyRequest): string => {
  const raw = request.ip ?? request.socket?.remoteAddress ?? "unknown";
  return raw.startsWith("::ffff:") ? raw.slice(7) : raw;
};
