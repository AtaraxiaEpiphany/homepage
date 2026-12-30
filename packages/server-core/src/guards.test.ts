import { describe, expect, it } from "vitest";
import Fastify from "fastify";
import { socketIp } from "./guards.js";

const makeApp = (trustProxy: boolean | number | ((address: string, hop: number) => boolean)) => {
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

  it("honors the ingress-appended client address", async () => {
    // ingress-nginx writes the client IP into X-Forwarded-For; the socket
    // peer is the ingress. Trust hop 0 → request.ip is the client.
    const app = makeApp((addr, hop) => hop === 0);
    const res = await app.inject({
      method: "GET",
      url: "/ip",
      remoteAddress: "10.244.0.1",
      headers: { "x-forwarded-for": "203.0.113.7" },
    });
    expect(res.json().ip).toBe("203.0.113.7");
  });

  it("rejects client-supplied fake hops even under trustProxy (leftmost is not trusted)", async () => {
    // ingress-nginx APPENDS the real client IP; a visitor-supplied
    // "1.2.3.4" sits leftmost. Hop 1 from the socket is the real address.
    const app = makeApp((addr, hop) => hop === 0);
    const res = await app.inject({
      method: "GET",
      url: "/ip",
      remoteAddress: "10.244.0.1",
      headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.7" },
    });
    expect(res.json().ip).toBe("203.0.113.7");
  });

  it("strips the IPv4-mapped prefix", async () => {
    const app = makeApp(false);
    const res = await app.inject({ method: "GET", url: "/ip", remoteAddress: "::ffff:203.0.113.9" });
    expect(res.json().ip).toBe("203.0.113.9");
  });
});
