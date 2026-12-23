import { describe, expect, it } from "vitest";

import { isStudioCrossOriginIsolationPath } from "../studio-cross-origin-isolation";

import {
  STUDIO_SERVICE_WORKER_CACHE_PREFIX,
  STUDIO_SERVICE_WORKER_CONTRACT_VERSION,
  STUDIO_SERVICE_WORKER_MESSAGE,
  STUDIO_SERVICE_WORKER_RUNTIME_LIMITS,
  classifyStudioServiceWorkerRequest,
  isStudioServiceWorkerCachedResponseUsable,
  isStudioServiceWorkerSpaFallbackForAsset,
  isStudioServiceWorkerMessage,
  isStudioServiceWorkerResponseCacheable,
  isStudioServiceWorkerWorkerAssetUrl,
  isStudioServiceWorkerIsolatedPath,
  legacyStudioServiceWorkerCacheNames,
  planStudioServiceWorkerCacheTrim,
  staleStudioServiceWorkerCacheNames,
  studioServiceWorkerCacheBucket,
  studioServiceWorkerCacheNames,
  studioServiceWorkerOfflineShellUrl,
  studioServiceWorkerPressureAdjustedLimit,
  studioServiceWorkerStrategy,
  type StudioServiceWorkerRequestFacts,
} from "./studio-service-worker-policy";

const ORIGIN = "https://www.toonstudio.cloud";

function facts(
  url: string,
  overrides: Partial<StudioServiceWorkerRequestFacts> = {},
): StudioServiceWorkerRequestFacts {
  return {
    url: url.startsWith("http") ? url : `${ORIGIN}${url}`,
    origin: ORIGIN,
    method: "GET",
    ...overrides,
  };
}

describe("isolated path parity", () => {
  it("matches the app's cross-origin-isolation predicate exactly", () => {
    // The worker re-declares this rather than importing the app module (which
    // drags in the unload guard). This test is what keeps the copy honest.
    const paths = [
      "/",
      "/studio",
      "/studio/",
      "/studio/abc",
      "/studiox",
      "/studios",
      "/create/studio",
      "/about",
    ];
    for (const pathname of paths) {
      expect(isStudioServiceWorkerIsolatedPath(pathname)).toBe(
        isStudioCrossOriginIsolationPath(pathname),
      );
    }
  });
});

