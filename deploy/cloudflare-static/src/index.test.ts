import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { withInlineScriptHashes } from "../../../scripts/cloudflare-static-rules.mjs";
import { EDGE_CACHE_HEADER, EDGE_FALLBACK_HEADER } from "../edge-api-lane-router.mjs";
import { createMemoryEdgeCache } from "../edge-cache-coalescer.mjs";

import { createEdgeErrorDiagnostics } from "./edge-error-diagnostics";
import {
  isPublicReadPath,
  resolveStaticPublicReadSnapshotCandidates,
} from "./edge-public-read-fallback";
import {
  CLOUDFLARE_OVERSIZED_ASSET_IGNORE_PATTERNS,
  CLOUDFLARE_R2_BRAND_MEDIA_WORKER_FIRST_PATTERNS,
  CLOUDFLARE_R2_MEDIA_WORKER_FIRST_PATTERNS,
  cloudflareLargeAssetDescriptor,
  cloudflareSameOriginOnlyAllows,
  supportsCloudflareStaticSidecar,
} from "./large-static-assets";

import {
  COMMON_SECURITY_HEADERS,
  createCloudflareStaticGateway,
  createCoreApiRequest,
  createUpstreamApiRequest,
  type CloudflareStaticEnv,
  type R2ObjectBodyBinding,
} from "./index";

function environment(overrides: Partial<CloudflareStaticEnv> = {}): CloudflareStaticEnv {
  return {
    ASSETS: {
      fetch: vi.fn(async () => new Response("static", { status: 200 })),
    },
    CORE_API_ORIGIN: "https://core.example.test",
    ...overrides,
  };
}

function r2Object(
  bodyText: string,
  options: {
    readonly size?: number;
    readonly range?: { readonly offset: number; readonly length: number };
    readonly etag?: string;
  } = {},
): R2ObjectBodyBinding {
  return {
    size: options.size ?? new TextEncoder().encode(bodyText).byteLength,
    httpEtag: options.etag ?? '"r2-etag"',
    range: options.range,
    body: new Response(bodyText).body!,
    writeHttpMetadata(headers) {
      headers.set("content-disposition", "inline");
    },
  };
}

// bundle-v2 GLB는 sha256 키로만 서빙한다 (원본 폴더·파일명이 든 옛 경로형 키는 서빙하지 않는다).
const BUNDLE_V2_SHA256 = "d2227ed901e6a19b768ac404016ff10696a5be849e2b2cfc9600400c24bd13c5";
const BUNDLE_V2_GLB_URL = `https://www.toonstudio.cloud/assets/studio/bundle-v2/${BUNDLE_V2_SHA256}.glb`;
const BUNDLE_V2_GLB_KEY = `assets/studio/bundle-v2/${BUNDLE_V2_SHA256}.glb`;
const BUNDLE_V2_INDEX_URL = "https://www.toonstudio.cloud/assets/studio/bundle-v2/manifest.json";
const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable, s-maxage=0";
const SAME_ORIGIN_ONLY_BODY = { error: "BUNDLE_ASSET_SAME_ORIGIN_ONLY" };

/** R2 호출과 업스트림 fetch를 모두 관찰하는 게이트웨이 하니스. 업스트림은 폴백 응답을 돌려준다. */
function largeAssetHarness(
  makeObject: () => R2ObjectBodyBinding = () => r2Object("glb-bytes"),
  overrides: Partial<CloudflareStaticEnv> = {},
) {
  const get = vi.fn(async (
    _key: string,
    _options?: { readonly range?: Headers },
  ) => makeObject());
  const head = vi.fn(async (_key: string) => makeObject());
  const upstream = vi.fn<typeof fetch>(async () => new Response("origin-fallback"));
  const env = environment({
    LARGE_ASSETS: { get, head },
    LARGE_ASSET_ORIGIN: "https://large-assets.example.test",
    ...overrides,
  });
  return { get, head, upstream, env, gateway: createCloudflareStaticGateway({ fetch: upstream }) };
}

/** 응답에 실린 `access-control-*` 헤더 이름. 교차 출처 CORS가 닫혀 있으면 비어 있어야 한다. */
function accessControlHeaderNames(response: Response): string[] {
  return [...response.headers.keys()].filter((name) => name.startsWith("access-control-"));
}

