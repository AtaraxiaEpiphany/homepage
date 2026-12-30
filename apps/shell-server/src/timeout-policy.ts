/**
 * Saturation-shrinking timeouts: at ≤50% utilization the configured maxima
 * apply unchanged; as the pool fills, grace and idle tighten toward the
 * configured floors so pressure drains sessions faster. Pure — unit-tested
 * in timeout-policy.test.ts; session.ts re-exports for compatibility.
 */
export function effectiveTimeouts(
  bound: number,
  max: number,
  maxGraceMs: number,
  minGraceMs: number,
  maxIdleMs: number,
  minIdleMs: number,
): { graceMs: number; idleMs: number } {
  const u = max > 0 ? bound / max : 0;
  const k = Math.min(1, Math.max(0, (u - 0.5) / 0.5));
  const lerp = (hi: number, lo: number) => Math.round(hi + (lo - hi) * k);
  return { graceMs: lerp(maxGraceMs, minGraceMs), idleMs: lerp(maxIdleMs, minIdleMs) };
}
