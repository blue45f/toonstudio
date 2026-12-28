import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CLOUDFLARE_LARGE_ASSET_CACHE_CONTROL,
  CLOUDFLARE_R2_BRAND_MEDIA_CACHE_CONTROL,
  CLOUDFLARE_R2_MEDIA_CACHE_CONTROL,
  CLOUDFLARE_SEARCH_RANGE_MANIFEST_CACHE_CONTROL,
  CLOUDFLARE_STATIC_MAX_FILE_BYTES,
} from "../deploy/cloudflare-static/src/large-static-assets";

import * as localOAuth from "./lib/cloudflare-local-oauth.mjs";
import {
  computeCandidateMd5s,
  createRequestPacer,
  discoverR2LargeAssets,
  fileMd5,
  listR2Objects,
  normalizeEtag,
  planR2Uploads,
  r2ObjectPutRequest,
  r2RetryDelayMs,
  runPool,
  syncCloudflareR2Assets,
  validateLiveEdgeOrigin,
  type R2LargeAssetUpload,
} from "./sync-cloudflare-r2-assets.mts";
import { DEFAULT_WEB_URL } from "./verify-production-post-deploy-smoke.mjs";

const temporaryDirectories: string[] = [];

function temporaryDist(): string {
  const directory = mkdtempSync(join(tmpdir(), "toonstudio-r2-assets-"));
  temporaryDirectories.push(directory);
  return directory;
}

function sparseFile(path: string, bytes: number): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "");
  truncateSync(path, bytes);
}

function smallFile(path: string, contents: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop();
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
});

describe("R2 업로드 전 저장 예산과 목록 완전성", () => {
  it("현재 배포에 없는 예전 객체까지 합산하여 명시한 상한에 도달하는 PUT을 차단한다", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "a".repeat(32));
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "budget-fixture");
    const dist = temporaryDist();
    smallFile(join(dist, "vrm/new.vrm"), "new");
    const methods: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      methods.push(init.method ?? "GET");
      return Response.json({ success: true, result: [{ key: "vrm/previous.vrm", size: 98, etag: "a".repeat(32) }] });
    });
    await expect(syncCloudflareR2Assets("production", dist, false, { maxStorageBytes: 100, hashCachePath: null }))
      .rejects.toThrow("저장 예산");
    expect(methods).toEqual(["GET"]);
  });

  it("상한을 넘은 버킷도 새 증가분이 없는 축소 업로드는 허용한다", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "a".repeat(32));
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "budget-fixture");
    const dist = temporaryDist();
    smallFile(join(dist, "vrm/shrink.vrm"), "new");
    const methods: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      methods.push(init.method ?? "GET");
      return init.method === "PUT" ? new Response(null, { status: 200 })
        : Response.json({ success: true, result: [{ key: "vrm/shrink.vrm", size: 150, etag: "a".repeat(32) }] });
    });
    await expect(syncCloudflareR2Assets("production", dist, false, { maxStorageBytes: 100, hashCachePath: null }))
      .resolves.toHaveLength(1);
    expect(methods).toEqual(["GET", "PUT"]);
  });

  it("상한을 명시하지 않으면 경고만 표시하고 기존 업로드를 유지한다", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "a".repeat(32));
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "budget-fixture");
    const dist = temporaryDist();
    smallFile(join(dist, "vrm/new.vrm"), "new");
    const methods: string[] = [];
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      methods.push(init.method ?? "GET");
      return init.method === "PUT" ? new Response(null, { status: 200 })
        : Response.json({ success: true, result: [{ key: "vrm/previous.vrm", size: 9_200_000_000, etag: "a".repeat(32) }] });
    });
    await syncCloudflareR2Assets("production", dist, false, { hashCachePath: null });
    expect(methods).toEqual(["GET", "PUT"]);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("R2 저장량 경고"));
  });

  it("다음 페이지를 모두 합산하고 반복 cursor와 페이지 간 중복 객체를 거부한다", async () => {
    let page = 0;
    vi.stubGlobal("fetch", async () => Response.json({ success: true,
      result: [{ key: `vrm/item-${++page}.vrm`, size: "4", etag: "a".repeat(32) }],
      result_info: page === 1 ? { is_truncated: true, cursor: "page-2" } : { is_truncated: false },
    }));
    expect((await listR2Objects("a".repeat(32), "fixture")).size).toBe(2);
    vi.stubGlobal("fetch", async () => Response.json({ success: true,
      result: [{ key: `vrm/item-${++page}.vrm`, size: 4, etag: "a".repeat(32) }],
      result_info: { is_truncated: true, cursor: "repeated" },
    }));
    await expect(listR2Objects("a".repeat(32), "fixture")).rejects.toThrow("cursor가 반복");
    page = 0;
    vi.stubGlobal("fetch", async () => Response.json({ success: true,
      result: [{ key: "vrm/duplicate.vrm", size: 4, etag: "a".repeat(32) }],
      result_info: ++page === 1 ? { is_truncated: true, cursor: "next" } : { is_truncated: false },
    }));
    await expect(listR2Objects("a".repeat(32), "fixture")).rejects.toThrow("중복 객체 키");
  });

  it("완료 여부가 불명확한 목록은 업로드 전에 중단한다", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "a".repeat(32));
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "budget-fixture");
    const dist = temporaryDist();
    smallFile(join(dist, "vrm/new.vrm"), "new");
    const methods: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      methods.push(init.method ?? "GET");
      return Response.json({ success: true, result: [], result_info: { is_truncated: true } });
    });
    await expect(syncCloudflareR2Assets("production", dist, false, { hashCachePath: null })).rejects.toThrow("cursor가 누락");
    expect(methods).toEqual(["GET"]);
  });
});

