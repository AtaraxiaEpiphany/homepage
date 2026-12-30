import path from "node:path";

/**
 * Jail check for content paths shared by the HTTP layer and (via re-check)
 * the shell-side `open`. Resolve, then require the content-dir prefix.
 * Rejects `..`, absolute escapes, NUL bytes, and the jail root itself
 * (nothing to serve there). Pure — unit-tested in content-path.test.ts.
 */
export function resolveWithin(contentDir: string, rel: string): string | null {
  if (!rel || rel.includes("\0")) return null;
  const abs = path.resolve(contentDir, rel);
  if (abs === contentDir || !abs.startsWith(contentDir + path.sep)) return null;
  return abs;
}
