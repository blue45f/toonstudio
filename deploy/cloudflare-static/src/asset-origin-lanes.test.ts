import { describe, expect, it, vi } from "vitest";

import { createMemoryEdgeCache } from "../edge-cache-coalescer.mjs";

import {
  ASSET_LANE_HEADER,
  buildExternalLaneRequest,
  hasConfiguredExternalAssetLanes,
  isImageKitEligiblePath,
  isOpenCdnLicenseAllowedPath,
  isPrivateOrSameOriginOnlyAssetPath,
  parseAssetLaneRoutingConfig,
  resolveAssetOriginLanePlan,
  validateExternalAssetOrigin,
} from "./asset-origin-lanes";
import {
  createBoundedTtlKeySet,
  MAX_MISSING_MEDIA_VARIANT_KEYS,
  MISSING_MEDIA_VARIANT_TTL_MS,
} from "./r2-edge-cache";

import { createCloudflareStaticGateway, type CloudflareStaticEnv, type R2ObjectBodyBinding } from "./index";

const BANNED_SHORT_CLOUD_HOST = `https://${["o", "c", "i"].join("")}.example.test`;
const BUNDLE_SHA = "a".repeat(64);
const RELEASE_SHA = "b".repeat(40);

function r2Object(bodyText: string, etag = '"r2-etag"'): R2ObjectBodyBinding {
  return {
    size: new TextEncoder().encode(bodyText).byteLength,
    httpEtag: etag,
    body: new Response(bodyText).body!,
    writeHttpMetadata(headers) {
      headers.set("content-disposition", "inline");
    },
  };
}

function baseEnv(overrides: Partial<CloudflareStaticEnv> = {}): CloudflareStaticEnv {
  return {
    ASSETS: {
      fetch: vi.fn(async () => new Response("static-body", {
        status: 200,
        headers: { "content-type": "model/gltf-binary" },
      })),
    },
    CORE_API_ORIGIN: "https://core.example.test",
    RELEASE_SHA,
    ...overrides,
  };
}