describe("Cloudflare R2 large asset synchronization", () => {
  it("이전 빌드에 남은 개인 참고용 모델을 크기와 관계없이 업로드에서 제외한다", () => {
    const dist = temporaryDist();
    smallFile(join(dist, "models/varco3d/figure.glb"), "glb");
    sparseFile(join(dist, "models/varco3d/room/scene.glb"), CLOUDFLARE_STATIC_MAX_FILE_BYTES + 1);
    smallFile(join(dist, "models/studio/lamp.glb"), "glb");
    expect(discoverR2LargeAssets(dist).map((asset) => asset.key)).toEqual(["models/studio/lamp.glb"]);
  });

  it("discovers reviewed oversized assets with the large-asset cache policy", () => {
    const dist = temporaryDist();
    const relativePath = "assets/opencascade.wasm-build123.wasm";
    sparseFile(join(dist, relativePath), CLOUDFLARE_STATIC_MAX_FILE_BYTES + 1);

    const assets = discoverR2LargeAssets(dist);
    expect(assets).toHaveLength(1);
    expect(assets[0]).toMatchObject({
      key: relativePath,
      contentType: "application/wasm",
      cacheControl: CLOUDFLARE_LARGE_ASSET_CACHE_CONTROL,
    });
  });

  it("routes the product tour video through R2 with the correct media type", () => {
    const dist = temporaryDist();
    const relativePath = "brand/toonstudio-product-tour.mp4";
    sparseFile(join(dist, relativePath), CLOUDFLARE_STATIC_MAX_FILE_BYTES + 1);

    const assets = discoverR2LargeAssets(dist);
    expect(assets).toHaveLength(1);
    expect(assets[0]).toMatchObject({ key: relativePath, contentType: "video/mp4" });
  });

  it("collects small binary media under the R2 media prefixes but leaves manifests on Static Assets", () => {
    const dist = temporaryDist();
    smallFile(join(dist, "assets/3d/environments/room.glb"), "glb");
    smallFile(join(dist, "vrm/hero.vrm"), "vrm");
    smallFile(join(dist, "assets/virtual-studio/style-packs-v5/a.webp"), "webp");
    smallFile(join(dist, "brand/route-ambient/workflow-portrait.webp"), "brand-webp");
    smallFile(join(dist, "brand/route-ambient/workflow.mp4"), "brand-mp4");
    smallFile(join(dist, "brand/logo.svg"), "brand-svg");
    smallFile(join(dist, "assets/studio/cc0-20260906/manifest.json"), "{}");
    smallFile(join(dist, "assets/studio/cc0-20260906/assets/pack/LICENSE.txt"), "cc0");
    smallFile(join(dist, "assets/index-abc123.js"), "code");

    const discovered = discoverR2LargeAssets(dist);
    const keys = discovered.map((asset) => asset.key);
    expect(keys).toEqual([
      "assets/3d/environments/room.glb",
      "assets/virtual-studio/style-packs-v5/a.webp",
      "brand/route-ambient/workflow-portrait.webp",
      "vrm/hero.vrm",
    ]);
    const vrm = discovered.find((asset) => asset.key === "vrm/hero.vrm");
    expect(vrm).toMatchObject({
      contentType: "application/octet-stream",
      cacheControl: CLOUDFLARE_R2_MEDIA_CACHE_CONTROL,
    });
    const brandImage = discovered.find((asset) => asset.key === "brand/route-ambient/workflow-portrait.webp");
    expect(brandImage).toMatchObject({
      contentType: "image/webp",
      cacheControl: CLOUDFLARE_R2_BRAND_MEDIA_CACHE_CONTROL,
    });
  });

  it("includes only reviewed range objects even below 25 MiB and leaves WASM CAS to its own sync", () => {
    const dist = temporaryDist();
    const digest = "a".repeat(64);
    const index = `assets/search/catalog-range-${digest}.bin`;
    const manifest = "assets/search/catalog-range-manifest.json";
    smallFile(join(dist, index), "index");
    smallFile(join(dist, manifest), "{}");
    smallFile(join(dist, "assets/search/catalog-range-invalid.bin"), "invalid");
    smallFile(join(dist, `assets/studio/wasm-cas/${digest}.wasm`), "wasm");
    sparseFile(join(dist, `assets/studio/wasm-cas/${"b".repeat(64)}.wasm`), CLOUDFLARE_STATIC_MAX_FILE_BYTES + 1);

    expect(discoverR2LargeAssets(dist)).toMatchObject([
      { key: index, contentType: "application/octet-stream", cacheControl: "public, max-age=31536000, immutable" },
      { key: manifest, contentType: "application/json", cacheControl: CLOUDFLARE_SEARCH_RANGE_MANIFEST_CACHE_CONTROL },
    ]);
  });

  it("does not publish the range manifest if the index upload fails", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "a".repeat(32));
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "range-fixture");
    const dist = temporaryDist();
    const index = `assets/search/catalog-range-${"a".repeat(64)}.bin`;
    smallFile(join(dist, index), "index");
    smallFile(join(dist, "assets/search/catalog-range-manifest.json"), "{}");
    const puts: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (init.method !== "PUT") return Response.json({ success: true, result: [] });
      puts.push(url);
      return new Response(null, { status: 403 });
    });
    await expect(syncCloudflareR2Assets("production", dist, false, { hashCachePath: null }))
      .rejects.toThrow(`R2 upload failed for ${index}`);
    expect(puts).toEqual([expect.stringContaining(`/objects/${index}`)]);
  });

  it("fails closed for an unreviewed file above the platform limit", () => {
    const dist = temporaryDist();
    sparseFile(join(dist, "assets/unreviewed-model.glb"), CLOUDFLARE_STATIC_MAX_FILE_BYTES + 1);

    expect(() => discoverR2LargeAssets(dist)).toThrow(
      /Unreviewed file exceeds the Static Assets limit/u,
    );
  });

  it("skips objects whose size and MD5 etag already match and re-uploads everything else", async () => {
    const dist = temporaryDist();
    smallFile(join(dist, "vrm/same.vrm"), "same");
    smallFile(join(dist, "vrm/changed.vrm"), "changed");
    smallFile(join(dist, "vrm/missing.vrm"), "missing");
    smallFile(join(dist, "vrm/multipart.vrm"), "multipart");
    const assets = discoverR2LargeAssets(dist);
    const md5 = new Map<string, string>();
    for (const asset of assets) md5.set(asset.key, await fileMd5(asset.absolutePath));

    const remote = new Map([
      ["vrm/same.vrm", { size: 4, etag: md5.get("vrm/same.vrm")!.toUpperCase() }],
      ["vrm/changed.vrm", { size: 7, etag: "0".repeat(32) }],
      ["vrm/multipart.vrm", { size: 9, etag: `${md5.get("vrm/multipart.vrm")}-2` }],
    ]);
    const plan = planR2Uploads(assets, md5, remote);
    expect(plan.unchanged.map((asset) => asset.key)).toEqual(["vrm/same.vrm"]);
    expect(plan.uploads.map((asset) => asset.key)).toEqual([
      "vrm/changed.vrm",
      "vrm/missing.vrm",
      "vrm/multipart.vrm",
    ]);
  });

  it("builds an R2 REST put request that keeps the object key and media metadata", () => {
    const asset: R2LargeAssetUpload = {
      absolutePath: "/tmp/unused",
      key: "assets/studio/cc0-20260906/assets/pack/hero model.glb",
      bytes: 3,
      contentType: "model/gltf-binary",
      cacheControl: CLOUDFLARE_R2_MEDIA_CACHE_CONTROL,
    };
    const request = r2ObjectPutRequest(asset, "account-id", "token-value");
    expect(request.url).toBe(
      "https://api.cloudflare.com/client/v4/accounts/account-id/r2/buckets/toonspectrum-public-assets/objects/assets/studio/cc0-20260906/assets/pack/hero%20model.glb",
    );
    expect(request.headers).toMatchObject({
      authorization: "Bearer token-value",
      "content-type": "model/gltf-binary",
      "cache-control": CLOUDFLARE_R2_MEDIA_CACHE_CONTROL,
      "content-disposition": "inline",
    });
  });
});

