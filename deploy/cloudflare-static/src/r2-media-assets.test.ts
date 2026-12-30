import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { createMemoryEdgeCache } from "../edge-cache-coalescer.mjs";

import {
  CLOUDFLARE_R2_BRAND_MEDIA_CACHE_CONTROL,
  CLOUDFLARE_R2_BRAND_MEDIA_IGNORE_PATTERNS,
  CLOUDFLARE_R2_BRAND_MEDIA_WORKER_FIRST_PATTERNS,
  CLOUDFLARE_R2_MEDIA_CACHE_CONTROL,
  CLOUDFLARE_R2_MEDIA_IGNORE_PATTERNS,
  CLOUDFLARE_R2_MEDIA_PREFIXES,
  CLOUDFLARE_R2_MEDIA_WORKER_FIRST_PATTERNS,
  cloudflareR2MediaDescriptor,
  supportsCloudflareStaticSidecar,
} from "./large-static-assets";
import { getR2InFlightBytesForTests, resetR2EdgeCacheStateForTests } from "./r2-edge-cache";

import {
  createCloudflareStaticGateway,
  type CloudflareStaticEnv,
  type R2ObjectBodyBinding,
} from "./index";

function r2Object(bodyText: string): R2ObjectBodyBinding {
  return {
    size: new TextEncoder().encode(bodyText).byteLength,
    httpEtag: '"media-etag"',
    body: new Response(bodyText).body!,
    writeHttpMetadata(headers) {
      headers.set("content-disposition", "inline");
    },
  };
}

/** R2 미디어 하니스: R2 객체와 Static Assets 응답을 갈아 끼우며 게이트웨이를 부른다. */
function mediaHarness(options: {
  readonly object?: R2ObjectBodyBinding | null;
  readonly staticResponse?: () => Response;
} = {}) {
  const get = vi.fn(async (_key: string, _options?: { readonly range?: Headers }) =>
    options.object === undefined ? r2Object("media-bytes") : options.object);
  const head = vi.fn(async (_key: string) => null);
  const assetFetch = vi.fn(async (_request: Request) =>
    options.staticResponse?.() ?? new Response("static-bytes", { headers: { "content-type": "model/gltf-binary" } }));
  const upstream = vi.fn<typeof fetch>();
  const env: CloudflareStaticEnv = {
    ASSETS: { fetch: assetFetch },
    LARGE_ASSETS: { get, head },
    CORE_API_ORIGIN: "https://core.example.test",
  };
  const gateway = createCloudflareStaticGateway({ fetch: upstream });
  return {
    get,
    assetFetch,
    upstream,
    request: (path: string, init?: RequestInit) =>
      gateway(new Request(`https://www.toonstudio.cloud${path}`, init), env),
  };
}