describe("classifyStudioServiceWorkerRequest", () => {
  it("제작 변경 문서·자산은 온라인 관리자 권한 확인 없이 캐시에서 재생하지 않는다", () => {
    for (const pathname of ["/admin/production/changes", "/admin/production/changes/", "/admin/production/changes/?view=conflicts", "/admin/production/changes/assets/index.js"]) {
      const route = classifyStudioServiceWorkerRequest(facts(pathname, { mode: "navigate" }));
      expect(route).toBe("passthrough");
      expect(studioServiceWorkerStrategy(route)).toBe("network-only");
      expect(studioServiceWorkerCacheBucket(route)).toBeNull();
    }
    expect(classifyStudioServiceWorkerRequest(facts("/admin/production/changes-help", { mode: "navigate" }))).toBe("navigation");
  });
  it("사업계획서 문서·자산은 오프라인 캐시나 공개 Web 셸로 대체하지 않는다", () => {
    for (const pathname of ["/admin/growth/business-plan", "/admin/growth/business-plan/", "/admin/growth/business-plan/?view=claims", "/admin/growth/business-plan/assets/index.js"]) {
      const route = classifyStudioServiceWorkerRequest(facts(pathname, { mode: "navigate" }));
      expect(route).toBe("passthrough");
      expect(studioServiceWorkerStrategy(route)).toBe("network-only");
      expect(studioServiceWorkerCacheBucket(route)).toBeNull();
    }
    expect(classifyStudioServiceWorkerRequest(facts("/admin/growth/business-plan-help", { mode: "navigate" }))).toBe("navigation");
  });
  it("관리자 검증 문서·자산은 오프라인 Web 셸과 캐시로 대체하지 않는다", () => {
    for (const pathname of ["/admin/platform/quality", "/admin/platform/quality/", "/admin/platform/quality/?view=failures", "/admin/platform/quality/assets/index-fixture.js", "/admin/workspace", "/admin/workspace/", "/admin/workspace/?module=business", "/admin/platform/ai-operations", "/admin/platform/ai-operations/", "/admin/platform/ai-operations/?view=models"]) {
      const route = classifyStudioServiceWorkerRequest(facts(pathname, { mode: "navigate" }));
      expect(route).toBe("passthrough");
      expect(studioServiceWorkerStrategy(route)).toBe("network-only");
      expect(studioServiceWorkerCacheBucket(route)).toBeNull();
    }
    expect(classifyStudioServiceWorkerRequest(facts("/admin/platform/quality-help", { mode: "navigate" }))).toBe("navigation");
    expect(classifyStudioServiceWorkerRequest(facts("/admin/workspace-help", { mode: "navigate" }))).toBe("navigation");
    expect(classifyStudioServiceWorkerRequest(facts("/admin/platform/ai-operations-help", { mode: "navigate" }))).toBe("navigation");
    expect(classifyStudioServiceWorkerRequest(facts("/admin/platform/operations", { mode: "navigate" }))).toBe("navigation");
  });

  it("never routes a mutation", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD"]) {
      expect(classifyStudioServiceWorkerRequest(facts("/assets/a.js", { method })))
        .toBe("passthrough");
    }
  });

  it("never routes a range request", () => {
    expect(
      classifyStudioServiceWorkerRequest(
        facts("/audio/theme.mp3", { rangeHeader: "bytes=0-1023" }),
      ),
    ).toBe("passthrough");
  });

  it("ignores cross-origin traffic", () => {
    expect(
      classifyStudioServiceWorkerRequest(facts("https://fonts.gstatic.com/x.woff2")),
    ).toBe("passthrough");
  });

  it("separates studio navigations from public ones", () => {
    expect(
      classifyStudioServiceWorkerRequest(facts("/studio/work/1", { mode: "navigate" })),
    ).toBe("studio-navigation");
    expect(
      classifyStudioServiceWorkerRequest(facts("/ranking", { mode: "navigate" })),
    ).toBe("navigation");
  });

  it("classifies each asset family", () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["/assets/index-abc123.js", "immutable-asset"],
      ["/fonts/pretendard/v1.3.9/PretendardVariable.subset.81.woff2", "immutable-asset"],
      ["/fonts/space-grotesk/v22/space-grotesk.css", "immutable-asset"],
      ["/brand/atelier-scenes/icon-studio-pen-ink.webp", "immutable-asset"],
      ["/fonts/unversioned/unknown.woff2", "passthrough"],
      ["/brand/atelier-scenes/unrelated.webp", "passthrough"],
      ["/assets/studio/cc0-20260906/manifest.json", "catalog-data"],
      ["/assets/studio/cc0-20260906/manifest.json?v=diversity-20260913", "catalog-data"],
      ["/assets/studio/cc0-20260906/assets/example/model.glb", "immutable-asset"],
      // 번들 배포 인덱스는 가용성 신호라 캐시하지 않고, sha256 내용 주소 GLB는 immutable이다.
      ["/assets/studio/bundle-v2/manifest.json", "passthrough"],
      ["/assets/studio/bundle-v2/manifest.json?v=1", "passthrough"],
      [`/assets/studio/bundle-v2/release-index/${"a".repeat(64)}.json`, "passthrough"],
      [`/assets/studio/bundle-v2/release-index/${"a".repeat(64)}.json?v=1`, "passthrough"],
      [`/assets/3d/environments/bundle-v1/deploy-index.${"a".repeat(64)}.json`, "immutable-asset"],
      [`/assets/studio/bundle-v2/${"a".repeat(64)}.glb`, "immutable-asset"],
      // 렌더 매니페스트는 권리 원장 스탬프를 싣는 게이트라 철회·개방이 바로 닿도록 캐시하지 않고, 이미지는 그대로 immutable이다.
      ["/assets/studio/bundle-renders-v1/manifest.json", "passthrough"],
      ["/assets/studio/bundle-renders-v1/manifest.json?v=bundle-renders-v1", "passthrough"],
      ["/assets/3d/environments/bundle-v1/theme-packs.json", "passthrough"],
      ["/assets/3d/environments/bundle-v1/theme-packs.json?v=rights-update", "passthrough"],
      ["/assets/studio/bundle-renders-v1/assets/cbv1-045-food-props-render-001/prop.webp", "immutable-asset"],
      ["/assets/canvaskit-DB1zH3nD.wasm", "heavy-asset"],
      ["/assets/tag2pix-X1y2Z3.onnx", "heavy-asset"],
      ["/assets/whisper-base-decoder-merged-q8-X1y2Z3.onnx", "heavy-asset"],
      ["/assets/sqlite3-opfs-abc123.wasm", "heavy-asset"],
      [`/assets/studio/wasm-cas/${"b".repeat(64)}.wasm`, "heavy-asset"],
      ["/wasm/studio-wasm64-drawing-core.wasm", "catalog-data"],
      ["/wasm/studio-wasm64-fast-kernels-memory64.wasm", "catalog-data"],
      ["/wasm/readme.txt", "passthrough"],
      ["/assets/model.onnx.json", "immutable-asset"],
      ["/assets/index-r07BZoLj.css", "immutable-asset"],
      ["/vrm/Vivi.vrm", "static-media"],
      ["/audio/theme.mp3", "static-media"],
      ["/audio/playlist.json", "passthrough"],
      ["/audio/playlist.json?catalog=prism-awakening-20260921", "passthrough"],
      ["/images/hero.png", "static-media"],
      ["/data/catalog.json", "catalog-data"],
      ["/i18n/studio/mainMenu/ko.json", "catalog-data"],
      ["/catalog/avatars-v1.json", "catalog-data"],
      ["/brand/ink-tide/scenes/tent.webp", "catalog-data"],
      ["/brand/ink-tide/scenes/tent-small.webp", "catalog-data"],
      ["/brand/ink-tide/scenes/desk.webp", "passthrough"],
      ["/api/cover", "cover-image"],
      ["/api/search", "api"],
      ["/sw.js", "sw-runtime"],
      ["/manifest.webmanifest", "sw-runtime"],
      ["/bootstrap-theme.js", "sw-runtime"],
      ["/bootstrap-entry.js", "sw-runtime"],
      ["/robots.txt", "passthrough"],
    ];
    for (const [pathname, expected] of cases) {
      expect(classifyStudioServiceWorkerRequest(facts(pathname))).toBe(expected);
    }
  });

  it("never replays the bundle deploy index, even for a navigation to it", () => {
    expect(
      classifyStudioServiceWorkerRequest(
        facts("/assets/studio/bundle-v2/manifest.json", { mode: "navigate" }),
      ),
    ).toBe("passthrough");
    expect(studioServiceWorkerStrategy("passthrough")).toBe("network-only");
  });

  it("R2 완료 표식은 직접 열어도 네트워크로 전달하고 캐시 보관함을 배정하지 않는다", () => {
    const route = classifyStudioServiceWorkerRequest(
      facts(`/assets/studio/bundle-v2/release-index/${"a".repeat(64)}.json`, { mode: "navigate" }),
    );
    expect(route).toBe("passthrough");
    expect(studioServiceWorkerStrategy(route)).toBe("network-only");
    expect(studioServiceWorkerCacheBucket(route)).toBeNull();
  });

  it("keeps the worker script itself off the cache path", () => {
    // A cached `/sw.js` is the classic way to make a bad worker unrecoverable.
    expect(studioServiceWorkerStrategy("sw-runtime")).toBe("network-only");
    expect(studioServiceWorkerCacheBucket("sw-runtime")).toBeNull();
  });
});

