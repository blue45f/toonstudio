/** Runs the real worker against in-memory ServiceWorker globals. */
import { randomUUID, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import bundleRelease from "../../domains/creator/bg3d/studio-bg3d-bundle-release.generated.json";
import { releaseFixture } from "../../domains/creator/bg3d/studio-bg3d-bundle-release.test-fixture";
import { loadStudioBg3dBundleDeployAvailability, loadStudioBg3dBundleThemePacks } from "../../domains/creator/bg3d/studio-bg3d-bundle-theme-packs";
import type { StudioServiceWorkerRequestFacts } from "./studio-service-worker-policy";

const ORIGIN = "https://toonstudio.test";
const BUILD_ID = "testbuild001";
const PRECACHE = `toonstudio-sw-precache-v5-${BUILD_ID}`;
const MANIFEST = {
  buildId: BUILD_ID, shellUrls: ["/", "/studio"],
  criticalUrls: [
    "/assets/index-abc.js",
    "/assets/index-abc.css",
    "/bootstrap-compat.js",
    "/offline-draw/bootstrap.js",
  ],
  warmUrls: ["/i18n/studio/mainMenu/ko.json"],
  offlineUrls: ["/assets/pen-def.js"],
};
interface Listener { (event: Record<string, unknown>): void }

function createCacheStorage() {
  const stores = new Map<string, Map<string, Response>>();
  const keyOf = (target: Request | string): string => new URL(typeof target === "string" ? target : target.url, ORIGIN).href;
  const storeOf = (name: string): Map<string, Response> => {
    const existing = stores.get(name);
    if (existing) return existing;
    const created = new Map<string, Response>(); stores.set(name, created); return created;
  };
  const openCache = (name: string) => {
    const store = storeOf(name);
    return {
      put: async (target: Request | string, response: Response) => { store.set(keyOf(target), response); },
      add: async (target: Request | string) => {
        const response = await fetch(target);
        if (!response.ok) throw new Error(`cache.add failed: ${response.status}`);
        store.set(keyOf(target), response);
      },
      addAll: async (targets: Array<Request | string>) => {
        const staged = new Map<string, Response>();
        for (const target of targets) {
          const response = await fetch(target);
          if (!response.ok) throw new Error(`addAll failed: ${response.status}`);
          staged.set(keyOf(target), response);
        }
        for (const [key, value] of staged) store.set(key, value);
      },
      match: async (target: Request | string) => store.get(keyOf(target))?.clone(),
      keys: async () => [...store.keys()],
      delete: async (target: Request | string) => store.delete(keyOf(target)),
    };
  };
  return {
    api: { open: async (name: string) => openCache(name), keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name) },
    stores,
    seed(name: string, url: string, response: Response) { storeOf(name).set(keyOf(url), response); },
    entries(name: string) { return [...(stores.get(name)?.keys() ?? [])]; },
  };
}

