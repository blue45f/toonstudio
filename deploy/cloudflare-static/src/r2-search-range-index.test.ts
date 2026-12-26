import { describe, expect, it, vi } from "vitest";

import { createMemoryEdgeCache } from "../edge-cache-coalescer.mjs";

import {
  CLOUDFLARE_SEARCH_RANGE_MANIFEST_CACHE_CONTROL,
  cloudflareLargeAssetDescriptor,
  supportsCloudflareStaticSidecar,
} from "./large-static-assets";
import { resetR2EdgeCacheStateForTests } from "./r2-edge-cache";

import { createCloudflareStaticGateway, type CloudflareStaticEnv, type R2ObjectBodyBinding } from "./index";

const ORIGIN = "https://www.toonstudio.cloud";
const SHA = "d".repeat(64);
const OBJECT_PATH = `/assets/search/catalog-range-${SHA}.bin`;
const MANIFEST_PATH = "/assets/search/catalog-range-manifest.json";
const BYTES = Uint8Array.from({ length: 4096 }, (_, index) => index % 251);

function r2Object(bytes: Uint8Array, range?: { offset: number; length: number }): R2ObjectBodyBinding {
  const slice = range ? bytes.subarray(range.offset, range.offset + range.length) : bytes;
  return {
    size: bytes.byteLength,
    httpEtag: `"${SHA}"`,
    range,
    body: new Response(slice.slice()).body!,
    writeHttpMetadata() {},
  };
}

function setup(options: { readonly withEdgeCache?: boolean; readonly releaseSha?: string } = {}) {
  resetR2EdgeCacheStateForTests();
  const edgeCache = options.withEdgeCache ? createMemoryEdgeCache() : undefined;
  const get = vi.fn(async (key: string, options?: { readonly range?: Headers }) => {
    if (key === OBJECT_PATH.slice(1)) {
      const match = /^bytes=(\d+)-(\d+)$/u.exec(options?.range?.get("range") ?? "");
      if (!match) return r2Object(BYTES);
      const offset = Number(match[1]);
      return r2Object(BYTES, { offset, length: Number(match[2]) - offset + 1 });
    }
    if (key === MANIFEST_PATH.slice(1)) return r2Object(new TextEncoder().encode('{"schema":"x"}'));
    return null;
  });
  const assets = vi.fn(async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }));
  const env: CloudflareStaticEnv = {
    ASSETS: { fetch: assets },
    LARGE_ASSETS: { get, head: vi.fn(async () => null) },
    ...(options.releaseSha ? { RELEASE_SHA: options.releaseSha } : {}),
  };
  const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache: edgeCache });
  return { request: (path: string, init?: RequestInit) => gateway(new Request(`${ORIGIN}${path}`, init), env), get, assets, edgeCache };
}

