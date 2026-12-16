import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { constantTimeEquals, turboRemoteCacheKey } from "./turbo-remote-cache";

import { createCloudflareStaticGateway, type CloudflareStaticEnv } from "./index";

const ORIGIN = "https://www.toonstudio.cloud";
const TOKEN = "t".repeat(48);
const HASH = "0123456789abcdef0123";
const TAG = "c2lnbmVkLWFydGlmYWN0LXRhZw==";

interface StoredObject {
  readonly bytes: Uint8Array;
  readonly customMetadata: Record<string, string>;
}

function setup(token: string | undefined = TOKEN) {
  const store = new Map<string, StoredObject>();
  const describeObject = (key: string) => {
    const stored = store.get(key);
    return stored ? {
      size: stored.bytes.byteLength,
      httpEtag: '"etag"',
      customMetadata: stored.customMetadata,
      writeHttpMetadata() {},
    } : null;
  };
  const put = vi.fn(async (key: string, value: ReadableStream<Uint8Array> | ArrayBuffer | Uint8Array, options?: { readonly customMetadata?: Readonly<Record<string, string>> }) => {
    const bytes = value instanceof ReadableStream
      ? new Uint8Array(await new Response(value).arrayBuffer())
      : new Uint8Array(value instanceof ArrayBuffer ? value.slice(0) : value.slice());
    store.set(key, { bytes, customMetadata: { ...options?.customMetadata } });
  });
  const env: CloudflareStaticEnv = {
    ASSETS: { fetch: vi.fn(async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } })) },
    LARGE_ASSETS: {
      head: vi.fn(async (key: string) => describeObject(key)),
      get: vi.fn(async (key: string) => {
        const meta = describeObject(key);
        const stored = store.get(key);
        return meta && stored ? { ...meta, body: new Response(stored.bytes.slice()).body! } : null;
      }),
      put,
    },
    ...(token === undefined ? {} : { TURBO_REMOTE_CACHE_TOKEN: token }),
  };
  const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache: null });
  const request = (path: string, init: RequestInit = {}, bearer: string | null = TOKEN) => gateway(new Request(`${ORIGIN}${path}`, {
    ...init,
    headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(init.headers as Record<string, string> | undefined) },
  }), env);
  return { request, store, put };
}

describe("₩0 R2 Turborepo 원격 캐시", () => {
  it("turbo.json은 서명된 원격 캐시를 켜고 package.json에 금지된 turbo:* 스크립트를 두지 않는다", () => {
    const turbo = JSON.parse(readFileSync(new URL("../../../turbo.json", import.meta.url), "utf8")) as {
      remoteCache?: { signature?: boolean };
    };
    expect(turbo.remoteCache?.signature).toBe(true);
    const pkg = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
    for (const forbidden of ["turbo:build", "turbo:typecheck", "turbo:lint", "turbo:test"]) {
      expect(pkg.scripts[forbidden]).toBeUndefined();
    }
  });

  it("서명 태그가 있는 아티팩트를 팀 범위 R2 키에 저장하고 태그와 함께 돌려준다", async () => {
    const { request, store } = setup();
    const body = new TextEncoder().encode("tar.zst artifact");
    const uploaded = await request(`/v8/artifacts/${HASH}?teamId=team_toon`, {
      method: "PUT",
      body,
      headers: { "content-length": String(body.byteLength), "x-artifact-tag": TAG, "x-artifact-duration": "1234" },
    });
    expect(uploaded.status).toBe(202);
    expect(store.get(turboRemoteCacheKey("team_toon", HASH))?.customMetadata).toEqual({ tag: TAG, durationMs: "1234" });

    const head = await request(`/v8/artifacts/${HASH}?teamId=team_toon`, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("x-artifact-tag")).toBe(TAG);

    const download = await request(`/v8/artifacts/${HASH}?teamId=team_toon`);
    expect(download.status).toBe(200);
    expect(download.headers.get("cache-control")).toBe("no-store");
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(body);

    const otherTeam = await request(`/v8/artifacts/${HASH}?teamId=team_other`);
    expect(otherTeam.status).toBe(404);

    const query = await request("/v8/artifacts?teamId=team_toon", { method: "POST", body: JSON.stringify({ hashes: [HASH, "f".repeat(32)] }) });
    await expect(query.json()).resolves.toEqual({ [HASH]: { size: body.byteLength, taskDurationMs: 1234, tag: TAG }, ["f".repeat(32)]: null });
    expect((await request("/v8/artifacts/status")).status).toBe(200);
    expect((await request("/v8/artifacts/events", { method: "POST", body: "[]" })).status).toBe(204);
  });

  it("시크릿 미설정·잘못된 토큰·무서명·과대·잘못된 해시를 fail-closed로 거부한다", async () => {
    expect((await setup(undefined).request(`/v8/artifacts/${HASH}`)).status).toBe(404);
    expect((await setup("short").request(`/v8/artifacts/${HASH}`, {}, "short")).status).toBe(404);

    const { request, put } = setup();
    const unauthorized = await request(`/v8/artifacts/${HASH}`, {}, "x".repeat(48));
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get("www-authenticate")).toContain("Bearer");
    expect((await request(`/v8/artifacts/${HASH}`, {}, null)).status).toBe(401);

    const unsigned = await request(`/v8/artifacts/${HASH}`, { method: "PUT", body: "abc", headers: { "content-length": "3" } });
    expect(unsigned.status).toBe(400);
    await expect(unsigned.json()).resolves.toEqual({ error: "TURBO_CACHE_SIGNATURE_REQUIRED" });

    const huge = await request(`/v8/artifacts/${HASH}`, {
      method: "PUT", body: "abc", headers: { "content-length": String(129 * 1024 * 1024), "x-artifact-tag": TAG },
    });
    expect(huge.status).toBe(413);
    expect((await request("/v8/artifacts/NOT-A-HASH")).status).toBe(404);
    expect((await request(`/v8/artifacts/${HASH}?teamId=../../assets`)).status).toBe(400);
    expect((await request(`/v8/artifacts/${HASH}`, { method: "DELETE" })).status).toBe(405);
    expect(put).not.toHaveBeenCalled();
  });

  it("토큰 비교는 길이가 달라도 같은 경로로 끝난다", () => {
    expect(constantTimeEquals(TOKEN, TOKEN)).toBe(true);
    expect(constantTimeEquals(TOKEN, `${TOKEN}x`)).toBe(false);
    expect(constantTimeEquals("", TOKEN)).toBe(false);
  });
});