describe("R2 media offload descriptors", () => {
  it("개인 참고용 모델은 이전 배포 객체나 정적 파일을 읽지 않는다", async () => {
    const harness = mediaHarness();
    const path = "/models/varco3d/figure.glb";
    expect(cloudflareR2MediaDescriptor(path)).toBeNull();
    expect(cloudflareR2MediaDescriptor("/models/studio/figure.glb")?.contentType).toBe("model/gltf-binary");
    for (const init of [{ method: "GET" }, { method: "HEAD" }, { method: "GET", headers: { Range: "bytes=0-100" } }]) {
      const response = await harness.request(path + "?download=1", init);
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
      if (init.method === "HEAD") expect(response.body).toBeNull();
    }
    expect(harness.get).not.toHaveBeenCalled();
    expect(harness.assetFetch).not.toHaveBeenCalled();
    expect(harness.upstream).not.toHaveBeenCalled();
  });

  it("covers binary media under the offloaded prefixes only", () => {
    expect(cloudflareR2MediaDescriptor("/assets/3d/environments/expansion-v1/library.glb")).toMatchObject({
      contentType: "model/gltf-binary",
      staticFallback: true,
      sameOriginResource: true,
      cacheControl: CLOUDFLARE_R2_MEDIA_CACHE_CONTROL,
    });
    expect(cloudflareR2MediaDescriptor("/vrm/Darkness_Shibu.vrm")).toMatchObject({
      contentType: "application/octet-stream",
      sameOriginResource: false,
    });
    expect(cloudflareR2MediaDescriptor("/assets/virtual-studio/style-packs-v5/a.WEBP")?.contentType).toBe("image/webp");
    // 매니페스트·라이선스·코드는 Static Assets에 남는다.
    expect(cloudflareR2MediaDescriptor("/assets/studio/cc0-20260906/manifest.json")).toBeNull();
    expect(cloudflareR2MediaDescriptor("/assets/studio/cc0-20260906/assets/pack/LICENSE.txt")).toBeNull();
    expect(cloudflareR2MediaDescriptor("/assets/index-abc123.js")).toBeNull();
    // /brand/ 는 래스터 이미지(webp·png·jpg)만 하루 캐시로 R2 이관한다. mp4·svg는 Static Assets에 남는다.
    expect(cloudflareR2MediaDescriptor("/brand/hero.png")).toMatchObject({
      contentType: "image/png",
      cacheControl: CLOUDFLARE_R2_BRAND_MEDIA_CACHE_CONTROL,
      staticFallback: true,
      sameOriginResource: false,
    });
    expect(cloudflareR2MediaDescriptor("/brand/route-ambient/workflow-portrait.webp")?.contentType).toBe("image/webp");
    expect(cloudflareR2MediaDescriptor("/brand/route-ambient/workflow.mp4")).toBeNull();
    expect(cloudflareR2MediaDescriptor("/brand/logo.svg")).toBeNull();
  });

  it("refuses encoded, traversing and doubled-slash paths so R2 keys stay literal", () => {
    expect(cloudflareR2MediaDescriptor("/vrm/hero%20model.vrm")).toBeNull();
    expect(cloudflareR2MediaDescriptor("/vrm/../index.png")).toBeNull();
    expect(cloudflareR2MediaDescriptor("/assets/3d//room.glb")).toBeNull();
  });

  it("does not build compressed sidecars for offloaded media except the registered oversized bench", () => {
    expect(supportsCloudflareStaticSidecar("/assets/3d/environments/room.glb")).toBe(false);
    expect(supportsCloudflareStaticSidecar(
      "/assets/studio/cc0-20260906/assets/polyhaven-modular-street-seating/modular_street_seating.glb",
    )).toBe(true);
  });

  it("routes every media path removed from Static Assets through the Worker before the SPA fallback", () => {
    // run_worker_first 가 배열이면 Sec-Fetch-Mode 판별이 꺼진다. 여기서 빠진 미디어는 SPA index.html(200)로 나간다.
    const wrangler = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8")) as {
      assets?: { run_worker_first?: string[] };
    };
    const workerFirst = wrangler.assets?.run_worker_first ?? [];
    const allIgnored = [...CLOUDFLARE_R2_MEDIA_IGNORE_PATTERNS, ...CLOUDFLARE_R2_BRAND_MEDIA_IGNORE_PATTERNS];
    const allWorkerFirst = [...CLOUDFLARE_R2_MEDIA_WORKER_FIRST_PATTERNS, ...CLOUDFLARE_R2_BRAND_MEDIA_WORKER_FIRST_PATTERNS];
    expect(allWorkerFirst).toHaveLength(allIgnored.length);
    for (const ignored of allIgnored) {
      const workerFirstPattern = `/${ignored.replace("**/*.", "*.")}`;
      expect(allWorkerFirst).toContain(workerFirstPattern);
      expect(workerFirst).toContain(workerFirstPattern);
    }
    expect(workerFirst).not.toContain("/assets/3d/*");
    expect(workerFirst).not.toContain("/brand/*.mp4");
    expect(workerFirst.some((pattern) => pattern.endsWith(".json"))).toBe(false);
  });

  it("ignores every offloaded prefix and media extension on Static Assets", () => {
    for (const prefix of CLOUDFLARE_R2_MEDIA_PREFIXES) {
      expect(CLOUDFLARE_R2_MEDIA_IGNORE_PATTERNS).toContain(`${prefix.slice(1)}**/*.glb`);
    }
    expect(CLOUDFLARE_R2_MEDIA_IGNORE_PATTERNS.some((pattern) => pattern.endsWith(".json"))).toBe(false);
  });
});