describe("로컬 OAuth로 실제 동기화 함수를 실행", () => {
  it("명시한 계정의 목록과 새 객체만 요청하고 기존 API 토큰을 덮어쓰지 않는다", async () => {
    const account = "a".repeat(32);
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", account);
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "ambient-fixture");
    const read = vi.spyOn(localOAuth, "readLocalWranglerOAuthToken").mockReturnValue("mock-session");
    const dist = temporaryDist();
    smallFile(join(dist, "vrm/new.vrm"), "new");
    smallFile(join(dist, "vrm/same.vrm"), "same");
    const etag = await fileMd5(join(dist, "vrm/same.vrm"));
    const requests: { method: string; url: string; authorized: boolean }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const method = init.method ?? "GET";
      requests.push({ method, url, authorized: new Headers(init.headers).get("authorization") === "Bearer mock-session" });
      expect(init.redirect).toBe("error");
      if (method === "GET") return Response.json({ success: true, result: [{ key: "vrm/same.vrm", size: 4, etag }] });
      expect(init.body?.toString()).toBe("new");
      return new Response(null, { status: 200 });
    });
    await syncCloudflareR2Assets("dry-run", dist, true);
    expect(requests).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    const uploads = await syncCloudflareR2Assets("production", dist, true);
    const objects = `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/toonspectrum-public-assets/objects`;
    expect(requests).toEqual([
      { method: "GET", url: objects + "?per_page=1000", authorized: true },
      { method: "PUT", url: objects + "/vrm/new.vrm", authorized: true },
    ]);
    expect(uploads.map((upload) => upload.key)).toEqual(["vrm/new.vrm"]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(process.env.CLOUDFLARE_API_TOKEN).toBe("ambient-fixture");
  });

  it("계정 누락과 목록 조회 거절 시 PUT 없이 끝나며 응답 본문을 출력하지 않는다", async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "");
    const read = vi.spyOn(localOAuth, "readLocalWranglerOAuthToken").mockReturnValue("mock-session");
    const service = vi.fn(() => Promise.resolve(new Response("private response fixture", { status: 403 })));
    vi.stubGlobal("fetch", service);
    const dist = temporaryDist();
    smallFile(join(dist, "vrm/new.vrm"), "new");
    await expect(syncCloudflareR2Assets("production", dist, true)).rejects.toThrow("CLOUDFLARE_ACCOUNT_ID");
    expect(read).not.toHaveBeenCalled();
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "a".repeat(32));
    await expect(syncCloudflareR2Assets("production", dist, true)).rejects.toThrow(/^Cloudflare API 403 for https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/a{32}\/r2\/buckets\/toonspectrum-public-assets\/objects$/u);
    expect(service).toHaveBeenCalledTimes(1);
  });
});

