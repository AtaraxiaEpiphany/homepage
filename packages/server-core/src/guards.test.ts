import { describe, expect, it } from "vitest";
import Fastify from "fastify";
import { socketIp } from "./guards.js";

const makeApp = (trustProxy: boolean) => {
  const app = Fastify({ trustProxy });
  app.get("/ip", async (req) => ({ ip: socketIp(req) }));
  return app;
};

describe("socketIp", () => {
  it("ignores X-Forwarded-For without trustProxy (spoof floor stays)", async () => {
    const app = makeApp(false);
    const res = await app.inject({
      method: "GET",
      url: "/ip",
      remoteAddress: "10.0.0.9",
      headers: { "x-forwarded-for": "8.8.8.8" },
    });
    expect(res.json().ip).toBe("10.0.0.9");
  });

  it("honors the proxy chain with trustProxy (ingress case)", async () => {
    const app = makeApp(true);
    const res = await app.inject({
      method: "GET",
      url: "/ip",
      remoteAddress: "10.244.0.1",
      headers: { "x-forwarded-for": "203.0.113.7, 10.244.0.1" },
    });
    expect(res.json().ip).toBe("203.0.113.7");
  });

  it("strips the IPv4-mapped prefix", async () => {
    const app = makeApp(false);
    const res = await app.inject({ method: "GET", url: "/ip", remoteAddress: "::ffff:203.0.113.9" });
    expect(res.json().ip).toBe("203.0.113.9");
  });
});