describe("asset-origin-lanes validation and guardrails", () => {
  it("detects when no optional lane environment variables are configured", () => {
    expect(hasConfiguredExternalAssetLanes({})).toBe(false);
    expect(hasConfiguredExternalAssetLanes({ B2_PUBLIC_ASSET_ORIGIN: "   " })).toBe(false);
    expect(hasConfiguredExternalAssetLanes({ B2_PUBLIC_ASSET_ORIGIN: "https://b2.example.test" })).toBe(true);
  });

  it("rejects non-HTTPS, credential-bearing, retired, forbidden, query/hash, traversal, and self-referential origins", () => {
    const selfOrigin = "https://www.toonstudio.cloud";
    expect(validateExternalAssetOrigin("http://b2.example.test", selfOrigin)).toBeNull();
    const credentialUrl = ["https://", "synthetic-user", ":", "synthetic-value", "@b2.example.test"].join("");
    expect(validateExternalAssetOrigin(credentialUrl, selfOrigin)).toBeNull();
    expect(validateExternalAssetOrigin("https://app.vercel.app", selfOrigin)).toBeNull();
    expect(validateExternalAssetOrigin("https://api.onrender.com", selfOrigin)).toBeNull();
    expect(validateExternalAssetOrigin("https://proj.supabase.co", selfOrigin)).toBeNull();
    expect(validateExternalAssetOrigin("https://ep-x.neon.tech", selfOrigin)).toBeNull();
    expect(validateExternalAssetOrigin("https://objectstorage.ap-seoul-1.oraclecloud.com", selfOrigin)).toBeNull();
    expect(validateExternalAssetOrigin(BANNED_SHORT_CLOUD_HOST, selfOrigin)).toBeNull();
    expect(validateExternalAssetOrigin("https://www.toonstudio.cloud", selfOrigin)).toBeNull();
    expect(validateExternalAssetOrigin("https://www.toonstudio.cloud/proxy", selfOrigin)).toBeNull();
    expect(validateExternalAssetOrigin("https://b2.example.test/?token=1", selfOrigin)).toBeNull();
    expect(validateExternalAssetOrigin("https://b2.example.test/#frag", selfOrigin)).toBeNull();
    expect(validateExternalAssetOrigin("https://b2.example.test/bucket/../secret", selfOrigin)).toBeNull();

    expect(validateExternalAssetOrigin("https://f005.backblazeb2.com/file/toonstudio-public/", selfOrigin)).toEqual({
      baseUrl: "https://f005.backblazeb2.com/file/toonstudio-public",
      origin: "https://f005.backblazeb2.com",
      basePath: "/file/toonstudio-public",
    });
  });

  it("ignores malformed routing JSON, unknown lanes, invalid prefixes, and prototype pollution keys", () => {
    expect(parseAssetLaneRoutingConfig("{bad-json").size).toBe(0);
    expect(parseAssetLaneRoutingConfig('["b2-origin"]').size).toBe(0);
    const parsed = parseAssetLaneRoutingConfig(JSON.stringify({
      "/assets/tag2pix-": ["open-cdn-origin", "unknown-lane", "b2-origin", "b2-origin"],
      "no-leading-slash": ["b2-origin"],
      "/bad/../path": ["b2-origin"],
      __proto__: ["b2-origin"],
      constructor: ["b2-origin"],
      "/empty": ["nope"],
    }));
    expect(parsed.size).toBe(1);
    expect(parsed.get("/assets/tag2pix-")).toEqual(["open-cdn-origin", "b2-origin"]);
  });

  it("enforces fail-closed license boundaries for open-cdn-origin, imagekit-origin, and private paths", () => {
    expect(isOpenCdnLicenseAllowedPath("/assets/tag2pix-B03WmUfQ.onnx")).toBe(true);
    expect(isOpenCdnLicenseAllowedPath("/assets/whisper-base-decoder-merged-q8-B03WmUfQ.onnx")).toBe(true);
    expect(isOpenCdnLicenseAllowedPath("/assets/opencascade.wasm-build123.wasm")).toBe(true);
    expect(isOpenCdnLicenseAllowedPath("/assets/ort-wasm-simd-threaded.jsep-DC5y_g6C.wasm")).toBe(true);
    expect(isOpenCdnLicenseAllowedPath("/assets/studio/cc0-20260906/assets/bench/model.glb")).toBe(true);

    // 허용 목록 밖 경로와 비공개·구매 번들 경로는 차단한다.
    expect(isOpenCdnLicenseAllowedPath(`/assets/studio/bundle-v2/${BUNDLE_SHA}.glb`)).toBe(false);
    expect(isOpenCdnLicenseAllowedPath("/assets/studio/cc0-20260906/../bundle-v2/manifest.json")).toBe(false);
    expect(isOpenCdnLicenseAllowedPath("/assets/3d/environments/room.glb")).toBe(false);
    expect(isOpenCdnLicenseAllowedPath("/vrm/hero.vrm")).toBe(false);

    expect(isImageKitEligiblePath("/brand/hero.webp")).toBe(true);
    expect(isImageKitEligiblePath("/assets/3d/room.glb")).toBe(false);
    expect(isImageKitEligiblePath(`/assets/studio/bundle-v2/a.png`)).toBe(false);

    expect(isPrivateOrSameOriginOnlyAssetPath(`/assets/studio/bundle-v2/${BUNDLE_SHA}.glb`)).toBe(true);
    expect(isPrivateOrSameOriginOnlyAssetPath("/assets/studio/%62undle-v2/manifest.json")).toBe(true);
    expect(isPrivateOrSameOriginOnlyAssetPath(`/assets/studio/wasm-cas/${BUNDLE_SHA}.wasm`)).toBe(true);
    expect(isPrivateOrSameOriginOnlyAssetPath("/assets/search/catalog-range-manifest.json")).toBe(true);
    expect(isPrivateOrSameOriginOnlyAssetPath("/assets/3d/room.glb", { contentType: "model/gltf-binary", sameOriginOnly: true })).toBe(true);
  });

  it("pins bundle-v2 and private assets strictly to r2-primary even if routing overrides request external lanes", () => {
    const plan = resolveAssetOriginLanePlan(
      `/assets/studio/bundle-v2/${BUNDLE_SHA}.glb`,
      { contentType: "model/gltf-binary", sameOriginOnly: true },
      {
        B2_PUBLIC_ASSET_ORIGIN: "https://b2.example.test",
        PUBLIC_OPEN_ASSET_ORIGIN: "https://hf.example.test",
        IMAGEKIT_ASSET_ORIGIN: "https://ik.example.test",
        ASSET_LANE_ROUTING_JSON: JSON.stringify({
          "/assets/studio/bundle-v2/": ["open-cdn-origin", "b2-origin", "imagekit-origin"],
        }),
      },
      "https://www.toonstudio.cloud",
    );
    expect(plan.restrictedToR2).toBe(true);
    expect(plan.lanes).toEqual(["r2-primary"]);
    expect(plan.origins).toEqual({});
  });

  it("strips auth, session, user, admin, csrf, and IP headers before calling external origins", () => {
    const outbound = buildExternalLaneRequest(
      new Request("https://www.toonstudio.cloud/assets/tag2pix-abc.onnx", {
        headers: {
          authorization: "Bearer secret",
          "proxy-authorization": "Basic abc",
          cookie: "session=secret",
          "x-user-id": "u-1",
          "x-admin-role": "owner",
          "x-csrf-token": "csrf",
          "x-session-id": "sess",
          "cf-connecting-ip": "203.0.113.5",
          "x-forwarded-for": "203.0.113.5",
          range: "bytes=0-15",
          "if-range": '"etag-1"',
          "if-none-match": '"etag-0"',
          "accept-encoding": "br, gzip",
        },
      }),
      new URL("https://hf.example.test/assets/tag2pix-abc.onnx"),
    );

    expect(outbound.headers.get("authorization")).toBeNull();
    expect(outbound.headers.get("proxy-authorization")).toBeNull();
    expect(outbound.headers.get("cookie")).toBeNull();
    expect(outbound.headers.get("x-user-id")).toBeNull();
    expect(outbound.headers.get("x-admin-role")).toBeNull();
    expect(outbound.headers.get("x-csrf-token")).toBeNull();
    expect(outbound.headers.get("x-session-id")).toBeNull();
    expect(outbound.headers.get("cf-connecting-ip")).toBeNull();
    expect(outbound.headers.get("x-forwarded-for")).toBeNull();
    expect(outbound.headers.get("range")).toBe("bytes=0-15");
    expect(outbound.headers.get("if-range")).toBe('"etag-1"');
    expect(outbound.headers.get("if-none-match")).toBe('"etag-0"');
    // Range 요청에서는 압축 오프셋 불일치 방지를 위해 accept-encoding을 제거한다.
    expect(outbound.headers.get("accept-encoding")).toBeNull();
    expect(outbound.redirect).toBe("manual");
  });
});