describe("Cloudflare R2 REST rate limit", () => {
  it("waits out Retry-After on 429, the documented five-minute block without it, and backs off on 5xx", () => {
    expect(r2RetryDelayMs(429, "42", 1)).toBe(42_000);
    expect(r2RetryDelayMs(429, null, 1)).toBe(300_000);
    expect(r2RetryDelayMs(429, "Thu, 23 Oct 2026 06:00:00 GMT", 1)).toBe(300_000);
    expect(r2RetryDelayMs(503, null, 2)).toBe(2_000);
    expect(r2RetryDelayMs(403, null, 1)).toBeNull();
  });

  it("spaces request starts across concurrent uploads and holds them all after a 429", async () => {
    vi.useFakeTimers();
    try {
      const pacer = createRequestPacer(2);
      const origin = Date.now();
      const startedAt: number[] = [];
      const first = Array.from({ length: 3 }, () =>
        pacer.wait().then(() => startedAt.push(Date.now() - origin)));
      await vi.runAllTimersAsync();
      await Promise.all(first);
      expect(startedAt).toEqual([0, 500, 1_000]);

      pacer.pause(10_000);
      const held = pacer.wait().then(() => startedAt.push(Date.now() - origin));
      await vi.runAllTimersAsync();
      await held;
      expect(startedAt.at(-1)).toBe(11_000);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("R2 차분 해싱·캐시·동시성·네트워크 재시도 최적화", () => {
  it("따옴표로 감싼 원격 ETag도 정규화해 동일 파일 재업로드를 생략한다", async () => {
    const dist = temporaryDist();
    smallFile(join(dist, "vrm/quoted.vrm"), "quoted-payload");
    const assets = discoverR2LargeAssets(dist);
    const md5 = await fileMd5(assets[0]!.absolutePath);
    expect(normalizeEtag(`"${md5.toUpperCase()}"`)).toBe(md5);

    const plan = planR2Uploads(
      assets,
      new Map([["vrm/quoted.vrm", md5]]),
      new Map([["vrm/quoted.vrm", { size: assets[0]!.bytes, etag: `"${md5.toUpperCase()}"` }]]),
    );
    expect(plan.unchanged.map((item) => item.key)).toEqual(["vrm/quoted.vrm"]);
    expect(plan.uploads).toEqual([]);
  });

  it("원격 누락·크기 불일치·멀티파트 ETag 파일은 디스크 MD5를 생략하고 stat 캐시로 재검증한다", async () => {
    const dist = temporaryDist();
    const cachePath = join(dist, ".r2-md5-cache.json");
    smallFile(join(dist, "vrm/same.vrm"), "same-bytes");
    smallFile(join(dist, "vrm/size-diff.vrm"), "size-diff-bytes");
    smallFile(join(dist, "vrm/missing.vrm"), "missing-bytes");
    smallFile(join(dist, "vrm/multi.vrm"), "multipart-bytes");
    const assets = discoverR2LargeAssets(dist);
    const sameMd5 = await fileMd5(join(dist, "vrm/same.vrm"));

    const remote = new Map([
      ["vrm/same.vrm", { size: 10, etag: sameMd5 }],
      ["vrm/size-diff.vrm", { size: 999, etag: "0".repeat(32) }],
      ["vrm/multi.vrm", { size: 15, etag: `${sameMd5}-2` }],
    ]);

    const first = await computeCandidateMd5s(assets, remote, { hashConcurrency: 4, hashCachePath: cachePath });
    expect(first.hashedCount).toBe(1);
    expect(first.cacheHits).toBe(0);
    expect(first.skippedHashCount).toBe(3);
    expect(first.localMd5.get("vrm/same.vrm")).toBe(sameMd5);
    expect(first.localMd5.has("vrm/missing.vrm")).toBe(false);

    // 두 번째 실행은 stat(size+mtimeMs+ctimeMs) 캐시 적중으로 디스크 MD5 0건
    const second = await computeCandidateMd5s(assets, remote, { hashConcurrency: 4, hashCachePath: cachePath });
    expect(second.hashedCount).toBe(0);
    expect(second.cacheHits).toBe(1);
    expect(second.skippedHashCount).toBe(3);
    expect(second.localMd5.get("vrm/same.vrm")).toBe(sameMd5);

    // 파일 내용이 변경되면 즉시 캐시를 무효화하고 새 MD5를 계산한다
    smallFile(join(dist, "vrm/same.vrm"), "changed-10");
    const third = await computeCandidateMd5s(assets, remote, { hashConcurrency: 4, hashCachePath: cachePath });
    expect(third.hashedCount).toBe(1);
    expect(third.cacheHits).toBe(0);
    expect(third.localMd5.get("vrm/same.vrm")).not.toBe(sameMd5);
  });

  it("MD5 캐시는 절대 경로 대신 객체 키를 쓰고 변경·정리할 항목이 없으면 파일을 다시 쓰지 않는다", async () => {
    const root = temporaryDist();
    const dist = join(root, "dist-a");
    const movedDist = join(root, "dist-b");
    const cachePath = join(root, "r2-md5-cache.json");
    smallFile(join(dist, "vrm/portable.vrm"), "portable-bytes");
    const assets = discoverR2LargeAssets(dist);
    const md5 = await fileMd5(join(dist, "vrm/portable.vrm"));
    const remote = new Map([["vrm/portable.vrm", { size: 14, etag: md5 }]]);

    const first = await computeCandidateMd5s(assets, remote, { hashConcurrency: 4, hashCachePath: cachePath });
    expect(first.hashedCount).toBe(1);
    const cachedDoc = JSON.parse(readFileSync(cachePath, "utf8")) as {
      schemaVersion: number;
      bucket: string;
      entries: Record<string, unknown>;
    };
    expect(cachedDoc.bucket).toBe("toonspectrum-public-assets");
    expect(Object.keys(cachedDoc.entries)).toEqual(["vrm/portable.vrm"]);
    const initialStat = statSync(cachePath, { bigint: true });

    // 체크아웃 경로가 바뀌어도 같은 파일(동일 inode·stat)이면 객체 키로 캐시 적중하며 파일을 재작성하지 않는다
    renameSync(dist, movedDist);
    const movedAssets = discoverR2LargeAssets(movedDist);
    const second = await computeCandidateMd5s(movedAssets, remote, { hashConcurrency: 4, hashCachePath: cachePath });
    expect(second.hashedCount).toBe(0);
    expect(second.cacheHits).toBe(1);
    const secondStat = statSync(cachePath, { bigint: true });
    expect(secondStat.ino).toBe(initialStat.ino);
    expect(secondStat.mtimeNs).toBe(initialStat.mtimeNs);

    // 만료된 캐시 항목(이전 절대 경로 등)이 있으면 toHash=0이어도 캐시를 정리해 다시 쓴다
    const stalePayload = {
      schemaVersion: 1,
      bucket: cachedDoc.bucket,
      entries: {
        ...cachedDoc.entries,
        "/old/runner/dist/vrm/stale.vrm": {
          size: 10,
          mtimeNs: "1",
          ctimeNs: "1",
          ino: "1",
          md5: "b".repeat(32),
        },
      },
    };
    writeFileSync(cachePath, `${JSON.stringify(stalePayload)}\n`, "utf8");
    const third = await computeCandidateMd5s(movedAssets, remote, { hashConcurrency: 4, hashCachePath: cachePath });
    expect(third.hashedCount).toBe(0);
    expect(third.cacheHits).toBe(1);
    const prunedDoc = JSON.parse(readFileSync(cachePath, "utf8")) as { entries: Record<string, unknown> };
    expect(Object.keys(prunedDoc.entries)).toEqual(["vrm/portable.vrm"]);

    // 다른 버킷 이름이 적힌 캐시는 안전하게 폐기하고 다시 해싱한다
    writeFileSync(cachePath, `${JSON.stringify({ ...stalePayload, bucket: "other-bucket" })}\n`, "utf8");
    const fourth = await computeCandidateMd5s(movedAssets, remote, { hashConcurrency: 4, hashCachePath: cachePath });
    expect(fourth.hashedCount).toBe(1);
    expect(fourth.cacheHits).toBe(0);
  });

  it("runPool은 동시성 상한을 지키면서 일시 네트워크 오류 재시도 후 안전하게 업로드를 완료한다", async () => {
    let active = 0;
    let peak = 0;
    await runPool([1, 2, 3, 4, 5, 6], async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 5));
      active -= 1;
    }, 3);
    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThan(1);

    const account = "b".repeat(32);
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", account);
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "retry-fixture-token");
    const dist = temporaryDist();
    smallFile(join(dist, "vrm/retry.vrm"), "retry-payload");

    let putAttempts = 0;
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const method = init.method ?? "GET";
      if (method === "GET") {
        return Response.json({ success: true, result: [] });
      }
      putAttempts += 1;
      if (putAttempts === 1) {
        throw new TypeError("fetch failed: ECONNRESET");
      }
      return new Response(null, { status: 200 });
    });

    const uploads = await syncCloudflareR2Assets("production", dist, false, {
      concurrency: 6,
      hashCachePath: null,
      networkRetryBaseMs: 1,
    });
    expect(putAttempts).toBe(2);
    expect(uploads.map((item) => item.key)).toEqual(["vrm/retry.vrm"]);
  });
});

