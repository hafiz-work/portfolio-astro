// Check for src/lib/api-client.ts: a 401 gets exactly one refresh + retry, never a loop.
// Run: bun scripts/check-api-retry.ts
import { expect } from "bun:test";

const seen: string[] = [];
let answer = 401; // what the protected endpoint returns
(globalThis as any).fetch = async (url: string) => {
  const path = new URL(url).pathname;
  seen.push(path);
  if (path.endsWith("/auth/refresh")) return new Response("{}", { status: 200 }); // refresh always "works"
  return new Response(JSON.stringify({ success: answer === 200, data: { ok: true }, error: "nope" }), { status: answer });
};
const { ApiClient, ApiError } = await import("../src/lib/api-client.ts");
class Probe extends ApiClient {
  call() { return this.get<{ ok: boolean }>("/me"); }
}
const api = new Probe("https://api.test/v1");

// Endpoint keeps answering 401 while refresh succeeds: one refresh, one retry, then an error.
const err = await api.call().then(() => null, (e) => e);
expect(err).toBeInstanceOf(ApiError);
expect(err.status).toBe(401);
expect(seen).toEqual(["/v1/me", "/v1/auth/refresh", "/v1/me"]);

// Normal case still works: 401 -> refresh -> retry succeeds.
seen.length = 0;
let first = true;
(globalThis as any).fetch = async (url: string) => {
  const path = new URL(url).pathname;
  seen.push(path);
  if (path.endsWith("/auth/refresh")) return new Response("{}", { status: 200 });
  const status = first ? 401 : 200;
  first = false;
  return new Response(JSON.stringify({ success: status === 200, data: { ok: true } }), { status });
};
expect(await api.call()).toEqual({ ok: true });
expect(seen).toEqual(["/v1/me", "/v1/auth/refresh", "/v1/me"]);

// Two services hit 401 at the same moment (AdminSidebar's /me + the page's own call): exactly one
// /auth/refresh - the token rotates, so a second refresh in parallel would sign the owner out.
seen.length = 0;
const fresh = new Set<string>();
let release!: () => void;
const refreshDone = new Promise<void>((r) => (release = r));
(globalThis as any).fetch = async (url: string) => {
  const path = new URL(url).pathname;
  seen.push(path);
  if (path.endsWith("/auth/refresh")) {
    await refreshDone; // still running when the second 401 arrives
    return new Response("{}", { status: 200 });
  }
  const status = fresh.has(path) ? 200 : 401;
  fresh.add(path);
  return new Response(JSON.stringify({ success: status === 200, data: { ok: true } }), { status });
};
class Other extends ApiClient {
  call() { return this.get<{ ok: boolean }>("/dashboard"); }
}
const both = Promise.all([api.call(), new Other("https://api.test/v1").call()]);
await new Promise((r) => setTimeout(r, 0));
release();
expect(await both).toEqual([{ ok: true }, { ok: true }]);
expect(seen.filter((p) => p.endsWith("/auth/refresh"))).toHaveLength(1);

console.log("api-retry: ok");