describe("R2 media offload delivery", () => {
  it("serves /assets media from R2 with the Static Assets same-origin resource policy", async () => {
    const harness = mediaHarness();
    const response = await harness.request("/assets/3d/environments/expansion-v1/library.glb");

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("media-bytes");
    expect(harness.get).toHaveBeenCalledWith("assets/3d/environments/expansion-v1/library.glb", undefined);
    expect(response.headers.get("content-type")).toBe("model/gltf-binary");
    expect(response.headers.get("cache-control")).toBe(CLOUDFLARE_R2_MEDIA_CACHE_CONTROL);
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(response.headers.get("cross-origin-embedder-policy")).toBe("credentialless");
    expect([...response.headers.keys()].filter((name) => name.startsWith("access-control-"))).toEqual([]);
    expect(response.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(harness.assetFetch).not.toHaveBeenCalled();
    expect(harness.upstream).not.toHaveBeenCalled();
  });

  it("keeps /vrm open to cross-origin reads like its Static Assets header rule", async () => {
    const harness = mediaHarness();
    const response = await harness.request("/vrm/hero.vrm");

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("cross-origin-resource-policy")).toBeNull();
    expect(response.headers.get("content-type")).toBe("application/octet-stream");
  });

  it("serves /brand raster images from R2 with one-hour cache and CORS open", async () => {
    const harness = mediaHarness();
    const response = await harness.request("/brand/route-ambient/workflow-portrait.webp");

    expect(response.status).toBe(200);
    expect(harness.get).toHaveBeenCalledWith("brand/route-ambient/workflow-portrait.webp", undefined);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toBe(CLOUDFLARE_R2_BRAND_MEDIA_CACHE_CONTROL);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
  });

  it("falls back to Static Assets while an object is not in R2 yet", async () => {
    const harness = mediaHarness({ object: null });
    const response = await harness.request("/assets/virtual-studio/style-packs-v5/a.webp");

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("static-bytes");
    expect(harness.assetFetch).toHaveBeenCalledOnce();
    expect(harness.upstream).not.toHaveBeenCalled();
  });

  it("turns the Static Assets SPA fallback into a 404 instead of HTML in a media slot", async () => {
    const harness = mediaHarness({
      object: null,
      staticResponse: () => new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } }),
    });
    const response = await harness.request("/assets/3d/characters/missing.glb");

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("answers preflight with the same origin policy as the media GET", async () => {
    const harness = mediaHarness();
    const assets = await harness.request("/assets/3d/environments/room.glb", { method: "OPTIONS" });
    expect(assets.status).toBe(204);
    expect([...assets.headers.keys()].filter((name) => name.startsWith("access-control-"))).toEqual([]);

    const vrm = await harness.request("/vrm/hero.vrm", { method: "OPTIONS" });
    expect(vrm.status).toBe(204);
    expect(vrm.headers.get("access-control-allow-origin")).toBe("*");
    expect(harness.get).not.toHaveBeenCalled();
  });

  it("leaves media-prefix manifests on Static Assets without touching R2", async () => {
    const harness = mediaHarness();
    const response = await harness.request("/assets/studio/cc0-20260906/manifest.json");

    expect(await response.text()).toBe("static-bytes");
    expect(harness.get).not.toHaveBeenCalled();
    expect(harness.assetFetch).toHaveBeenCalledOnce();
  });
});