describe("R2 목록 API 403 시 공개 R2 엣지 HEAD 전수 실측 및 fail-closed 검증", () => {
  it("모든 R2 대상 파일이 공개 엣지 HEAD(200·r2/edge-cache·크기·MD5 ETag)와 일치하면 PUT 없이 통과한다", async () => {
    const account = "c".repeat(32);
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", account);
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "workers-only-token");
    const dist = temporaryDist();
    smallFile(join(dist, "vrm/alpha.vrm"), "alpha-payload");
    smallFile(join(dist, "assets/3d/chair.glb"), "chair-glb");
    const alphaMd5 = await fileMd5(join(dist, "vrm/alpha.vrm"));
    const chairMd5 = await fileMd5(join(dist, "assets/3d/chair.glb"));

    const seenMethods: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      seenMethods.push(`${method} ${new URL(url).pathname}`);
      if (method === "GET") {
        return new Response("forbidden", { status: 403 });
      }
      if (method === "HEAD" && url === `${DEFAULT_WEB_URL}/vrm/alpha.vrm`) {
        return new Response(null, {
          status: 200,
          headers: {
            "content-length": "13",
            etag: `"${alphaMd5}"`,
            "x-toonstudio-large-asset-source": "r2",
          },
        });
      }
      if (method === "HEAD" && url === `${DEFAULT_WEB_URL}/assets/3d/chair.glb`) {
        return new Response(null, {
          status: 200,
          headers: {
            "content-length": "9",
            etag: `"${chairMd5.toUpperCase()}"`,
            "x-toonstudio-large-asset-source": "edge-cache",
          },
        });
      }
      return new Response(null, { status: 404 });
    });

    const uploads = await syncCloudflareR2Assets("production", dist, false, {
      liveEdgeOrigin: DEFAULT_WEB_URL,
      hashCachePath: null,
      networkRetryBaseMs: 1,
    });
    expect(uploads).toEqual([]);
    expect(seenMethods.some((entry) => entry.startsWith("PUT "))).toBe(false);
    expect(validateLiveEdgeOrigin(DEFAULT_WEB_URL)).toBe(DEFAULT_WEB_URL);
  });

  it("신규·변경·비-R2 출처 객체가 1건이라도 있거나 maxStorageBytes가 지정되면 fail-closed로 403을 거부한다", async () => {
    const account = "d".repeat(32);
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", account);
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "workers-only-token");
    const dist = temporaryDist();
    smallFile(join(dist, "vrm/changed.vrm"), "new-bytes");
    const md5 = await fileMd5(join(dist, "vrm/changed.vrm"));

    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") return new Response("forbidden", { status: 403 });
      return new Response(null, {
        status: 200,
        headers: {
          "content-length": "9",
          etag: `"${"0".repeat(32)}"`,
          "x-toonstudio-large-asset-source": "r2",
        },
      });
    });
    await expect(
      syncCloudflareR2Assets("production", dist, false, { liveEdgeOrigin: DEFAULT_WEB_URL, hashCachePath: null }),
    ).rejects.toThrow(/Cloudflare API 403.*Workers R2 Storage:Edit/u);

    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") return new Response("forbidden", { status: 403 });
      return new Response(null, {
        status: 200,
        headers: {
          "content-length": "9",
          etag: `"${md5}"`,
          "x-toonstudio-large-asset-source": "static-br",
        },
      });
    });
    await expect(
      syncCloudflareR2Assets("production", dist, false, { liveEdgeOrigin: DEFAULT_WEB_URL, hashCachePath: null }),
    ).rejects.toThrow(/Cloudflare API 403.*Workers R2 Storage:Edit/u);

    await expect(
      syncCloudflareR2Assets("production", dist, false, {
        liveEdgeOrigin: DEFAULT_WEB_URL,
        maxStorageBytes: 10_000,
        hashCachePath: null,
      }),
    ).rejects.toThrow(/^Cloudflare API 403 for /u);
  });
});