describe("카탈로그 검색 R2 Range 색인 서빙", () => {
  it("콘텐츠 주소 .bin을 R2 전용·동일 출처·압축 사이드카 없이 서빙한다", () => {
    expect(cloudflareLargeAssetDescriptor(OBJECT_PATH)).toMatchObject({
      contentType: "application/octet-stream",
      r2Only: true,
      getHeadOnly: true,
      sameOriginResource: true,
      missingCode: "SEARCH_RANGE_INDEX_NOT_FOUND",
    });
    expect(cloudflareLargeAssetDescriptor(MANIFEST_PATH)?.cacheControl).toBe(CLOUDFLARE_SEARCH_RANGE_MANIFEST_CACHE_CONTROL);
    expect(supportsCloudflareStaticSidecar(OBJECT_PATH)).toBe(false);
    expect(cloudflareLargeAssetDescriptor("/assets/search/catalog-range-XYZ.bin")).toBeNull();
    expect(cloudflareLargeAssetDescriptor("/assets/search/other.json")).toBeNull();
  });

  it("Range 요청에 206 Partial Content와 정확한 Content-Range를 돌려준다", async () => {
    const { request, get, assets } = setup();
    const response = await request(OBJECT_PATH, { headers: { range: "bytes=1024-1535" } });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 1024-1535/4096");
    expect(response.headers.get("content-length")).toBe("512");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(BYTES.subarray(1024, 1536));
    expect(get).toHaveBeenCalledTimes(1);
    expect(assets).not.toHaveBeenCalled();
  });

  it("매니페스트는 짧게 캐시하고, 누락 객체는 SPA 셸이 아니라 검색 전용 404로 끝낸다", async () => {
    const { request, assets } = setup();
    const manifest = await request(MANIFEST_PATH);
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get("cache-control")).toBe(CLOUDFLARE_SEARCH_RANGE_MANIFEST_CACHE_CONTROL);

    const missing = await request(`/assets/search/catalog-range-${"e".repeat(64)}.bin`, { headers: { range: "bytes=0-9" } });
    expect(missing.status).toBe(404);
    await expect(missing.json()).resolves.toEqual({ error: "SEARCH_RANGE_INDEX_NOT_FOUND" });
    expect((await request(OBJECT_PATH, { method: "PUT", body: "x" })).status).toBe(405);
    expect(assets).not.toHaveBeenCalled();
  });

  it("불변 Range 슬라이스를 200으로 감싸 엣지 캐시에 저장하고 HIT 시 206으로 복원한다", async () => {
    const { request, get, edgeCache } = setup({ withEdgeCache: true });
    const first = await request(OBJECT_PATH, { headers: { range: "bytes=1024-1535" } });
    expect(first.status).toBe(206);
    expect(first.headers.get("content-range")).toBe("bytes 1024-1535/4096");
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(BYTES.subarray(1024, 1536));
    expect(get).toHaveBeenCalledTimes(1);

    const wrapped = await edgeCache!.match(new Request(`${ORIGIN}/__r2-edge-cache/range${OBJECT_PATH}?r=1024-1535`));
    expect(wrapped?.status).toBe(200);
    expect(wrapped?.headers.get("x-toonstudio-r2-content-range")).toBe("bytes 1024-1535/4096");

    const second = await request(OBJECT_PATH, { headers: { range: "bytes=1024-1535" } });
    expect(second.status).toBe(206);
    expect(second.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(second.headers.get("x-toonstudio-large-asset-source")).toBe("edge-cache");
    expect(second.headers.get("content-range")).toBe("bytes 1024-1535/4096");
    expect(second.headers.get("content-length")).toBe("512");
    expect(second.headers.get("accept-ranges")).toBe("bytes");
    expect(second.headers.get("x-toonstudio-r2-content-range")).toBeNull();
    expect(new Uint8Array(await second.arrayBuffer())).toEqual(BYTES.subarray(1024, 1536));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("검색 Range 매니페스트를 짧은 TTL로 엣지 캐시하면서 클라이언트 Cache-Control을 유지한다", async () => {
    const releaseSha = "a".repeat(40);
    const { request, get, edgeCache } = setup({ withEdgeCache: true, releaseSha });
    const first = await request(MANIFEST_PATH);
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe(CLOUDFLARE_SEARCH_RANGE_MANIFEST_CACHE_CONTROL);
    expect(get).toHaveBeenCalledTimes(1);

    const cached = await edgeCache!.match(new Request(`${ORIGIN}/__r2-edge-cache/release/${releaseSha}${MANIFEST_PATH}`));
    expect(cached?.headers.get("cache-control")).toBe("public, max-age=60");

    const second = await request(MANIFEST_PATH);
    expect(second.status).toBe(200);
    expect(second.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(second.headers.get("cache-control")).toBe(CLOUDFLARE_SEARCH_RANGE_MANIFEST_CACHE_CONTROL);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("범위를 벗어난 Range(bytes=0-999999999 과다 길이·EOF 이후)는 416을 돌려주고 캐시하지 않는다", async () => {
    const { request, edgeCache } = setup({ withEdgeCache: true });
    const oversized = await request(OBJECT_PATH, { headers: { range: "bytes=0-999999999" } });
    expect(oversized.status).toBe(416);
    expect(oversized.headers.get("content-range")).toBe(`bytes */${BYTES.byteLength}`);
    expect(await edgeCache!.match(new Request(`${ORIGIN}/__r2-edge-cache/range${OBJECT_PATH}?r=0-999999999`))).toBeUndefined();

    const pastEof = await request(OBJECT_PATH, { headers: { range: "bytes=4096-5000" } });
    expect(pastEof.status).toBe(416);
    expect(pastEof.headers.get("content-range")).toBe(`bytes */${BYTES.byteLength}`);
    expect(await edgeCache!.match(new Request(`${ORIGIN}/__r2-edge-cache/range${OBJECT_PATH}?r=4096-5000`))).toBeUndefined();
  });

  it("R2가 클램핑된 206을 돌려주거나 Range를 무시해도 범위 캐시 키를 오염시키지 않는다", async () => {
    resetR2EdgeCacheStateForTests();
    const edgeCache = createMemoryEdgeCache();
    const get = vi.fn(async (_key: string, options?: { readonly range?: Headers }) => {
      if (options?.range?.get("range") === "bytes=0-999999999") {
        return r2Object(BYTES, { offset: 0, length: BYTES.byteLength });
      }
      return r2Object(BYTES);
    });
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache: edgeCache });
    const env: CloudflareStaticEnv = {
      ASSETS: { fetch: vi.fn(async () => new Response(null, { status: 404 })) },
      LARGE_ASSETS: { get, head: vi.fn(async () => null) },
    };

    const clamped = await gateway(new Request(`${ORIGIN}${OBJECT_PATH}`, { headers: { range: "bytes=0-999999999" } }), env);
    expect(clamped.status).toBe(206);
    expect(clamped.headers.get("content-range")).toBe(`bytes 0-${BYTES.byteLength - 1}/${BYTES.byteLength}`);
    expect(await edgeCache.match(new Request(`${ORIGIN}/__r2-edge-cache/range${OBJECT_PATH}?r=0-999999999`))).toBeUndefined();

    const ignoredRange = await gateway(new Request(`${ORIGIN}${OBJECT_PATH}`, { headers: { range: "bytes=10-20" } }), env);
    expect(ignoredRange.status).toBe(200);
    expect(await edgeCache.match(new Request(`${ORIGIN}/__r2-edge-cache/range${OBJECT_PATH}?r=10-20`))).toBeUndefined();
  });
});