function createHarness() {
  const listeners = new Map<string, Listener>();
  const counters = { claim: 0, skipWaiting: 0, unregister: 0, preload: 0 };
  const caches = createCacheStorage();
  const fetchCalls: string[] = [];
  const fetchInits: Array<RequestInit | undefined> = [];
  let network: (url: string) => Promise<Response> = async () => new Response("ok", { status: 200 });
  const workerFetch = vi.fn(async (target: Request | string | URL, init?: RequestInit) => {
    const url = typeof target === "string" || target instanceof URL ? new URL(target, ORIGIN).href : target.url;
    fetchCalls.push(url); fetchInits.push(init); return network(url);
  });
  const scope = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: async () => { counters.skipWaiting += 1; },
    clients: { claim: async () => { counters.claim += 1; } },
    registration: {
      unregister: async () => { counters.unregister += 1; return true; },
      navigationPreload: { enable: async () => { counters.preload += 1; } },
    },
    location: { origin: ORIGIN },
  };
  const lowPriorityUrls = new Set<string>();
  const ScopedRequest = class extends Request {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(typeof input === "string" ? new URL(input, ORIGIN).href : input, init);
      if (init?.priority === "low") lowPriorityUrls.add(this.url);
    }
  };
  vi.stubGlobal("location", scope.location); vi.stubGlobal("self", scope); vi.stubGlobal("caches", caches.api);
  vi.stubGlobal("fetch", workerFetch); vi.stubGlobal("Request", ScopedRequest);
  vi.stubGlobal("__STUDIO_SERVICE_WORKER_MANIFEST__", MANIFEST);
  return {
    listeners, counters, caches, fetchCalls, fetchInits, lowPriorityUrls, scope,
    setNetwork(impl: (url: string) => Promise<Response>) { network = impl; },
    async dispatch(type: string, event: Record<string, unknown> = {}) {
      const pending: Promise<unknown>[] = [];
      let responded: Promise<Response> | Response | undefined;
      listeners.get(type)?.({ ...event,
        waitUntil: (value: Promise<unknown>) => { pending.push(value); },
        respondWith: (value: Promise<Response> | Response) => { responded = value; },
      });
      const response = await Promise.resolve(responded).catch(() => undefined);
      const waited = Promise.all(pending);
      await waited.catch(() => undefined);
      return { response, waited, responsePromise: responded === undefined ? undefined : Promise.resolve(responded) };
    },
  };
}
let harness: ReturnType<typeof createHarness>;
async function loadWorker(): Promise<void> { vi.resetModules(); await import("./studio-service-worker-entry"); }
function navigationEvent(path: string) {
  return { request: { url: new URL(path, ORIGIN).href, method: "GET", mode: "navigate", destination: "document", headers: new Headers() },
    preloadResponse: Promise.resolve(undefined) };
}
function shell(body: string, isolated = false): Response {
  return new Response(body, { headers: { "content-type": "text/html",
    ...(isolated ? { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "credentialless" } : {}) } });
}
function assetResponse(url: string): Response {
  const mime = url.endsWith(".js") ? "application/javascript" : url.endsWith(".css") ? "text/css" : "text/html";
  return new Response(url.endsWith("/offline-drawing") ? "local rescue" : "body", { headers: { "content-type": mime } });
}
function failPrecachePublishing(paths: string[], rejectCleanup: boolean | "all" = false) {
  const quotaError = new DOMException("Precache quota exhausted", "QuotaExceededError");
  const writes: string[] = [];
  const originalOpen = harness.caches.api.open;
  vi.spyOn(harness.caches.api, "open").mockImplementation(async (name) => {
    const cache = await originalOpen(name);
    if (name !== PRECACHE) return cache;
    return { ...cache, put: async (target: Request | string, response: Response) => {
      const pathname = new URL(typeof target === "string" ? target : target.url, ORIGIN).pathname;
      writes.push(pathname);
      if (paths.includes(pathname)) throw quotaError;
      return cache.put(target, response);
    } };
  });
  if (rejectCleanup) {
    const originalDelete = harness.caches.api.delete;
    vi.spyOn(harness.caches.api, "delete").mockImplementation(async (name) => {
      if (name === PRECACHE || rejectCleanup === "all") throw new Error("Cache cleanup denied");
      return originalDelete(name);
    });
  }
  return { quotaError, writes };
}
beforeEach(() => { harness = createHarness(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("install", () => {
  it("KAN-33: 누락 자원 게시가 quota로 실패해도 같은 build의 정상 JS와 CSS는 덮어쓰지 않는다", async () => {
    const scriptPath = "/assets/index-abc.js";
    const stylePath = "/assets/index-abc.css";
    harness.caches.seed(PRECACHE, scriptPath, new Response("existing script", { headers: { "content-type": "application/javascript" } }));
    harness.caches.seed(PRECACHE, stylePath, new Response("existing style", { headers: { "content-type": "text/css" } }));
    const { quotaError, writes } = failPrecachePublishing([stylePath, "/bootstrap-compat.js"]);
    harness.setNetwork(async (url) => assetResponse(url));
    await loadWorker();
    const { waited } = await harness.dispatch("install");
    await expect(waited).rejects.toBe(quotaError);
    const cache = await harness.caches.api.open(PRECACHE);
    expect(await (await cache.match(scriptPath))?.text()).toBe("existing script");
    expect(await (await cache.match(stylePath))?.text()).toBe("existing style");
    expect(writes).toEqual(["/bootstrap-compat.js"]);
    expect(harness.caches.entries(PRECACHE)).toEqual([`${ORIGIN}${scriptPath}`, `${ORIGIN}${stylePath}`]);
    expect(harness.counters.skipWaiting).toBe(0);
  });

  it.each([false, true, "all"] as const)("KAN-33: 새 build 게시 실패는 새 캐시만 정리하고 원래 오류를 유지한다(cleanup 거부=%s)", async (rejectCleanup) => {
    const previous = "toonstudio-sw-precache-v5-previous";
    harness.caches.seed(previous, "/assets/previous.js", new Response("previous build original"));
    const { quotaError, writes } = failPrecachePublishing(["/assets/index-abc.css"], rejectCleanup);
    harness.setNetwork(async (url) => assetResponse(url));
    await loadWorker();
    const { waited } = await harness.dispatch("install");
    await expect(waited).rejects.toBe(quotaError);
    expect(writes).toEqual(["/assets/index-abc.js", "/assets/index-abc.css"]);
    if (!rejectCleanup) expect(harness.caches.stores.has(PRECACHE)).toBe(false);
    const previousCache = await harness.caches.api.open(previous);
    expect(await (await previousCache.match("/assets/previous.js"))?.text()).toBe("previous build original");
    if (rejectCleanup !== "all") expect([...harness.caches.stores.keys()].filter((name) => name.startsWith(`${PRECACHE}-install-`))).toEqual([]);
    expect(harness.counters.skipWaiting).toBe(0);
  });

  it.each(["/assets/index-abc.js", "/bootstrap-compat.js", "/offline-draw/bootstrap.js"])(
    "KAN-33: 설치 중 %s의 HTML 응답만 한 번 다시 받고 정상 파일은 중복 요청하지 않는다",
    async (failedPath) => {
      let failedCalls = 0;
      harness.setNetwork(async (url) => url.endsWith(failedPath) && ++failedCalls === 1
        ? shell("<!doctype html>stale shell") : assetResponse(url));
      await loadWorker();
      const { waited } = await harness.dispatch("install");
      await expect(waited).resolves.toBeDefined();
      expect(failedCalls).toBe(2);
      const retried = harness.fetchCalls.lastIndexOf(`${ORIGIN}${failedPath}`);
      expect(harness.fetchInits[retried]).toEqual({ cache: "reload" });
      for (const path of [...MANIFEST.criticalUrls, ...MANIFEST.shellUrls]) {
        expect(harness.fetchCalls.filter((url) => url === `${ORIGIN}${path}`))
          .toHaveLength(path === failedPath ? 2 : 1);
      }
      const cached = await (await harness.caches.api.open(PRECACHE)).match(failedPath);
      expect(cached?.headers.get("content-type")).toBe("application/javascript");
      expect([...harness.caches.stores.keys()].filter((name) => name.startsWith(`${PRECACHE}-install-`))).toEqual([]);
      expect(harness.counters.skipWaiting).toBe(0);
    },
  );

  it.each(["html", "404"] as const)(
    "KAN-33: 필수 자원의 %s 실패는 같은 build와 이전 build의 정상 캐시를 바꾸지 않는다",
    async (failure) => {
      const previous = "toonstudio-sw-precache-v5-previous";
      harness.caches.seed(PRECACHE, "/assets/index-abc.js", new Response("same build original"));
      harness.caches.seed(previous, "/assets/previous.js", new Response("previous build original"));
      harness.setNetwork(async (url) => url.endsWith("/assets/index-abc.css")
        ? failure === "html" ? shell("<!doctype html>missing asset") : new Response("missing", { status: 404 })
        : assetResponse(url));
      await loadWorker();
      const { waited } = await harness.dispatch("install");
      await expect(waited).rejects.toThrow();
      expect(harness.caches.entries(PRECACHE)).toEqual([`${ORIGIN}/assets/index-abc.js`]);
      const sameBuild = await (await harness.caches.api.open(PRECACHE)).match("/assets/index-abc.js");
      const oldBuild = await (await harness.caches.api.open(previous)).match("/assets/previous.js");
      expect(await sameBuild?.text()).toBe("same build original");
      expect(await oldBuild?.text()).toBe("previous build original");
      expect(harness.fetchCalls.filter((url) => url.endsWith("/assets/index-abc.css")))
        .toHaveLength(failure === "html" ? 2 : 1);
      expect([...harness.caches.stores.keys()].filter((name) => name.startsWith(`${PRECACHE}-install-`))).toEqual([]);
      expect(harness.counters.skipWaiting).toBe(0);
    },
  );

  it("precaches the critical set plus both shells and never skips waiting", async () => {
    harness.setNetwork(async (url) => assetResponse(url));
    await loadWorker(); await harness.dispatch("install");
    const precache = harness.caches.entries(PRECACHE);
    expect([...harness.lowPriorityUrls]).toEqual(MANIFEST.criticalUrls.map((path) => new URL(path, ORIGIN).href));
    expect(precache).toHaveLength(6); expect(precache).toContain(`${ORIGIN}/studio`);
    expect(precache).toContain(`${ORIGIN}/bootstrap-compat.js`);
    expect(precache).toContain(`${ORIGIN}/offline-draw/bootstrap.js`);
    expect(harness.fetchCalls).toContain(`${ORIGIN}/offline-drawing`);
    expect(harness.fetchCalls).not.toContain(`${ORIGIN}/offline-drawing.html`);
    expect(harness.counters.skipWaiting).toBe(0);
  });
  it("fails install atomically when a critical URL is missing", async () => {
    harness.setNetwork(async (url) => url.endsWith("index-abc.css") ? new Response("gone", { status: 404 }) : assetResponse(url));
    await loadWorker();
    let captured: Promise<unknown> = Promise.resolve();
    harness.listeners.get("install")?.({ waitUntil: (value: Promise<unknown>) => { captured = value; } });
    await expect(captured).rejects.toThrow("addAll failed");
    expect(harness.caches.entries(PRECACHE)).toHaveLength(0);
    expect(harness.counters.skipWaiting).toBe(0);
  });
});

describe("activate", () => {
  it("purges stale and legacy caches, keeps foreign ones, and claims clients", async () => {
    harness.caches.seed("toonstudio-sw-precache-v5-oldbuild0000", "/", new Response("old"));
    harness.caches.seed("toonstudio-sw-immutable-v5", "/assets/keep.js", new Response("keep"));
    harness.caches.seed("toonstudio-pwa-v4", "/assets/legacy.js", new Response("legacy"));
    harness.caches.seed("toonstudio-covers-v1", "/api/cover", new Response("cover"));
    harness.caches.seed("some-other-app", "/x", new Response("theirs"));
    await loadWorker(); await harness.dispatch("activate");
    expect([...harness.caches.stores.keys()].sort()).toEqual(["some-other-app", "toonstudio-sw-immutable-v5"]);
    expect(harness.counters.claim).toBe(1); expect(harness.counters.preload).toBe(1);
  });
});

describe("fetch routing", () => {
  it.each(["/assets/index-abc.js", "/bootstrap-compat.js", "/offline-draw/bootstrap.js"])(
    "KAN-33: 고정 필수 자원 %s의 HTML 캐시를 버리고 HTTP 캐시도 한 번만 우회한다",
    async (path) => {
      harness.caches.seed(PRECACHE, path, shell("<!doctype html>cached shell"));
      let calls = 0;
      harness.setNetwork(async (url) => ++calls === 1 ? shell("<!doctype html>http cached shell") : assetResponse(url));
      await loadWorker();
      const { response } = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}${path}`) });
      expect(response?.headers.get("content-type")).toBe("application/javascript");
      expect(harness.fetchCalls).toEqual([`${ORIGIN}${path}`, `${ORIGIN}${path}`]);
      expect(harness.fetchInits[1]).toEqual({ cache: "reload" });
      const cached = await (await harness.caches.api.open(PRECACHE)).match(path);
      expect(cached?.headers.get("content-type")).toBe("application/javascript");
    },
  );

  it("KAN-33: 계속 HTML인 필수 청크는 저장하지 않고 유한한 502 실패로 알린다", async () => {
    harness.setNetwork(async () => shell("<!doctype html>missing chunk"));
    await loadWorker();
    const path = "/assets/index-abc.js";
    const { response } = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}${path}`) });
    expect(response?.status).toBe(502);
    expect(response?.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(response?.headers.get("cache-control")).toBe("no-store");
    expect(harness.fetchCalls).toEqual([`${ORIGIN}${path}`, `${ORIGIN}${path}`]);
    expect(harness.caches.entries(PRECACHE)).not.toContain(`${ORIGIN}${path}`);
  });

  it("KAN-33: 정상 필수 청크는 한 번만 요청하고 실제 HTML 문서는 유지한다", async () => {
    vi.stubGlobal("__STUDIO_SERVICE_WORKER_MANIFEST__", {
      ...MANIFEST, criticalUrls: [...MANIFEST.criticalUrls, "/offline-draw/index.html"],
    });
    harness.setNetwork(async (url) => assetResponse(url));
    await loadWorker();
    const script = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}/assets/index-abc.js`) });
    const document = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}/offline-draw/index.html`) });
    expect(script.response?.headers.get("content-type")).toBe("application/javascript");
    expect(document.response?.headers.get("content-type")).toBe("text/html");
    expect(harness.fetchCalls).toEqual([`${ORIGIN}/assets/index-abc.js`, `${ORIGIN}/offline-draw/index.html`]);
  });

  it.each(["503", "offline"] as const)("이전 SW에 완료 응답이 남고 새 SW가 waiting이어도 재확인의 %s를 unavailable로 전달한다", async (failure) => {
    vi.stubGlobal("crypto", { subtle: webcrypto.subtle, randomUUID });
    const fixture = releaseFixture();
    const completionPath = fixture.completion.url;
    const registration = Object.assign(harness.scope.registration, { waiting: { postMessage: vi.fn() } });
    // 이전 정책은 완료 경로도 일반 /assets/와 같이 분류했다. entry 자체는 이전 구현을 그대로 실행한다.
    vi.doMock("./studio-service-worker-policy", async (importOriginal) => {
      const policy = await importOriginal<typeof import("./studio-service-worker-policy")>();
      return { ...policy, classifyStudioServiceWorkerRequest: (facts: StudioServiceWorkerRequestFacts) => {
        const url = new URL(facts.url);
        if (facts.method === "GET" && !facts.rangeHeader && url.origin === facts.origin && url.pathname === completionPath) return "immutable-asset";
        return policy.classifyStudioServiceWorkerRequest(facts);
      } };
    });
    try {
      harness.caches.seed("toonstudio-sw-immutable-v5", completionPath, fixture.response("index"));
      await loadWorker();
      harness.setNetwork(async () => fixture.response("index"));
      const fetcher = async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        if (request.url === new URL(fixture.release.catalog.url, ORIGIN).href) return fixture.response("catalog");
        if (request.url === new URL(fixture.release.index.url, ORIGIN).href) return fixture.response("index");
        const result = await harness.dispatch("fetch", { request });
        return result.responsePromise ?? fetch(request);
      };
      const data = await loadStudioBg3dBundleThemePacks({ release: fixture.release, fetcher });
      expect(await loadStudioBg3dBundleDeployAvailability(data, { fetcher })).toBe("available");
      const firstUrl = harness.fetchCalls[0];
      if (!firstUrl) throw new Error("완료 표식의 첫 네트워크 확인이 없습니다.");
      const first = new URL(firstUrl);
      expect(first.pathname).toBe(completionPath);
      expect(first.searchParams.get("release-check")).toBeTruthy();
      expect(harness.caches.entries("toonstudio-sw-immutable-v5")).toContain(first.href);
      harness.setNetwork(async () => {
        if (failure === "offline") throw new TypeError("offline");
        return new Response("unavailable", { status: 503 });
      });
      expect(await loadStudioBg3dBundleDeployAvailability(data, { fetcher })).toBe("unavailable");
      expect(harness.fetchCalls).toHaveLength(2);
      const secondUrl = harness.fetchCalls[1];
      if (!secondUrl) throw new Error("완료 표식의 두 번째 네트워크 확인이 없습니다.");
      const second = new URL(secondUrl);
      expect(second.pathname).toBe(completionPath);
      expect(second.searchParams.get("release-check")).toBeTruthy();
      expect(second.search).not.toBe(first.search);
      expect(registration.waiting.postMessage).not.toHaveBeenCalled();
      expect(harness.counters.skipWaiting).toBe(0);
    } finally { vi.doUnmock("./studio-service-worker-policy"); }
  });

  it.each(["503", "offline"] as const)("R2 완료 표식의 이전 성공 캐시가 있어도 %s를 성공으로 바꾸지 않는다", async (failure) => {
    const path = `/assets/studio/bundle-v2/release-index/${bundleRelease.index.sha256}.json`;
    const original = readFileSync(new URL(`../../../public${bundleRelease.index.url}`, import.meta.url), "utf8");
    expect(Buffer.byteLength(original)).toBe(bundleRelease.index.bytes);
    for (const bucket of [PRECACHE, "toonstudio-sw-immutable-v5", "toonstudio-sw-data-v5"]) {
      harness.caches.seed(bucket, path, new Response(original, { headers: { "content-type": "application/json" } }));
    }
    const open = vi.spyOn(harness.caches.api, "open");
    harness.setNetwork(async () => {
      if (failure === "offline") throw new TypeError("offline");
      return new Response("unavailable", { status: 503 });
    });
    await loadWorker();
    const request = new Request(`${ORIGIN}${path}`, { cache: "no-store" });
    const result = await harness.dispatch("fetch", { request });
    expect(result.response).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
    expect(harness.fetchCalls).toEqual([]);
    // respondWith가 없으면 브라우저가 원래 요청을 전송한다. 실패를 캐시 성공으로 대체하지 않는다.
    const response = result.response ? Promise.resolve(result.response) : fetch(request);
    if (failure === "offline") await expect(response).rejects.toThrow("offline");
    else expect((await response).status).toBe(503);
    expect(harness.fetchCalls).toEqual([request.url]);
    expect(open).not.toHaveBeenCalled();
  });

  it("leaves mutations and other /api/ routes entirely alone", async () => {
    await loadWorker();
    const post = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}/api/works`, { method: "POST" }) });
    const search = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}/api/search?q=x`) });
    expect(post.response).toBeUndefined(); expect(search.response).toBeUndefined(); expect(harness.fetchCalls).toEqual([]);
  });
  it("serves hashed assets cache-first without touching the network", async () => {
    harness.caches.seed("toonstudio-sw-immutable-v5", "/assets/index-abc.js", new Response("cached bundle"));
    await loadWorker();
    const { response } = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}/assets/index-abc.js`) });
    expect(await response?.text()).toBe("cached bundle"); expect(harness.fetchCalls).toEqual([]);
  });
  it("serves first-install critical code from precache without needing a second online visit", async () => {
    harness.caches.seed(PRECACHE, "/assets/index-abc.js", new Response("critical bundle"));
    harness.setNetwork(async () => { throw new Error("offline"); }); await loadWorker();
    const { response } = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}/assets/index-abc.js`) });
    expect(await response?.text()).toBe("critical bundle"); expect(harness.fetchCalls).toEqual([]);
  });
  it("stores ONNX models in the dedicated heavy bucket and replays them without network", async () => {
    harness.setNetwork(async () => new Response("model bytes"));
    await loadWorker();
    const modelUrl = `${ORIGIN}/assets/tag2pix-X1y2Z3.onnx`;
    const first = await harness.dispatch("fetch", { request: new Request(modelUrl) });
    expect(await first.response?.text()).toBe("model bytes");
    expect(harness.fetchCalls).toEqual([modelUrl]);
    expect(harness.caches.entries("toonstudio-sw-heavy-v5")).toContain(modelUrl);
    expect(harness.caches.entries("toonstudio-sw-immutable-v5")).not.toContain(modelUrl);
    harness.setNetwork(async () => { throw new Error("offline"); });
    const second = await harness.dispatch("fetch", { request: new Request(modelUrl) });
    expect(await second.response?.text()).toBe("model bytes");
    expect(harness.fetchCalls).toEqual([modelUrl]);
  });
  it("serves an offline-pack WASM pinned in precache instead of re-downloading it as heavy", async () => {
    const wasmUrl = `${ORIGIN}/assets/sqlite3-abc123.wasm`;
    harness.caches.seed(PRECACHE, "/assets/sqlite3-abc123.wasm", new Response("pinned wasm"));
    harness.setNetwork(async () => { throw new Error("offline"); });
    await loadWorker();
    const { response } = await harness.dispatch("fetch", { request: new Request(wasmUrl) });
    expect(await response?.text()).toBe("pinned wasm");
    expect(harness.fetchCalls).toEqual([]);
    expect(harness.caches.entries("toonstudio-sw-heavy-v5")).toEqual([]);
  });
  it("오프라인 준비한 고정 URL WASM만 빌드 캐시에서 복구한다", async () => {
    const path = "/wasm/studio-wasm64-fast-kernels.wasm";
    const other = "/wasm/other.wasm";
    vi.stubGlobal("__STUDIO_SERVICE_WORKER_MANIFEST__", { ...MANIFEST, offlineUrls: [...MANIFEST.offlineUrls, path] });
    const wasm = (body: string) => new Response(body, { headers: { "content-type": "application/wasm" } });
    harness.caches.seed(PRECACHE, path, wasm("prepared"));
    harness.caches.seed(PRECACHE, other, wasm("not prepared"));
    harness.caches.seed("toonstudio-sw-data-v5", other, wasm("runtime"));
    harness.setNetwork(async () => wasm("revalidated"));
    await loadWorker();
    const prepared = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}${path}`) });
    expect(await prepared.response?.text()).toBe("prepared");
    expect(harness.fetchCalls).toEqual([]);
    const runtime = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}${other}`) });
    expect(await runtime.response?.text()).toBe("runtime");
    expect(harness.fetchCalls).toEqual([`${ORIGIN}${other}`]);
  });
  it("serves stable bootstrap code from the build precache while offline", async () => {
    harness.caches.seed(PRECACHE, "/bootstrap-compat.js", new Response("cached bootstrap"));
    harness.setNetwork(async () => { throw new Error("offline"); });
    await loadWorker();
    const { response } = await harness.dispatch("fetch", {
      request: new Request(`${ORIGIN}/bootstrap-compat.js`),
    });
    expect(await response?.text()).toBe("cached bootstrap");
    expect(harness.fetchCalls).toEqual([]);
  });

  it("구 워커의 고정 테마 캐시를 새 콘텐츠 주소로 혼동하지 않고 이후 오프라인에도 재사용한다", async () => {
    const versioned = `/assets/bootstrap-theme-${"a".repeat(64)}.js`;
    vi.stubGlobal("__STUDIO_SERVICE_WORKER_MANIFEST__", {
      ...MANIFEST, criticalUrls: [...MANIFEST.criticalUrls, "/bootstrap-theme.js"],
    });
    harness.caches.seed(PRECACHE, "/bootstrap-theme.js", new Response("old theme without recovery"));
    harness.setNetwork(async (url) => {
      expect(new URL(url).pathname).toBe(versioned);
      return new Response("new theme with recovery", { headers: { "content-type": "application/javascript" } });
    });
    await loadWorker();
    const old = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}/bootstrap-theme.js?v=new`) });
    expect(await old.response?.text()).toBe("old theme without recovery");
    expect(harness.fetchCalls).toEqual([]);
    const first = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}${versioned}`) });
    expect(await first.response?.text()).toBe("new theme with recovery");
    expect(harness.fetchCalls).toEqual([`${ORIGIN}${versioned}`]);
    harness.setNetwork(async () => { throw new Error("offline"); });
    const offline = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}${versioned}`) });
    expect(await offline.response?.text()).toBe("new theme with recovery");
    expect(harness.fetchCalls).toEqual([`${ORIGIN}${versioned}`]);
  });

  it("uses the build precache for legacy emergency drawing before network fallback", async () => {
    harness.caches.seed(
      PRECACHE,
      "/offline-draw/bootstrap.js",
      new Response("cached emergency bootstrap"),
    );
    harness.setNetwork(async () => { throw new Error("offline"); });
    await loadWorker();
    const { response } = await harness.dispatch("fetch", {
      request: new Request(`${ORIGIN}/offline-draw/bootstrap.js`),
    });
    expect(await response?.text()).toBe("cached emergency bootstrap");
    expect(harness.fetchCalls).toEqual([]);
  });

  it("re-fetches a worker asset cached without CORP instead of replaying it", async () => {
    harness.caches.seed("toonstudio-sw-immutable-v5", "/assets/studio-engine.worker-abc123.js", new Response("stale worker without CORP"));
    harness.setNetwork(async () => new Response("repaired", { headers: { "cross-origin-resource-policy": "same-origin" } }));
    await loadWorker();
    const { response } = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}/assets/studio-engine.worker-abc123.js`) });
    expect(await response?.text()).toBe("repaired"); expect(harness.fetchCalls).toHaveLength(1);
  });
  it("drops a cached SPA page under a model URL and refetches the real file past the HTTP cache", async () => {
    const html = () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } });
    harness.caches.seed("toonstudio-sw-immutable-v5", "/assets/3d/sofa.glb", html());
    let calls = 0;
    harness.setNetwork(async () => (++calls === 1 ? html() : new Response("glb-bytes", { headers: { "content-type": "model/gltf-binary" } })));
    await loadWorker();
    const { response, waited } = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}/assets/3d/sofa.glb`) });
    await waited;
    expect(await response?.text()).toBe("glb-bytes");
    expect(harness.fetchCalls).toHaveLength(2);
    expect(harness.fetchInits[1]).toEqual({ cache: "reload" });
    const cached = await (await harness.caches.api.open("toonstudio-sw-immutable-v5")).match(`${ORIGIN}/assets/3d/sofa.glb`);
    expect(await cached?.text()).toBe("glb-bytes");
  });

  it("never caches the SPA page when an asset is genuinely missing", async () => {
    harness.setNetwork(async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }));
    await loadWorker();
    const { response, waited } = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}/assets/3d/missing.glb`) });
    await waited;
    expect(response?.headers.get("content-type")).toBe("text/html");
    expect(harness.caches.entries("toonstudio-sw-immutable-v5")).not.toContain(`${ORIGIN}/assets/3d/missing.glb`);
  });

  it("falls back to the isolated shell for an offline studio navigation", async () => {
    harness.caches.seed(PRECACHE, "/studio", shell("<html>isolated studio shell</html>", true));
    harness.caches.seed(PRECACHE, "/", shell("<html>public shell</html>"));
    harness.setNetwork(async () => { throw new Error("offline"); }); await loadWorker();
    const { response } = await harness.dispatch("fetch", navigationEvent("/studio/work/42"));
    expect(await response?.text()).toBe("<html>isolated studio shell</html>");
    expect(response?.headers.get("cross-origin-opener-policy")).toBe("same-origin");
  });
  it("falls back to the public shell for a non-studio navigation", async () => {
    harness.caches.seed(PRECACHE, "/", shell("<html>public shell</html>"));
    harness.setNetwork(async () => { throw new Error("offline"); }); await loadWorker();
    const { response } = await harness.dispatch("fetch", navigationEvent("/ranking"));
    expect(await response?.text()).toBe("<html>public shell</html>");
  });
  it("removes modulepreloads from a controlled public navigation", async () => {
    const document = `<html><head>
      <link rel="modulepreload" href="/assets/index-abc.js">
      <link rel="stylesheet" href="/assets/index-abc.css">
    </head><body><script type="module" src="/assets/index-abc.js"></script></body></html>`;
    harness.setNetwork(async () => shell(document));
    await loadWorker();
    const { response } = await harness.dispatch("fetch", navigationEvent("/ranking"));
    const html = await response?.text();
    expect(html).not.toContain("modulepreload");
    expect(html).toContain('rel="stylesheet"');
    expect(html).toContain('type="module"');
  });
  it("removes modulepreloads from a healthy controlled Studio navigation", async () => {
    const document = `<html><head>
      <link rel="modulepreload" crossorigin href="/assets/index-abc.js">
      <link rel="stylesheet" href="/assets/index-abc.css">
    </head><body><script type="module" src="/assets/index-abc.js"></script></body></html>`;
    harness.setNetwork(async (url) => url.includes("/i18n/")
      ? new Response("{}", { headers: { "content-type": "application/json" } })
      : shell(document, true));
    await loadWorker();
    const { response } = await harness.dispatch("fetch", navigationEvent("/studio/work/42"));
    const html = await response?.text();
    expect(html).not.toContain("modulepreload");
    expect(html).toContain('rel="stylesheet"');
    expect(html).toContain('type="module"');
    expect(response?.headers.get("cross-origin-opener-policy")).toBe("same-origin");
  });
  it("falls back on an HTTP 503 without caching the error page", async () => {
    harness.caches.seed(PRECACHE, "/studio", shell("saved shell", true));
    harness.setNetwork(async () => new Response("unavailable", { status: 503 })); await loadWorker();
    const { response } = await harness.dispatch("fetch", navigationEvent("/studio"));
    expect(await response?.text()).toBe("saved shell");
    expect(await (await (await harness.caches.api.open(PRECACHE)).match("/studio"))?.text()).toBe("saved shell");
  });
  it("keeps cache denial non-fatal when the network can serve code", async () => {
    vi.stubGlobal("caches", { open: async () => { throw new Error("denied"); } });
    harness.setNetwork(async () => new Response("online code")); await loadWorker();
    const { response } = await harness.dispatch("fetch", { request: new Request(`${ORIGIN}/assets/index-abc.js`) });
    expect(await response?.text()).toBe("online code");
  });
  it("retries a failed dictionary warm-up on a later navigation", async () => {
    harness.caches.seed(PRECACHE, "/studio", shell("saved shell", true));
    harness.setNetwork(async () => { throw new Error("offline"); }); await loadWorker();
    await harness.dispatch("fetch", navigationEvent("/studio"));
    harness.setNetwork(async (url) => url.includes("/i18n/") ? new Response("{}", { headers: { "content-type": "application/json" } }) : shell("online", true));
    await harness.dispatch("fetch", navigationEvent("/studio"));
    expect(harness.fetchCalls.filter((url) => url.includes("/i18n/"))).toHaveLength(2);
    expect([...harness.lowPriorityUrls]).toEqual(MANIFEST.warmUrls.map((path) => new URL(path, ORIGIN).href));
    expect(harness.caches.entries("toonstudio-sw-data-v5")).toContain(`${ORIGIN}/i18n/studio/mainMenu/ko.json`);
  });
});