describe("strategy per asset class", () => {
  it("assigns a distinct, defensible strategy to each class", () => {
    expect(studioServiceWorkerStrategy("immutable-asset")).toBe("cache-first");
    expect(studioServiceWorkerStrategy("heavy-asset")).toBe("cache-first");
    expect(studioServiceWorkerStrategy("static-media")).toBe("cache-first");
    expect(studioServiceWorkerStrategy("cover-image")).toBe("cache-first");
    expect(studioServiceWorkerStrategy("catalog-data")).toBe("stale-while-revalidate");
    expect(studioServiceWorkerStrategy("navigation")).toBe("network-first");
    expect(studioServiceWorkerStrategy("studio-navigation")).toBe("network-first");
    expect(studioServiceWorkerStrategy("api")).toBe("network-only");
    expect(studioServiceWorkerStrategy("passthrough")).toBe("network-only");
  });

  it("sends every cacheable class to its own bucket", () => {
    expect(studioServiceWorkerCacheBucket("immutable-asset")).toBe("immutable");
    expect(studioServiceWorkerCacheBucket("heavy-asset")).toBe("heavy");
    expect(studioServiceWorkerCacheBucket("static-media")).toBe("media");
    expect(studioServiceWorkerCacheBucket("catalog-data")).toBe("data");
    expect(studioServiceWorkerCacheBucket("cover-image")).toBe("cover");
    expect(studioServiceWorkerCacheBucket("navigation")).toBe("precache");
    expect(studioServiceWorkerCacheBucket("api")).toBeNull();
  });

  it("retains heavy binaries in a small dedicated pool, not the chunk pool", () => {
    // The build ships a bounded set of models/WASM (dozens, not hundreds);
    // the cap keeps them from competing with the 600-entry chunk pool while
    // still bounding how many stale hashed copies can accumulate.
    expect(STUDIO_SERVICE_WORKER_RUNTIME_LIMITS.heavy).toBe(64);
    expect(STUDIO_SERVICE_WORKER_RUNTIME_LIMITS.heavy)
      .toBeLessThan(STUDIO_SERVICE_WORKER_RUNTIME_LIMITS.immutable);
    expect(studioServiceWorkerCacheNames("aaaaaaaaaaaa").heavy)
      .toBe(`${STUDIO_SERVICE_WORKER_CACHE_PREFIX}heavy-v${STUDIO_SERVICE_WORKER_CONTRACT_VERSION}`);
  });
});

