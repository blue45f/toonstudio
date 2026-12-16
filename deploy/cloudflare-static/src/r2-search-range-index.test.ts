import { describe, expect, it, vi } from "vitest";

import {
  CLOUDFLARE_SEARCH_RANGE_MANIFEST_CACHE_CONTROL,
  cloudflareLargeAssetDescriptor,
  supportsCloudflareStaticSidecar,
} from "./large-static-assets";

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

function setup() {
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
  };
  const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache: null });
  return { request: (path: string, init?: RequestInit) => gateway(new Request(`${ORIGIN}${path}`, init), env), get, assets };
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
});