describe("messages", () => {
  it("skips waiting only on an explicit apply-update", async () => {
    await loadWorker(); await harness.dispatch("message", { data: { type: "SKIP_WAITING" }, ports: [] });
    expect(harness.counters.skipWaiting).toBe(0);
    await harness.dispatch("message", { data: { type: "toonstudio-sw:apply-update" }, ports: [] });
    expect(harness.counters.skipWaiting).toBe(1);
  });
  it("kill switch purges every owned cache and unregisters", async () => {
    harness.caches.seed("toonstudio-sw-immutable-v5", "/assets/a.js", new Response("a"));
    harness.caches.seed("toonstudio-pwa-v4", "/", new Response("legacy"));
    harness.caches.seed("some-other-app", "/x", new Response("theirs")); await loadWorker();
    const replies: unknown[] = [];
    await harness.dispatch("message", { data: { type: "toonstudio-sw:kill" }, ports: [{ postMessage: (value: unknown) => replies.push(value) }] });
    expect([...harness.caches.stores.keys()]).toEqual(["some-other-app"]);
    expect(harness.counters.unregister).toBe(1); expect(replies).toEqual([{ ok: true }]);
  });
  it("does not accept preparation requests from foreign or non-studio pages", async () => {
    await loadWorker();
    for (const url of ["https://foreign.test/studio", `${ORIGIN}/market`]) {
      await harness.dispatch("message", { source: { url }, data: { type: "toonstudio-sw:prepare-offline", urls: ["/assets/a.js"] }, ports: [] });
    }
    expect(harness.fetchCalls).toEqual([]);
  });
});


