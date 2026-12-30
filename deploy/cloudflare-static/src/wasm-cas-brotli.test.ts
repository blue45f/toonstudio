import { describe, expect, it, vi } from "vitest";

import { createMemoryEdgeCache } from "../edge-cache-coalescer.mjs";

import { acceptsBrotli, getR2InFlightBytesForTests, resetR2EdgeCacheStateForTests } from "./r2-edge-cache";

import { createCloudflareStaticGateway, type CloudflareStaticEnv, type R2ObjectBodyBinding } from "./index";

const ORIGIN = "https://www.toonstudio.cloud";
const WASM_SHA = "c".repeat(64);
const WASM_PATH = `/assets/studio/wasm-cas/${WASM_SHA}.wasm`;
const WASM_KEY = `assets/studio/wasm-cas/${WASM_SHA}.wasm`;
const RAW_BYTES = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x41, 0x42]);
const BR_BYTES = new Uint8Array([0x1b, 0x09, 0x00, 0x00, 0x61, 0x73]);

function makeR2Object(
  bytes: Uint8Array,
  etag: string,
  range?: { readonly offset: number; readonly length: number },
): R2ObjectBodyBinding {
  const slice = range ? bytes.subarray(range.offset, range.offset + range.length) : bytes;
  return {
    size: bytes.byteLength,
    httpEtag: etag,
    range,
    body: new Response(new Uint8Array(slice).buffer).body!,
    writeHttpMetadata(headers) {
      headers.set("content-disposition", "inline");
    },
  };
}
function setupGateway(options: { readonly includeBrotli?: boolean; readonly withEdgeCache?: boolean } = {}) {
  resetR2EdgeCacheStateForTests();
  const edgeCache = options.withEdgeCache ? createMemoryEdgeCache() : undefined;
  const get = vi.fn(async (key: string, opts?: { readonly range?: Headers }) => {
    if (key === `${WASM_KEY}.br`) {
      return options.includeBrotli !== false ? makeR2Object(BR_BYTES, `"${WASM_SHA}"`) : null;
    }
    if (key === WASM_KEY) {
      if (opts?.range?.get("range") === "bytes=0-3") {
        return makeR2Object(RAW_BYTES, `"${WASM_SHA}"`, { offset: 0, length: 4 });
      }
      return makeR2Object(RAW_BYTES, `"${WASM_SHA}"`);
    }
    return null;
  });
  const head = vi.fn(async (key: string) => {
    if (key === `${WASM_KEY}.br`) {
      return options.includeBrotli !== false ? { size: BR_BYTES.byteLength, httpEtag: `"${WASM_SHA}"`, writeHttpMetadata() {} } : null;
    }
    if (key === WASM_KEY) {
      return { size: RAW_BYTES.byteLength, httpEtag: `"${WASM_SHA}"`, writeHttpMetadata() {} };
    }
    return null;
  });
  const env: CloudflareStaticEnv = {
    ASSETS: { fetch: vi.fn(async () => new Response("unexpected", { status: 500 })) },
    LARGE_ASSETS: { get, head },
  };
  const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache: edgeCache });
  return { gateway, env, get, head, edgeCache };
}

