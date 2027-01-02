import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearSessionUserCache,
  getSessionUserCached,
  invalidateSessionUser,
} from "./session";
import {
  isUpstashRestConfigured,
  resetUpstashRestCircuitForTest,
  upstashDel,
  upstashGet,
  upstashGetDel,
  upstashSetEx,
  upstashSetNxPx,
} from "./upstash-rest-cache";

describe("upstash-rest-cache and shared session revocation", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearSessionUserCache();
    resetUpstashRestCircuitForTest();
  });

  it("validates strictly https://*.upstash.io URLs and non-empty tokens", () => {
    expect(isUpstashRestConfigured({})).toBe(false);
    expect(isUpstashRestConfigured({
      UPSTASH_REDIS_REST_URL: "http://example.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "tok",
    })).toBe(false);
    expect(isUpstashRestConfigured({
      UPSTASH_REDIS_REST_URL: "https://evil.example.com",
      UPSTASH_REDIS_REST_TOKEN: "tok",
    })).toBe(false);
    expect(isUpstashRestConfigured({
      UPSTASH_REDIS_REST_URL: "https://calm-ant-123.upstash.io/",
      UPSTASH_REDIS_REST_TOKEN: "secret-tok",
    })).toBe(true);
  });

  it("performs GET / SET EX / SET NX / GETDEL / DEL and opens circuit softly on error", async () => {
    const env = {
      UPSTASH_REDIS_REST_URL: "https://calm-ant-123.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "secret-tok",
    };
    const transport = vi.fn<typeof fetch>(async (_url, init) => {
      const cmd = JSON.parse(String(init?.body)) as unknown[];
      if (cmd[0] === "SET" && cmd.includes("NX")) return Response.json({ result: "OK" });
      if (cmd[0] === "SET") return Response.json({ result: "OK" });
      if (cmd[0] === "GET") return Response.json({ result: "cached-val" });
      if (cmd[0] === "GETDEL") return Response.json({ result: "consumed-val" });
      return Response.json({ result: 1 });
    });

    expect(await upstashSetNxPx("k1", "v1", 5000, env, transport)).toBe(true);
    expect(await upstashSetEx("k2", "v2", 5000, env, transport)).toBe(true);
    expect(await upstashGet("k2", env, transport)).toEqual({ ok: true, value: "cached-val" });
    expect(await upstashGetDel("k1", env, transport)).toEqual({ ok: true, value: "consumed-val" });
    expect(await upstashDel("k2", env, transport)).toBe(true);

    const failing = vi.fn<typeof fetch>(async () => new Response("err", { status: 503 }));
    expect(await upstashGet("k2", env, failing)).toEqual({ ok: false });
    // Circuit open: second call short-circuits without hitting transport again.
    expect(await upstashGet("k2", env, failing)).toEqual({ ok: false });
    expect(failing).toHaveBeenCalledTimes(1);
  });

  it("evicts stale L1 session entries when another instance wrote a newer revocation watermark", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://calm-ant-123.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "secret-tok");

    const now = Date.now();
    let remoteWatermark: string | null = null;
    vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
      const cmd = JSON.parse(String(init?.body)) as unknown[];
      if (cmd[0] === "GET") return Response.json({ result: remoteWatermark });
      if (cmd[0] === "SET") {
        remoteWatermark = String(cmd[2]);
        return Response.json({ result: "OK" });
      }
      return Response.json({ result: null });
    }));

    const loader = vi.fn(async (id: string) => ({ id, role: remoteWatermark ? "member" : "admin" }));
    const first = await getSessionUserCached("user-99", loader);
    expect(first.role).toBe("admin");
    expect(loader).toHaveBeenCalledTimes(1);

    // Another instance revoked user-99 slightly later.
    remoteWatermark = String(now + 10_000);
    const second = await getSessionUserCached("user-99", loader);
    expect(second.role).toBe("member");
    expect(loader).toHaveBeenCalledTimes(2);

    invalidateSessionUser("user-99");
    await Promise.resolve();
    expect(remoteWatermark).not.toBeNull();
  });

  it("re-reads a locally invalidated in-flight role rather than returning or caching stale privileges", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    const old = Promise.withResolvers<{ role: string }>();
    const loader = vi.fn<(id: string) => Promise<{ role: string }>>()
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue({ role: "member" });
    const pending = getSessionUserCached("user-100", loader);
    invalidateSessionUser("user-100");
    old.resolve({ role: "admin" });
    await expect(pending).resolves.toEqual({ role: "member" });
    await expect(getSessionUserCached("user-100", loader)).resolves.toEqual({ role: "member" });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("invalidates in-flight session-version keys without affecting another user's loader", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    const old = Promise.withResolvers<boolean>();
    const unrelated = Promise.withResolvers<boolean>();
    const loader = vi.fn<(id: string) => Promise<boolean>>()
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue(false);
    const otherLoader = vi.fn(() => unrelated.promise);
    const pending = getSessionUserCached("user-100:session:1", loader);
    const other = getSessionUserCached("user-200:session:1", otherLoader);
    invalidateSessionUser("user-100");
    old.resolve(true);
    unrelated.resolve(true);
    await expect(pending).resolves.toBe(false);
    await expect(other).resolves.toBe(true);
    expect(loader).toHaveBeenCalledTimes(2);
    expect(otherLoader).toHaveBeenCalledTimes(1);
  });

  it("fails closed on repeated invalidation and does not cache either stale result", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    const loader = vi.fn(async () => {
      clearSessionUserCache();
      return { role: "admin" };
    });
    await expect(getSessionUserCached("user-100", loader)).rejects.toThrow();
    expect(loader).toHaveBeenCalledTimes(2);
    const fresh = vi.fn(async () => ({ role: "member" }));
    await expect(getSessionUserCached("user-100", fresh)).resolves.toEqual({ role: "member" });
    expect(fresh).toHaveBeenCalledTimes(1);
  });
  it("cannot resurrect a locally invalidated cache hit while checking a shared watermark", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://calm-ant-123.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "secret-tok");
    const remoteRead = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
      const command = JSON.parse(String(init?.body)) as unknown[];
      if (command[0] === "GET") return remoteRead.promise;
      return Response.json({ result: "OK" });
    }));
    const loader = vi.fn<(id: string) => Promise<{ role: string }>>()
      .mockResolvedValueOnce({ role: "admin" })
      .mockResolvedValue({ role: "member" });
    await expect(getSessionUserCached("user-100", loader)).resolves.toEqual({ role: "admin" });
    const pending = getSessionUserCached("user-100", loader);
    invalidateSessionUser("user-100");
    remoteRead.resolve(Response.json({ result: null }));
    await expect(pending).resolves.toEqual({ role: "member" });
    expect(loader).toHaveBeenCalledTimes(2);
  });

});