describe("cache naming and invalidation", () => {
  it("scopes the precache to the build and runtime buckets to the contract", () => {
    const a = studioServiceWorkerCacheNames("aaaaaaaaaaaa");
    const b = studioServiceWorkerCacheNames("bbbbbbbbbbbb");
    expect(a.precache).not.toBe(b.precache);
    // Content-hashed URLs are self-invalidating, so a deploy must not throw
    // away still-valid immutable bytes.
    expect(a.immutable).toBe(b.immutable);
    expect(a.heavy).toBe(b.heavy);
    expect(a.media).toBe(b.media);
    for (const name of Object.values(a)) {
      expect(name.startsWith(STUDIO_SERVICE_WORKER_CACHE_PREFIX)).toBe(true);
    }
  });

  it("drops only this app's out-of-date caches", () => {
    const current = studioServiceWorkerCacheNames("aaaaaaaaaaaa");
    const existing = [
      ...Object.values(current),
      `${STUDIO_SERVICE_WORKER_CACHE_PREFIX}precache-v5-oldbuild0000`,
      `${STUDIO_SERVICE_WORKER_CACHE_PREFIX}immutable-v1`,
      "some-other-app-cache",
      "workbox-precache-v2",
    ];
    const stale = staleStudioServiceWorkerCacheNames(existing, "aaaaaaaaaaaa");
    expect(stale).toEqual([
      `${STUDIO_SERVICE_WORKER_CACHE_PREFIX}precache-v5-oldbuild0000`,
      `${STUDIO_SERVICE_WORKER_CACHE_PREFIX}immutable-v1`,
    ]);
    expect(stale).not.toContain("some-other-app-cache");
    expect(stale).not.toContain("workbox-precache-v2");
  });

  it("clears the previous hand-written worker's caches exactly once", () => {
    expect(
      legacyStudioServiceWorkerCacheNames([
        "toonstudio-pwa-v4",
        "toonstudio-covers-v1",
        `${STUDIO_SERVICE_WORKER_CACHE_PREFIX}immutable-v5`,
        "unrelated",
      ]),
    ).toEqual(["toonstudio-pwa-v4", "toonstudio-covers-v1"]);
  });
});