describe("Cloudflare static gateway", () => {
  it("keeps dynamic security headers synchronized with the provider-neutral contract", () => {
    const responsePolicy = withInlineScriptHashes(JSON.parse(
      readFileSync(
        new URL("../../../config/http-response-headers.json", import.meta.url),
        "utf8",
      ),
    )) as {
      headers?: Array<{
        source?: string;
        headers?: Array<{ key?: string; value?: string }>;
      }>;
    };
    const rootHeaders = Object.fromEntries(
      (responsePolicy.headers?.find(({ source }) => source === "/(.*)")?.headers ?? [])
        .map(({ key, value }) => [key, value]),
    );

    for (const [key, value] of Object.entries(COMMON_SECURITY_HEADERS)) {
      expect(rootHeaders[key]).toBe(value);
    }
    expect(COMMON_SECURITY_HEADERS["Content-Security-Policy"]).toContain("https://commons.wikimedia.org");
    expect(COMMON_SECURITY_HEADERS["Content-Security-Policy"]).toContain(
      "https://generativelanguage.googleapis.com",
    );
    expect(COMMON_SECURITY_HEADERS["Content-Security-Policy"]).toContain(
      "style-src 'self' 'unsafe-inline' https://accounts.google.com",
    );
    const connectionSources = COMMON_SECURITY_HEADERS["Content-Security-Policy"]
      .split(";")
      .find((directive) => directive.trim().startsWith("connect-src "))
      ?.trim().split(/\s+/u) ?? [];
    expect(connectionSources.filter((source) => source.includes("openrouter.ai"))).toEqual([
      "https://openrouter.ai",
      "https://eu.openrouter.ai",
      "https://us.openrouter.ai",
    ]);
  });

  it("keeps the Worker-first route list limited to dynamic, crawler, large-file and R2 media paths", () => {
    const wrangler = JSON.parse(
      readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"),
    ) as {
      keep_vars?: boolean;
      assets?: { run_worker_first?: string[] };
      r2_buckets?: Array<{
        binding?: string;
        bucket_name?: string;
        preview_bucket_name?: string;
      }>;
    };

    expect((wrangler as { workers_dev?: boolean }).workers_dev).toBe(true);
    expect(wrangler.keep_vars).toBe(true);
    expect(wrangler.assets?.run_worker_first).toEqual([
      "/api",
      "/api/*",
      "/socket.io",
      "/socket.io/*",
      "/studio-live",
      "/studio-live/*",
      "/studio-live-collab",
      "/studio-live-collab/*",
      "/title/*",
      "/market",
      "/market/browse",
      "/market/resource/*",
      "/create/*",
      "/showcase/work/*",
      "/showcase/series/*",
      "/u/*",
      "/author/*",
      "/community/post/*",
      "/community/cafes/*",
      "/pencafe/*",
      "/collaborate/*",
      "/community/promote/*",
      "/ranking",
      "/play",
      "/assets/opencascade.wasm-*.wasm",
      "/assets/ort-wasm-simd-threaded.jsep-*.wasm",
      "/assets/ort-wasm-simd-threaded.asyncify-*.wasm",
      "/assets/tag2pix-*.onnx",
      "/assets/whisper-base-decoder-merged-q8-*.onnx",
      "/assets/studio/cc0-20260906/assets/polyhaven-modular-street-seating/modular_street_seating.glb",
      "/assets/studio/bundle-v2/*",
      "/assets/studio/wasm-cas/*",
      "/assets/search/*",
      "/v8/artifacts",
      "/v8/artifacts/*",
      "/brand/toonstudio-product-tour.mp4",
      ...CLOUDFLARE_R2_MEDIA_WORKER_FIRST_PATTERNS,
      ...CLOUDFLARE_R2_BRAND_MEDIA_WORKER_FIRST_PATTERNS,
    ]);
    // Cloudflare Static Assets는 run_worker_first 항목을 100개까지 받는다.
    expect(wrangler.assets?.run_worker_first?.length).toBeLessThanOrEqual(100);
    expect(wrangler.assets?.run_worker_first).not.toContain("/market/*");
    expect(wrangler.r2_buckets).toEqual([{
      binding: "LARGE_ASSETS",
      bucket_name: "toonspectrum-public-assets",
      preview_bucket_name: "toonspectrum-public-assets",
    }]);
  });

  it("serves liveness at the edge without waking the Core API", async () => {
    const upstream = vi.fn<typeof fetch>();
    const env = environment();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });

    for (const pathname of ["/api/health", "/api/health/live"]) {
      const response = await gateway(
        new Request(`https://www.toonstudio.cloud${pathname}`),
        env,
      );
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ status: "ok" });
      expect(response.headers.get("cache-control")).toBe("no-store, max-age=0");
      expect(response.headers.get("x-toonstudio-health-source")).toBe(
        "cloudflare-edge",
      );
    }

    const head = await gateway(new Request(
      "https://www.toonstudio.cloud/api/health/live",
      { method: "HEAD" },
    ), env);
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();
  });

  it("serves legal policies from first-party static content without an upstream", async () => {
    const upstream = vi.fn<typeof fetch>();
    const env = environment();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });

    const response = await gateway(new Request(
      "https://www.toonstudio.cloud/api/legal/policies/privacy-policy",
    ), env);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(expect.objectContaining({
      policySlug: "privacy-policy",
      source: "static",
    }));
    expect(response.headers.get("x-toonstudio-policy-source")).toBe(
      "first-party-release",
    );
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();

    const missing = await gateway(new Request(
      "https://www.toonstudio.cloud/api/legal/policies/not-a-policy",
    ), env);
    expect(missing.status).toBe(404);
  });

  it("leaves static traffic on the free Static Assets path", async () => {
    const upstream = vi.fn<typeof fetch>();
    const env = environment();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });

    const response = await gateway(new Request("https://www.toonstudio.cloud/studio"), env);

    expect(await response.text()).toBe("static");
    expect(env.ASSETS.fetch).toHaveBeenCalledOnce();
    expect(upstream).not.toHaveBeenCalled();
  });

  it("serves human shareable navigation from Static Assets", async () => {
    const upstream = vi.fn<typeof fetch>();
    const env = environment();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });

    for (const pathname of [
      "/title/a-title",
      "/market",
      "/market/browse",
      "/market/resource/123e4567-e89b-42d3-a456-426614174000",
      "/ranking",
      "/author/%EA%B9%80%EC%9E%91%EA%B0%80",
      "/create/work-1",
      "/community/post/post-1",
      "/collaborate/job-1",
    ]) {
      const response = await gateway(new Request(
        `https://www.toonstudio.cloud${pathname}`,
        { headers: { "user-agent": "Mozilla/5.0" } },
      ), env);
      expect(await response.text()).toBe("static");
    }

    expect(env.ASSETS.fetch).toHaveBeenCalledTimes(9);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("routes crawler shareable requests to the Render OG endpoint", async () => {
    const requests: Request[] = [];
    const upstream = vi.fn<typeof fetch>(async (request) => {
      requests.push(request as Request);
      return new Response("crawler metadata", { status: 200 });
    });
    const env = environment();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });

    for (const pathname of [
      "/title/a%20b",
      "/market/browse",
      "/ranking",
      "/create/work-1",
    ]) {
      const response = await gateway(new Request(
        `https://www.toonstudio.cloud${pathname}`,
        {
          headers: {
            "user-agent": "Googlebot/2.1",
            authorization: "Bearer must-not-cross-public-og-boundary",
            cookie: "session=must-not-cross-public-og-boundary",
          },
        },
      ), env);
      expect(await response.text()).toBe("crawler metadata");
    }

    expect(requests.map((request) => new URL(request.url).href)).toEqual([
      "https://core.example.test/api/og?slug=a+b",
      "https://core.example.test/api/og?marketPage=browse",
      "https://core.example.test/api/og?staticPage=ranking",
      "https://core.example.test/api/og?creatorWorkId=work-1",
    ]);
    for (const request of requests) {
      expect(request.headers.get("authorization")).toBeNull();
      expect(request.headers.get("cookie")).toBeNull();
      expect(request.headers.get("x-toonstudio-edge-route")).toBe("core");
    }
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it("keeps non-OG marketplace and nested crawler routes on Static Assets", async () => {
    const upstream = vi.fn<typeof fetch>();
    const env = environment();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });

    for (const pathname of [
      "/market/library",
      "/market/wishlist",
      "/market/manage",
      "/market/publish",
      "/market/fit",
      "/market/compare",
      "/market/resource/nested/path",
      "/title/nested/path",
      "/create/challenges",
      "/create/nested/path",
      "/community/post/nested/path",
      "/author/nested/path",
    ]) {
      const response = await gateway(
        new Request(`https://www.toonstudio.cloud${pathname}`),
        env,
      );
      expect(await response.text()).toBe("static");
    }

    expect(env.ASSETS.fetch).toHaveBeenCalledTimes(12);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("proxies only dynamic paths to the configured HTTPS core", async () => {
    const upstream = vi.fn<typeof fetch>(async (request) => new Response(
      JSON.stringify({
        path: new URL(request instanceof Request ? request.url : String(request)).pathname,
      }),
      { headers: { "content-type": "application/json" } },
    ));
    const coreOriginSecret = "cloudflare-to-render-origin-secret-0123456789";
    const env = environment({ CORE_ORIGIN_SECRET: coreOriginSecret });
    const gateway = createCloudflareStaticGateway({ fetch: upstream });

    const response = await gateway(
      new Request("https://www.toonstudio.cloud/api/auth/session", {
        headers: {
          cookie: "session=opaque",
          "x-toonstudio-origin-secret": "client-spoofed-value",
        },
      }),
      env,
    );

    expect(response.status).toBe(200);
    expect(upstream).toHaveBeenCalledOnce();
    const proxied = upstream.mock.calls[0]?.[0];
    expect(proxied).toBeInstanceOf(Request);
    expect(new URL((proxied as Request).url).href).toBe(
      "https://core.example.test/api/auth/session",
    );
    expect((proxied as Request).headers.get("cookie")).toBe("session=opaque");
    expect((proxied as Request).headers.get("x-forwarded-host")).toBe("www.toonstudio.cloud");
    expect((proxied as Request).headers.get("x-toonstudio-edge-route")).toBe("core");
    expect((proxied as Request).headers.get("x-toonstudio-origin-secret")).toBe(
      coreOriginSecret,
    );
    expect(response.headers.get("content-security-policy")).toBe(
      COMMON_SECURITY_HEADERS["Content-Security-Policy"],
    );
  });

  it("carries the real client IP in a dedicated header that PaaS ingress rewrites cannot replace", async () => {
    const upstream = vi.fn<typeof fetch>(async () => new Response("ok"));
    const coreOriginSecret = "cloudflare-to-render-origin-secret-0123456789";
    const gateway = createCloudflareStaticGateway({ fetch: upstream });

    const response = await gateway(
      new Request("https://www.toonstudio.cloud/api/auth/session", {
        headers: {
          "cf-connecting-ip": "203.0.113.5",
          "x-forwarded-for": "198.51.100.1",
          "x-real-ip": "198.51.100.2",
          "x-toonstudio-client-ip": "198.51.100.99",
        },
      }),
      environment({ CORE_ORIGIN_SECRET: coreOriginSecret }),
    );

    expect(response.status).toBe(200);
    const proxied = upstream.mock.calls[0]?.[0] as Request;
    // 클라이언트가 보낸 값은 버리고 Cloudflare 가 알려 준 접속자 IP 로만 채운다.
    expect(proxied.headers.get("x-toonstudio-client-ip")).toBe("203.0.113.5");
    expect(proxied.headers.get("x-forwarded-for")).toBe("203.0.113.5");
    expect(proxied.headers.get("x-toonstudio-origin-secret")).toBe(coreOriginSecret);
    expect(proxied.headers.get("cf-connecting-ip")).toBeNull();
    expect(proxied.headers.get("x-real-ip")).toBeNull();
  });

  it("never forwards a client-supplied dedicated IP header", async () => {
    const coreOriginSecret = "cloudflare-to-render-origin-secret-0123456789";
    const spoofed = { "x-toonstudio-client-ip": "198.51.100.99" };

    // 접속자 IP 를 알 수 없으면 전용 헤더도 없다.
    const noConnectingIp = vi.fn<typeof fetch>(async () => new Response("ok"));
    await createCloudflareStaticGateway({ fetch: noConnectingIp })(
      new Request("https://www.toonstudio.cloud/api/auth/session", { headers: spoofed }),
      environment({ CORE_ORIGIN_SECRET: coreOriginSecret }),
    );
    expect((noConnectingIp.mock.calls[0]?.[0] as Request).headers.get("x-toonstudio-client-ip")).toBeNull();

    // 출처 비밀이 없으면 접속자 IP 를 알아도 전용 헤더를 싣지 않는다(API 가 증명 없이 신뢰하지 못한다).
    const noSecret = vi.fn<typeof fetch>(async () => new Response("ok"));
    await createCloudflareStaticGateway({ fetch: noSecret })(
      new Request("https://www.toonstudio.cloud/api/auth/session", {
        headers: { ...spoofed, "cf-connecting-ip": "203.0.113.5" },
      }),
      environment(),
    );
    const withoutSecret = noSecret.mock.calls[0]?.[0] as Request;
    expect(withoutSecret.headers.get("x-toonstudio-client-ip")).toBeNull();
    expect(withoutSecret.headers.get("x-forwarded-for")).toBe("203.0.113.5");
  });

  it("keeps public reads anonymous even when a dedicated IP header is supplied", async () => {
    const upstream = vi.fn<typeof fetch>(async () => new Response("ok"));
    await createCloudflareStaticGateway({ fetch: upstream })(
      new Request("https://www.toonstudio.cloud/api/titles?genre=fantasy", {
        headers: {
          "cf-connecting-ip": "203.0.113.5",
          "x-toonstudio-client-ip": "198.51.100.99",
        },
      }),
      environment({
        CORE_ORIGIN_SECRET: "cloudflare-to-render-origin-secret-0123456789",
        PUBLIC_READ_API_ORIGINS: "https://catalog-a.example.test",
      }),
    );
    const proxied = upstream.mock.calls[0]?.[0] as Request;
    expect(proxied.headers.get("x-toonstudio-client-ip")).toBeNull();
    expect(proxied.headers.get("x-forwarded-for")).toBeNull();
  });

  it("fails closed when the Core origin secret binding is weak", async () => {
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/api/projects"),
      environment({ CORE_ORIGIN_SECRET: "too-short" }),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "CORE_API_UNAVAILABLE",
    });
    expect(upstream).not.toHaveBeenCalled();
  });

  it("routes social, playground, admin, and realtime traffic to isolated authorities", async () => {
    const upstream = vi.fn<typeof fetch>(async (request) => {
      const proxied = request as Request;
      return new Response(JSON.stringify({
        host: new URL(proxied.url).host,
        route: proxied.headers.get("x-toonstudio-edge-route"),
      }));
    });
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const env = environment({
      SOCIAL_API_ORIGIN: "https://social.example.test",
      PLAYGROUND_API_ORIGIN: "https://playground.example.test",
      ADMIN_API_ORIGIN: "https://admin.example.test",
      REALTIME_API_ORIGIN: "https://realtime.example.test",
    });

    const cases = [
      ["/api/community/posts", "social.example.test", "social"],
      ["/api/reviews", "social.example.test", "social"],
      ["/api/fortune/today", "playground.example.test", "playground"],
      ["/api/play/session", "playground.example.test", "playground"],
      ["/api/admin/community/posts", "admin.example.test", "admin"],
      ["/socket.io/", "realtime.example.test", "realtime"],
      ["/studio-live", "realtime.example.test", "realtime"],
      ["/studio-live-collab", "realtime.example.test", "realtime"],
    ] as const;

    for (const [pathname, host, route] of cases) {
      const response = await gateway(
        new Request(`https://www.toonstudio.cloud${pathname}`),
        env,
      );
      await expect(response.json()).resolves.toEqual({ host, route });
    }
  });

  it("serves oversized assets from R2 without worker-side content negotiation", async () => {
    const get = vi.fn(async (
      _key: string,
      _options?: { readonly range?: Headers },
    ) => r2Object("r2-raw-bytes"));
    const head = vi.fn(async (_key: string) => null);
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const env = environment({
      LARGE_ASSETS: { get, head },
      LARGE_ASSET_ORIGIN: "https://large-assets.example.test",
    });
    const response = await gateway(new Request(
      "https://www.toonstudio.cloud/assets/opencascade.wasm-build123.wasm",
      {
        headers: {
          "accept-encoding": "gzip, br",
          authorization: "Bearer private",
          cookie: "session=private",
        },
      },
    ), env);

    expect(await response.text()).toBe("r2-raw-bytes");
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("content-type")).toBe("application/wasm");
    expect(response.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(response.headers.get("cache-control")).toContain("s-maxage=0");
    expect(upstream).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledOnce();
  });

  it.each([
    ["brotli client", "gzip, deflate, br, zstd"],
    ["gzip client", "gzip"],
    ["identity client", "identity"],
  ])("serves byte-identical bodies to every %s", async (
    _label,
    acceptEncoding,
  ) => {
    const get = vi.fn(async (
      _key: string,
      _options?: { readonly range?: Headers },
    ) => r2Object("r2-raw-bytes"));
    const head = vi.fn(async (_key: string) => null);
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>() });
    const response = await gateway(new Request(
      "https://www.toonstudio.cloud/assets/opencascade.wasm-build123.wasm",
      { headers: { "accept-encoding": acceptEncoding } },
    ), environment({ LARGE_ASSETS: { get, head } }));

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("r2-raw-bytes");
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
  });

  it("serves oversized immutable assets from R2 before the origin", async () => {
    const get = vi.fn(async (_key: string, _options?: { readonly range?: Headers }) => r2Object("r2-wasm"));
    const head = vi.fn(async (_key: string) => null);
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(
      new Request(
        "https://www.toonstudio.cloud/assets/opencascade.wasm-build123.wasm",
        { headers: { authorization: "Bearer private", cookie: "session=private" } },
      ),
      environment({ LARGE_ASSETS: { get, head } }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("r2-wasm");
    expect(response.headers.get("content-type")).toBe("application/wasm");
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable, s-maxage=0",
    );
    expect(response.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(response.headers.get("etag")).toBe('"r2-etag"');
    expect(get).toHaveBeenCalledWith(
      "assets/opencascade.wasm-build123.wasm",
      undefined,
    );
    expect(head).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();
  });

  it("serves bundle-v2 GLBs from R2 under the sha256 object key", async () => {
    const get = vi.fn(async (
      _key: string,
      _options?: { readonly range?: Headers },
    ) => r2Object("glb-bytes"));
    const head = vi.fn(async (_key: string) => null);
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(
      new Request(BUNDLE_V2_GLB_URL),
      environment({ LARGE_ASSETS: { get, head } }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("glb-bytes");
    expect(response.headers.get("content-type")).toBe("model/gltf-binary");
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable, s-maxage=0",
    );
    expect(response.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(get).toHaveBeenCalledWith(BUNDLE_V2_GLB_KEY, undefined);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("serves the bundle-v2 deploy index from R2 with a short cache policy", async () => {
    const get = vi.fn(async (
      _key: string,
      _options?: { readonly range?: Headers },
    ) => r2Object("{\"files\":5303}"));
    const head = vi.fn(async (_key: string) => null);
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>() });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/assets/studio/bundle-v2/manifest.json"),
      environment({ LARGE_ASSETS: { get, head } }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("cache-control")).toBe("public, max-age=300, s-maxage=0");
    expect(get).toHaveBeenCalledWith("assets/studio/bundle-v2/manifest.json", undefined);
  });

  it("fails bundle-v2 requests honestly when the R2 object is missing", async () => {
    const get = vi.fn(async (
      _key: string,
      _options?: { readonly range?: Headers },
    ) => null);
    const head = vi.fn(async (_key: string) => null);
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(
      new Request(`https://www.toonstudio.cloud/assets/studio/bundle-v2/${"f".repeat(64)}.glb`),
      environment({ LARGE_ASSETS: { get, head } }),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "LARGE_ASSET_UNAVAILABLE" });
    expect(upstream).not.toHaveBeenCalled();
  });

  it("never falls back to LARGE_ASSET_ORIGIN for bundle-v2, so origin headers cannot break the guard contract", async () => {
    const get = vi.fn(async (_key: string, _options?: { readonly range?: Headers }) => null);
    const head = vi.fn(async (_key: string) => null);
    const upstream = vi.fn<typeof fetch>(async () => new Response("ORIGIN", {
      status: 200,
      headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=60" },
    }));
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const env = environment({
      LARGE_ASSETS: { get, head },
      LARGE_ASSET_ORIGIN: "https://large-assets.example.test",
    });
    for (const path of [`${"a".repeat(64)}.glb`, "manifest.json"]) {
      const response = await gateway(
        new Request(`https://www.toonstudio.cloud/assets/studio/bundle-v2/${path}`, {
          headers: { "sec-fetch-site": "same-origin" },
        }),
        env,
      );
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({ error: "LARGE_ASSET_UNAVAILABLE" });
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
      // 응답이 Sec-Fetch-Site에 따라 달라지므로(교차 출처는 403) 이 응답도 같은 Vary를 가진다.
      expect(response.headers.get("vary")).toBe("Sec-Fetch-Site");
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it("serves immutable studio WASM binaries from R2 under /assets/studio/wasm-cas/<sha256>.wasm", async () => {
    const wasmSha = "1".repeat(64);
    const bytes = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
    const get = vi.fn(async (_key: string) => ({
      size: bytes.byteLength,
      httpEtag: `"${wasmSha}"`,
      body: new Response(bytes).body!,
      writeHttpMetadata() {},
    }));
    const head = vi.fn(async () => ({ size: bytes.byteLength, httpEtag: `"${wasmSha}"`, writeHttpMetadata() {} }));
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const env = environment({ LARGE_ASSETS: { get, head } });

    const response = await gateway(
      new Request(`https://www.toonstudio.cloud/assets/studio/wasm-cas/${wasmSha}.wasm`),
      env,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/wasm");
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable, no-transform");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(get).toHaveBeenCalledWith(`assets/studio/wasm-cas/${wasmSha}.wasm`, undefined);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("rejects missing, invalid, or non-GET/HEAD studio WASM CAS requests cleanly without SPA fallback", async () => {
    const get = vi.fn(async () => null);
    const head = vi.fn(async () => null);
    const upstream = vi.fn<typeof fetch>();
    const assetsFetch = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const env = environment({ LARGE_ASSETS: { get, head }, ASSETS: { fetch: assetsFetch } });

    const missing = await gateway(
      new Request(`https://www.toonstudio.cloud/assets/studio/wasm-cas/${"a".repeat(64)}.wasm`),
      env,
    );
    expect(missing.status).toBe(404);
    await expect(missing.json()).resolves.toEqual({ error: "WASM_CAS_NOT_FOUND" });

    for (const badPath of [
      "latest.wasm",
      `${"A".repeat(64)}.wasm`,
      `%77asm-cas/${"a".repeat(64)}.wasm`,
      `${"a".repeat(64)}.js`,
    ]) {
      const url = badPath.startsWith("%")
        ? `https://www.toonstudio.cloud/assets/studio/${badPath}`
        : `https://www.toonstudio.cloud/assets/studio/wasm-cas/${badPath}`;
      const invalid = await gateway(new Request(url), env);
      expect(invalid.status).toBe(404);
      await expect(invalid.json()).resolves.toEqual({ error: "WASM_CAS_NOT_FOUND" });
    }

    const post = await gateway(
      new Request(`https://www.toonstudio.cloud/assets/studio/wasm-cas/${"b".repeat(64)}.wasm`, { method: "POST" }),
      env,
    );
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, HEAD");
    expect(assetsFetch).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();
  });

  // 계약 변경(권리 원장 도입): 이전에는 `.glb`로 끝나는 모든 bundle-v2 경로를 R2 키로 복원해 서빙했다.
  // 이제는 소문자 sha256 hex 64자 키만 서빙한다 — 옛 경로형 키로 올라간 객체가 R2에 남아 있어도 열리지 않는다.
  it.each([
    ["legacy path-form key", "pack-a/native/Some%20Folder/Model%2BA%26B.glb"],
    ["legacy single-segment name", "Missing.glb"],
    ["uppercase hex", `${"A".repeat(64)}.glb`],
    ["63-char hex", `${"a".repeat(63)}.glb`],
    ["65-char hex", `${"a".repeat(65)}.glb`],
    ["uppercase extension", `${"a".repeat(64)}.GLB`],
    ["compressed sidecar suffix", `${"a".repeat(64)}.glb.br`],
    ["percent-encoded hex", `%61${"a".repeat(63)}.glb`],
    ["nested under a sha256 folder", `${"a".repeat(64)}/model.glb`],
  ])("does not route a bundle-v2 %s to R2 (only sha256 keys are served)", async (_label, path) => {
    const assetFetch = vi.fn(async () => new Response("static", { status: 200 }));
    const get = vi.fn(async (
      _key: string,
      _options?: { readonly range?: Headers },
    ) => r2Object("glb-bytes"));
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>() });
    const response = await gateway(
      new Request(`https://www.toonstudio.cloud/assets/studio/bundle-v2/${path}`, {
        headers: { "sec-fetch-site": "same-origin" },
      }),
      environment({
        ASSETS: { fetch: assetFetch },
        LARGE_ASSETS: { get, head: vi.fn(async () => null) },
      }),
    );

    expect(get).not.toHaveBeenCalled();
    expect(response.headers.get("x-toonstudio-large-asset-source")).toBeNull();
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("does not route non-GLB bundle-v2 paths to the large-asset pipeline", async () => {
    const assetFetch = vi.fn(async () => new Response("static", { status: 200 }));
    const get = vi.fn(async (
      _key: string,
      _options?: { readonly range?: Headers },
    ) => r2Object("nope"));
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>() });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/assets/studio/bundle-v2/pack-a/Textures/atlas.png"),
      environment({
        ASSETS: { fetch: assetFetch },
        LARGE_ASSETS: { get, head: vi.fn(async () => null) },
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("static");
    expect(get).not.toHaveBeenCalled();
  });

  describe("bundle-v2 same-origin-only delivery", () => {
    it("treats Sec-Fetch-Site as same-origin only after trimming and lowercasing", () => {
      const withSite = (value: string | null) => ({ get: () => value });

      expect(cloudflareSameOriginOnlyAllows(withSite(null))).toBe(true);
      expect(cloudflareSameOriginOnlyAllows(withSite("same-origin"))).toBe(true);
      expect(cloudflareSameOriginOnlyAllows(withSite("  Same-Origin\t"))).toBe(true);
      for (const site of ["", "cross-site", "same-site", "none", "same-origin, same-origin"]) {
        expect(cloudflareSameOriginOnlyAllows(withSite(site))).toBe(false);
      }
    });

    it.each([
      ["same-origin", { "sec-fetch-site": "same-origin" }],
      ["mixed-case", { "sec-fetch-site": "Same-Origin" }],
      ["padded", { "sec-fetch-site": "  SAME-ORIGIN  " }],
      ["missing", {}],
    ] as Array<[string, Record<string, string>]>)(
      "serves a bundle-v2 GLB when Sec-Fetch-Site is %s without opening CORS",
      async (_label, headers) => {
        const { gateway, env, get, head, upstream } = largeAssetHarness();
        const response = await gateway(new Request(BUNDLE_V2_GLB_URL, { headers }), env);

        expect(response.status).toBe(200);
        expect(await response.text()).toBe("glb-bytes");
        expect(response.headers.get("content-type")).toBe("model/gltf-binary");
        expect(response.headers.get("cache-control")).toBe(IMMUTABLE_CACHE_CONTROL);
        expect(response.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
        expect(response.headers.get("vary")).toContain("Sec-Fetch-Site");
        expect(accessControlHeaderNames(response)).toEqual([]);
        expect(get).toHaveBeenCalledWith(BUNDLE_V2_GLB_KEY, undefined);
        expect(head).not.toHaveBeenCalled();
        expect(upstream).not.toHaveBeenCalled();
      },
    );

    it.each(["cross-site", "same-site", "none", "bogus", ""])(
      "rejects a bundle-v2 GLB request with Sec-Fetch-Site %j before touching R2",
      async (site) => {
        const { gateway, env, get, head, upstream } = largeAssetHarness();
        const response = await gateway(
          new Request(BUNDLE_V2_GLB_URL, { headers: { "sec-fetch-site": site } }),
          env,
        );

        expect(response.status).toBe(403);
        await expect(response.json()).resolves.toEqual(SAME_ORIGIN_ONLY_BODY);
        expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(response.headers.get("vary")).toContain("Sec-Fetch-Site");
        expect(response.headers.get("x-toonstudio-large-asset-source")).toBeNull();
        expect(response.headers.get("content-security-policy")).toBe(
          COMMON_SECURITY_HEADERS["Content-Security-Policy"],
        );
        expect(accessControlHeaderNames(response)).toEqual([]);
        expect(get).not.toHaveBeenCalled();
        expect(head).not.toHaveBeenCalled();
        expect(upstream).not.toHaveBeenCalled();
        expect(env.ASSETS.fetch).not.toHaveBeenCalled();
      },
    );

    it("rejects a cross-site bundle-v2 HEAD request with an empty body", async () => {
      const { gateway, env, get, head, upstream } = largeAssetHarness();
      const response = await gateway(new Request(BUNDLE_V2_GLB_URL, {
        method: "HEAD",
        headers: { "sec-fetch-site": "cross-site" },
      }), env);

      expect(response.status).toBe(403);
      expect(await response.text()).toBe("");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("vary")).toContain("Sec-Fetch-Site");
      expect(response.headers.get("x-toonstudio-large-asset-source")).toBeNull();
      expect(accessControlHeaderNames(response)).toEqual([]);
      expect(get).not.toHaveBeenCalled();
      expect(head).not.toHaveBeenCalled();
      expect(upstream).not.toHaveBeenCalled();
    });

    it("serves a same-origin bundle-v2 HEAD request from R2 metadata without CORS", async () => {
      const { gateway, env, get, head } = largeAssetHarness(() => r2Object("metadata"));
      const response = await gateway(new Request(BUNDLE_V2_GLB_URL, {
        method: "HEAD",
        headers: { "sec-fetch-site": "same-origin" },
      }), env);

      expect(response.status).toBe(200);
      expect(response.body).toBeNull();
      expect(response.headers.get("content-length")).toBe("8");
      expect(response.headers.get("vary")).toContain("Sec-Fetch-Site");
      expect(accessControlHeaderNames(response)).toEqual([]);
      expect(head).toHaveBeenCalledWith(BUNDLE_V2_GLB_KEY);
      expect(get).not.toHaveBeenCalled();
    });

    it("keeps byte ranges working same-origin and refuses them cross-site", async () => {
      const { gateway, env, get } = largeAssetHarness(() => r2Object("part", {
        size: 1024,
        range: { offset: 0, length: 4 },
      }));
      const sameOrigin = await gateway(new Request(BUNDLE_V2_GLB_URL, {
        headers: { range: "bytes=0-3", "sec-fetch-site": "same-origin" },
      }), env);

      expect(sameOrigin.status).toBe(206);
      expect(await sameOrigin.text()).toBe("part");
      expect(sameOrigin.headers.get("content-range")).toBe("bytes 0-3/1024");
      expect(sameOrigin.headers.get("vary")).toContain("Sec-Fetch-Site");
      expect(accessControlHeaderNames(sameOrigin)).toEqual([]);
      expect(get.mock.calls[0]?.[1]?.range?.get("range")).toBe("bytes=0-3");

      const crossSite = await gateway(new Request(BUNDLE_V2_GLB_URL, {
        headers: { range: "bytes=0-3", "sec-fetch-site": "cross-site" },
      }), env);

      expect(crossSite.status).toBe(403);
      expect(get).toHaveBeenCalledOnce();
    });

    it.each([
      ['"r2-etag"', 304],
      ['W/"r2-etag"', 304],
      ['"other", "r2-etag"', 304],
      ["*", 304],
      ['"other"', 200],
    ] as Array<[string, number]>)(
      "answers If-None-Match %s on a same-origin bundle-v2 GLB with %i",
      async (ifNoneMatch, status) => {
        const { gateway, env } = largeAssetHarness();
        const response = await gateway(new Request(BUNDLE_V2_GLB_URL, {
          headers: { "if-none-match": ifNoneMatch, "sec-fetch-site": "same-origin" },
        }), env);

        expect(response.status).toBe(status);
        expect(response.headers.get("etag")).toBe('"r2-etag"');
        expect(response.headers.get("vary")).toContain("Sec-Fetch-Site");
        expect(accessControlHeaderNames(response)).toEqual([]);
        if (status === 304) {
          expect(response.body).toBeNull();
          expect(response.headers.get("content-length")).toBeNull();
        }
      },
    );

    it.each(['"weak"', 'W/"weak"'])(
      "matches If-None-Match %s against a weak R2 etag with a 304",
      async (ifNoneMatch) => {
        const { gateway, env } = largeAssetHarness(() => r2Object("glb-bytes", { etag: 'W/"weak"' }));
        const response = await gateway(new Request(BUNDLE_V2_GLB_URL, {
          headers: { "if-none-match": ifNoneMatch, "sec-fetch-site": "same-origin" },
        }), env);

        expect(response.status).toBe(304);
        expect(response.headers.get("etag")).toBe('W/"weak"');
      },
    );

    it.each([
      ["same-origin", { "sec-fetch-site": "same-origin" }],
      ["missing", {}],
    ] as Array<[string, Record<string, string>]>)(
      "serves the bundle-v2 index when Sec-Fetch-Site is %s without CORS and keeps its short cache",
      async (_label, headers) => {
        const { gateway, env, get } = largeAssetHarness(() => r2Object("{\"files\":5303}"));
        const response = await gateway(new Request(BUNDLE_V2_INDEX_URL, { headers }), env);

        expect(response.status).toBe(200);
        expect(await response.text()).toBe("{\"files\":5303}");
        expect(response.headers.get("content-type")).toBe("application/json");
        expect(response.headers.get("cache-control")).toBe("public, max-age=300, s-maxage=0");
        expect(response.headers.get("vary")).toContain("Sec-Fetch-Site");
        expect(accessControlHeaderNames(response)).toEqual([]);
        expect(get).toHaveBeenCalledWith("assets/studio/bundle-v2/manifest.json", undefined);
      },
    );

    it("rejects a cross-site bundle-v2 index request", async () => {
      const { gateway, env, get, head, upstream } = largeAssetHarness();
      const response = await gateway(new Request(BUNDLE_V2_INDEX_URL, {
        headers: { "sec-fetch-site": "cross-site" },
      }), env);

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual(SAME_ORIGIN_ONLY_BODY);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("vary")).toContain("Sec-Fetch-Site");
      expect(accessControlHeaderNames(response)).toEqual([]);
      expect(get).not.toHaveBeenCalled();
      expect(head).not.toHaveBeenCalled();
      expect(upstream).not.toHaveBeenCalled();
    });

    it.each([
      ["GLB", BUNDLE_V2_GLB_URL],
      ["index", BUNDLE_V2_INDEX_URL],
    ])("answers a bundle-v2 %s OPTIONS request with 204 and no CORS grants", async (_label, url) => {
      for (const headers of [{}, { "sec-fetch-site": "same-origin" }] as Array<Record<string, string>>) {
        const { gateway, env, get, head } = largeAssetHarness();
        const response = await gateway(new Request(url, { method: "OPTIONS", headers }), env);

        expect(response.status).toBe(204);
        expect(response.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
        expect(response.headers.get("vary")).toContain("Sec-Fetch-Site");
        expect(accessControlHeaderNames(response)).toEqual([]);
        expect(response.headers.get("content-security-policy")).toBe(
          COMMON_SECURITY_HEADERS["Content-Security-Policy"],
        );
        expect(get).not.toHaveBeenCalled();
        expect(head).not.toHaveBeenCalled();
      }
    });

    it("rejects a cross-site bundle-v2 OPTIONS preflight", async () => {
      const { gateway, env, get, head, upstream } = largeAssetHarness();
      const response = await gateway(new Request(BUNDLE_V2_GLB_URL, {
        method: "OPTIONS",
        headers: {
          "sec-fetch-site": "cross-site",
          origin: "https://hotlink.example.test",
          "access-control-request-method": "GET",
        },
      }), env);

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual(SAME_ORIGIN_ONLY_BODY);
      expect(accessControlHeaderNames(response)).toEqual([]);
      expect(get).not.toHaveBeenCalled();
      expect(head).not.toHaveBeenCalled();
      expect(upstream).not.toHaveBeenCalled();
    });

    it("checks Sec-Fetch-Site before the method gate", async () => {
      const { gateway, env, get } = largeAssetHarness();
      const crossSite = await gateway(new Request(BUNDLE_V2_GLB_URL, {
        method: "POST",
        body: "{}",
        headers: { "sec-fetch-site": "cross-site" },
      }), env);
      const sameOrigin = await gateway(new Request(BUNDLE_V2_GLB_URL, {
        method: "POST",
        body: "{}",
        headers: { "sec-fetch-site": "same-origin" },
      }), env);

      expect(crossSite.status).toBe(403);
      expect(sameOrigin.status).toBe(405);
      expect(sameOrigin.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
      expect(sameOrigin.headers.get("vary")).toBe("Sec-Fetch-Site");
      expect(get).not.toHaveBeenCalled();
    });

    it("keeps the 405 for other R2 paths free of Vary (only bundle-v2 depends on Sec-Fetch-Site)", async () => {
      const { gateway, env } = largeAssetHarness();
      const response = await gateway(new Request("https://www.toonstudio.cloud/assets/tag2pix-B03WmUfQ.onnx", {
        method: "POST",
        body: "{}",
        headers: { "sec-fetch-site": "same-origin" },
      }), env);

      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
      expect(response.headers.get("vary")).toBeNull();
    });

    it("rejects cross-site requests even when the R2 binding is absent", async () => {
      const { gateway, env, upstream } = largeAssetHarness(undefined, { LARGE_ASSETS: undefined });
      const crossSite = await gateway(new Request(BUNDLE_V2_GLB_URL, {
        headers: { "sec-fetch-site": "cross-site" },
      }), env);

      expect(crossSite.status).toBe(403);
      await expect(crossSite.json()).resolves.toEqual(SAME_ORIGIN_ONLY_BODY);
      expect(upstream).not.toHaveBeenCalled();

      const sameOrigin = await gateway(new Request(BUNDLE_V2_GLB_URL, {
        headers: { "sec-fetch-site": "same-origin" },
      }), env);

      // 동일 출처 요청도 R2가 없으면 폴백 원본으로 넘기지 않고 정직하게 실패한다 (바이트는 R2에만 있다).
      expect(sameOrigin.status).toBe(503);
      await expect(sameOrigin.json()).resolves.toEqual({ error: "LARGE_ASSET_UNAVAILABLE" });
      expect(sameOrigin.headers.get("vary")).toBe("Sec-Fetch-Site");
      expect(upstream).not.toHaveBeenCalled();
    });
  });

  describe("large-asset CORS outside bundle-v2", () => {
    const legacyAssets: Array<[string, string, string]> = [
      ["OpenCascade wasm", "/assets/opencascade.wasm-build123.wasm", "application/wasm"],
      ["ORT JSEP wasm", "/assets/ort-wasm-simd-threaded.jsep-DC5y_g6C.wasm", "application/wasm"],
      ["Tag2Pix model", "/assets/tag2pix-B03WmUfQ.onnx", "application/octet-stream"],
      ["Whisper base decoder", "/assets/whisper-base-decoder-merged-q8-B03WmUfQ.onnx", "application/octet-stream"],
      [
        "CC0 street seating GLB",
        "/assets/studio/cc0-20260906/assets/polyhaven-modular-street-seating/modular_street_seating.glb",
        "model/gltf-binary",
      ],
      ["product tour video", "/brand/toonstudio-product-tour.mp4", "video/mp4"],
    ];

    it("flags only the bundle-v2 index and GLBs as same-origin-only", () => {
      for (const pathname of [
        "/assets/studio/bundle-v2/manifest.json",
        `/assets/studio/bundle-v2/${BUNDLE_V2_SHA256}.glb`,
      ]) {
        expect(cloudflareLargeAssetDescriptor(pathname)?.sameOriginOnly).toBe(true);
      }
      // 옛 경로형 GLB 키는 대형 에셋 파이프라인에 매칭되지 않는다.
      expect(cloudflareLargeAssetDescriptor("/assets/studio/bundle-v2/pack-a/native/Model.glb")).toBeNull();
      for (const [, pathname] of legacyAssets) {
        const descriptor = cloudflareLargeAssetDescriptor(pathname);
        expect(descriptor).not.toBeNull();
        expect(descriptor?.sameOriginOnly).toBeFalsy();
      }
      expect(
        cloudflareLargeAssetDescriptor("/assets/studio/bundle-v2/pack-a/Textures/atlas.png"),
      ).toBeNull();
    });

    it.each(legacyAssets)(
      "keeps wildcard CORS and no Vary on the %s whatever Sec-Fetch-Site says",
      async (_label, pathname, contentType) => {
        const { gateway, env, get } = largeAssetHarness();
        const url = `https://www.toonstudio.cloud${pathname}`;
        const reference = await gateway(new Request(url), env);

        expect(reference.status).toBe(200);
        expect(await reference.text()).toBe("glb-bytes");
        expect(reference.headers.get("content-type")).toBe(contentType);
        expect(reference.headers.get("cache-control")).toBe(IMMUTABLE_CACHE_CONTROL);
        expect(reference.headers.get("access-control-allow-origin")).toBe("*");
        expect(reference.headers.get("access-control-expose-headers")).toBe(
          "Accept-Ranges, Content-Length, Content-Range, ETag",
        );
        expect(reference.headers.get("vary")).toBeNull();
        expect(reference.headers.get("x-toonstudio-large-asset-source")).toBe("r2");

        for (const site of ["cross-site", "same-site", "none", "same-origin", "bogus"]) {
          const response = await gateway(
            new Request(url, { headers: { "sec-fetch-site": site } }),
            env,
          );

          expect(response.status).toBe(200);
          expect(await response.text()).toBe("glb-bytes");
          expect(Object.fromEntries(response.headers)).toEqual(
            Object.fromEntries(reference.headers),
          );
        }
        expect(get).toHaveBeenCalledTimes(6);
      },
    );

    it.each(legacyAssets)(
      "keeps the wildcard CORS preflight on the %s whatever Sec-Fetch-Site says",
      async (_label, pathname) => {
        const { gateway, env, get, head } = largeAssetHarness();
        const url = `https://www.toonstudio.cloud${pathname}`;

        for (const headers of [{}, { "sec-fetch-site": "cross-site" }] as Array<Record<string, string>>) {
          const response = await gateway(new Request(url, { method: "OPTIONS", headers }), env);

          expect(response.status).toBe(204);
          expect(response.headers.get("access-control-allow-origin")).toBe("*");
          expect(response.headers.get("access-control-allow-methods")).toBe("GET, HEAD, OPTIONS");
          expect(response.headers.get("access-control-allow-headers")).toBe(
            "Range, If-Range, If-None-Match",
          );
          expect(response.headers.get("access-control-max-age")).toBe("86400");
          expect(response.headers.get("allow")).toBeNull();
          expect(response.headers.get("vary")).toBeNull();
        }
        expect(get).not.toHaveBeenCalled();
        expect(head).not.toHaveBeenCalled();
      },
    );

    it("keeps wildcard CORS on a cross-site conditional 304 for a legacy asset", async () => {
      const { gateway, env } = largeAssetHarness();
      const response = await gateway(new Request(
        "https://www.toonstudio.cloud/assets/opencascade.wasm-build123.wasm",
        { headers: { "if-none-match": '"r2-etag"', "sec-fetch-site": "cross-site" } },
      ), env);

      expect(response.status).toBe(304);
      expect(response.body).toBeNull();
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(response.headers.get("access-control-expose-headers")).toBe(
        "Accept-Ranges, Content-Length, Content-Range, ETag",
      );
      expect(response.headers.get("vary")).toBeNull();
    });
  });

  it("serves the ONNX JSEP runtime, Tag2Pix and Whisper base decoder models from R2, not Static Assets", async () => {
    const assetFetch = vi.fn<typeof fetch>();
    const get = vi.fn(async (
      _key: string,
      _options?: { readonly range?: Headers },
    ) => r2Object("onnx-bytes"));
    const head = vi.fn(async (_key: string) => null);
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const env = environment({
      ASSETS: { fetch: assetFetch },
      LARGE_ASSETS: { get, head },
    });

    for (const [pathname, contentType] of [
      ["/assets/ort-wasm-simd-threaded.jsep-DC5y_g6C.wasm", "application/wasm"],
      ["/assets/ort-wasm-simd-threaded.asyncify-CxOG5pUO.wasm", "application/wasm"],
      ["/assets/tag2pix-B03WmUfQ.onnx", "application/octet-stream"],
      ["/assets/whisper-base-decoder-merged-q8-B03WmUfQ.onnx", "application/octet-stream"],
    ] as const) {
      const response = await gateway(
        new Request(`https://www.toonstudio.cloud${pathname}`),
        env,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(contentType);
      expect(response.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    }
    expect(assetFetch).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();
  });

  it("keeps the Whisper base decoder R2-only and leaves the smaller encoder on Static Assets", () => {
    // 디코더(53,693,315 B)는 압축 사본 없이 R2가 유일한 원본이다.
    expect(CLOUDFLARE_OVERSIZED_ASSET_IGNORE_PATTERNS).toContain("assets/whisper-base-decoder-merged-q8-*.onnx");
    expect(supportsCloudflareStaticSidecar("/assets/whisper-base-decoder-merged-q8-B03WmUfQ.onnx")).toBe(false);
    // 인코더(23,201,314 B)는 25 MiB 아래라 대형 파일 경로가 아니다.
    expect(cloudflareLargeAssetDescriptor("/assets/whisper-base-encoder-q8-B03WmUfQ.onnx")).toBeNull();
  });

  it("serves a full R2 object as 200 even when R2 reports its full byte range", async () => {
    const get = vi.fn(async () => r2Object("full", {
      size: 4,
      range: { offset: 0, length: 4 },
    }));
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>() });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/brand/toonstudio-product-tour.mp4"),
      environment({ LARGE_ASSETS: { get, head: vi.fn(async () => null) } }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("full");
    expect(response.headers.get("content-range")).toBeNull();
    expect(response.headers.get("content-length")).toBe("4");
    expect(get).toHaveBeenCalledWith("brand/toonstudio-product-tour.mp4", undefined);
  });

  it("serves large-asset HEAD metadata as a full 200 response", async () => {
    const metadata = r2Object("ignored", {
      size: 35_347_422,
      range: { offset: 0, length: 35_347_422 },
    });
    const head = vi.fn(async () => metadata);
    const get = vi.fn(async () => null);
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>() });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/brand/toonstudio-product-tour.mp4", { method: "HEAD" }),
      environment({ LARGE_ASSETS: { get, head } }),
    );

    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
    expect(response.headers.get("content-range")).toBeNull();
    expect(response.headers.get("content-length")).toBe("35347422");
    expect(head).toHaveBeenCalledWith("brand/toonstudio-product-tour.mp4");
    expect(get).not.toHaveBeenCalled();
  });

  it("honors a matching If-Range validator for resumable video playback", async () => {
    const head = vi.fn(async (_key: string) => r2Object("metadata", { etag: '"video-etag"' }));
    const get = vi.fn(async (_key: string, _options?: { readonly range?: Headers }) => r2Object("part", {
      size: 35_347_422,
      range: { offset: 1024, length: 4 },
      etag: '"video-etag"',
    }));
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>() });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/brand/toonstudio-product-tour.mp4", {
        headers: { range: "bytes=1024-1027", "if-range": '"video-etag"' },
      }),
      environment({ LARGE_ASSETS: { get, head } }),
    );

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 1024-1027/35347422");
    expect(get.mock.calls[0]?.[1]?.range?.get("range")).toBe("bytes=1024-1027");
    expect(head).toHaveBeenCalledOnce();
  });

  it("falls back to a full 200 response when If-Range no longer matches", async () => {
    const head = vi.fn(async (_key: string) => r2Object("metadata", { etag: '"new-etag"' }));
    const get = vi.fn(async (_key: string, _options?: { readonly range?: Headers }) => r2Object("full", {
      size: 4,
      range: { offset: 0, length: 4 },
      etag: '"new-etag"',
    }));
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>() });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/brand/toonstudio-product-tour.mp4", {
        headers: { range: "bytes=1024-1027", "if-range": '"old-etag"' },
      }),
      environment({ LARGE_ASSETS: { get, head } }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-range")).toBeNull();
    expect(await response.text()).toBe("full");
    expect(get).toHaveBeenCalledWith("brand/toonstudio-product-tour.mp4", undefined);
  });

  it("preserves byte ranges while serving R2 large assets", async () => {
    const get = vi.fn(async (_key: string, _options?: { readonly range?: Headers }) => r2Object("part", {
      size: 65_864_037,
      range: { offset: 0, length: 4 },
    }));
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(
      new Request(
        "https://www.toonstudio.cloud/assets/opencascade.wasm-build123.wasm",
        {
          headers: {
            range: "bytes=0-3",
            authorization: "Bearer private",
            cookie: "session=private",
          },
        },
      ),
      environment({ LARGE_ASSETS: { get, head: vi.fn(async (_key: string) => null) } }),
    );

    expect(response.status).toBe(206);
    expect(await response.text()).toBe("part");
    expect(response.headers.get("content-range")).toBe(
      "bytes 0-3/65864037",
    );
    expect(response.headers.get("content-length")).toBe("4");
    const options = get.mock.calls[0]?.[1];
    expect(options?.range?.get("range")).toBe("bytes=0-3");
    expect(options?.range?.get("authorization")).toBeNull();
    expect(options?.range?.get("cookie")).toBeNull();
    expect(upstream).not.toHaveBeenCalled();
  });

  it("falls back to the immutable origin when R2 misses", async () => {
    const get = vi.fn(async (_key: string, _options?: { readonly range?: Headers }) => null);
    const upstream = vi.fn<typeof fetch>(async (request) => {
      const proxied = request as Request;
      return new Response(JSON.stringify({
        url: proxied.url,
        route: proxied.headers.get("x-toonstudio-edge-route"),
        range: proxied.headers.get("range"),
        authorization: proxied.headers.get("authorization"),
        cookie: proxied.headers.get("cookie"),
      }));
    });
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(
      new Request(
        "https://www.toonstudio.cloud/assets/opencascade.wasm-build123.wasm",
        {
          headers: {
            range: "bytes=0-1023",
            authorization: "Bearer private",
            cookie: "session=private",
          },
        },
      ),
      environment({
        LARGE_ASSETS: { get, head: vi.fn(async (_key: string) => null) },
        LARGE_ASSET_ORIGIN: "https://large-assets.example.test",
      }),
    );

    await expect(response.json()).resolves.toEqual({
      url: "https://large-assets.example.test/assets/opencascade.wasm-build123.wasm",
      route: "large-asset",
      range: "bytes=0-1023",
      authorization: null,
      cookie: null,
    });
    expect(get).toHaveBeenCalledOnce();
    expect(upstream).toHaveBeenCalledOnce();
  });

  it("does not wake the Core API when every large-asset authority misses", async () => {
    const assetFetch = vi.fn(async () => new Response("missing", { status: 404 }));
    const get = vi.fn(async () => null);
    const head = vi.fn(async () => null);
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });

    const response = await gateway(new Request(
      "https://www.toonstudio.cloud/assets/opencascade.wasm-build123.wasm",
      { headers: { range: "bytes=0-7" } },
    ), environment({
      ASSETS: { fetch: assetFetch },
      LARGE_ASSETS: { get, head },
    }));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "LARGE_ASSET_UNAVAILABLE",
    });
    expect(get).toHaveBeenCalledOnce();
    expect(upstream).not.toHaveBeenCalled();
  });

  it("falls back to the core authority while a domain-specific service is not configured", async () => {
    const upstream = vi.fn<typeof fetch>(async (request) => new Response(
      new URL((request as Request).url).host,
    ));
    const gateway = createCloudflareStaticGateway({ fetch: upstream });

    const response = await gateway(
      new Request("https://www.toonstudio.cloud/api/community/posts"),
      environment(),
    );

    expect(await response.text()).toBe("core.example.test");
    const proxied = upstream.mock.calls[0]?.[0] as Request;
    expect(proxied.headers.get("x-toonstudio-edge-route")).toBe("social");
  });

  it("distributes public reads deterministically and retries only safe transient failures", async () => {
    const attempts: Request[] = [];
    const upstream = vi.fn<typeof fetch>(async (request) => {
      const proxied = request as Request;
      attempts.push(proxied);
      if (attempts.length === 1) return new Response("busy", { status: 503 });
      return new Response(new URL(proxied.url).host, { status: 200 });
    });
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const env = environment({
      PUBLIC_READ_API_ORIGINS:
        "https://catalog-a.example.test,https://catalog-b.example.test",
    });
    const request = new Request(
      "https://www.toonstudio.cloud/api/titles?genre=fantasy",
      {
        headers: {
          "cf-ray": "stable-ray-id",
          "cf-connecting-ip": "203.0.113.5",
          "x-toonstudio-client-ip": "198.51.100.99",
          "x-forwarded-for": "203.0.113.200",
        },
      },
    );

    const response = await gateway(request, env);

    expect(response.status).toBe(200);
    expect(attempts).toHaveLength(2);
    expect(new URL(attempts[0].url).origin).not.toBe(
      new URL(attempts[1].url).origin,
    );
    expect(attempts.map((attempt) =>
      attempt.headers.get("x-toonstudio-edge-attempt"))).toEqual(["0", "1"]);
    expect(attempts.every((attempt) =>
      attempt.headers.get("x-toonstudio-edge-route") === "public-read")).toBe(true);
    for (const attempt of attempts) {
      expect(attempt.headers.get("cf-connecting-ip")).toBeNull();
      expect(attempt.headers.get("x-toonstudio-client-ip")).toBeNull();
      expect(attempt.headers.get("x-forwarded-for")).toBeNull();
    }
  });

  it("never strips credentials on hybrid /api/titles or user-dependent /api/titles/:id/reviews", async () => {
    const captured: Request[] = [];
    const upstream = vi.fn<typeof fetch>(async (request) => {
      captured.push(request as Request);
      return new Response("ok", { status: 200 });
    });
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const env = environment({
      PUBLIC_READ_API_ORIGINS: "https://catalog-a.example.test",
    });

    await gateway(
      new Request("https://www.toonstudio.cloud/api/titles?genre=fantasy", {
        headers: {
          authorization: "Bearer private-session-token",
          cookie: "session=private",
          "x-user-id": "private-user",
        },
      }),
      env,
    );
    await gateway(
      new Request("https://www.toonstudio.cloud/api/titles/hero-1", {
        headers: { cookie: "session=private" },
      }),
      env,
    );
    await gateway(
      new Request("https://www.toonstudio.cloud/api/titles/hero-1/reviews", {
        headers: { cookie: "session=private", "x-user-id": "private-user" },
      }),
      env,
    );
    await gateway(
      new Request("https://www.toonstudio.cloud/api/titles/hero-1/reviews"),
      env,
    );

    expect(captured).toHaveLength(4);
    for (const proxied of captured) {
      expect(new URL(proxied.url).origin).toBe("https://core.example.test");
      expect(proxied.headers.get("x-toonstudio-edge-route")).toBe("core");
      expect(proxied.headers.get("x-toonstudio-api-lane")).toBe("core-stateful-onpod");
    }
    expect(captured[0].headers.get("authorization")).toBe("Bearer private-session-token");
    expect(captured[0].headers.get("cookie")).toBe("session=private");
    expect(captured[0].headers.get("x-user-id")).toBe("private-user");
    expect(captured[1].headers.get("cookie")).toBe("session=private");
    expect(captured[2].headers.get("cookie")).toBe("session=private");
    expect(captured[2].headers.get("x-user-id")).toBe("private-user");
  });

  it("keeps public writes on the core authority instead of replica failover", async () => {
    const upstream = vi.fn<typeof fetch>(async () =>
      new Response("core-write", { status: 503 }));
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/api/creator-marketplace/orders", {
        method: "POST",
        body: "{}",
        headers: { "content-type": "application/json" },
      }),
      environment({
        PUBLIC_READ_API_ORIGINS:
          "https://catalog-a.example.test,https://catalog-b.example.test",
      }),
    );

    expect(response.status).toBe(503);
    expect(upstream).toHaveBeenCalledOnce();
    const proxied = upstream.mock.calls[0]?.[0] as Request;
    expect(new URL(proxied.url).origin).toBe("https://core.example.test");
    expect(proxied.headers.get("x-toonstudio-edge-route")).toBe("core");
  });

  it("keeps readiness and runtime configuration on core", async () => {
    const upstream = vi.fn<typeof fetch>(async (request) => new Response(
      JSON.stringify({
        host: new URL((request as Request).url).host,
        route: (request as Request).headers.get("x-toonstudio-edge-route"),
      }),
    ));
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const env = environment({
      PUBLIC_READ_API_ORIGINS:
        "https://catalog-a.example.test,https://catalog-b.example.test",
    });

    for (const pathname of [
      "/api/health/ready",
      "/api/config",
    ]) {
      const response = await gateway(
        new Request(`https://www.toonstudio.cloud${pathname}`),
        env,
      );
      await expect(response.json()).resolves.toEqual({
        host: "core.example.test",
        route: "core",
      });
    }
  });

  it("fails closed for an explicitly configured invalid domain authority", async () => {
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/api/community/posts"),
      environment({ SOCIAL_API_ORIGIN: "http://social.example.test" }),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "CORE_API_UNAVAILABLE",
    });
    expect(upstream).not.toHaveBeenCalled();
  });

  it("maps crawler paths to the provider-neutral OG endpoint", () => {
    const origin = new URL("https://core.example.test");
    const title = createCoreApiRequest(
      new Request("https://www.toonstudio.cloud/title/a%20b"),
      origin,
    );
    const market = createCoreApiRequest(
      new Request("https://www.toonstudio.cloud/market/resource/r%2F1"),
      origin,
    );

    expect(new URL(title.url).href).toBe("https://core.example.test/api/og?slug=a+b");
    expect(new URL(market.url).href).toBe(
      "https://core.example.test/api/og?marketResourceId=r%2F1",
    );
  });

  it("fails closed instead of serving SPA HTML for an unconfigured API", async () => {
    const env = environment({ CORE_API_ORIGIN: "http://insecure.example.test" });
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>() });

    const response = await gateway(new Request("https://www.toonstudio.cloud/api/me"), env);

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "CORE_API_UNAVAILABLE" });
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it("rejects any self-reference inside the public read pool", async () => {
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/api/titles"),
      environment({
        PUBLIC_READ_API_ORIGINS:
          "https://catalog.example.test,https://www.toonstudio.cloud",
      }),
    );

    expect(response.status).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("rejects a self-referential core origin before it can create a proxy loop", async () => {
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/api/me"),
      environment({ CORE_API_ORIGIN: "https://www.toonstudio.cloud" }),
    );

    expect(response.status).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("passes WebSocket upgrade responses through without reconstructing them", async () => {
    const upstreamResponse = new Response(null, {
      status: 200,
      headers: { "x-upstream-websocket": "preserved" },
    });
    const upstream = vi.fn<typeof fetch>(async () => upstreamResponse);
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/studio-live", {
        headers: { upgrade: "websocket" },
      }),
      environment(),
    );

    expect(response).toBe(upstreamResponse);
    expect(response.headers.get("x-upstream-websocket")).toBe("preserved");
    expect(response.headers.get("content-security-policy")).toBeNull();
  });

  it("returns a bounded upstream error without exposing exception details", async () => {
    const gateway = createCloudflareStaticGateway({
      fetch: vi.fn<typeof fetch>(async () => { throw new Error("secret upstream detail"); }),
    });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/studio-live"),
      environment(),
    );

    expect(response.status).toBe(502);
    expect(await response.text()).toBe('{"error":"CORE_API_UPSTREAM_FAILED"}');
  });
});

