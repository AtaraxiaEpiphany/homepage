import { config } from "./config.js";
import { createOpsGuard, createRateLimiter } from "@homepage/server-core";

/**
 * The app-configured singletons. The factories live in server-core (shared
 * with the control-plane); wiring lives here — one decision, one place.
 */
export const rateLimiter = createRateLimiter(config);
export const opsGuard = createOpsGuard(config.opsToken);