describe("planStudioServiceWorkerCacheTrim", () => {
  it("evicts the oldest entries only when over the limit", () => {
    expect(planStudioServiceWorkerCacheTrim([1, 2, 3], 5)).toEqual([]);
    expect(planStudioServiceWorkerCacheTrim([1, 2, 3, 4, 5], 5)).toEqual([]);
    expect(planStudioServiceWorkerCacheTrim([1, 2, 3, 4, 5, 6, 7], 5)).toEqual([1, 2]);
  });

  it("tightens runtime cache caps under storage pressure", () => {
    expect(studioServiceWorkerPressureAdjustedLimit(120, 70, 100)).toBe(120);
    expect(studioServiceWorkerPressureAdjustedLimit(120, 85, 100)).toBe(90);
    expect(studioServiceWorkerPressureAdjustedLimit(120, 95, 100)).toBe(60);
    expect(studioServiceWorkerPressureAdjustedLimit(120, undefined, undefined)).toBe(120);
  });
});

describe("cached response usability (self-healing CORP guard)", () => {
  const workerUrl = `${ORIGIN}/assets/studio-engine.worker-Ab3_x9.js`;

  it("recognises Vite's studio worker asset naming", () => {
    expect(isStudioServiceWorkerWorkerAssetUrl(workerUrl)).toBe(true);
    expect(
      isStudioServiceWorkerWorkerAssetUrl(`${ORIGIN}/assets/index-abc123.js`),
    ).toBe(false);
  });

  it("treats a worker script cached without CORP as a miss", () => {
    // This is precisely the failure that forced the previous worker's v3 -> v4
    // bump; here it repairs itself instead of needing a constant bumped.
    expect(
      isStudioServiceWorkerCachedResponseUsable({
        routeClass: "immutable-asset",
        url: workerUrl,
        status: 200,
        crossOriginResourcePolicy: null,
      }),
    ).toBe(false);
    expect(
      isStudioServiceWorkerCachedResponseUsable({
        routeClass: "immutable-asset",
        url: workerUrl,
        status: 200,
        crossOriginResourcePolicy: "same-origin",
      }),
    ).toBe(true);
  });

  it("treats the SPA shell under an asset URL as a fallback, never as the asset", () => {
    const html = "text/html; charset=utf-8";
    expect(isStudioServiceWorkerSpaFallbackForAsset({ routeClass: "immutable-asset", url: `${ORIGIN}/assets/3d/sofa.glb`, contentType: html })).toBe(true);
    expect(isStudioServiceWorkerSpaFallbackForAsset({ routeClass: "static-media", url: `${ORIGIN}/vrm/hero.vrm`, contentType: html })).toBe(true);
    expect(isStudioServiceWorkerSpaFallbackForAsset({ routeClass: "heavy-asset", url: `${ORIGIN}/assets/model.onnx`, contentType: html })).toBe(true);
    // 진짜 HTML 파일, HTML 이 아닌 자산, 자산이 아닌 경로는 건드리지 않는다.
    expect(isStudioServiceWorkerSpaFallbackForAsset({ routeClass: "immutable-asset", url: `${ORIGIN}/assets/docs/page.html`, contentType: html })).toBe(false);
    expect(isStudioServiceWorkerSpaFallbackForAsset({ routeClass: "immutable-asset", url: `${ORIGIN}/assets/3d/sofa.glb`, contentType: "model/gltf-binary" })).toBe(false);
    expect(isStudioServiceWorkerSpaFallbackForAsset({ routeClass: "navigation", url: `${ORIGIN}/studio`, contentType: html })).toBe(false);
    expect(
      isStudioServiceWorkerCachedResponseUsable({ routeClass: "immutable-asset", url: `${ORIGIN}/assets/3d/sofa.glb`, status: 200, contentType: html }),
    ).toBe(false);
  });

  it("KAN-33: 고정 부트스트랩 코드의 HTML은 거부하고 HTML 문서와 네비게이션은 유지한다", () => {
    const contentType = "text/html; charset=utf-8";
    for (const [routeClass, path] of [
      ["sw-runtime", "/bootstrap-compat.js"],
      ["passthrough", "/offline-draw/bootstrap.js"],
      ["passthrough", "/offline-draw/styles.css"],
    ] as const) {
      expect(isStudioServiceWorkerSpaFallbackForAsset({ routeClass, url: `${ORIGIN}${path}`, contentType })).toBe(true);
      expect(isStudioServiceWorkerCachedResponseUsable({ routeClass, url: `${ORIGIN}${path}`, contentType, status: 200 })).toBe(false);
    }
    expect(isStudioServiceWorkerSpaFallbackForAsset({ routeClass: "passthrough", url: `${ORIGIN}/offline-draw/index.html`, contentType })).toBe(false);
    expect(isStudioServiceWorkerSpaFallbackForAsset({ routeClass: "navigation", url: `${ORIGIN}/page.js`, contentType })).toBe(false);
  });

  it("does not demand CORP from ordinary scripts", () => {
    // `vite preview` only attaches CORP to worker-shaped requests, so a broad
    // check here would disable caching outright in the verifier environment.
    expect(
      isStudioServiceWorkerCachedResponseUsable({
        routeClass: "immutable-asset",
        destination: "script",
        url: `${ORIGIN}/assets/index-abc123.js`,
        status: 200,
        crossOriginResourcePolicy: null,
      }),
    ).toBe(true);
  });

  it("rejects an error response that somehow got stored", () => {
    expect(
      isStudioServiceWorkerCachedResponseUsable({
        routeClass: "catalog-data",
        url: `${ORIGIN}/data/home.json`,
        status: 404,
      }),
    ).toBe(false);
  });
});

