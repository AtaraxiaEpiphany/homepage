/**
 * Worker autoscaler policy — pure and unit-tested (scaler.test.ts). The
 * control-plane reconciler feeds it fresh redis state; the response is the
 * desired Deployment replica count.
 *
 * Policy: waiting-room tickets are unmet demand — grow toward max while any
 * exist. Scale down only when the whole system (bound sessions plus
 * waiters) provably fits one fewer worker, so a busy worker never dies
 * under live sessions.
 */
export function targetReplicas(input: {
  waiting: number;
  /** Sum of fresh workers' live-session counts. */
  bound: number;
  replicas: number;
  min: number;
  max: number;
  maxSessions: number;
}): number {
  const replicas = Math.min(Math.max(input.replicas, input.min), input.max);
  if (input.waiting > 0) return replicas < input.max ? replicas + 1 : replicas;
  if (input.bound + input.waiting <= (replicas - 1) * input.maxSessions && replicas > input.min) {
    return replicas - 1;
  }
  return replicas;
}

/**
 * Admission-view bound for an aggregate-cap admission store whose cap is the
 * worst-case fleet: count the capacity of not-yet-scheduled replicas as
 * consumed, so the store starts queueing at the CURRENT fleet's capacity
 * (the scaler grows the fleet when waiters appear, and the shortfall term
 * shrinks as replicas schedule — demand never over-grants unservable
 * tickets). Pure — unit-tested in scaler.test.ts.
 */
export function effectiveBound(input: {
  bound: number;
  replicas: number;
  maxReplicas: number;
  maxSessions: number;
}): number {
  const shortfall = Math.max(0, input.maxReplicas - input.replicas) * input.maxSessions;
  return input.bound + shortfall;
}
