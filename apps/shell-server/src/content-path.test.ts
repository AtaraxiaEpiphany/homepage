import { describe, expect, it } from "vitest";
import { resolveWithin } from "./content-path.js";

const jail = "/srv/content";

describe("resolveWithin", () => {
  it("resolves a plain relative path inside the jail", () => {
    expect(resolveWithin(jail, "hello.md")).toBe(`${jail}/hello.md`);
  });

  it("resolves nested paths", () => {
    expect(resolveWithin(jail, "a/b/c.md")).toBe(`${jail}/a/b/c.md`);
  });

  it("returns null for empty paths", () => {
    expect(resolveWithin(jail, "")).toBeNull();
  });

  it("returns null for NUL bytes", () => {
    expect(resolveWithin(jail, "a\0b")).toBeNull();
  });

  it("returns null for .. escapes", () => {
    expect(resolveWithin(jail, "../secrets")).toBeNull();
  });

  it("returns null for absolute escapes", () => {
    expect(resolveWithin(jail, "/etc/passwd")).toBeNull();
  });

  it("returns null when the result equals the jail root itself", () => {
    expect(resolveWithin(jail, ".")).toBeNull();
    expect(resolveWithin(jail, "a/..")).toBeNull();
  });

  it("allows a traversal that lands back inside", () => {
    expect(resolveWithin(jail, "a/../b.md")).toBe(`${jail}/b.md`);
  });
});