function neisFixture(total = 1) {
  return {
    schoolInfo: [
      {
        head: [
          { list_total_count: total },
          { RESULT: { CODE: "INFO-000", MESSAGE: "정상 처리되었습니다." } },
        ],
      },
      {
        row: [{
          ATPT_OFCDC_SC_CODE: "B10",
          ATPT_OFCDC_SC_NM: "서울특별시교육청",
          SD_SCHUL_CODE: "7010080",
          SCHUL_NM: "서울고등학교",
          SCHUL_KND_SC_NM: "고등학교",
          FOND_SC_NM: "공립",
          ORG_RDNMA: "서울특별시 서초구 효령로 197",
          COEDU_SC_NM: "남",
          FOND_YMD: "19460201",
        }],
      },
    ],
  };
}

describe("NEIS creator-resource edge", () => {  it("serves keyed school metadata without waking the core origin", async () => {
    const apiKey = "a".repeat(32);
    const upstream = vi.fn<typeof fetch>(async (request) => {
      const url = new URL((request as Request).url);
      expect(url.origin).toBe("https://open.neis.go.kr");
      expect(url.searchParams.get("KEY")).toBe(apiKey);
      expect(url.searchParams.get("pSize")).toBe("12");
      return Response.json(neisFixture());
    });
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(new Request(
      "https://www.toonstudio.cloud/api/creator-resources/search?provider=neis&q=%EC%84%9C%EC%9A%B8%EA%B3%A0%EB%93%B1%ED%95%99%EA%B5%90&page=1",
      { headers: { "cf-connecting-ip": "203.0.113.10" } },
    ), environment({ NEIS_API_KEY: apiKey }));

    expect(response.status).toBe(200);
    expect(response.headers.get("x-toonstudio-neis-mode")).toBe("keyed");
    const body = await response.json() as Record<string, unknown>;
    expect(body).toMatchObject({ provider: "neis", status: "ready", total: 1 });
    const item = (body.items as Array<Record<string, unknown>>)[0];
    expect(item).toMatchObject({
      id: "neis:B10-7010080",
      title: "서울고등학교",
      license: "metadata-only",
    });    expect(item?.provenance).toMatchObject({
      provider: "neis",
      importPermission: "metadata-only",
      termsReviewedAt: "2026-09-25",
    });
    expect(JSON.stringify(body)).not.toContain(apiKey);
    expect(upstream).toHaveBeenCalledOnce();
  });

  it("falls back to the official five-row sample when the key is rejected", async () => {
    const apiKey = "b".repeat(32);
    const upstream = vi.fn<typeof fetch>(async (request) => {
      const url = new URL((request as Request).url);
      if (url.searchParams.has("KEY")) {
        return new Response("upstream failure", {
          status: 500,
          headers: { "content-type": "text/html" },
        });
      }
      expect(url.searchParams.get("pIndex")).toBe("1");
      expect(url.searchParams.get("pSize")).toBe("5");
      return Response.json(neisFixture(42));
    });
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(new Request(
      "https://www.toonstudio.cloud/api/creator-resources/search?provider=neis&q=%EA%B3%A0%EB%93%B1%ED%95%99%EA%B5%90&page=2",
      { headers: { "cf-connecting-ip": "203.0.113.11" } },
    ), environment({ NEIS_API_KEY: apiKey }));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-toonstudio-neis-mode")).toBe("sample");
    const body = await response.json() as Record<string, unknown>;
    expect(body).toMatchObject({
      provider: "neis",
      status: "ready",
      page: 2,
      hasMore: false,
      total: 42,
      items: [],
    });
    expect(String(body.message)).toContain("공개 샘플 최대 5건");
    expect(JSON.stringify(body)).not.toContain(apiKey);
    expect(upstream).toHaveBeenCalledTimes(2);

    const next = await gateway(new Request(
      "https://www.toonstudio.cloud/api/creator-resources/search?provider=neis&q=%EC%A4%91%ED%95%99%EA%B5%90&page=1",
      { headers: { "cf-connecting-ip": "203.0.113.11" } },
    ), environment({ NEIS_API_KEY: apiKey }));
    expect(next.headers.get("x-toonstudio-neis-mode")).toBe("sample");
    expect(upstream).toHaveBeenCalledTimes(3);
  });

  it("caches repeated searches and bounds uncached traffic per client", async () => {
    const upstream = vi.fn<typeof fetch>(async () => Response.json({
      RESULT: { CODE: "INFO-200", MESSAGE: "해당하는 데이터가 없습니다." },
    }));
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const request = (query: string) => new Request(
      `https://www.toonstudio.cloud/api/creator-resources/search?provider=neis&q=${query}&page=1`,
      { headers: { "cf-connecting-ip": "203.0.113.12" } },
    );

    const first = await gateway(request("학교00"), environment());
    const cached = await gateway(request("학교00"), environment());
    expect(first.headers.get("x-toonstudio-edge-cache")).toBe("miss");
    expect(cached.headers.get("x-toonstudio-edge-cache")).toBe("hit");
    expect(upstream).toHaveBeenCalledOnce();
    for (const query of ["학교01", "학교02", "학교03", "학교04"]) {
      expect((await gateway(request(query), environment())).status).toBe(200);
    }
    const limited = await gateway(request("학교05"), environment());
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(upstream).toHaveBeenCalledTimes(5);
  });

  it("marks NEIS configured in the public provider summary", async () => {
    const upstream = vi.fn<typeof fetch>(async () => Response.json([
      { provider: "neis", availability: "not_configured" },
      { provider: "ambientcg", availability: "keyless" },
    ]));
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(new Request(
      "https://www.toonstudio.cloud/api/creator-resources/providers",
    ), environment({ NEIS_API_KEY: "c".repeat(32) }));

    expect(response.status).toBe(200);
    expect(response.headers.get(
      "x-toonstudio-creator-resource-source",
    )).toBe("cloudflare-neis-edge");
    await expect(response.json()).resolves.toEqual([
      { provider: "neis", availability: "configured" },
      { provider: "ambientcg", availability: "keyless" },
    ]);
    expect(upstream).toHaveBeenCalledOnce();
  });

  it("rejects invalid input before any provider request", async () => {
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(new Request(
      "https://www.toonstudio.cloud/api/creator-resources/search?provider=neis&q=x&page=99",
    ), environment());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "invalid_creator_resource_query",
    });
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe("Cloudflare 엣지 오류 진단", () => {
  const ENABLED = { EDGE_ERROR_DIAGNOSTICS_ENABLED: "true" };
  const FAILURE = { route: "core", operation: "upstream_fetch", attempt: 1, retrying: false } as const;

  afterEach(() => vi.restoreAllMocks());

  describe("엣지 오류 진단의 수집 경계", () => {
    it.each([undefined, "false", "1", "TRUE", " true ", ""])(
      "명시적 true가 아닌 %j에서는 예외와 요청도 읽지 않는다",
      (value) => {
        const write = vi.fn();
        const now = vi.fn(() => 1_000);
        const inspect = vi.fn(() => { throw new Error("접근하면 안 되는 원문"); });
        const cause = new Proxy({}, { getOwnPropertyDescriptor: inspect, getPrototypeOf: inspect });
        const request = new Request("https://example.test/api/me");
        Object.defineProperty(request, "headers", { get: inspect });

        createEdgeErrorDiagnostics(write, now)(
          { EDGE_ERROR_DIAGNOSTICS_ENABLED: value }, request, FAILURE, cause,
        );

        expect(write).not.toHaveBeenCalled();
        expect(now).not.toHaveBeenCalled();
        expect(inspect).not.toHaveBeenCalled();
      },
    );

    it("허용된 고정 필드만 출력하고 원문 오류·경로·본문·헤더를 제외한다", () => {
      const write = vi.fn();
      const request = new Request("https://example.test/private-document?ticket=private-query", {
        method: "POST",
        headers: { authorization: "Bearer private-session", "cf-ray": "abcdef0123456789-ICN" },
        body: "private-document-body",
      });
      const cause = new TypeError("private upstream URL and request payload");
      cause.stack = "private stack with credentials";
      const release = "a".repeat(40);

      createEdgeErrorDiagnostics(write, () => 1_000)(
        { ...ENABLED, RELEASE_SHA: release }, request, FAILURE, cause,
      );

      expect(write).toHaveBeenCalledOnce();
      const emitted = write.mock.calls[0]?.[0] as string;
      expect(JSON.parse(emitted)).toEqual({
        event: "edge_dependency_failure",
        at: 1_000,
        dependency: "upstream",
        route: "core",
        operation: "upstream_fetch",
        errorType: "TypeError",
        attempt: 1,
        retrying: false,
        releaseSha: release,
        rayId: "abcdef0123456789-ICN",
      });
      expect(emitted).not.toContain("private");
      expect(new TextEncoder().encode(emitted).byteLength).toBeLessThanOrEqual(512);
    });

    it("악성 getter를 실행하지 않고 임의 오류 이름과 상관 값을 제외한다", () => {
      const write = vi.fn();
      const getter = vi.fn(() => { throw new Error("private accessor content"); });
      const cause = Object.defineProperties({}, {
        name: { get: getter }, message: { get: getter }, stack: { get: getter },
      });
      const request = new Request("https://example.test/api/me", {
        headers: { "cf-ray": "private-ray-value" },
      });

      createEdgeErrorDiagnostics(write, () => 1_000)(
        { ...ENABLED, RELEASE_SHA: "private-release-value" }, request, FAILURE, cause,
      );

      expect(getter).not.toHaveBeenCalled();
      expect(JSON.parse(write.mock.calls[0]?.[0] as string)).toEqual({
        event: "edge_dependency_failure", at: 1_000, dependency: "upstream", route: "core",
        operation: "upstream_fetch", errorType: "unknown", attempt: 1, retrying: false,
      });
      const anotherWrite = vi.fn();
      createEdgeErrorDiagnostics(anotherWrite, () => 1_000)(
        ENABLED, request, FAILURE, { name: "private-error-name", message: "private-message" },
      );
      expect(anotherWrite.mock.calls[0]?.[0]).not.toContain("private");
    });

    it("DOMException의 native name accessor도 읽지 않고 원문 없이 unknown을 남긴다", () => {
      const write = vi.fn();
      const request = new Request("https://example.test/api/me");
      const cause = new DOMException("private abort context", "AbortError");

      createEdgeErrorDiagnostics(write, () => 1_000)(ENABLED, request, FAILURE, cause);

      expect(write).toHaveBeenCalledOnce();
      const emitted = write.mock.calls[0]?.[0] as string;
      expect(JSON.parse(emitted).errorType).toBe("unknown");
      expect(emitted).not.toContain("private abort context");
    });

    it("같은 오류 폭주를 억제하되 다음 창의 재발은 기록한다", () => {
      const write = vi.fn();
      let at = 1_000;
      const report = createEdgeErrorDiagnostics(write, () => at);
      const request = new Request("https://example.test/api/me");

      for (let index = 0; index < 1_000; index += 1) report(ENABLED, request, FAILURE, new TypeError());
      expect(write).toHaveBeenCalledOnce();
      at += 59_999;
      report(ENABLED, request, FAILURE, new TypeError());
      expect(write).toHaveBeenCalledOnce();
      at += 1;
      report(ENABLED, request, FAILURE, new TypeError());
      expect(write).toHaveBeenCalledTimes(2);
    });

    it("서로 다른 오류도 isolate별 60초 고정 창당 최대 20건으로 제한한다", () => {
      const write = vi.fn();
      const report = createEdgeErrorDiagnostics(write, () => 1_000);
      const request = new Request("https://example.test/api/me");
      const routes = ["core", "public-read", "social", "playground", "admin", "realtime", "large-asset"] as const;
      for (const route of routes) {
        for (const name of ["Error", "TypeError", "RangeError", "AbortError", "TimeoutError"]) {
          report(ENABLED, request, { ...FAILURE, route }, { name });
        }
      }
      expect(write).toHaveBeenCalledTimes(20);
    });

    it("Proxy 분류 실패와 출력 실패가 요청 코드에 전파되지 않는다", () => {
      const request = new Request("https://example.test/api/me");
      const cause = new Proxy({}, { getOwnPropertyDescriptor: () => { throw new Error("private"); } });
      const write = vi.fn();
      createEdgeErrorDiagnostics(write, () => 1_000)(ENABLED, request, FAILURE, cause);
      expect(JSON.parse(write.mock.calls[0]?.[0] as string).errorType).toBe("unknown");

      const report = createEdgeErrorDiagnostics(() => { throw new Error("출력 실패"); }, () => 1_000);
      expect(() => report(ENABLED, request, FAILURE, cause)).not.toThrow();
    });
  });

  function diagnosticsEnvironment(overrides: Partial<CloudflareStaticEnv> = {}): CloudflareStaticEnv {
    return {
      ASSETS: {
        fetch: vi.fn(async () => new Response("static-media", {
          headers: { "content-type": "model/gltf-binary" },
        })),
      },
      CORE_API_ORIGIN: "https://core.example.test",
      ...overrides,
    };
  }

  describe("엣지 오류 진단과 기존 응답 계약", () => {
    it("기본 설정에서는 R2 폴백과 상위 API 실패에도 새 로그가 없다", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const gateway = createCloudflareStaticGateway({
        fetch: vi.fn<typeof fetch>().mockRejectedValue(new TypeError("private upstream")),
      });
      const env = diagnosticsEnvironment({
        LARGE_ASSETS: {
          get: vi.fn().mockRejectedValue(new Error("private object key")),
          head: vi.fn(async () => null),
        },
      });

      const asset = await gateway(new Request("https://www.toonstudio.cloud/assets/3d/room.glb"), env);
      expect(asset.status).toBe(200);
      expect(await asset.text()).toBe("static-media");
      const api = await gateway(new Request("https://www.toonstudio.cloud/api/me"), env);
      expect(api.status).toBe(502);
      await expect(api.json()).resolves.toEqual({ error: "CORE_API_UPSTREAM_FAILED" });
      expect(log).not.toHaveBeenCalled();
    });

    it("명시적으로 켠 경우도 R2 실패의 정적 폴백을 유지한다", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const upstream = vi.fn<typeof fetch>();
      const gateway = createCloudflareStaticGateway({ fetch: upstream });
      const env = diagnosticsEnvironment({
        ...ENABLED,
        LARGE_ASSETS: {
          get: vi.fn().mockRejectedValue(new TypeError("private object key")),
          head: vi.fn(async () => null),
        },
      });

      const response = await gateway(new Request("https://www.toonstudio.cloud/assets/3d/room.glb"), env);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("static-media");
      expect(upstream).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledOnce();
      expect(JSON.parse(log.mock.calls[0]?.[0] as string)).toMatchObject({
        dependency: "r2", operation: "r2_get", route: "large-asset", errorType: "TypeError",
      });
      expect(log.mock.calls[0]?.[0]).not.toContain("private");
    });

    it("R2 HEAD 실패 후 bundle-v2의 닫힌 503 응답을 유지한다", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const upstream = vi.fn<typeof fetch>();
      const gateway = createCloudflareStaticGateway({ fetch: upstream });
      const env = diagnosticsEnvironment({
        ...ENABLED,
        LARGE_ASSETS: {
          get: vi.fn(async () => null),
          head: vi.fn().mockRejectedValue(new Error("private bucket detail")),
        },
      });
      const response = await gateway(new Request(
        `https://www.toonstudio.cloud/assets/studio/bundle-v2/${"d".repeat(64)}.glb`,
        { method: "HEAD", headers: { "sec-fetch-site": "same-origin" } },
      ), env);

      expect(response.status).toBe(503);
      expect(await response.text()).toBe("");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(upstream).not.toHaveBeenCalled();
      expect(JSON.parse(log.mock.calls[0]?.[0] as string).operation).toBe("r2_head");
    });

    it("진단 출력이 실패해도 공개 읽기 재시도와 성공 응답을 유지한다", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => { throw new Error("진단 출력 실패"); });
      const upstream = vi.fn<typeof fetch>()
        .mockRejectedValueOnce(new TypeError("private replica detail"))
        .mockResolvedValueOnce(new Response("recovered", { status: 200 }));
      const gateway = createCloudflareStaticGateway({ fetch: upstream });
      const response = await gateway(new Request("https://www.toonstudio.cloud/api/titles"), diagnosticsEnvironment({
        ...ENABLED,
        PUBLIC_READ_API_ORIGINS: "https://replica-a.example.test,https://replica-b.example.test",
      }));

      expect(response.status).toBe(200);
      expect(await response.text()).toBe("recovered");
      expect(upstream).toHaveBeenCalledTimes(2);
      expect(log).toHaveBeenCalledOnce();
      expect(JSON.parse(log.mock.calls[0]?.[0] as string)).toMatchObject({
        dependency: "upstream", route: "public-read", operation: "upstream_fetch", attempt: 1, retrying: true,
      });
    });

    it("쓰기 실패는 재시도하지 않고 기존 502 본문과 최소 진단만 남긴다", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const upstream = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("private request body"));
      const gateway = createCloudflareStaticGateway({ fetch: upstream });
      const response = await gateway(new Request("https://www.toonstudio.cloud/api/creator-marketplace/orders", {
        method: "POST", body: "private request body",
      }), diagnosticsEnvironment({
        ...ENABLED,
        PUBLIC_READ_API_ORIGINS: "https://replica-a.example.test,https://replica-b.example.test",
      }));

      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toEqual({ error: "CORE_API_UPSTREAM_FAILED" });
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(upstream).toHaveBeenCalledOnce();
      expect(log).toHaveBeenCalledOnce();
      expect(JSON.parse(log.mock.calls[0]?.[0] as string)).toMatchObject({
        operation: "upstream_fetch", route: "core", attempt: 1, retrying: false,
      });
      expect(log.mock.calls[0]?.[0]).not.toContain("private");
    });

    it("응답 처리 오류를 원점 연결 오류로 잘못 분류하지 않는다", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const brokenResponse = new Response("body");
      Object.defineProperty(brokenResponse, "headers", {
        get: () => { throw new TypeError("private response metadata"); },
      });
      const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>().mockResolvedValue(brokenResponse) });
      const response = await gateway(new Request("https://www.toonstudio.cloud/api/me"), diagnosticsEnvironment(ENABLED));

      expect(response.status).toBe(502);
      expect(JSON.parse(log.mock.calls[0]?.[0] as string)).toMatchObject({
        dependency: "upstream", operation: "upstream_response", errorType: "TypeError",
      });
    });
  });
});