describe("local drawing rescue integration", () => {
  it("serves a complete installed rescue on an origin outage and acknowledges readiness", async () => {
    harness.setNetwork(async url => assetResponse(url)); await loadWorker();
    const install = await harness.dispatch("install"); await install.waited;
    harness.setNetwork(async () => new Response("server outage", { status: 503 }));
    const { response } = await harness.dispatch("fetch", navigationEvent("/studio/work/offline"));
    expect(await response?.text()).toBe("local rescue");
    const replies: unknown[] = [];
    await harness.dispatch("message", { data: { type: "toonstudio-local-drawing:inspect" }, ports: [{ postMessage: (value: unknown) => replies.push(value) }] });
    expect(replies).toEqual([{ type: "toonstudio-local-drawing:ready", ready: true }]);
    expect(harness.counters.skipWaiting).toBe(0);
  });
});


describe("prepared full editor and rescue coexistence", () => {
  async function preparedWorker(): Promise<void> {
    harness.setNetwork(async (url) => assetResponse(url));
    await loadWorker();
    await (await harness.dispatch("install")).waited;
    harness.caches.seed(PRECACHE, "/studio", shell("prepared editor", true));
    harness.caches.seed(PRECACHE, "/assets/pen-def.js", assetResponse("pen.js"));
    harness.caches.seed("toonstudio-sw-data-v5", MANIFEST.warmUrls[0], new Response("{}", { headers: { "content-type": "application/json" } }));
    harness.setNetwork(async () => new Response("origin unavailable", { status: 503 }));
  }
  it("serves the fully prepared isolated editor before the installed rescue", async () => {
    await preparedWorker();
    const { response } = await harness.dispatch("fetch", navigationEvent("/studio/canvas?document=local"));
    expect(await response?.text()).toBe("prepared editor");
    expect(response?.headers.get("cross-origin-embedder-policy")).toBe("credentialless");
  });
  it("reports full-pack readiness to the controlling Studio client", async () => {
    await preparedWorker();
    const replies: unknown[] = [];
    await harness.dispatch("message", {
      source: { url: `${ORIGIN}/studio/canvas` },
      data: { type: "toonstudio-sw:offline-status" },
      ports: [{ postMessage: (value: unknown) => replies.push(value) }],
    });
    expect(replies).toEqual([{ schema: 1, buildId: BUILD_ID, ready: true }]);
  });
  it("keeps the same cached Studio if an optional drawing resource has been evicted", async () => {
    await preparedWorker();
    await (await harness.caches.api.open(PRECACHE)).delete("/assets/pen-def.js");
    const { response } = await harness.dispatch("fetch", navigationEvent("/studio/canvas"));
    expect(await response?.text()).toBe("prepared editor");
  });
  it("keeps the same cached Studio if a dictionary needs recovery", async () => {
    await preparedWorker();
    harness.caches.seed("toonstudio-sw-data-v5", MANIFEST.warmUrls[0], shell("error page"));
    const { response } = await harness.dispatch("fetch", navigationEvent("/studio/canvas"));
    expect(await response?.text()).toBe("prepared editor");
  });
  it("serializes overlapping prepare-offline requests without returning offline-preparation-busy", async () => {
    let releaseFirstFetch = (): void => undefined;
    const firstFetchGate = new Promise<void>((resolve) => {
      releaseFirstFetch = resolve;
    });
    let gated = false;
    harness.setNetwork(async (url) => {
      if (!gated && url.endsWith("/assets/a.js")) {
        gated = true;
        await firstFetchGate;
      }
      if (url.endsWith("/studio") || url === `${ORIGIN}/`) return shell("prepared editor", url.endsWith("/studio"));
      if (url.endsWith(".json")) {
        return new Response("{}", { headers: { "content-type": "application/json" } });
      }
      return assetResponse(url);
    });
    await loadWorker();

    const firstReplies: unknown[] = [];
    const secondReplies: unknown[] = [];
    const first = harness.dispatch("message", {
      source: { url: `${ORIGIN}/studio/canvas` },
      data: { type: "toonstudio-sw:prepare-offline", urls: ["/assets/a.js"] },
      ports: [{ postMessage: (value: unknown) => firstReplies.push(value) }],
    });
    const second = harness.dispatch("message", {
      source: { url: `${ORIGIN}/studio/canvas` },
      data: { type: "toonstudio-sw:prepare-offline", urls: ["/assets/b.js"] },
      ports: [{ postMessage: (value: unknown) => secondReplies.push(value) }],
    });
    await Promise.resolve();
    releaseFirstFetch();
    await Promise.all([first, second]);

    expect(firstReplies).toHaveLength(1);
    expect(secondReplies).toHaveLength(1);
    expect(firstReplies[0]).toMatchObject({ schema: 1, buildId: BUILD_ID, complete: true });
    expect(secondReplies[0]).toMatchObject({ schema: 1, buildId: BUILD_ID, complete: true });
  });
});