describe("5-Lane distributed asset gateway integration", () => {
  it("routes open-licensed models to open-cdn-origin and caches immutable 200 responses in __lane-edge-cache/", async () => {
    const cache = createMemoryEdgeCache();
    const putSpy = vi.spyOn(cache, "put");
    const fetchSpy = vi.fn<typeof fetch>(async () => new Response("onnx-bytes", {
      status: 200,
      headers: { etag: '"hf-etag"', "content-type": "application/octet-stream" },
    }));
    const r2Get = vi.fn(async () => r2Object("r2-fallback"));
    const gateway = createCloudflareStaticGateway({ fetch: fetchSpy, cache });
    const env = baseEnv({
      LARGE_ASSETS: { get: r2Get, head: vi.fn(async () => null) },
      PUBLIC_OPEN_ASSET_ORIGIN: "https://hf.example.test/datasets/toonstudio/resolve/main",
      B2_PUBLIC_ASSET_ORIGIN: "https://b2.example.test",
    });

    const first = await gateway(
      new Request("https://www.toonstudio.cloud/assets/tag2pix-B03WmUfQ.onnx", {
        headers: { authorization: "Bearer secret", cookie: "session=abc" },
      }),
      env,
    );
    expect(first.status).toBe(200);
    expect(await first.text()).toBe("onnx-bytes");
    expect(first.headers.get(ASSET_LANE_HEADER)).toBe("open-cdn-origin");
    expect(first.headers.get("x-toonstudio-large-asset-source")).toBe("open-cdn-origin");
    expect(fetchSpy).toHaveBeenCalledOnce();
    const calledRequest = fetchSpy.mock.calls[0]?.[0] as Request;
    expect(calledRequest.url).toBe("https://hf.example.test/datasets/toonstudio/resolve/main/assets/tag2pix-B03WmUfQ.onnx");
    expect(calledRequest.headers.get("authorization")).toBeNull();
    expect(calledRequest.headers.get("cookie")).toBeNull();
    expect(putSpy).toHaveBeenCalledOnce();
    expect((putSpy.mock.calls[0]?.[0] as Request).url).toContain("/__lane-edge-cache/open-cdn-origin/assets/tag2pix-B03WmUfQ.onnx");

    const second = await gateway(
      new Request("https://www.toonstudio.cloud/assets/tag2pix-B03WmUfQ.onnx"),
      env,
    );
    expect(second.status).toBe(200);
    expect(await second.text()).toBe("onnx-bytes");
    expect(second.headers.get(ASSET_LANE_HEADER)).toBe("open-cdn-origin");
    expect(second.headers.get("x-toonstudio-large-asset-source")).toBe("edge-cache");
    expect(second.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(r2Get).not.toHaveBeenCalled();

    const notModified = await gateway(
      new Request("https://www.toonstudio.cloud/assets/tag2pix-B03WmUfQ.onnx", {
        headers: { "if-none-match": '"hf-etag"' },
      }),
      env,
    );
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get(ASSET_LANE_HEADER)).toBe("open-cdn-origin");
  });

  it("falls back across external lane errors (429/403/5xx/network) to r2-primary and static-assets", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async (input) => {
      const { origin } = new URL(input instanceof Request ? input.url : String(input));
      if (origin === "https://hf.example.test") return new Response("rate-limited", { status: 429 });
      if (origin === "https://b2.example.test") throw new Error("network reset");
      return new Response("unexpected", { status: 500 });
    });
    const r2Get = vi.fn(async () => null);
    const assetFetch = vi.fn(async () => new Response("static-glb", {
      status: 200,
      headers: { "content-type": "model/gltf-binary" },
    }));
    const gateway = createCloudflareStaticGateway({ fetch: fetchSpy });
    const env = baseEnv({
      ASSETS: { fetch: assetFetch },
      LARGE_ASSETS: { get: r2Get, head: vi.fn(async () => null) },
      PUBLIC_OPEN_ASSET_ORIGIN: "https://hf.example.test",
      B2_PUBLIC_ASSET_ORIGIN: "https://b2.example.test",
    });

    const response = await gateway(
      new Request("https://www.toonstudio.cloud/assets/studio/cc0-20260906/assets/pack/chair.glb"),
      env,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("static-glb");
    expect(response.headers.get(ASSET_LANE_HEADER)).toBe("static-assets");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(r2Get).toHaveBeenCalledOnce();
    expect(assetFetch).toHaveBeenCalledOnce();
  });

  it("routes images to imagekit-origin when configured, keeping same-origin CORP on /assets/* and falling back on 403", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes("/brand/")) {
        return new Response("ik-webp", {
          status: 200,
          headers: { "content-type": "image/webp" },
        });
      }
      return new Response("forbidden", { status: 403 });
    });
    const r2Get = vi.fn(async () => r2Object("r2-fallback-img"));
    const gateway = createCloudflareStaticGateway({ fetch: fetchSpy });
    const env = baseEnv({
      LARGE_ASSETS: { get: r2Get, head: vi.fn(async () => null) },
      IMAGEKIT_ASSET_ORIGIN: "https://ik.example.test/toonstudio",
    });

    const brand = await gateway(
      new Request("https://www.toonstudio.cloud/brand/hero.webp"),
      env,
    );
    expect(brand.status).toBe(200);
    expect(await brand.text()).toBe("ik-webp");
    expect(brand.headers.get(ASSET_LANE_HEADER)).toBe("imagekit-origin");
    expect(brand.headers.get("access-control-allow-origin")).toBe("*");

    const studioAsset = await gateway(
      new Request("https://www.toonstudio.cloud/assets/virtual-studio/style-packs-v5/card.webp"),
      env,
    );
    expect(studioAsset.status).toBe(200);
    expect(await studioAsset.text()).toBe("r2-fallback-img");
    expect(studioAsset.headers.get(ASSET_LANE_HEADER)).toBe("r2-primary");
    expect(studioAsset.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(studioAsset.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  });

  it("never calls external origins for bundle-v2 even when all external origins and override rules are set", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () => new Response("SHOULD_NOT_BE_CALLED", { status: 200 }));
    const r2Get = vi.fn(async () => r2Object("bundle-r2-bytes"));
    const gateway = createCloudflareStaticGateway({ fetch: fetchSpy });
    const env = baseEnv({
      LARGE_ASSETS: { get: r2Get, head: vi.fn(async () => null) },
      B2_PUBLIC_ASSET_ORIGIN: "https://b2.example.test",
      PUBLIC_OPEN_ASSET_ORIGIN: "https://hf.example.test",
      IMAGEKIT_ASSET_ORIGIN: "https://ik.example.test",
      ASSET_LANE_ROUTING_JSON: JSON.stringify({
        "/assets/studio/bundle-v2/": ["open-cdn-origin", "b2-origin"],
      }),
    });

    const response = await gateway(
      new Request(`https://www.toonstudio.cloud/assets/studio/bundle-v2/${BUNDLE_SHA}.glb`, {
        headers: { "sec-fetch-site": "same-origin" },
      }),
      env,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("bundle-r2-bytes");
    expect(response.headers.get(ASSET_LANE_HEADER)).toBe("r2-primary");
    expect(response.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    const blocked = await gateway(
      new Request(`https://www.toonstudio.cloud/assets/studio/bundle-v2/${BUNDLE_SHA}.glb`, {
        headers: { "sec-fetch-site": "cross-site" },
      }),
      env,
    );
    expect(blocked.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("respects ASSET_LANE_ROUTING_JSON prefix override ordering and skips Range responses in edge cache", async () => {
    const cache = createMemoryEdgeCache();
    const putSpy = vi.spyOn(cache, "put");
    const fetchSpy = vi.fn<typeof fetch>(async (input) => {
      const req = input as Request;
      expect(req.headers.get("range")).toBe("bytes=0-3");
      return new Response("part", {
        status: 206,
        headers: { "content-range": "bytes 0-3/10", "content-length": "4" },
      });
    });
    const r2Get = vi.fn(async () => null);
    const gateway = createCloudflareStaticGateway({ fetch: fetchSpy, cache });
    const env = baseEnv({
      LARGE_ASSETS: { get: r2Get, head: vi.fn(async () => null) },
      B2_PUBLIC_ASSET_ORIGIN: "https://b2.example.test",
      ASSET_LANE_ROUTING_JSON: JSON.stringify({
        "/vrm/": ["b2-origin", "r2-primary", "static-assets"],
      }),
    });

    const response = await gateway(
      new Request("https://www.toonstudio.cloud/vrm/hero.vrm", {
        headers: { range: "bytes=0-3" },
      }),
      env,
    );
    expect(response.status).toBe(206);
    expect(await response.text()).toBe("part");
    expect(response.headers.get(ASSET_LANE_HEADER)).toBe("b2-origin");
    expect(response.headers.get("content-range")).toBe("bytes 0-3/10");
    expect(putSpy).not.toHaveBeenCalled();
    expect(r2Get).not.toHaveBeenCalled();
  });

  it("preserves existing R2/Static Assets behavior and tags x-toonstudio-asset-lane when no external lane env is set", async () => {
    const fetchSpy = vi.fn<typeof fetch>();
    const r2Get = vi.fn(async () => r2Object("r2-only"));
    const gateway = createCloudflareStaticGateway({ fetch: fetchSpy });
    const env = baseEnv({
      LARGE_ASSETS: { get: r2Get, head: vi.fn(async () => null) },
    });

    const r2Res = await gateway(
      new Request("https://www.toonstudio.cloud/assets/3d/environments/room.glb"),
      env,
    );
    expect(r2Res.status).toBe(200);
    expect(r2Res.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(r2Res.headers.get(ASSET_LANE_HEADER)).toBe("r2-primary");
    expect(fetchSpy).not.toHaveBeenCalled();

    const staticImg = await gateway(
      new Request("https://www.toonstudio.cloud/brand/hero-a1b2c3d4.png"),
      baseEnv({
        ASSETS: {
          fetch: vi.fn(async () => new Response("img", {
            status: 200,
            headers: { "content-type": "image/png" },
          })),
        },
      }),
    );
    expect(staticImg.status).toBe(200);
    expect(staticImg.headers.get(ASSET_LANE_HEADER)).toBe("static-assets");
  });
});

describe("tryNegotiatedR2MediaImage negative caching", () => {
  it("skips repeated .avif/.webp R2 misses on browser requests, honors HEAD/RELEASE_SHA/TTL, and does not cache R2 errors", async () => {
    let currentTime = Date.parse("2026-12-28T09:00:00Z");
    const cache = createMemoryEdgeCache();
    let failAvifOnce = false;
    let avifUploaded = false;
    const get = vi.fn(async (key: string) => {
      if (key === "brand/neg-card.avif") {
        if (failAvifOnce) {
          failAvifOnce = false;
          throw new Error("transient R2 outage");
        }
        return avifUploaded ? r2Object("brand-avif") : null;
      }
      if (key === "brand/neg-card.png") return r2Object("brand-png");
      return null;
    });
    const head = vi.fn(async (key: string) => {
      if (key === "brand/neg-card.png") {
        return { size: 9, httpEtag: '"r2-etag"', writeHttpMetadata() {} };
      }
      return null;
    });
    const gateway = createCloudflareStaticGateway({
      fetch: vi.fn<typeof fetch>(),
      cache,
      now: () => currentTime,
    });
    const env = baseEnv({
      LARGE_ASSETS: { get, head },
      RELEASE_SHA: "a".repeat(40),
    });
    const browserHeaders = { accept: "image/avif,image/webp,*/*" };

    const first = await gateway(new Request("https://www.toonstudio.cloud/brand/neg-card.png", { headers: browserHeaders }), env);
    expect(first.status).toBe(200);
    expect(await first.text()).toBe("brand-png");
    expect(get.mock.calls.map(([key]) => key)).toEqual([
      "brand/neg-card.avif",
      "brand/neg-card.webp",
      "brand/neg-card.png",
    ]);

    // Second browser request hits edge-cache for base .png and skips both .avif/.webp R2 misses (0 R2 ops).
    get.mockClear();
    head.mockClear();
    const second = await gateway(new Request("https://www.toonstudio.cloud/brand/neg-card.png", { headers: browserHeaders }), env);
    expect(second.status).toBe(200);
    expect(await second.text()).toBe("brand-png");
    expect(second.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(second.headers.get("x-toonstudio-large-asset-source")).toBe("edge-cache");
    expect(get).not.toHaveBeenCalled();
    expect(head).not.toHaveBeenCalled();

    // HEAD also skips negative-cached .avif/.webp variants.
    const headRes = await gateway(
      new Request("https://www.toonstudio.cloud/brand/neg-card.png", { method: "HEAD", headers: browserHeaders }),
      env,
    );
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(get).not.toHaveBeenCalled();
    expect(head).not.toHaveBeenCalled();

    // New RELEASE_SHA bypasses the prior release's negative cache immediately.
    const nextEnv = baseEnv({ LARGE_ASSETS: { get, head }, RELEASE_SHA: "c".repeat(40) });
    failAvifOnce = true;
    const afterRelease = await gateway(
      new Request("https://www.toonstudio.cloud/brand/neg-card.png", { headers: browserHeaders }),
      nextEnv,
    );
    expect(afterRelease.status).toBe(200);
    expect(get.mock.calls.map(([key]) => key)).toContain("brand/neg-card.avif");

    // Transient R2 error on .avif must NOT poison negative cache; next request retries .avif and finds it.
    get.mockClear();
    avifUploaded = true;
    const afterTransientError = await gateway(
      new Request("https://www.toonstudio.cloud/brand/neg-card.png", { headers: browserHeaders }),
      nextEnv,
    );
    expect(afterTransientError.status).toBe(200);
    expect(await afterTransientError.text()).toBe("brand-avif");
    expect(get).toHaveBeenCalledWith("brand/neg-card.avif", undefined);

    // Back on the first RELEASE_SHA, entries expire after MISSING_MEDIA_VARIANT_TTL_MS and re-probe R2.
    get.mockClear();
    currentTime += MISSING_MEDIA_VARIANT_TTL_MS + 1;
    const afterTtl = await gateway(
      new Request("https://www.toonstudio.cloud/brand/neg-card.png", { headers: browserHeaders }),
      env,
    );
    expect(afterTtl.status).toBe(200);
    expect(await afterTtl.text()).toBe("brand-avif");
    expect(get).toHaveBeenCalledWith("brand/neg-card.avif", undefined);
  });

  it("shares negative cache cleanly across external-lane fallback path and bounds entries with LRU eviction", async () => {
    let currentTime = 1_000;
    const set = createBoundedTtlKeySet({
      maxEntries: MAX_MISSING_MEDIA_VARIANT_KEYS,
      ttlMs: MISSING_MEDIA_VARIANT_TTL_MS,
      now: () => currentTime,
    });
    for (let i = 0; i < MAX_MISSING_MEDIA_VARIANT_KEYS; i += 1) {
      set.mark(`sha:img-${i}.avif`);
    }
    expect(set.size).toBe(MAX_MISSING_MEDIA_VARIANT_KEYS);
    // Promote img-0 via has(), then insert one extra entry so img-1 (coldest) is evicted.
    expect(set.has("sha:img-0.avif")).toBe(true);
    set.mark("sha:img-overflow.avif");
    expect(set.size).toBe(MAX_MISSING_MEDIA_VARIANT_KEYS);
    expect(set.has("sha:img-0.avif")).toBe(true);
    expect(set.has("sha:img-1.avif")).toBe(false);
    expect(set.has("sha:img-overflow.avif")).toBe(true);

    // Expired entries are purged before evicting live entries.
    currentTime += MISSING_MEDIA_VARIANT_TTL_MS + 1;
    set.mark("sha:img-fresh.avif");
    expect(set.size).toBe(1);
    expect(set.has("sha:img-fresh.avif")).toBe(true);

    // External lane 403 fallback to R2 also benefits from negative caching.
    const cache = createMemoryEdgeCache();
    const get = vi.fn(async (key: string) => (key === "assets/virtual-studio/style-packs-v5/card.png" ? r2Object("r2-png") : null));
    const fetchSpy = vi.fn<typeof fetch>(async () => new Response("denied", { status: 403 }));
    const gateway = createCloudflareStaticGateway({ fetch: fetchSpy, cache });
    const env = baseEnv({
      LARGE_ASSETS: { get, head: vi.fn(async () => null) },
      IMAGEKIT_ASSET_ORIGIN: "https://ik.example.test",
    });
    const reqInit = { headers: { accept: "image/avif,image/webp,*/*" } };

    expect((await gateway(new Request("https://www.toonstudio.cloud/assets/virtual-studio/style-packs-v5/card.png", reqInit), env)).status).toBe(200);
    expect(get.mock.calls.map(([key]) => key)).toEqual([
      "assets/virtual-studio/style-packs-v5/card.avif",
      "assets/virtual-studio/style-packs-v5/card.webp",
      "assets/virtual-studio/style-packs-v5/card.png",
    ]);

    get.mockClear();
    const hit = await gateway(new Request("https://www.toonstudio.cloud/assets/virtual-studio/style-packs-v5/card.png", reqInit), env);
    expect(hit.status).toBe(200);
    expect(hit.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(get).not.toHaveBeenCalled();

    // Separate gateway instance has its own isolated negative cache.
    const isolatedGet = vi.fn(async (key: string) => (key === "assets/virtual-studio/style-packs-v5/card.avif" ? r2Object("r2-avif") : null));
    const isolatedGateway = createCloudflareStaticGateway({ fetch: fetchSpy });
    const isolatedRes = await isolatedGateway(
      new Request("https://www.toonstudio.cloud/assets/virtual-studio/style-packs-v5/card.png", reqInit),
      baseEnv({ LARGE_ASSETS: { get: isolatedGet, head: vi.fn(async () => null) } }),
    );
    expect(await isolatedRes.text()).toBe("r2-avif");
    expect(isolatedGet).toHaveBeenCalledWith("assets/virtual-studio/style-packs-v5/card.avif", undefined);
  });
});