describe("4-Lane 엣지 API 라우터 및 Singleflight 캐시 실드 통합", () => {
  it("게이트웨이 레벨에서 동시 50건의 공개 AI 모드 GET을 원점 1회 호출로 병합하고 보안 헤더를 유지한다", async () => {
    const cache = createMemoryEdgeCache();
    let releaseOrigin!: () => void;
    const gate = new Promise<void>((resolve) => { releaseOrigin = resolve; });
    const upstream = vi.fn<typeof fetch>(async () => {
      await gate;
      return new Response(JSON.stringify({ modes: ["fast", "quality"] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const gateway = createCloudflareStaticGateway({ fetch: upstream, cache });
    const env = environment();

    const pending = Array.from({ length: 50 }, () =>
      gateway(new Request("https://www.toonstudio.cloud/api/studio/ai/modes"), env));
    await Promise.resolve();
    releaseOrigin();

    const responses = await Promise.all(pending);
    expect(upstream).toHaveBeenCalledOnce();
    const statuses = responses.map((response) => response.headers.get("x-toonstudio-edge-cache"));
    expect(statuses.filter((value) => value === "MISS")).toHaveLength(1);
    expect(statuses.filter((value) => value === "COALESCED")).toHaveLength(49);
    for (const response of responses) {
      expect(response.headers.get("x-toonstudio-api-lane")).toBe("edge-public-read");
      expect(response.headers.get("content-security-policy")).toBe(
        COMMON_SECURITY_HEADERS["Content-Security-Policy"],
      );
      await expect(response.json()).resolves.toEqual({ modes: ["fast", "quality"] });
    }
  });

  it("인증·AI 추론 요청은 캐시를 우회하고 위조된 레인 헤더를 제거한 뒤 권위 레인을 기록한다", async () => {
    const cache = createMemoryEdgeCache();
    let currentTime = 1_700_000_000_000;
    const upstream = vi.fn<typeof fetch>(async (request) => {
      const proxied = request as Request;
      return new Response(JSON.stringify({
        laneHeader: proxied.headers.get("x-toonstudio-api-lane"),
        spoofedCache: proxied.headers.get("x-toonstudio-edge-cache"),
      }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const gateway = createCloudflareStaticGateway({
      fetch: upstream,
      cache,
      now: () => currentTime,
    });
    const env = environment();

    const aiPost = await gateway(new Request("https://www.toonstudio.cloud/api/studio-ai/openai-assist", {
      method: "POST",
      body: JSON.stringify({ prompt: "draw panel" }),
      headers: {
        "content-type": "application/json",
        "x-toonstudio-api-lane": "edge-public-read",
        "x-toonstudio-edge-cache": "HIT",
      },
    }), env);
    expect(aiPost.headers.get("x-toonstudio-api-lane")).toBe("edge-ai-assist");
    expect(aiPost.headers.get("x-toonstudio-edge-cache")).toBe("BYPASS");
    expect(aiPost.headers.get("cache-control")).toBe("private, no-store");
    await expect(aiPost.json()).resolves.toEqual({
      laneHeader: "edge-ai-assist",
      spoofedCache: null,
    });

    // SWR STALE + ctx.waitUntil 백그라운드 갱신 통합 검증
    const waitUntilPromises: Array<Promise<unknown>> = [];
    const ctx = { waitUntil: (promise: Promise<unknown>) => { waitUntilPromises.push(promise); } };
    const miss = await gateway(new Request("https://www.toonstudio.cloud/api/studio/ai/free-quota-status"), env, ctx);
    expect(miss.headers.get("x-toonstudio-edge-cache")).toBe("MISS");

    currentTime += 35_000; // TTL 30s 초과, SWR 120s 이내
    const stale = await gateway(new Request("https://www.toonstudio.cloud/api/studio/ai/free-quota-status"), env, ctx);
    expect(stale.headers.get("x-toonstudio-edge-cache")).toBe("STALE");
    expect(waitUntilPromises).toHaveLength(1);
    await Promise.all(waitUntilPromises);

    // 같은 경로라도 Cookie가 있으면 반드시 BYPASS한다.
    const authed = await gateway(new Request("https://www.toonstudio.cloud/api/studio/ai/free-quota-status", {
      headers: { cookie: "session=user-1" },
    }), env, ctx);
    expect(authed.headers.get("x-toonstudio-api-lane")).toBe("core-stateful-onpod");
    expect(authed.headers.get("x-toonstudio-edge-cache")).toBe("BYPASS");
    expect(authed.headers.get("cache-control")).toBe("private, no-store");
  });

  it("콜드 PoP에서 Onpod 503/네트워크 오류 시 /api/home·/api/ranking·/api/explore 정적 JSON 스냅샷으로 무중단 폴백하고 SPA HTML·인증 요청은 거부한다", async () => {
    const staticSnapshots: Record<string, { body: string; contentType: string }> = {
      "/data/home.json": {
        body: JSON.stringify({ sections: ["spotlight"], source: "static-home" }),
        contentType: "application/json; charset=utf-8",
      },
      "/data/ranking/popular-all.json": {
        body: JSON.stringify({ axis: "popular", items: [{ id: "t-1" }] }),
        contentType: "application/json",
      },
      "/data/api-read-model/explore.json": {
        body: JSON.stringify({ items: [{ id: "e-1" }] }),
        contentType: "application/json",
      },
    };
    const assetsFetch = vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname;
      const hit = staticSnapshots[path];
      if (hit) {
        return new Response(request.method === "HEAD" ? null : hit.body, {
          status: 200,
          headers: { "content-type": hit.contentType },
        });
      }
      // 존재하지 않는 스냅샷 경로에 SPA HTML을 돌려주는 Cloudflare Assets 기본 동작 모사
      return new Response("<!doctype html><html><body>SPA</body></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    });
    const upstream = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("sleeping", { status: 503 }))
      .mockRejectedValueOnce(new Error("connect ECONNREFUSED"))
      .mockResolvedValueOnce(new Response("bad gateway", { status: 502 }))
      .mockResolvedValueOnce(new Response("sleeping", { status: 503 }))
      .mockResolvedValueOnce(new Response("sleeping", { status: 503 }));

    const gateway = createCloudflareStaticGateway({
      fetch: upstream,
      cache: createMemoryEdgeCache(),
    });
    const env = environment({ ASSETS: { fetch: assetsFetch } });

    // 1. /api/home 503 -> /data/home.json 폴백
    const home = await gateway(new Request("https://www.toonstudio.cloud/api/home"), env);
    expect(home.status).toBe(200);
    expect(home.headers.get("x-toonstudio-edge-fallback")).toBe("static-snapshot");
    expect(home.headers.get("x-toonstudio-api-lane")).toBe("edge-public-read");
    expect(home.headers.get("cache-control")).toContain("s-maxage=60");
    await expect(home.json()).resolves.toEqual({ sections: ["spotlight"], source: "static-home" });

    // 2. /api/ranking 기본 쿼리 네트워크 예외 -> /data/ranking/popular-all.json 폴백
    const ranking = await gateway(new Request("https://www.toonstudio.cloud/api/ranking?axis=popular&type=all"), env);
    expect(ranking.status).toBe(200);
    expect(ranking.headers.get("x-toonstudio-edge-fallback")).toBe("static-snapshot");
    await expect(ranking.json()).resolves.toEqual({ axis: "popular", items: [{ id: "t-1" }] });

    // 3. /api/explore 502 -> /data/api-read-model/explore.json 폴백
    const explore = await gateway(new Request("https://www.toonstudio.cloud/api/explore"), env);
    expect(explore.status).toBe(200);
    expect(explore.headers.get("x-toonstudio-edge-fallback")).toBe("static-snapshot");
    await expect(explore.json()).resolves.toEqual({ items: [{ id: "e-1" }] });

    // 4. 스냅샷 없는 경로(/api/tags)는 SPA HTML을 JSON으로 오인하지 않고 원점 503 유지
    const missingSnapshot = await gateway(new Request("https://www.toonstudio.cloud/api/tags"), env);
    expect(missingSnapshot.status).toBe(503);
    expect(missingSnapshot.headers.get("x-toonstudio-edge-fallback")).toBeNull();

    // 5. 인증 Cookie 포함 요청은 공개 스냅샷 폴백을 타지 않고 원점 503 유지(fail-closed)
    const authedHome = await gateway(new Request("https://www.toonstudio.cloud/api/home", {
      headers: { cookie: "session=member-1" },
    }), env);
    expect(authedHome.status).toBe(503);
    expect(authedHome.headers.get("x-toonstudio-edge-fallback")).toBeNull();
  });

  it("익명 /api/home·/api/ranking·/api/explore·/api/tags·/api/calendar는 원점 Vary: Origin 및 s-maxage 응답을 엣지 캐시(MISS→HIT)하고 인증 요청은 BYPASS한다", async () => {
    const cache = createMemoryEdgeCache();
    let originCalls = 0;
    const upstream = vi.fn<typeof fetch>(async (request) => {
      originCalls += 1;
      const pathname = new URL((request as Request).url).pathname;
      const legacyRolling = pathname === "/api/home";
      return new Response(JSON.stringify({ pathname, originCalls }), {
        status: 200,
        headers: legacyRolling
          ? {
              "content-type": "application/json",
              "cache-control": "public, max-age=0, s-maxage=30",
              vary: "Origin, Cookie, Authorization, X-User-Id, Accept-Encoding",
            }
          : {
              "content-type": "application/json",
              "cache-control": "public, max-age=30, s-maxage=120, stale-while-revalidate=600, stale-if-error=86400",
              vary: "Origin, Accept-Encoding",
            },
      });
    });
    const gateway = createCloudflareStaticGateway({ fetch: upstream, cache });
    const env = environment();

    for (const pathname of ["/api/home", "/api/ranking", "/api/explore", "/api/tags", "/api/calendar"]) {
      const beforeCalls = originCalls;
      const miss = await gateway(new Request(`https://www.toonstudio.cloud${pathname}`), env);
      expect(miss.status).toBe(200);
      expect(miss.headers.get("x-toonstudio-edge-cache")).toBe("MISS");
      expect(miss.headers.get("x-toonstudio-api-lane")).toBe("edge-public-read");
      expect(originCalls).toBe(beforeCalls + 1);

      const hit = await gateway(new Request(`https://www.toonstudio.cloud${pathname}`), env);
      expect(hit.status).toBe(200);
      expect(hit.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
      expect(originCalls).toBe(beforeCalls + 1);

      const authed = await gateway(new Request(`https://www.toonstudio.cloud${pathname}`, {
        headers: { cookie: "session=member-a" },
      }), env);
      expect(authed.status).toBe(200);
      expect(authed.headers.get("x-toonstudio-edge-cache")).toBe("BYPASS");
      expect(authed.headers.get("cache-control")).toBe("private, no-store");
      expect(originCalls).toBe(beforeCalls + 2);
    }
  });
});

describe("엣지 동적 이미지 포맷 협상(AVIF/WebP) 및 원본 폴백 통합", () => {
  it("R2 미디어와 공개 정적 이미지 경로에서 Accept·DPR·폭 버킷에 맞는 AVIF/WebP 변형을 협상 서빙한다", async () => {
    const r2Objects = new Map<string, string>([
      ["assets/virtual-studio/style-packs-v5/card.w1280.avif", "r2-avif-1280"],
      ["assets/virtual-studio/style-packs-v5/card.png", "r2-original-png"],
    ]);
    const get = vi.fn(async (key: string) => {
      const body = r2Objects.get(key);
      return body ? r2Object(body) : null;
    });
    const assetFetch = vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (path === "/brand/hero-a1b2c3d4.webp") {
        return new Response("static-webp-hero", { status: 200, headers: { "content-type": "image/webp" } });
      }
      return new Response("<!doctype html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    });
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const env = environment({
      ASSETS: { fetch: assetFetch },
      LARGE_ASSETS: { get, head: vi.fn(async () => null) },
    });

    // R2 미디어: AVIF + 폭 600 * DPR 2 -> w1280.avif 1회 조회 히트
    const r2Avif = await gateway(new Request(
      "https://www.toonstudio.cloud/assets/virtual-studio/style-packs-v5/card.png?w=600&dpr=2",
      { headers: { accept: "image/avif,image/webp,*/*;q=0.8" } },
    ), env);
    expect(r2Avif.status).toBe(200);
    expect(await r2Avif.text()).toBe("r2-avif-1280");
    expect(r2Avif.headers.get("content-type")).toBe("image/avif");
    expect(r2Avif.headers.get("x-toonstudio-image-format")).toBe("avif");
    expect(r2Avif.headers.get("x-toonstudio-image-bucket")).toBe("1280");
    expect(r2Avif.headers.get("vary")).toContain("Accept");
    expect(r2Avif.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(r2Avif.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(r2Avif.headers.get("content-security-policy")).toBe(COMMON_SECURITY_HEADERS["Content-Security-Policy"]);
    expect(get).toHaveBeenCalledWith("assets/virtual-studio/style-packs-v5/card.w1280.avif", undefined);
    expect(assetFetch).not.toHaveBeenCalled();

    // 공개 정적 이미지(콘텐츠 해시): WebP 전용 클라이언트 -> .webp + immutable 캐시 + Vary: Accept
    const publicWebp = await gateway(new Request(
      "https://www.toonstudio.cloud/brand/hero-a1b2c3d4.png",
      { headers: { accept: "image/webp,image/png,*/*;q=0.8" } },
    ), env);
    expect(publicWebp.status).toBe(200);
    expect(await publicWebp.text()).toBe("static-webp-hero");
    expect(publicWebp.headers.get("content-type")).toBe("image/webp");
    expect(publicWebp.headers.get("x-toonstudio-image-format")).toBe("webp");
    expect(publicWebp.headers.get("vary")).toBe("Accept");
    expect(publicWebp.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(upstream).not.toHaveBeenCalled();
  });

  it("AVIF/WebP 변형이 없거나 SPA HTML 폴백을 반환하면 R2와 공개 경로 모두 원본 이미지로 무중단 폴백한다", async () => {
    const r2Lookups: string[] = [];
    const get = vi.fn(async (key: string) => {
      r2Lookups.push(key);
      return key === "assets/virtual-studio/style-packs-v5/fallback.png"
        ? r2Object("r2-original-png")
        : null;
    });
    const staticLookups: string[] = [];
    const assetFetch = vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname;
      staticLookups.push(path);
      if (path.endsWith(".avif")) return new Response(null, { status: 404 });
      if (path.endsWith(".webp")) {
        return new Response("<!doctype html><html>spa</html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      return new Response("static-original-jpg", {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    });
    const upstream = vi.fn<typeof fetch>();
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const env = environment({
      ASSETS: { fetch: assetFetch },
      LARGE_ASSETS: { get, head: vi.fn(async () => null) },
    });

    // R2 미디어: .avif/.webp 미존재 시 Static Assets로 빠지지 않고 R2 원본 PNG로 폴백
    const r2Fallback = await gateway(new Request(
      "https://www.toonstudio.cloud/assets/virtual-studio/style-packs-v5/fallback.png",
      { headers: { accept: "image/avif,image/webp,*/*" } },
    ), env);
    expect(r2Fallback.status).toBe(200);
    expect(await r2Fallback.text()).toBe("r2-original-png");
    expect(r2Fallback.headers.get("content-type")).toBe("image/png");
    expect(r2Fallback.headers.get("x-toonstudio-image-format")).toBe("original");
    expect(r2Fallback.headers.get("vary")).toContain("Accept");
    expect(r2Fallback.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(r2Lookups).toEqual([
      "assets/virtual-studio/style-packs-v5/fallback.avif",
      "assets/virtual-studio/style-packs-v5/fallback.webp",
      "assets/virtual-studio/style-packs-v5/fallback.png",
    ]);
    expect(assetFetch).not.toHaveBeenCalled();

    // 공개 정적 이미지: .avif(404) · .webp(SPA HTML 함정) 건너뛰고 원본 JPG 안전 서빙
    const publicFallback = await gateway(new Request(
      "https://www.toonstudio.cloud/brand/banner.jpg",
      { headers: { accept: "image/avif,image/webp,*/*" } },
    ), env);
    expect(publicFallback.status).toBe(200);
    expect(await publicFallback.text()).toBe("static-original-jpg");
    expect(publicFallback.headers.get("content-type")).toBe("image/jpeg");
    expect(publicFallback.headers.get("x-toonstudio-image-format")).toBe("original");
    expect(publicFallback.headers.get("vary")).toBe("Accept");
    expect(publicFallback.headers.get("content-security-policy")).toBe(
      COMMON_SECURITY_HEADERS["Content-Security-Policy"],
    );
    expect(staticLookups).toEqual(["/brand/banner.avif", "/brand/banner.webp", "/brand/banner.jpg"]);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("public-read(7s)·OG(7s)·/api/cover(8s) 라우트에 제한 시간 AbortSignal을 적용해 타임아웃 시 정적 스냅샷·CDN 표지·OG HTML로 폴백한다", async () => {
    const timeoutCalls: number[] = [];
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
      timeoutCalls.push(ms);
      // 7s/8s 호출은 테스트 안에서 즉시 타임아웃을 재현할 수 있게 5ms 후 중단되는 시그널을 돌려주지 않고 실제 타임아웃 값만 기록·검증용 컨트롤러를 분리한다.
      const controller = new AbortController();
      if (ms <= 10) controller.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
      return controller.signal;
    });

    try {
      const origin = new URL("https://core.example.test");
      createUpstreamApiRequest(new Request("https://www.toonstudio.cloud/api/titles"), origin, "public-read", 0);
      createUpstreamApiRequest(new Request("https://www.toonstudio.cloud/title/hero"), origin, "core", 0);
      createUpstreamApiRequest(new Request("https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fa.jpg"), origin, "public-read", 0);
      createUpstreamApiRequest(new Request("https://www.toonstudio.cloud/api/me"), origin, "core", 0);

      expect(timeoutCalls).toEqual([7_000, 7_000, 8_000]);
    } finally {
      timeoutSpy.mockRestore();
    }

    // public-read(/api/home) 타임아웃 -> Static Assets 스냅샷 폴백, /api/cover 타임아웃 -> CDN 표지 폴백
    const timedOutTimeoutSpy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      queueMicrotask(() => controller.abort(new DOMException("Timed out", "TimeoutError")));
      return controller.signal;
    });
    try {
      const stalledFetch = vi.fn<typeof fetch>((input, init) => new Promise((resolve, reject) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.startsWith("https://image-comic.pstatic.net/")) {
          resolve(new Response("cdn-cover-bytes", {
            status: 200,
            headers: { "content-type": "image/jpeg" },
          }));
          return;
        }
        const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        if (signal?.aborted) {
          reject(signal.reason);
          return;
        }
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      }));
      const assetFetch = vi.fn<CloudflareStaticEnv["ASSETS"]["fetch"]>(async (request) => {
        const pathname = new URL(request.url).pathname;
        if (pathname === "/data/home.json") {
          return new Response(JSON.stringify({ source: "static-snapshot", items: [] }), {
            status: 200,
            headers: { "content-type": "application/json; charset=utf-8" },
          });
        }
        return new Response("<!doctype html><html><title>ToonStudio</title></html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      });
      const env = environment({ ASSETS: { fetch: assetFetch } });
      const gateway = createCloudflareStaticGateway({ fetch: stalledFetch });

      const homeRes = await gateway(new Request("https://www.toonstudio.cloud/api/home"), env);
      expect(homeRes.status).toBe(200);
      expect(homeRes.headers.get(EDGE_FALLBACK_HEADER)).toBe("static-snapshot");
      expect(await homeRes.json()).toEqual({ source: "static-snapshot", items: [] });

      const coverRes = await gateway(
        new Request("https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fa.jpg"),
        env,
      );
      expect(coverRes.status).toBe(200);
      expect(await coverRes.text()).toBe("cdn-cover-bytes");

      // 비공유(인증/조건부) public-read 요청도 호출자 signal 취소 시 업스트림에 취소 신호가 합성된다.
      const clientAbort = new AbortController();
      const nonSharedReq = createUpstreamApiRequest(
        new Request("https://www.toonstudio.cloud/api/titles", {
          headers: { authorization: "Bearer secret" },
          signal: clientAbort.signal,
        }),
        new URL("https://core.example.test"),
        "public-read",
        0,
      );
      expect(nonSharedReq.signal.aborted).toBe(false);
      clientAbort.abort(new DOMException("Navigated away", "AbortError"));
      expect(nonSharedReq.signal.aborted).toBe(true);

      // 원점 장애는 정상 HTML로 숨기지 않아 검색봇이 삭제·중복으로 오판하지 않게 한다.
      const ogTimeoutHtml = await gateway(
        new Request("https://www.toonstudio.cloud/title/hero", {
          headers: { "user-agent": "Googlebot/2.1" },
        }),
        env,
      );
      expect(ogTimeoutHtml.status).toBe(502);
      expect(ogTimeoutHtml.headers.get("cache-control")).toBe("no-store");
      expect(ogTimeoutHtml.headers.get("content-security-policy")).toBe(
        COMMON_SECURITY_HEADERS["Content-Security-Policy"],
      );
    } finally {
      timedOutTimeoutSpy.mockRestore();
    }

    // 크롤러 OG 경로의 원점 503 응답도 상태를 그대로 유지한다.
    const og503Gateway = createCloudflareStaticGateway({
      fetch: vi.fn<typeof fetch>(async () => new Response("upstream down", { status: 503 })),
    });
    const og503Env = environment({
      ASSETS: {
        fetch: vi.fn<CloudflareStaticEnv["ASSETS"]["fetch"]>(async () => new Response("<!doctype html><html>og-asset-fallback</html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        })),
      },
    });
    const og503Res = await og503Gateway(
      new Request("https://www.toonstudio.cloud/title/hero", {
        headers: { "user-agent": "kakaotalk-scrap/1.0" },
      }),
      og503Env,
    );
    expect(og503Res.status).toBe(503);
    expect(await og503Res.text()).toBe("upstream down");
    expect(og503Res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
  });

  it("REL-001: COVER_IMAGE_POLICY=off 또는 x-toonstudio-cover-policy=off 시 /api/cover 엣지 폴백을 차단한다", async () => {
    const upstreamFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (new URL(url).origin === "https://core.example.test") {
        return new Response("origin busy", {
          status: 503,
          headers: { "x-toonstudio-cover-policy": "off" },
        });
      }
      throw new Error(`unexpected direct CDN cover fetch when policy is off: ${url}`);
    });
    const gateway = createCloudflareStaticGateway({ fetch: upstreamFetch });
    const req = new Request("https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fa.jpg");
    const env = environment({ COVER_IMAGE_POLICY: "off" });
    const res = await gateway(req, env);
    expect(res.status).toBe(503);
    expect(upstreamFetch).toHaveBeenCalledTimes(1);
  });

  it("caches crawler OG metadata and immutable R2 objects at the edge while preserving same-origin guards", async () => {
    const cache = createMemoryEdgeCache();
    const upstream = vi.fn<typeof fetch>(async () => new Response("<title>OG Cached</title>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    }));
    const r2Get = vi.fn(async () => r2Object("glb-cached-bytes"));
    const gateway = createCloudflareStaticGateway({ fetch: upstream, cache });
    const env = environment({ RELEASE_SHA: "a".repeat(40), LARGE_ASSETS: { get: r2Get, head: vi.fn(async () => null) } });

    const og1 = await gateway(
      new Request("https://www.toonstudio.cloud/title/popular-series", {
        headers: { "user-agent": "kakaotalk-scrap/1.0" },
      }),
      env,
    );
    const og2 = await gateway(
      new Request("https://www.toonstudio.cloud/title/popular-series", {
        headers: { "user-agent": "Googlebot/2.1" },
      }),
      env,
    );
    expect(og1.status).toBe(200);
    expect(og2.status).toBe(200);
    expect(og2.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(await og2.text()).toBe("<title>OG Cached</title>");
    expect(upstream).toHaveBeenCalledTimes(1);

    const glb1 = await gateway(new Request(BUNDLE_V2_GLB_URL, { headers: { "sec-fetch-site": "same-origin" } }), env);
    const glb2 = await gateway(new Request(BUNDLE_V2_GLB_URL, { headers: { "sec-fetch-site": "same-origin" } }), env);
    const glb304 = await gateway(
      new Request(BUNDLE_V2_GLB_URL, {
        headers: { "sec-fetch-site": "same-origin", "if-none-match": '"r2-etag"' },
      }),
      env,
    );
    const glbCrossSite = await gateway(
      new Request(BUNDLE_V2_GLB_URL, { headers: { "sec-fetch-site": "cross-site" } }),
      env,
    );
    expect(await glb1.text()).toBe("glb-cached-bytes");
    expect(await glb2.text()).toBe("glb-cached-bytes");
    expect(glb2.headers.get("x-toonstudio-large-asset-source")).toBe("edge-cache");
    expect(glb2.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(glb304.status).toBe(304);
    expect(glbCrossSite.status).toBe(403);
    expect(r2Get).toHaveBeenCalledTimes(1);
  });

  it("expands static snapshot coverage to catalog/titles/authors while failing closed on sensitive subpaths", () => {
    expect(isPublicReadPath("/api/catalog/manifest")).toBe(true);
    expect(isPublicReadPath("/api/catalog/ingest")).toBe(false);
    expect(isPublicReadPath("/api/titles/hero-1")).toBe(true);
    expect(isPublicReadPath("/api/titles/hero-1/reviews")).toBe(false);
    expect(isPublicReadPath("/api/titles/purchase")).toBe(false);
    expect(isPublicReadPath("/api/authors/kim-artist")).toBe(true);
    expect(isPublicReadPath("/api/authors/kim-artist/works")).toBe(false);
    expect(isPublicReadPath("/api/creator/users")).toBe(true);
    expect(isPublicReadPath("/api/creator/users/u-1/profile")).toBe(false);
    expect(isPublicReadPath("/api/creator/challenges")).toBe(true);
    expect(isPublicReadPath("/api/creator/challenges/weekly-1")).toBe(true);
    expect(isPublicReadPath("/api/creator/challenges/weekly-1/entries")).toBe(false);
    expect(isPublicReadPath("/api/learning/youtube/search")).toBe(true);
    expect(isPublicReadPath("/api/creator/marketplace/resources")).toBe(true);
    expect(isPublicReadPath("/api/creator/marketplace/resources/550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isPublicReadPath("/api/creator/marketplace/resources/identity/brush-1")).toBe(true);
    expect(isPublicReadPath("/api/creator/marketplace/resources/history/brush-1")).toBe(true);
    expect(isPublicReadPath("/api/creator/marketplace/resources/mine")).toBe(false);
    expect(isPublicReadPath("/api/creator/marketplace/resources/mine/drafts")).toBe(false);
    expect(isPublicReadPath("/api/creator/marketplace/resources/moderation")).toBe(false);
    expect(isPublicReadPath("/api/creator/marketplace/resources/res-1")).toBe(false);
    expect(isPublicReadPath("/api/integrations/developer-manifest")).toBe(true);
    expect(isPublicReadPath("/api/integrations/catalog")).toBe(false);
    expect(isPublicReadPath("/api/ip-governance/titles/hero-1/trust-seal")).toBe(true);
    expect(isPublicReadPath("/api/kmas/references")).toBe(true);
    expect(isPublicReadPath("/api/creator-resources/providers")).toBe(true);
    expect(isPublicReadPath("/api/creator-resources/search")).toBe(false);
    expect(isPublicReadPath("/api/collaborations/career/gallery")).toBe(false);
    expect(isPublicReadPath("/api/collaborations/career")).toBe(false);
    expect(isPublicReadPath("/api/collaborations/rooms")).toBe(false);
    expect(isPublicReadPath("/api/fortune/capabilities")).toBe(true);
    expect(isPublicReadPath("/api/fortune/calendar")).toBe(true);
    expect(isPublicReadPath("/api/fortune/special-days")).toBe(true);
    expect(isPublicReadPath("/api/fortune/horoscope")).toBe(true);
    expect(isPublicReadPath("/api/fortune/characters")).toBe(true);
    expect(isPublicReadPath("/api/fortune/tarot")).toBe(false);
    expect(isPublicReadPath("/api/fortune/used")).toBe(false);
    expect(isPublicReadPath("/api/fortune/prescription")).toBe(false);
    expect(isPublicReadPath("/api/fortune/source/zodiac")).toBe(false);
    expect(isPublicReadPath("/api/legal/policies")).toBe(true);
    expect(isPublicReadPath("/api/legal/policies/privacy-policy")).toBe(true);
    expect(isPublicReadPath("/api/legal/policies-admin")).toBe(false);
    expect(isPublicReadPath("/api/studio-ai/status")).toBe(true);
    expect(isPublicReadPath("/api/studio-music/status")).toBe(true);
    expect(isPublicReadPath("/api/research/status")).toBe(true);
    expect(isPublicReadPath("/api/community/boards")).toBe(true);
    expect(isPublicReadPath("/api/community/posts")).toBe(true);
    expect(isPublicReadPath("/api/community/cafes")).toBe(true);
    expect(isPublicReadPath("/api/community/posts/post-1")).toBe(false);
    expect(isPublicReadPath("/api/community/cafes/cafe-1")).toBe(false);
    expect(isPublicReadPath("/api/studio-ecosystem/rbac/roles")).toBe(true);
    expect(isPublicReadPath("/api/studio-ecosystem/cafes/posts")).toBe(true);
    expect(isPublicReadPath("/api/studio-ecosystem/plaza/parties")).toBe(true);
    expect(isPublicReadPath("/api/studio-ecosystem/plaza/trust-badges")).toBe(true);
    expect(isPublicReadPath("/api/studio-ecosystem/plaza/messages")).toBe(true);
    expect(isPublicReadPath("/api/studio-ecosystem/plaza/emotes")).toBe(true);
    expect(isPublicReadPath("/api/education/lti/jwks")).toBe(true);
    expect(isPublicReadPath("/api/studio/ai/modes")).toBe(true);
    expect(isPublicReadPath("/api/studio-ai/openai-assist/status")).toBe(true);
    expect(isPublicReadPath("/api/studio/ai/free-quota-status")).toBe(true);
    expect(isPublicReadPath("/api/studio-ecosystem/rbac/assign")).toBe(false);
    expect(isPublicReadPath("/api/studio-ecosystem/events/stream")).toBe(false);
    expect(isPublicReadPath("/api/personal-cloud/status")).toBe(false);
    expect(isPublicReadPath("/api/admin/workspaces/toonstudio")).toBe(false);
    expect(isPublicReadPath("/api/membership/operations/status")).toBe(false);
    expect(isPublicReadPath("/api/studio-realtime/tickets")).toBe(false);
    expect(isPublicReadPath("/api/production/operation-policy")).toBe(false);
    expect(isPublicReadPath("/api/ranking/personal")).toBe(false);

    expect(
      resolveStaticPublicReadSnapshotCandidates(
        new Request("https://www.toonstudio.cloud/api/catalog/manifest"),
        new URL("https://www.toonstudio.cloud/api/catalog/manifest"),
      ),
    ).toEqual(["/data/catalog/manifest.json", "/data/api-read-model/catalog/manifest.json"]);

    expect(
      resolveStaticPublicReadSnapshotCandidates(
        new Request("https://www.toonstudio.cloud/api/titles/hero-1"),
        new URL("https://www.toonstudio.cloud/api/titles/hero-1"),
      ),
    ).toEqual(["/data/api-read-model/titles/hero-1.json", "/data/titles/hero-1.json"]);

    expect(
      resolveStaticPublicReadSnapshotCandidates(
        new Request("https://www.toonstudio.cloud/api/titles/hero-1/reviews"),
        new URL("https://www.toonstudio.cloud/api/titles/hero-1/reviews"),
      ),
    ).toEqual([]);
  });

  it("orders healthy replicas first, short-circuits to static snapshots when all origins open, and supports custom public-read timeout", async () => {
    let nowMs = 1_000_000;
    const hitOrigins: string[] = [];
    const upstream = vi.fn<typeof fetch>(async (input) => {
      const req = input instanceof Request ? input : new Request(String(input));
      const origin = new URL(req.url).origin;
      hitOrigins.push(origin);
      if (origin === "https://replica-a.example.test") {
        return new Response("sleeping", { status: 503 });
      }
      return new Response(JSON.stringify({ ok: true, origin }), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "public, s-maxage=60" },
      });
    });

    const gateway = createCloudflareStaticGateway({
      fetch: upstream,
      cache: createMemoryEdgeCache(),
      now: () => nowMs,
    });
    const replicaEnv = environment({
      PUBLIC_READ_API_ORIGINS: "https://replica-a.example.test,https://replica-b.example.test",
      PUBLIC_READ_CIRCUIT_BREAKER_THRESHOLD: "2",
      PUBLIC_READ_CIRCUIT_BREAKER_COOLDOWN_MS: "15000",
    });

    for (let i = 0; i < 4; i += 1) {
      const res = await gateway(
        new Request(`https://www.toonstudio.cloud/api/titles?q=probe-${i}`, {
          headers: { "cf-ray": `ray-fixed-${i}` },
        }),
        replicaEnv,
      );
      expect(res.status).toBe(200);
    }

    // After replica-a trips threshold=2, healthy replica-b is probed first on attempt 0
    hitOrigins.length = 0;
    for (let i = 0; i < 4; i += 1) {
      const res = await gateway(
        new Request(`https://www.toonstudio.cloud/api/titles?q=after-${i}`),
        replicaEnv,
      );
      expect(res.status).toBe(200);
    }
    expect(hitOrigins).toEqual([
      "https://replica-b.example.test",
      "https://replica-b.example.test",
      "https://replica-b.example.test",
      "https://replica-b.example.test",
    ]);

    // Separate gateway with single sleeping origin opens circuit and bypasses upstream when snapshot exists
    let sleepCalls = 0;
    const sleepUpstream = vi.fn<typeof fetch>(async () => {
      sleepCalls += 1;
      return new Response("sleeping", { status: 429 });
    });
    const sleepGateway = createCloudflareStaticGateway({
      fetch: sleepUpstream,
      cache: createMemoryEdgeCache(),
      now: () => nowMs,
    });
    const sleepEnv = environment({
      PUBLIC_READ_CIRCUIT_BREAKER_THRESHOLD: "2",
      PUBLIC_READ_CIRCUIT_BREAKER_COOLDOWN_MS: "15000",
      ASSETS: {
        fetch: vi.fn(async (req: Request) => {
          const path = new URL(req.url).pathname;
          if (path === "/data/home.json") {
            return new Response(JSON.stringify({ source: "snapshot-fast-path" }), {
              status: 200,
              headers: { "content-type": "application/json" },
            });
          }
          return new Response("<html>SPA</html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }),
      },
    });

    await sleepGateway(new Request("https://www.toonstudio.cloud/api/home"), sleepEnv);
    await sleepGateway(new Request("https://www.toonstudio.cloud/api/home"), sleepEnv);
    expect(sleepCalls).toBe(2);

    // 3rd call hits 0 upstream calls because circuit is open and /data/home.json exists
    const fastFallback = await sleepGateway(new Request("https://www.toonstudio.cloud/api/home"), sleepEnv);
    expect(fastFallback.status).toBe(200);
    expect(fastFallback.headers.get("x-toonstudio-edge-circuit")).toBe("open");
    expect(fastFallback.headers.get("x-toonstudio-edge-fallback")).toBe("static-snapshot");
    expect(sleepCalls).toBe(2);

    // Authenticated request remains fail-closed even when circuit is open
    const authedCall = await sleepGateway(
      new Request("https://www.toonstudio.cloud/api/home", { headers: { cookie: "session=u1" } }),
      sleepEnv,
    );
    expect(authedCall.status).toBe(429);
    expect(sleepCalls).toBe(3);

    // After cooldown expires, upstream is probed again
    nowMs += 16_000;
    await sleepGateway(new Request("https://www.toonstudio.cloud/api/home"), sleepEnv);
    expect(sleepCalls).toBe(4);

    // PUBLIC_READ_UPSTREAM_TIMEOUT_MS override replaces default 7_000 when set
    const customTimeouts: number[] = [];
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
      customTimeouts.push(ms);
      return new AbortController().signal;
    });
    try {
      await sleepGateway(
        new Request("https://www.toonstudio.cloud/api/tags"),
        environment({ PUBLIC_READ_UPSTREAM_TIMEOUT_MS: "2500" }),
      );
      expect(customTimeouts).toEqual([2_500]);
    } finally {
      timeoutSpy.mockRestore();
    }
  });

  it("handles zero-cost edge AI offload via env.AI binding, REST credentials, and stateless creative-assist outage fallback", async () => {
    const aiRun = vi.fn(async () => ({ response: "다듬어진 컷 연출 초안입니다." }));
    const upstream = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input instanceof Request ? input.url : input.toString();
      if (url.startsWith("https://api.cloudflare.com/client/v4/accounts/")) {
        return new Response(JSON.stringify({ success: true, result: { response: "REST 무료 AI 초안입니다." } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("core sleeping", { status: 503 });
    });

    const gateway = createCloudflareStaticGateway({
      fetch: upstream,
      cache: createMemoryEdgeCache(),
      now: () => 1_765_000_000_000,
    });

    const bindingEnv = environment({
      AI: { run: aiRun },
      EDGE_AI_DAILY_LIMIT: "2",
    });

    const statusRes = await gateway(
      new Request("https://www.toonstudio.cloud/api/studio/ai/edge-assist/status"),
      bindingEnv,
    );
    expect(statusRes.status).toBe(200);
    await expect(statusRes.json()).resolves.toMatchObject({
      available: true,
      model: "@cf/google/gemma-4-26b-a4b-it",
      zeroCostOnly: true,
      dailyLimit: 2,
    });

    // Rejects personal/sensitive privacy classification fail-closed
    const privacyBlocked = await gateway(
      new Request("https://www.toonstudio.cloud/api/studio/ai/edge-assist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inputText: "주인공 소개", dataClass: "personal" }),
      }),
      bindingEnv,
    );
    expect(privacyBlocked.status).toBe(403);

    // Rejects non-free paid model overrides fail-closed
    const paidModelBlocked = await gateway(
      new Request("https://www.toonstudio.cloud/api/studio/ai/edge-assist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inputText: "장면 대사 다듬기", model: "gpt-4o" }),
      }),
      bindingEnv,
    );
    expect(paidModelBlocked.status).toBe(403);

    // Direct call via Workers AI binding redacts PII before calling AI.run
    const directRes = await gateway(
      new Request("https://www.toonstudio.cloud/api/studio/ai/edge-assist", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.2" },
        body: JSON.stringify({
          mode: "dialogue-polish",
          inputText: "작가 연락처 writer@example.com 과 010-1234-5678 빼고 대사만 고쳐줘",
        }),
      }),
      bindingEnv,
    );
    expect(directRes.status).toBe(200);
    expect(directRes.headers.get("x-toonstudio-api-lane")).toBe("edge-ai-assist");
    await expect(directRes.json()).resolves.toMatchObject({
      ok: true,
      outputText: "다듬어진 컷 연출 초안입니다.",
      zeroCostOnly: true,
      remainingQuotaToday: 1,
    });
    const aiCallArgs = aiRun.mock.calls[0] as unknown as [string, { messages: { content: string }[] }];
    expect(aiCallArgs[0]).toBe("@cf/google/gemma-4-26b-a4b-it");
    expect(aiCallArgs[1].messages[1]?.content).not.toContain("writer@example.com");
    expect(aiCallArgs[1].messages[1]?.content).toContain("[이메일]");

    // Stateless /api/studio/ai/creative-assist falls back to free Workers AI when Core API returns 503
    const fallbackRes = await gateway(
      new Request("https://www.toonstudio.cloud/api/studio/ai/creative-assist", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.2" },
        body: JSON.stringify({ mode: "logline-hook", inputText: "타임루프 마법학교 로그라인" }),
      }),
      bindingEnv,
    );
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.headers.get("x-toonstudio-edge-fallback")).toBe("edge-ai-workers");
    await expect(fallbackRes.json()).resolves.toMatchObject({
      ok: true,
      fallbackReason: "upstream_status_503",
      remainingQuotaToday: 0,
    });

    // Exceeding daily quota fails closed with 429 (never triggers paid AI)
    const quotaExceeded = await gateway(
      new Request("https://www.toonstudio.cloud/api/studio/ai/edge-assist", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.2" },
        body: JSON.stringify({ inputText: "한도 초과 확인" }),
      }),
      bindingEnv,
    );
    expect(quotaExceeded.status).toBe(429);

    // Authenticated creative-assist and REST credentials preserve fail-closed auth boundary
    const authedCreativeRes = await gateway(
      new Request("https://www.toonstudio.cloud/api/studio/ai/creative-assist", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: "session=member-1" },
        body: JSON.stringify({ mode: "logline-hook", inputText: "인증 요청은 원점 유지" }),
      }),
      environment({
        CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
        CLOUDFLARE_AI_TOKEN: "t".repeat(24),
      }),
    );
    expect(authedCreativeRes.status).toBe(503);

    // REST credentials work on fresh gateway instance for direct /api/studio/ai/edge-assist
    const restGateway = createCloudflareStaticGateway({ fetch: upstream, cache: createMemoryEdgeCache() });
    const restRes = await restGateway(
      new Request("https://www.toonstudio.cloud/api/studio/ai/edge-assist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inputText: "REST 경로 무료 생성" }),
      }),
      environment({
        CLOUDFLARE_ACCOUNT_ID: "b".repeat(32),
        CLOUDFLARE_AI_TOKEN: "tok_" + "x".repeat(24),
      }),
    );
    expect(restRes.status).toBe(200);
    await expect(restRes.json()).resolves.toMatchObject({
      ok: true,
      outputText: "REST 무료 AI 초안입니다.",
    });

    // Sec-Purpose: prefetch requests hitting analytics ingestion skip origin writes with 204
    const prefetchAnalyticsRes = await gateway(
      new Request("https://www.toonstudio.cloud/api/analytics/traffic/page-view", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "sec-purpose": "prefetch",
        },
        body: JSON.stringify({ pathname: "/catalog/demo" }),
      }),
      environment(),
    );
    expect(prefetchAnalyticsRes.status).toBe(204);
    expect(prefetchAnalyticsRes.headers.get("x-toonstudio-analytics-skipped")).toBe("prefetch");
    expect(prefetchAnalyticsRes.headers.get("cache-control")).toBe("no-store, max-age=0");
  });

  it("fans out newly Rust-native public reads across 8 PUBLIC_READ_API_ORIGINS replicas with edge caching and keeps private routes fail-closed", async () => {
    const replicas = Array.from({ length: 8 }, (_, index) => `https://read-${index + 1}.example.test`);
    const attemptedOrigins: string[] = [];
    const privateOrigins: Array<{ pathname: string; origin: string; route: string | null; cookie: string | null }> = [];
    let failFirstReplicaAttempt = true;

    const upstream = vi.fn<typeof fetch>(async (input) => {
      const proxied = input as Request;
      const parsed = new URL(proxied.url);
      const route = proxied.headers.get("x-toonstudio-edge-route");

      if (route !== "public-read") {
        privateOrigins.push({
          pathname: parsed.pathname,
          origin: parsed.origin,
          route,
          cookie: proxied.headers.get("cookie"),
        });
        return new Response(JSON.stringify({ ok: true, private: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      attemptedOrigins.push(parsed.origin);
      if (failFirstReplicaAttempt && proxied.headers.get("x-toonstudio-edge-attempt") === "0") {
        return new Response("replica busy", { status: 503 });
      }
      return new Response(JSON.stringify({ pathname: parsed.pathname, origin: parsed.origin }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "public, max-age=30, s-maxage=60",
        },
      });
    });

    const gateway = createCloudflareStaticGateway({
      fetch: upstream,
      cache: createMemoryEdgeCache(),
    });
    const env = environment({
      PUBLIC_READ_API_ORIGINS: replicas.join(","),
      PLAYGROUND_API_ORIGIN: "https://playground.example.test",
      ADMIN_API_ORIGIN: "https://admin.example.test",
      PUBLIC_READ_CIRCUIT_BREAKER_THRESHOLD: "3",
    });

    const publicEndpoints = [
      ["/api/fortune/capabilities", "s-maxage=300", "stale-while-revalidate=1800"],
      ["/api/fortune/calendar?month=2026-12", "s-maxage=300", "stale-while-revalidate=1800"],
      ["/api/fortune/special-days?month=2026-12", "s-maxage=300", "stale-while-revalidate=1800"],
      ["/api/fortune/horoscope?sign=aries&period=daily", "s-maxage=300", "stale-while-revalidate=1800"],
      ["/api/legal/policies", "s-maxage=300", "stale-while-revalidate=1800"],
      ["/api/studio-ai/status", "s-maxage=30", "stale-while-revalidate=120"],
      ["/api/studio-music/status", "s-maxage=30", "stale-while-revalidate=120"],
      ["/api/research/status", "s-maxage=30", "stale-while-revalidate=120"],
      ["/api/studio-ecosystem/rbac/roles", "s-maxage=1800", "stale-while-revalidate=3600"],
    ] as const;

    for (const [path, expectedSMaxAge, expectedSwr] of publicEndpoints) {
      const beforeAttempts = attemptedOrigins.length;
      const miss = await gateway(new Request(`https://www.toonstudio.cloud${path}`), env);
      expect(miss.status, path).toBe(200);
      expect(miss.headers.get("x-toonstudio-api-lane"), path).toBe("edge-public-read");
      expect(miss.headers.get(EDGE_CACHE_HEADER), path).toBe("MISS");
      expect(miss.headers.get("cache-control"), path).toContain(expectedSMaxAge);
      expect(miss.headers.get("cache-control"), path).toContain(expectedSwr);
      // attempt 0 -> 503 failover -> attempt 1 succeeded on a second distinct read replica
      expect(attemptedOrigins.length - beforeAttempts, path).toBe(2);
      expect(replicas).toContain(attemptedOrigins[beforeAttempts]);
      expect(replicas).toContain(attemptedOrigins[beforeAttempts + 1]);
      expect(attemptedOrigins[beforeAttempts]).not.toBe(attemptedOrigins[beforeAttempts + 1]);

      // Subsequent anonymous request hits edge cache with zero upstream calls
      const afterMissAttempts = attemptedOrigins.length;
      const hit = await gateway(new Request(`https://www.toonstudio.cloud${path}`), env);
      expect(hit.status, path).toBe(200);
      expect(hit.headers.get(EDGE_CACHE_HEADER), path).toBe("HIT");
      expect(attemptedOrigins.length, path).toBe(afterMissAttempts);
    }

    // /api/community/boards·posts·cafes는 social 오리진에서 서빙하되 익명 GET/HEAD는 엣지 공개 읽기 실드로 캐시한다.
    for (const [communityPath, expectedSMaxAge, expectedSwr] of [
      ["/api/community/boards", "s-maxage=600", "stale-while-revalidate=1800"],
      ["/api/community/posts", "s-maxage=120", "stale-while-revalidate=300"],
      ["/api/community/cafes", "s-maxage=120", "stale-while-revalidate=300"],
    ] as const) {
      const communityMiss = await gateway(new Request(`https://www.toonstudio.cloud${communityPath}`), env);
      expect(communityMiss.status, communityPath).toBe(200);
      expect(communityMiss.headers.get("x-toonstudio-api-lane"), communityPath).toBe("edge-public-read");
      expect(communityMiss.headers.get(EDGE_CACHE_HEADER), communityPath).toBe("MISS");
      expect(communityMiss.headers.get("cache-control"), communityPath).toContain(expectedSMaxAge);
      expect(communityMiss.headers.get("cache-control"), communityPath).toContain(expectedSwr);
      const privateBeforeCommunityHit = privateOrigins.length;
      const communityHit = await gateway(new Request(`https://www.toonstudio.cloud${communityPath}`), env);
      expect(communityHit.status, communityPath).toBe(200);
      expect(communityHit.headers.get(EDGE_CACHE_HEADER), communityPath).toBe("HIT");
      expect(privateOrigins.length, communityPath).toBe(privateBeforeCommunityHit);
    }

    failFirstReplicaAttempt = false;

    // Authenticated requests on public-read paths and private sibling routes NEVER hit read replicas or cache
    const privateCases: Array<[string, RequestInit, string, string]> = [
      ["/api/fortune/capabilities", { headers: { cookie: "session=member-1" } }, "https://playground.example.test", "playground"],
      ["/api/community/boards", { headers: { authorization: "Bearer secret" } }, "https://core.example.test", "social"],
      ["/api/community/boards", { headers: { cookie: "session=member-1" } }, "https://core.example.test", "social"],
      ["/api/community/boards", { headers: { "x-session-token": "tok-1" } }, "https://core.example.test", "social"],
      ["/api/community/posts?mine=true", {}, "https://core.example.test", "social"],
      ["/api/community/posts?mine=1", {}, "https://core.example.test", "social"],
      ["/api/community/cafes?mine=true", {}, "https://core.example.test", "social"],
      ["/api/community/posts", { headers: { cookie: "session=member-1" } }, "https://core.example.test", "social"],
      ["/api/community/posts/post-1", {}, "https://core.example.test", "social"],
      ["/api/creator/marketplace/resources/mine", {}, "https://core.example.test", "core"],
      ["/api/creator/marketplace/resources/mine/drafts", {}, "https://core.example.test", "core"],
      ["/api/creator/marketplace/resources/moderation", {}, "https://core.example.test", "core"],
      ["/api/studio-ecosystem/rbac/roles", { headers: { authorization: "Bearer secret" } }, "https://core.example.test", "core"],
      ["/api/studio-ecosystem/rbac/roles", { headers: { cookie: "session=member-1" } }, "https://core.example.test", "core"],
      ["/api/studio-ecosystem/rbac/roles", { headers: { "x-session-token": "tok-1" } }, "https://core.example.test", "core"],
      ["/api/studio-ecosystem/rbac/assign", { method: "POST", body: "{}" }, "https://core.example.test", "core"],
      ["/api/studio-ecosystem/events/stream", {}, "https://core.example.test", "core"],
      ["/api/collaborations/career/gallery", {}, "https://core.example.test", "core"],
      ["/api/collaborations/career/gallery", { headers: { cookie: "session=member-1" } }, "https://core.example.test", "core"],
      ["/api/studio-ai/status", { headers: { authorization: "Bearer token" } }, "https://core.example.test", "core"],
      ["/api/collaborations/career", { headers: { cookie: "session=member-1" } }, "https://core.example.test", "core"],
      ["/api/collaborations/career-confirmations", {}, "https://core.example.test", "core"],
      ["/api/collaborations/teams", {}, "https://core.example.test", "core"],
      ["/api/collaborations/rooms", {}, "https://core.example.test", "core"],
      ["/api/fortune/used", { method: "POST", body: "{}" }, "https://playground.example.test", "playground"],
      ["/api/fortune/tarot", { method: "POST", body: "{}" }, "https://playground.example.test", "playground"],
      ["/api/fortune/prescription", { method: "POST", body: "{}" }, "https://playground.example.test", "playground"],
      ["/api/fortune/source/zodiac", { method: "POST", body: "{}" }, "https://playground.example.test", "playground"],
      ["/api/personal-cloud/status", {}, "https://core.example.test", "core"],
      ["/api/admin/workspaces/toonstudio", {}, "https://admin.example.test", "admin"],
      ["/api/membership/operations/status", {}, "https://core.example.test", "core"],
      ["/api/studio-realtime/tickets", { method: "POST", body: "{}" }, "https://core.example.test", "core"],
    ];

    const replicaCallsBeforePrivate = attemptedOrigins.length;
    for (const [path, init, expectedOrigin, expectedRoute] of privateCases) {
      privateOrigins.length = 0;
      const res = await gateway(new Request(`https://www.toonstudio.cloud${path}`, init), env);
      expect(res.status, path).toBe(200);
      expect(res.headers.get(EDGE_CACHE_HEADER), path).toBe("BYPASS");
      expect(res.headers.get("cache-control"), path).toBe("private, no-store");
      expect(privateOrigins, path).toHaveLength(1);
      expect(privateOrigins[0]?.origin, path).toBe(expectedOrigin);
      expect(privateOrigins[0]?.route, path).toBe(expectedRoute);
      if (init.headers && "cookie" in init.headers) {
        expect(privateOrigins[0]?.cookie, path).toBe("session=member-1");
      }
    }
    expect(attemptedOrigins.length).toBe(replicaCallsBeforePrivate);
  });

  it("strips proxy-cookie, x-api-key, x-id-token, cf-access-jwt-assertion, x-auth-*, and forwarded auth headers symmetrically on public-read and public OG requests (L-8)", async () => {
    const sensitiveHeaders: Record<string, string> = {
      authorization: "Bearer top-secret",
      "proxy-authorization": "Basic c2VjcmV0",
      cookie: "session=secret",
      "proxy-cookie": "proxy-session=secret",
      "x-api-key": "sk-secret-key",
      "x-id-token": "id-token-jwt",
      "cf-access-jwt-assertion": "cf-access-jwt",
      "x-studio-3d-provider-key": "byok-3d-secret",
      "x-motion-api-key": "byok-motion-secret",
      "x-auth-token": "auth-tok",
      "x-auth-signature": "sig-123",
      "x-session-token": "sess-123",
      "x-user-id": "user-1",
      "x-admin-role": "superadmin",
      "x-csrf-token": "csrf-1",
      "x-forwarded-user": "alice",
      "x-authorization-bearer": "nested-bearer",
      accept: "application/json",
    };

    const publicReadReq = createUpstreamApiRequest(
      new Request("https://www.toonstudio.cloud/api/titles?genre=action", {
        headers: sensitiveHeaders,
      }),
      new URL("https://read-1.example.test"),
      "public-read",
      0,
    );
    for (const key of Object.keys(sensitiveHeaders)) {
      if (key === "accept") continue;
      expect(publicReadReq.headers.get(key), key).toBeNull();
    }
    expect(publicReadReq.headers.get("accept")).toBe("application/json");

    const captured: Request[] = [];
    const upstream = vi.fn<typeof fetch>(async (req) => {
      captured.push(req as Request);
      return new Response("og-html", { status: 200 });
    });
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const ogRes = await gateway(
      new Request("https://www.toonstudio.cloud/ranking", {
        headers: {
          ...sensitiveHeaders,
          "user-agent": "Googlebot/2.1",
        },
      }),
      environment(),
    );
    expect(ogRes.status).toBe(200);
    expect(captured).toHaveLength(1);
    for (const key of Object.keys(sensitiveHeaders)) {
      if (key === "accept") continue;
      expect(captured[0]!.headers.get(key), `og:${key}`).toBeNull();
    }
  });

  it("canonicalizes case, percent-encoding, and malformed escapes fail-closed before routing public-read replicas (H3)", async () => {
    const routed: Array<{ readonly path: string; readonly host: string; readonly route: string | null; readonly lane: string | null }> = [];
    const upstream = vi.fn<typeof fetch>(async (req) => {
      const proxied = req as Request;
      const url = new URL(proxied.url);
      routed.push({
        path: url.pathname,
        host: url.host,
        route: proxied.headers.get("x-toonstudio-edge-route"),
        lane: proxied.headers.get("x-toonstudio-api-lane"),
      });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "public, s-maxage=60" },
      });
    });
    const gateway = createCloudflareStaticGateway({ fetch: upstream, cache: createMemoryEdgeCache() });
    const env = environment({
      CORE_API_ORIGIN: "https://core.example.test",
      PUBLIC_READ_API_ORIGINS: "https://read-replica.example.test",
    });

    // Mixed-case valid public single-segment slug still uses public-read replica
    const validRes = await gateway(new Request("https://www.toonstudio.cloud/api/titles/Webtoon-1"), env);
    expect(validRes.status).toBe(200);
    expect(routed[0]).toEqual({
      path: "/api/titles/Webtoon-1",
      host: "read-replica.example.test",
      route: "public-read",
      lane: "edge-public-read",
    });

    const bypassVectors = [
      "/api/titles/Purchase",
      "/api/titles/%70urchase",
      "/api/titles/Entitlements",
      "/api/catalog/Personal",
      "/api/catalog/%70ersonal",
      "/api/catalog/Bookmarks",
      "/api/catalog/Admin",
      "/api/ranking/Personal",
      "/api/rankings/%70ersonal",
      "/api/creator/marketplace/resources/MINE",
      "/api/creator/marketplace/resources/%6dine",
      "/api/titles/%ZZ",
    ];

    routed.length = 0;
    for (const path of bypassVectors) {
      const res = await gateway(new Request(`https://www.toonstudio.cloud${path}`), env);
      expect(res.status, path).toBe(200);
      expect(res.headers.get(EDGE_CACHE_HEADER), path).toBe("BYPASS");
    }

    expect(routed).toHaveLength(bypassVectors.length);
    for (const entry of routed) {
      expect(entry.host, entry.path).toBe("core.example.test");
      expect(entry.route, entry.path).toBe("core");
      expect(entry.lane, entry.path).toBe("core-stateful-onpod");
    }
  });
});