function modelCacheHarness() {
  let body = "old-model-bytes";
  const get = vi.fn(async (_key: string, _options?: { readonly range?: Headers }) => r2Object(body));
  const cache = createMemoryEdgeCache();
  const match = vi.spyOn(cache, "match");
  const put = vi.spyOn(cache, "put");
  const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache });
  const env: CloudflareStaticEnv = {
    ASSETS: { fetch: vi.fn(async () => new Response("static-bytes")) },
    LARGE_ASSETS: { get, head: vi.fn(async () => null) },
    CORE_API_ORIGIN: "https://core.example.test",
  };
  return {
    get, match, put,
    setBody: (value: string) => { body = value; },
    request: (path: string, releaseSha?: string) => gateway(
      new Request(`https://www.toonstudio.cloud${path}`), { ...env, RELEASE_SHA: releaseSha },
    ),
  };
}

describe("R2 모델 캐시의 배포 신원", () => {
  it.each(["/assets/3d/environments/room.glb", "/vrm/hero.vrm"])(
    "%s는 새 배포의 바이트를 읽고 다음 요청부터 같은 배포의 캐시를 쓴다",
    async path => {
      const harness = modelCacheHarness();
      await harness.put(new Request(`https://www.toonstudio.cloud/__r2-edge-cache/${path.slice(1)}`),
        new Response("unversioned-stale-bytes"));
      const old = await harness.request(path, "a".repeat(40));
      expect(await old.text()).toBe("old-model-bytes");
      harness.setBody("new-model-bytes");
      const fresh = await harness.request(path, "b".repeat(40));
      expect(await fresh.text()).toBe("new-model-bytes");
      expect(fresh.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
      const hit = await harness.request(path, "b".repeat(40));
      expect(await hit.text()).toBe("new-model-bytes");
      expect(hit.headers.get("x-toonstudio-large-asset-source")).toBe("edge-cache");
      expect(hit.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
      expect(harness.get).toHaveBeenCalledTimes(2);
      expect(harness.get).toHaveBeenNthCalledWith(1, path.slice(1), undefined);
      expect(harness.get).toHaveBeenNthCalledWith(2, path.slice(1), undefined);
    },
  );

  it("요청 쿼리가 달라도 서버 배포가 같으면 캐시를 추가로 나누지 않는다", async () => {
    const harness = modelCacheHarness();
    const path = "/assets/3d/environments/room.glb";
    const first = await harness.request(`${path}?sha256=${"1".repeat(64)}&v=first`, "a".repeat(40));
    expect(await first.text()).toBe("old-model-bytes");
    harness.setBody("uncached-body");
    const hit = await harness.request(`${path}?sha256=${"2".repeat(64)}&sha256=invalid&v=second`, "a".repeat(40));
    expect(await hit.text()).toBe("old-model-bytes");
    expect(hit.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(harness.get).toHaveBeenCalledOnce();
  });

  it.each([undefined, "", "a".repeat(39), "a".repeat(41), "A".repeat(40), "g".repeat(40), ` ${"a".repeat(40)}`])(
    "서버 배포 SHA가 없거나 잘못되면 모델 캐시를 읽거나 쓰지 않는다: %j",
    async releaseSha => {
      const harness = modelCacheHarness();
      const first = await harness.request("/assets/3d/environments/room.glb", releaseSha);
      expect(await first.text()).toBe("old-model-bytes");
      harness.setBody("fresh-without-cache");
      const second = await harness.request("/assets/3d/environments/room.glb", releaseSha);
      expect(await second.text()).toBe("fresh-without-cache");
      expect(second.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
      expect(harness.get).toHaveBeenCalledTimes(2);
      expect(harness.match).not.toHaveBeenCalled();
      expect(harness.put).not.toHaveBeenCalled();
    },
  );

  it("모델 외의 불변 자산은 기존 캐시를 유지한다", async () => {
    const harness = modelCacheHarness();
    const path = "/assets/opencascade.wasm-build123.wasm";
    const first = await harness.request(path);
    expect(await first.text()).toBe("old-model-bytes");
    harness.setBody("uncached-body");
    const hit = await harness.request(`${path}?sha256=${"1".repeat(64)}`, "b".repeat(40));
    expect(await hit.text()).toBe("old-model-bytes");
    expect(hit.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(harness.get).toHaveBeenCalledOnce();
    expect(harness.get).toHaveBeenCalledWith(path.slice(1), undefined);
  });

  it("/brand/* 래스터 이미지는 caches.default를 사용하고 RELEASE_SHA가 있으면 배포별로 분리하며 HEAD 적중을 본문 없이 반환한다", async () => {
    const cache = createMemoryEdgeCache();
    let body = "brand-v1";
    const get = vi.fn(async () => r2Object(body));
    const head = vi.fn(async () => null);
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache });
    const baseEnv: CloudflareStaticEnv = {
      ASSETS: { fetch: vi.fn(async () => new Response("static")) },
      LARGE_ASSETS: { get, head },
      CORE_API_ORIGIN: "https://core.example.test",
    };

    const shaA = "a".repeat(40);
    const shaB = "b".repeat(40);
    const first = await gateway(
      new Request("https://www.toonstudio.cloud/brand/hero.webp"),
      { ...baseEnv, RELEASE_SHA: shaA },
    );
    expect(first.status).toBe(200);
    expect(await first.text()).toBe("brand-v1");
    expect(first.headers.get("x-toonstudio-large-asset-source")).toBe("r2");

    // Same release GET hits edge cache without calling R2.
    body = "brand-mutated";
    const second = await gateway(
      new Request("https://www.toonstudio.cloud/brand/hero.webp"),
      { ...baseEnv, RELEASE_SHA: shaA },
    );
    expect(second.status).toBe(200);
    expect(second.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(second.headers.get("x-toonstudio-large-asset-source")).toBe("edge-cache");
    expect(await second.text()).toBe("brand-v1");

    // HEAD hits cached GET directly with null body and zero R2 head/get calls.
    const headHit = await gateway(
      new Request("https://www.toonstudio.cloud/brand/hero.webp", { method: "HEAD" }),
      { ...baseEnv, RELEASE_SHA: shaA },
    );
    expect(headHit.status).toBe(200);
    expect(headHit.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(headHit.headers.get("x-toonstudio-large-asset-source")).toBe("edge-cache");
    expect(headHit.body).toBeNull();
    expect(await headHit.text()).toBe("");
    expect(head).not.toHaveBeenCalled();

    // New release SHA busts /brand/* edge cache cleanly.
    const nextRelease = await gateway(
      new Request("https://www.toonstudio.cloud/brand/hero.webp"),
      { ...baseEnv, RELEASE_SHA: shaB },
    );
    expect(nextRelease.status).toBe(200);
    expect(await nextRelease.text()).toBe("brand-mutated");
    expect(get).toHaveBeenCalledTimes(2);

    // Without a valid RELEASE_SHA, mutable /brand/* fails closed (does not populate unscoped edge cache).
    const unversioned = await gateway(
      new Request("https://www.toonstudio.cloud/brand/hero.webp"),
      baseEnv,
    );
    expect(unversioned.status).toBe(200);
    expect(unversioned.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("동시 R2 캐시 미스를 인-아이솔레이트 Singleflight로 합쳐 1회만 읽는다", async () => {
    const cache = createMemoryEdgeCache();
    let releaseGet: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { releaseGet = resolve; });
    const get = vi.fn(async () => {
      await gate;
      return r2Object("coalesced-brand-bytes");
    });
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache });
    const env: CloudflareStaticEnv = {
      ASSETS: { fetch: vi.fn(async () => new Response("static")) },
      LARGE_ASSETS: { get, head: vi.fn(async () => null) },
      CORE_API_ORIGIN: "https://core.example.test",
      RELEASE_SHA: "c".repeat(40),
    };

    const req1 = gateway(new Request("https://www.toonstudio.cloud/brand/coalesce-card.webp"), env);
    const req2 = gateway(new Request("https://www.toonstudio.cloud/brand/coalesce-card.webp"), env);
    const req3 = gateway(new Request("https://www.toonstudio.cloud/brand/coalesce-card.webp"), env);
    releaseGet();

    const responses = await Promise.all([req1, req2, req3]);
    expect(get).toHaveBeenCalledTimes(1);
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("coalesced-brand-bytes");
    }
  });

  it("동시 identity R2 미스 합계가 24 MiB를 넘으면 스트리밍 전환하고 예외 뒤에도 예약 바이트가 0으로 복구된다", async () => {
    resetR2EdgeCacheStateForTests();
    const FOUR_MIB = 4 * 1024 * 1024;
    const payload = new Uint8Array(FOUR_MIB);
    const cache = createMemoryEdgeCache();
    const gates: Array<() => void> = [];
    let bodyReadStarted = 0;
    let notifySixReading!: () => void;
    const sixReading = new Promise<void>((resolve) => { notifySixReading = resolve; });
    const getCounts = new Map<string, number>();

    const makeGatedObject = (etag: string, shouldThrow: boolean): R2ObjectBodyBinding => {
      let releaseBody!: () => void;
      const bodyGate = new Promise<void>((resolve) => { releaseBody = resolve; });
      gates.push(releaseBody);
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          bodyReadStarted += 1;
          if (bodyReadStarted === 6) notifySixReading();
          await bodyGate;
          if (shouldThrow) {
            controller.error(new Error("r2-identity-stream-boom"));
            return;
          }
          controller.enqueue(payload);
          controller.close();
        },
      });
      return { size: FOUR_MIB, httpEtag: etag, body, writeHttpMetadata() {} };
    };

    const get = vi.fn(async (key: string) => {
      const next = (getCounts.get(key) ?? 0) + 1;
      getCounts.set(key, next);
      if (key === "brand/wm-boom.webp") return makeGatedObject('"boom"', true);
      if (key === "brand/wm-recover.webp") return r2Object("recovered-brand");
      return makeGatedObject(`"${key}"`, false);
    });
    const env: CloudflareStaticEnv = {
      ASSETS: { fetch: vi.fn(async () => new Response("fallback", { status: 404 })) },
      LARGE_ASSETS: { get, head: vi.fn(async () => null) },
      CORE_API_ORIGIN: "https://core.example.test",
      RELEASE_SHA: "c".repeat(40),
    };
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache });
    const req = (name: string) => gateway(new Request(`https://www.toonstudio.cloud/brand/${name}`), env);

    const leaders = [0, 1, 2, 3, 4, 5].map((i) => req(`wm-${i}.webp`));
    await sixReading;
    // ReadableStream start()는 LARGE_ASSETS.get 반환 전 동기 실행되므로 6번째 예약까지 한 턴 양보한다.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getR2InFlightBytesForTests()).toBe(6 * FOUR_MIB);

    const seventhA = req("wm-6.webp");
    const seventhB = req("wm-6.webp");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getCounts.get("brand/wm-6.webp")).toBe(2);

    while (gates.length > 0) gates.shift()!();
    const responses = await Promise.all([...leaders, seventhA, seventhB]);
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect((await response.arrayBuffer()).byteLength).toBe(FOUR_MIB);
    }
    expect(getR2InFlightBytesForTests()).toBe(0);

    // 예외 경로에서도 r2InFlightBytes가 0으로 복구되고 다음 요청이 정상 코얼레싱된다.
    const failing = req("wm-boom.webp");
    await new Promise((resolve) => setTimeout(resolve, 0));
    while (gates.length > 0) gates.shift()!();
    const failedResponse = await failing;
    expect(failedResponse.status).toBe(404);
    expect(getR2InFlightBytesForTests()).toBe(0);

    const [recA, recB] = await Promise.all([req("wm-recover.webp"), req("wm-recover.webp")]);
    expect(await recA.text()).toBe("recovered-brand");
    expect(await recB.text()).toBe("recovered-brand");
    expect(getCounts.get("brand/wm-recover.webp")).toBe(1);
    expect(getR2InFlightBytesForTests()).toBe(0);
  });
});