describe("acceptsBrotli", () => {
  it("accept-encoding 토큰과 q=0 거부를 정확히 판정한다", () => {
    expect(acceptsBrotli("gzip, deflate, br, zstd")).toBe(true);
    expect(acceptsBrotli("br;q=0.8")).toBe(true);
    expect(acceptsBrotli("BR; q=1.0")).toBe(true);
    expect(acceptsBrotli("br;q=0")).toBe(false);
    expect(acceptsBrotli("br ; q=0.000, gzip;q=1")).toBe(false);
    expect(acceptsBrotli("gzip, deflate")).toBe(false);
    expect(acceptsBrotli("identity")).toBe(false);
    expect(acceptsBrotli("")).toBe(false);
    expect(acceptsBrotli(null)).toBe(false);
  });
});
describe("WASM CAS R2 .wasm.br 사전 압축 전달", () => {
  it("Accept-Encoding: br 요청 시 .br 사이드카를 encodeBody: manual과 -br ETag로 서빙하고 전용 엣지 캐시·304를 지원한다", async () => {
    const { gateway, env, get, edgeCache } = setupGateway({ withEdgeCache: true });
    const observedEncodeBody: Array<unknown> = [];
    const OriginalResponse = globalThis.Response;
    globalThis.Response = class extends OriginalResponse {
      constructor(body?: BodyInit | null, init?: ResponseInit & { readonly encodeBody?: string }) {
        super(body, init);
        if (init?.headers && new Headers(init.headers).get("x-toonstudio-wasm-cas-encoding") === "br" && this.status === 200) {
          observedEncodeBody.push(init.encodeBody);
        }
      }
    } as typeof Response;
    try {
      const first = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, {
        headers: { "accept-encoding": "gzip, deflate, br" },
      }), env);
      expect(first.status).toBe(200);
      expect(first.headers.get("content-encoding")).toBe("br");
      expect(first.headers.get("vary")).toBe("Accept-Encoding");
      expect(first.headers.get("etag")).toBe(`"${WASM_SHA}-br"`);
      expect(first.headers.get("x-toonstudio-wasm-cas-encoding")).toBe("br");
      expect(first.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
      expect(new Uint8Array(await first.arrayBuffer())).toEqual(BR_BYTES);
      expect(get).toHaveBeenCalledTimes(1);
      expect(get).toHaveBeenCalledWith(`${WASM_KEY}.br`);
      expect(first.headers.get("cloudflare-cdn-cache-control")).toBeNull();
      expect(observedEncodeBody.length).toBeGreaterThan(0);
      expect(observedEncodeBody.every((mode) => mode === "manual")).toBe(true);

      const cachedBr = await edgeCache!.match(new Request(`${ORIGIN}/__r2-edge-cache/${WASM_KEY}.manual-br`));
      expect(cachedBr).toBeDefined();
      expect(await edgeCache!.match(new Request(`${ORIGIN}/__r2-edge-cache/${WASM_KEY}`))).toBeUndefined();

      const second = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, {
        headers: { "accept-encoding": "br" },
      }), env);
      expect(second.status).toBe(200);
      expect(second.headers.get("x-toonstudio-large-asset-source")).toBe("edge-cache");
      expect(second.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
      expect(second.headers.get("content-encoding")).toBe("br");
      expect(second.headers.get("vary")).toBe("Accept-Encoding");
      expect(second.headers.get("etag")).toBe(`"${WASM_SHA}-br"`);
      expect(second.headers.get("cloudflare-cdn-cache-control")).toBeNull();
      expect(get).toHaveBeenCalledTimes(1);
      expect(observedEncodeBody.length).toBeGreaterThan(1);
      expect(observedEncodeBody.every((mode) => mode === "manual")).toBe(true);

      const notModified = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, {
        headers: { "accept-encoding": "br", "if-none-match": `"${WASM_SHA}-br"` },
      }), env);
      expect(notModified.status).toBe(304);
      expect(await notModified.text()).toBe("");
      expect(notModified.headers.get("etag")).toBe(`"${WASM_SHA}-br"`);

      const { gateway: r2OnlyGateway, env: r2OnlyEnv, get: r2OnlyGet, head: r2OnlyHead } = setupGateway({ withEdgeCache: false });
      const r2NotModified = await r2OnlyGateway(new Request(`${ORIGIN}${WASM_PATH}`, {
        headers: { "accept-encoding": "br", "if-none-match": `"${WASM_SHA}-br"` },
      }), r2OnlyEnv);
      expect(r2NotModified.status).toBe(304);
      expect(await r2NotModified.text()).toBe("");
      expect(r2OnlyHead).toHaveBeenCalledWith(`${WASM_KEY}.br`);
      expect(r2OnlyGet).not.toHaveBeenCalled();

      const mismatchEtag = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, {
        headers: { "accept-encoding": "br", "if-none-match": `"${WASM_SHA}"` },
      }), env);
      expect(mismatchEtag.status).toBe(200);
    } finally {
      globalThis.Response = OriginalResponse;
    }
  });

  it(".br 사이드카가 R2에 없으면 원본 .wasm으로 무중단 폴백하고 Vary: Accept-Encoding을 유지한다", async () => {
    const { gateway, env, get } = setupGateway({ includeBrotli: false, withEdgeCache: true });
    const response = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, {
      headers: { "accept-encoding": "gzip, br" },
    }), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("x-toonstudio-wasm-cas-encoding")).toBeNull();
    expect(response.headers.get("cloudflare-cdn-cache-control")).toBeNull();
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(response.headers.get("etag")).toBe(`"${WASM_SHA}"`);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(RAW_BYTES);
    expect(get).toHaveBeenNthCalledWith(1, `${WASM_KEY}.br`);
    expect(get).toHaveBeenNthCalledWith(2, WASM_KEY, undefined);
  });

  it("Accept-Encoding: identity 요청은 .br 프로브 없이 원본 .wasm을 반환한다", async () => {
    const { gateway, env, get } = setupGateway({ includeBrotli: true, withEdgeCache: true });
    const response = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, {
      headers: { "accept-encoding": "identity" },
    }), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("cloudflare-cdn-cache-control")).toBeNull();
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(RAW_BYTES);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(WASM_KEY, undefined);
  });

  it("인코딩 표식이 잘못된 캐시를 소비하지 않고 정확한 R2 변형으로 복구한다", async () => {
    const { gateway, env, get, edgeCache } = setupGateway({ withEdgeCache: true });
    await edgeCache!.put(new Request(`${ORIGIN}/__r2-edge-cache/${WASM_KEY}`), new Response(BR_BYTES, {
      headers: { "content-type": "application/wasm", "x-toonstudio-wasm-cas-encoding": "br" },
    }));
    await edgeCache!.put(new Request(`${ORIGIN}/__r2-edge-cache/${WASM_KEY}.manual-br`), new Response(BR_BYTES, {
      headers: { "content-type": "application/wasm", "x-toonstudio-wasm-cas-encoding": "br" },
    }));
    const raw = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "identity" } }), env);
    expect(raw.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(raw.headers.get("content-encoding")).toBeNull();
    expect(raw.headers.get("cache-control")).toContain("no-transform");
    expect(new Uint8Array(await raw.arrayBuffer())).toEqual(RAW_BYTES);
    const br = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "br" } }), env);
    expect(br.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(br.headers.get("content-encoding")).toBe("br");
    expect(br.headers.get("cache-control")).toContain("no-transform");
    expect(new Uint8Array(await br.arrayBuffer())).toEqual(BR_BYTES);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("Range 요청은 Accept-Encoding: br이 있어도 원본 .wasm 206을 반환한다", async () => {
    const { gateway, env, get } = setupGateway({ includeBrotli: true });
    const response = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, {
      headers: { "accept-encoding": "br", range: "bytes=0-3" },
    }), env);
    expect(response.status).toBe(206);
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("cloudflare-cdn-cache-control")).toBeNull();
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(response.headers.get("content-range")).toBe(`bytes 0-3/${RAW_BYTES.byteLength}`);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(RAW_BYTES.subarray(0, 4));
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0]?.[0]).toBe(WASM_KEY);
  });

  it("304 응답 시 열린 R2·엣지캐시 스트림을 누수 없이 취소한다", async () => {
    const cancelSpy = vi.fn(async () => undefined);
    const makeSpyStream = () => ({ cancel: cancelSpy }) as unknown as ReadableStream<Uint8Array>;
    const edgeCache = createMemoryEdgeCache();
    const cacheKey = new Request(`${ORIGIN}/__r2-edge-cache/${WASM_KEY}.manual-br`);
    await edgeCache.put(cacheKey, new Response(BR_BYTES, {
      status: 200,
      headers: { "content-type": "application/wasm", "content-encoding": "br", "x-toonstudio-wasm-cas-encoding": "br", etag: `"${WASM_SHA}-br"` },
    }));
    const matchSpy = vi.spyOn(edgeCache, "match").mockResolvedValueOnce({
      status: 200,
      statusText: "OK",
      headers: new Headers({ "content-type": "application/wasm", "content-encoding": "br", "x-toonstudio-wasm-cas-encoding": "br", etag: `"${WASM_SHA}-br"` }),
      body: makeSpyStream(),
    } as Response);

    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache: edgeCache });
    const cache304 = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, {
      headers: { "accept-encoding": "br", "if-none-match": `"${WASM_SHA}-br"` },
    }), {
      ASSETS: { fetch: vi.fn<typeof fetch>() },
      LARGE_ASSETS: { get: vi.fn(async () => null), head: vi.fn(async () => null) },
    });
    expect(cache304.status).toBe(304);
    expect(matchSpy).toHaveBeenCalledOnce();
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    const getSpy = vi.fn(async () => ({
      size: RAW_BYTES.byteLength,
      httpEtag: `"${WASM_SHA}"`,
      body: makeSpyStream(),
      writeHttpMetadata() {},
    }));
    const r2FallbackGateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>() });
    const r2304 = await r2FallbackGateway(new Request(`${ORIGIN}${WASM_PATH}`, {
      headers: { "accept-encoding": "identity", "if-none-match": `"${WASM_SHA}"` },
    }), {
      ASSETS: { fetch: vi.fn<typeof fetch>() },
      LARGE_ASSETS: { get: getSpy } as unknown as CloudflareStaticEnv["LARGE_ASSETS"],
    });
    expect(r2304.status).toBe(304);
    expect(cancelSpy).toHaveBeenCalledTimes(2);
  });

  it("누락된 .wasm.br 사이드카를 음수 캐시해 반복 Brotli 요청이 R2 HEAD/GET을 다시 치지 않는다", async () => {
    const { gateway, env, get, head } = setupGateway({ includeBrotli: false, withEdgeCache: true });
    const first = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, {
      headers: { "accept-encoding": "br" },
    }), env);
    expect(first.status).toBe(200);
    expect(first.headers.get("content-encoding")).toBeNull();
    expect(get).toHaveBeenCalledWith(`${WASM_KEY}.br`);
    expect(get).toHaveBeenCalledWith(WASM_KEY, undefined);

    const brGetCountAfterFirst = get.mock.calls.filter(([k]) => k === `${WASM_KEY}.br`).length;
    const brHeadCountAfterFirst = head.mock.calls.filter(([k]) => k === `${WASM_KEY}.br`).length;
    expect(brGetCountAfterFirst).toBe(1);

    const second = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, {
      headers: { "accept-encoding": "br" },
    }), env);
    expect(second.status).toBe(200);
    expect(second.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(get.mock.calls.filter(([k]) => k === `${WASM_KEY}.br`)).toHaveLength(brGetCountAfterFirst);
    expect(head.mock.calls.filter(([k]) => k === `${WASM_KEY}.br`)).toHaveLength(brHeadCountAfterFirst);
  });

  it("음수 Brotli 캐시는 RELEASE_SHA별로 분리되고 5분 TTL 이후 다시 탐색한다", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-26T00:00:00Z"));
      const { gateway, env, get } = setupGateway({ includeBrotli: false, withEdgeCache: false });
      const releaseA = { ...env, RELEASE_SHA: "a".repeat(40) };
      const releaseB = { ...env, RELEASE_SHA: "b".repeat(40) };

      await gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "br" } }), releaseA);
      await gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "br" } }), releaseA);
      expect(get.mock.calls.filter(([k]) => k === `${WASM_KEY}.br`)).toHaveLength(1);

      await gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "br" } }), releaseB);
      expect(get.mock.calls.filter(([k]) => k === `${WASM_KEY}.br`)).toHaveLength(2);

      vi.advanceTimersByTime(5 * 60 * 1000 + 1);
      await gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "br" } }), releaseA);
      expect(get.mock.calls.filter(([k]) => k === `${WASM_KEY}.br`)).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("실제 caches.default처럼 CDN no-store·s-maxage=0을 거부하는 저장소에서도 .br과 원본이 엣지 캐시 HIT된다", async () => {
    resetR2EdgeCacheStateForTests();
    const backing = createMemoryEdgeCache();
    const strictEdgeCache = {
      match: (req: Request) => backing.match(req),
      delete: (req: Request) => backing.delete ? backing.delete(req) : Promise.resolve(false),
      async put(req: Request, res: Response) {
        const cfCdnCc = res.headers.get("cloudflare-cdn-cache-control")?.toLowerCase() ?? "";
        const cdnCc = res.headers.get("cdn-cache-control")?.toLowerCase() ?? "";
        const cc = res.headers.get("cache-control")?.toLowerCase() ?? "";
        if (/\bno-store\b/u.test(cfCdnCc) || /\bno-store\b/u.test(cdnCc) || /\bno-store\b/u.test(cc) || /\bs-maxage=0\b/u.test(cc)) {
          return;
        }
        await backing.put(req, res);
      },
    };
    const get = vi.fn(async (key: string) => {
      if (key === `${WASM_KEY}.br`) return makeR2Object(BR_BYTES, `"${WASM_SHA}"`);
      if (key === WASM_KEY) return makeR2Object(RAW_BYTES, `"${WASM_SHA}"`);
      return null;
    });
    const env: CloudflareStaticEnv = {
      ASSETS: { fetch: vi.fn(async () => new Response("unexpected", { status: 500 })) },
      LARGE_ASSETS: { get, head: vi.fn(async () => null) },
    };
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache: strictEdgeCache });

    const brFirst = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "br" } }), env);
    expect(brFirst.status).toBe(200);
    expect(brFirst.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(brFirst.headers.get("cloudflare-cdn-cache-control")).toBeNull();
    expect(brFirst.headers.get("cache-control")).toBe("public, max-age=31536000, immutable, no-transform");
    expect(brFirst.headers.get("content-encoding")).toBe("br");
    expect(brFirst.headers.get("vary")).toBe("Accept-Encoding");
    expect(new Uint8Array(await brFirst.arrayBuffer())).toEqual(BR_BYTES);

    const brSecond = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "br" } }), env);
    expect(brSecond.status).toBe(200);
    expect(brSecond.headers.get("x-toonstudio-large-asset-source")).toBe("edge-cache");
    expect(brSecond.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(brSecond.headers.get("cloudflare-cdn-cache-control")).toBeNull();
    expect(brSecond.headers.get("content-encoding")).toBe("br");
    expect(brSecond.headers.get("cache-control")).toContain("no-transform");
    expect(brSecond.headers.get("vary")).toBe("Accept-Encoding");
    expect(new Uint8Array(await brSecond.arrayBuffer())).toEqual(BR_BYTES);
    expect(get).toHaveBeenCalledTimes(1);

    const rawFirst = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "identity" } }), env);
    expect(rawFirst.status).toBe(200);
    expect(rawFirst.headers.get("x-toonstudio-large-asset-source")).toBe("r2");
    expect(rawFirst.headers.get("cloudflare-cdn-cache-control")).toBeNull();
    expect(new Uint8Array(await rawFirst.arrayBuffer())).toEqual(RAW_BYTES);

    const rawSecond = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "identity" } }), env);
    expect(rawSecond.status).toBe(200);
    expect(rawSecond.headers.get("x-toonstudio-large-asset-source")).toBe("edge-cache");
    expect(rawSecond.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(rawSecond.headers.get("cloudflare-cdn-cache-control")).toBeNull();
    expect(rawSecond.headers.get("cache-control")).toContain("no-transform");
    expect(new Uint8Array(await rawSecond.arrayBuffer())).toEqual(RAW_BYTES);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("콜드 미스 단일 버퍼·클론 경로가 ArrayBuffer.slice 복사 없이 리더·팔로워·비동기 캐시 쓰기 본문을 보존한다", async () => {
    resetR2EdgeCacheStateForTests();
    const payloadSize = 64 * 1024;
    const brPayload = Uint8Array.from({ length: payloadSize }, (_, i) => (i * 31) % 251);
    const rawPayload = Uint8Array.from({ length: payloadSize }, (_, i) => (i * 17) % 239);
    const pendingWrites: Promise<unknown>[] = [];
    const storedBytes = new Map<string, Uint8Array>();
    const cache = {
      match: async () => undefined,
      async put(req: Request, res: Response) {
        await Promise.resolve();
        storedBytes.set(req.url, new Uint8Array(await res.arrayBuffer()));
      },
    };
    const ctx = { waitUntil: (promise: Promise<unknown>) => { pendingWrites.push(promise); } };
    let releaseBr!: () => void;
    let releaseRaw!: () => void;
    const brGate = new Promise<void>((resolve) => { releaseBr = resolve; });
    const rawGate = new Promise<void>((resolve) => { releaseRaw = resolve; });
    const get = vi.fn(async (key: string) => {
      if (key === `${WASM_KEY}.br`) {
        await brGate;
        return makeR2Object(brPayload, `"${WASM_SHA}"`);
      }
      if (key === WASM_KEY) {
        await rawGate;
        return makeR2Object(rawPayload, `"${WASM_SHA}"`);
      }
      return null;
    });
    const env: CloudflareStaticEnv = {
      ASSETS: { fetch: vi.fn(async () => new Response("unexpected", { status: 500 })) },
      LARGE_ASSETS: { get, head: vi.fn(async () => null) },
    };
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache });
    const sliceSpy = vi.spyOn(ArrayBuffer.prototype, "slice");

    try {
      const brLeader = gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "br" } }), env, ctx);
      const brFollower = gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "br" } }), env, ctx);
      releaseBr();
      const [brRes1, brRes2] = await Promise.all([brLeader, brFollower]);

      const rawLeader = gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "identity" } }), env, ctx);
      const rawFollower = gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "identity" } }), env, ctx);
      releaseRaw();
      const [rawRes1, rawRes2] = await Promise.all([rawLeader, rawFollower]);

      expect(new Uint8Array(await brRes1.arrayBuffer())).toEqual(brPayload);
      expect(new Uint8Array(await brRes2.arrayBuffer())).toEqual(brPayload);
      expect(new Uint8Array(await rawRes1.arrayBuffer())).toEqual(rawPayload);
      expect(new Uint8Array(await rawRes2.arrayBuffer())).toEqual(rawPayload);
      await Promise.all(pendingWrites);

      expect(storedBytes.get(`${ORIGIN}/__r2-edge-cache/${WASM_KEY}.manual-br`)).toEqual(brPayload);
      expect(storedBytes.get(`${ORIGIN}/__r2-edge-cache/${WASM_KEY}`)).toEqual(rawPayload);
      expect(get).toHaveBeenCalledTimes(2);
      const largeSlices = sliceSpy.mock.instances.filter((instance) => (instance as ArrayBuffer).byteLength >= payloadSize);
      expect(largeSlices).toHaveLength(0);
    } finally {
      sliceSpy.mockRestore();
    }
  });

  it("matchR2EdgeCache HIT는 중복 withManualBodyEncoding 래핑 없이 encodeBody: manual과 Vary: Accept-Encoding을 유지한다", async () => {
    const { gateway, env } = setupGateway({ withEdgeCache: true });
    const first = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "br" } }), env);
    expect((await first.arrayBuffer()).byteLength).toBe(BR_BYTES.byteLength);

    const OriginalResponse = globalThis.Response;
    const hitConstructions: Array<{
      readonly encodeBody: unknown;
      readonly vary: string | null;
      readonly assetLane: string | null;
    }> = [];
    globalThis.Response = class extends OriginalResponse {
      constructor(body?: BodyInit | null, init?: ResponseInit & { readonly encodeBody?: string }) {
        super(body, init);
        const headers = init?.headers ? new Headers(init.headers) : null;
        if (headers?.get("x-toonstudio-edge-cache") === "HIT" && headers.get("x-toonstudio-wasm-cas-encoding") === "br") {
          hitConstructions.push({
            encodeBody: init?.encodeBody,
            vary: headers.get("vary"),
            assetLane: headers.get("x-toonstudio-asset-lane"),
          });
        }
      }
    } as typeof Response;

    try {
      const hit = await gateway(new Request(`${ORIGIN}${WASM_PATH}`, { headers: { "accept-encoding": "br" } }), env);
      expect(hit.status).toBe(200);
      expect(hit.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
      expect(hit.headers.get("content-encoding")).toBe("br");
      expect(hit.headers.get("vary")).toBe("Accept-Encoding");
      expect(new Uint8Array(await hit.arrayBuffer())).toEqual(BR_BYTES);
      // 1 in matchR2EdgeCache + 1 in withSecurityHeaders + 1 in withAssetLaneHeader (no extra withManualBodyEncoding).
      expect(hitConstructions).toEqual([
        { encodeBody: "manual", vary: "Accept-Encoding", assetLane: null },
        { encodeBody: "manual", vary: "Accept-Encoding", assetLane: null },
        { encodeBody: "manual", vary: "Accept-Encoding", assetLane: "r2-primary" },
      ]);
    } finally {
      globalThis.Response = OriginalResponse;
    }
  });

  it("동시 .br 미스 합계가 24 MiB를 넘으면 스트리밍 전환하고 예외 뒤에도 예약 바이트가 0으로 복구된다", async () => {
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
            controller.error(new Error("r2-br-stream-boom"));
            return;
          }
          controller.enqueue(payload);
          controller.close();
        },
      });
      return {
        size: FOUR_MIB,
        httpEtag: etag,
        body,
        writeHttpMetadata() {},
      };
    };

    const get = vi.fn(async (key: string) => {
      const next = (getCounts.get(key) ?? 0) + 1;
      getCounts.set(key, next);
      if (key.endsWith("f".repeat(64) + ".wasm.br")) {
        return makeGatedObject(`"boom"`, true);
      }
      if (key.endsWith("a".repeat(64) + ".wasm.br")) {
        return makeR2Object(new Uint8Array([1, 2, 3]), `"recovered"`);
      }
      return makeGatedObject(`"${key}"`, false);
    });
    const env: CloudflareStaticEnv = {
      ASSETS: { fetch: vi.fn(async () => new Response("unexpected", { status: 500 })) },
      LARGE_ASSETS: { get, head: vi.fn(async () => null) },
    };
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(), cache });
    const brReq = (hex: string) => gateway(
      new Request(`${ORIGIN}/assets/studio/wasm-cas/${hex.repeat(64)}.wasm`, { headers: { "accept-encoding": "br" } }),
      env,
    );

    const leaders = ["0", "1", "2", "3", "4", "5"].map((h) => brReq(h));
    await sixReading;
    // ReadableStream start()는 LARGE_ASSETS.get 반환 전 동기 실행되므로 6번째 예약까지 한 턴 양보한다.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getR2InFlightBytesForTests()).toBe(6 * FOUR_MIB);

    // 7번째 키는 워터마크 도달 상태이므로 코얼레싱 없이 리더·팔로워가 각각 R2에서 스트리밍한다.
    const seventhA = brReq("6");
    const seventhB = brReq("6");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getCounts.get(`assets/studio/wasm-cas/${"6".repeat(64)}.wasm.br`)).toBe(2);

    while (gates.length > 0) gates.shift()!();
    const responses = await Promise.all([...leaders, seventhA, seventhB]);
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect((await res.arrayBuffer()).byteLength).toBe(FOUR_MIB);
    }
    expect(getR2InFlightBytesForTests()).toBe(0);

    // 스트림 예외 발생 후에도 예약 바이트가 0으로 복구되어 다음 요청이 정상 코얼레싱된다.
    const failing = brReq("f");
    await new Promise((resolve) => setTimeout(resolve, 0));
    while (gates.length > 0) gates.shift()!();
    expect((await failing).status).toBe(404);
    expect(getR2InFlightBytesForTests()).toBe(0);

    const recA = brReq("a");
    const recB = brReq("a");
    const [resA, resB] = await Promise.all([recA, recB]);
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    expect(getCounts.get(`assets/studio/wasm-cas/${"a".repeat(64)}.wasm.br`)).toBe(1);
    expect(getR2InFlightBytesForTests()).toBe(0);
  });
});