describe("isStudioServiceWorkerResponseCacheable", () => {
  it("stores only non-opaque successes", () => {
    expect(isStudioServiceWorkerResponseCacheable({ ok: true, status: 200, type: "basic" })).toBe(true);
    expect(isStudioServiceWorkerResponseCacheable({ ok: false, status: 500 })).toBe(false);
    expect(isStudioServiceWorkerResponseCacheable({ ok: true, status: 206 })).toBe(false);
    expect(isStudioServiceWorkerResponseCacheable({ ok: true, status: 200, type: "opaque" })).toBe(false);
  });
});

describe("offline shell selection", () => {
  it("gives studio paths the isolated shell", () => {
    // Falling back to `/` here would hand Studio a document without COOP/COEP,
    // dropping crossOriginIsolated exactly when it cannot reload to recover.
    expect(studioServiceWorkerOfflineShellUrl("/studio")).toBe("/studio");
    expect(studioServiceWorkerOfflineShellUrl("/studio/work/42")).toBe("/studio");
    expect(studioServiceWorkerOfflineShellUrl("/ranking")).toBe("/");
  });
});

describe("message protocol", () => {
  it("accepts only known message types", () => {
    expect(isStudioServiceWorkerMessage({ type: STUDIO_SERVICE_WORKER_MESSAGE.kill })).toBe(true);
    expect(isStudioServiceWorkerMessage({ type: "SKIP_WAITING" })).toBe(false);
    expect(isStudioServiceWorkerMessage(null)).toBe(false);
    expect(isStudioServiceWorkerMessage("kill")).toBe(false);
  });
});
