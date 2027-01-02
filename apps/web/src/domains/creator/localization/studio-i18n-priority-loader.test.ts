import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { STUDIO_I18N_NAMESPACES } from "@/shared/lib/i18n-asset-manifest";
import { resolveTranslation } from "@/shared/lib/i18n-core";

import {
  parseStudioI18nBundleDictionary,
  parseStudioI18nDictionary,
} from "./studio-i18n-loader";
import {
  loadStudioI18nDeferred,
  preloadStudioI18nCore,
  retryFailedStudioI18nNamespaces,
  scheduleStudioI18nDeferredLoad,
  STUDIO_I18N_CORE_NAMESPACES,
  STUDIO_I18N_DEFERRED_NAMESPACES,
  STUDIO_I18N_MANAGED_SENTINEL_KEY,
} from "./studio-i18n-priority-loader";

function studioAssetFromUrl(input: string | URL | Request): { namespace: string; locale: string } {
  const pathname = new URL(String(input), "https://toonstudio.test").pathname;
  const match = pathname.match(/\/i18n\/studio\/([^/]+)\/([^/]+)\.json$/);
  if (!match) throw new Error(`unexpected Studio i18n URL: ${pathname}`);
  return { namespace: match[1]!, locale: match[2]! };
}

function namespaceFromUrl(input: string | URL | Request): string {
  return studioAssetFromUrl(input).namespace;
}

function dictionaryResponse(namespace: string): Response {
  return new Response(JSON.stringify({
    [`studio.${namespace}.ready`]: `${namespace} ready`,
  }));
}

describe("Studio priority i18n loader", () => {
  it("loads only the active locale core namespaces", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) =>
      dictionaryResponse(namespaceFromUrl(input))
    );

    const report = await preloadStudioI18nCore({
      locale: "ko",
      baseUrl: "/priority-active-locale/",
      fetchImpl: fetchMock as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(STUDIO_I18N_CORE_NAMESPACES.length);
    expect(fetchMock.mock.calls.every(([input]) => String(input).endsWith("/ko.json"))).toBe(true);
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith("/en.json"))).toBe(false);
    expect(report.loadedNamespaces).toEqual(STUDIO_I18N_CORE_NAMESPACES);
    expect(report.failedNamespaces).toEqual([]);
  });

  it("starts core namespace requests concurrently", async () => {
    const releases: Array<() => void> = [];
    const fetchMock = vi.fn((input: string | URL | Request) =>
      new Promise<Response>((resolve) => {
        releases.push(() => resolve(dictionaryResponse(namespaceFromUrl(input))));
      })
    );

    const loading = preloadStudioI18nCore({
      locale: "ko",
      baseUrl: "/priority-concurrent/",
      fetchImpl: fetchMock as typeof fetch,
    });
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(STUDIO_I18N_CORE_NAMESPACES.length);
    releases.forEach((release) => release());
    await loading;
  });

  it("marks the active locale as priority-managed before network responses settle", async () => {
    const releases: Array<() => void> = [];
    const fetchMock = vi.fn((input: string | URL | Request) =>
      new Promise<Response>((resolve) => {
        releases.push(() => resolve(dictionaryResponse(namespaceFromUrl(input))));
      })
    );

    const loading = preloadStudioI18nCore({
      locale: "af",
      baseUrl: "/priority-managed-sentinel/",
      fetchImpl: fetchMock as typeof fetch,
    });

    expect(resolveTranslation("af", STUDIO_I18N_MANAGED_SENTINEL_KEY)).toBe("managed");
    releases.forEach((release) => release());
    await loading;
  });

  it("isolates a namespace failure instead of rejecting Studio route readiness", async () => {
    const failedNamespace = STUDIO_I18N_CORE_NAMESPACES[0];
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const namespace = namespaceFromUrl(input);
      return namespace === failedNamespace
        ? new Response("missing", { status: 500 })
        : dictionaryResponse(namespace);
    });

    const report = await preloadStudioI18nCore({
      locale: "ko",
      baseUrl: "/priority-failure-isolation/",
      fetchImpl: fetchMock as typeof fetch,
    });

    expect(report.failedNamespaces).toEqual([failedNamespace]);
    expect(report.loadedNamespaces).toHaveLength(
      STUDIO_I18N_CORE_NAMESPACES.length - 1,
    );
  });

  it("retries only failed core namespaces after a partial preload", async () => {
    vi.useFakeTimers();
    try {
      const transientNamespace = STUDIO_I18N_CORE_NAMESPACES[0];
      const attempts = new Map<string, number>();
      const fetchMock = vi.fn(async (input: string | URL | Request) => {
        const namespace = namespaceFromUrl(input);
        const nextAttempt = (attempts.get(namespace) ?? 0) + 1;
        attempts.set(namespace, nextAttempt);
        if (namespace === transientNamespace && nextAttempt === 1) {
          return new Response("temporary", { status: 503 });
        }
        return dictionaryResponse(namespace);
      });
      const options = {
        locale: "lo",
        baseUrl: "/priority-core-retry/",
        fetchImpl: fetchMock as typeof fetch,
      } as const;

      const initial = await preloadStudioI18nCore(options);
      expect(initial.failedNamespaces).toEqual([transientNamespace]);
      const retrying = retryFailedStudioI18nNamespaces(initial, options, [10]);
      await vi.advanceTimersByTimeAsync(10);
      const finalReport = await retrying;

      expect(finalReport.failedNamespaces).toEqual([]);
      for (const namespace of STUDIO_I18N_CORE_NAMESPACES) {
        expect(attempts.get(namespace)).toBe(namespace === transientNamespace ? 2 : 1);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries only deferred active-locale namespaces and loads English source off the critical path", async () => {
    vi.useFakeTimers();
    try {
      const transientNamespace = STUDIO_I18N_DEFERRED_NAMESPACES[0]!;
      const attempts = new Map<string, number>();
      const fetchMock = vi.fn(async (input: string | URL | Request) => {
        const { namespace, locale } = studioAssetFromUrl(input);
        const key = `${locale}/${namespace}`;
        const nextAttempt = (attempts.get(key) ?? 0) + 1;
        attempts.set(key, nextAttempt);
        if (locale === "is" && namespace === transientNamespace && nextAttempt === 1) {
          return new Response("temporary", { status: 503 });
        }
        return dictionaryResponse(namespace);
      });

      const cancel = scheduleStudioI18nDeferredLoad({
        locale: "is",
        baseUrl: "/priority-deferred-retry/",
        fetchImpl: fetchMock as typeof fetch,
        deferredRetryDelaysMs: [10],
      });

      // Nothing beyond the active-locale core preload is added to the critical path; the scheduler
      // starts both deferred locale strings and the canonical English translation source later.
      expect(fetchMock).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(250);
      expect(attempts.get(`is/${transientNamespace}`)).toBe(1);
      for (const namespace of STUDIO_I18N_NAMESPACES) {
        expect(attempts.get(`en/${namespace}`)).toBe(1);
      }

      await vi.advanceTimersByTimeAsync(10);
      expect(attempts.get(`is/${transientNamespace}`)).toBe(2);
      for (const namespace of STUDIO_I18N_DEFERRED_NAMESPACES) {
        expect(attempts.get(`is/${namespace}`)).toBe(namespace === transientNamespace ? 2 : 1);
      }
      cancel();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps translation fetches outside the lazy chunk recovery promise", () => {
    const routeSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/app/routes/groups/creator-route-pages.ts"),
      "utf8",
    );

    expect(routeSource).toContain("void preloadStudioI18nCore()");
    expect(routeSource).not.toContain("import { loadStudioI18nDictionaries }");
    expect(routeSource).not.toMatch(/await\s+preloadStudioI18nCore/);
  });

  it("실제 ko.json(1,974키)과 2,000키 초과 번들을 파싱하고 단일 번들 1회 요청으로 core·deferred를 끝낸다", async () => {
    const koBundleSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/public/i18n/studio/ko.json"),
      "utf8",
    );
    const parsedKo = parseStudioI18nBundleDictionary(koBundleSource);
    expect(parsedKo).not.toBeNull();
    expect(Object.keys(parsedKo ?? {})).toHaveLength(1_974);

    const expanded: Record<string, string> = {};
    for (let index = 0; index < 2_050; index += 1) {
      expanded[`studio.priority.bundle.${index}`] = `항목 ${index}`;
    }
    const expandedSource = JSON.stringify(expanded);
    expect(parseStudioI18nDictionary(expandedSource)).toBeNull();
    expect(Object.keys(parseStudioI18nBundleDictionary(expandedSource) ?? {})).toHaveLength(2_050);

    const statuses: number[] = [];
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "/priority-bundle-single/i18n/studio/ko.json") {
        statuses.push(200);
        return new Response(koBundleSource, { status: 200 });
      }
      statuses.push(404);
      return new Response("unexpected namespace fetch", { status: 404 });
    });

    const coreReport = await preloadStudioI18nCore({
      locale: "ko",
      baseUrl: "/priority-bundle-single/",
      fetchImpl: fetchMock as typeof fetch,
      preferBundle: true,
    });
    const deferredReport = await loadStudioI18nDeferred({
      locale: "ko",
      baseUrl: "/priority-bundle-single/",
      fetchImpl: fetchMock as typeof fetch,
      preferBundle: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(statuses.filter((status) => status === 404)).toHaveLength(0);
    expect(coreReport.loadedNamespaces).toEqual(STUDIO_I18N_CORE_NAMESPACES);
    expect(coreReport.failedNamespaces).toEqual([]);
    expect(deferredReport.loadedNamespaces).toEqual(STUDIO_I18N_DEFERRED_NAMESPACES);
    expect(deferredReport.failedNamespaces).toEqual([]);
    expect(resolveTranslation("ko", "studio.character.hairParts.title")).toBe("앞·옆·뒷머리 조합");
  });

  it("ambient globalThis.fetch 경로에서 단일 번들 1회로 core·deferred를 모두 완료한다", async () => {
    const koBundleSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/public/i18n/studio/ko.json"),
      "utf8",
    );
    const statuses: number[] = [];
    const ambientFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe("/priority-bundle-ambient/i18n/studio/ko.json");
      expect(init).toEqual({
        cache: "force-cache",
        credentials: "same-origin",
        signal: undefined,
      });
      statuses.push(200);
      return new Response(koBundleSource, { status: 200 });
    });

    vi.stubGlobal("fetch", ambientFetch);
    try {
      const [coreReport, deferredReport] = await Promise.all([
        preloadStudioI18nCore({ locale: "ko", baseUrl: "/priority-bundle-ambient/" }),
        loadStudioI18nDeferred({ locale: "ko", baseUrl: "/priority-bundle-ambient/" }),
      ]);
      expect(coreReport.failedNamespaces).toEqual([]);
      expect(deferredReport.failedNamespaces).toEqual([]);
      expect(coreReport.loadedNamespaces).toEqual(STUDIO_I18N_CORE_NAMESPACES);
      expect(deferredReport.loadedNamespaces).toEqual(STUDIO_I18N_DEFERRED_NAMESPACES);
    } finally {
      vi.unstubAllGlobals();
    }

    expect(ambientFetch).toHaveBeenCalledTimes(1);
    expect(statuses.filter((status) => status === 404)).toHaveLength(0);
  });

  it("번들 404 시 네임스페이스로 폴백하고 deferred 시 404 번들을 재요청하지 않는다", async () => {
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === "/priority-bundle-missing/i18n/studio/ko.json") {
        return new Response("missing", { status: 404 });
      }
      return dictionaryResponse(namespaceFromUrl(input));
    });

    const coreReport = await preloadStudioI18nCore({
      locale: "ko",
      baseUrl: "/priority-bundle-missing/",
      fetchImpl: fetchMock as typeof fetch,
      preferBundle: true,
    });
    const deferredReport = await loadStudioI18nDeferred({
      locale: "ko",
      baseUrl: "/priority-bundle-missing/",
      fetchImpl: fetchMock as typeof fetch,
      preferBundle: true,
    });

    expect(coreReport.failedNamespaces).toEqual([]);
    expect(deferredReport.failedNamespaces).toEqual([]);
    expect(
      requestedUrls.filter((url) => url === "/priority-bundle-missing/i18n/studio/ko.json"),
    ).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1 + STUDIO_I18N_NAMESPACES.length);
  });

  it("번들 일시 500 오류는 영구 불가 캐시에 넣지 않고 네임스페이스로 폴백한다", async () => {
    let bundleAttempts = 0;
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "/priority-bundle-transient/i18n/studio/ko.json") {
        bundleAttempts += 1;
        return bundleAttempts === 1
          ? new Response("temporary", { status: 500 })
          : new Response(JSON.stringify({ "studio.bundle.recovered": "복구됨" }), { status: 200 });
      }
      return dictionaryResponse(namespaceFromUrl(input));
    });

    const coreReport = await preloadStudioI18nCore({
      locale: "ko",
      baseUrl: "/priority-bundle-transient/",
      fetchImpl: fetchMock as typeof fetch,
      preferBundle: true,
    });
    const deferredReport = await loadStudioI18nDeferred({
      locale: "ko",
      baseUrl: "/priority-bundle-transient/",
      fetchImpl: fetchMock as typeof fetch,
      preferBundle: true,
    });

    expect(bundleAttempts).toBe(2);
    expect(coreReport.failedNamespaces).toEqual([]);
    expect(deferredReport.failedNamespaces).toEqual([]);
    expect(resolveTranslation("ko", "studio.bundle.recovered")).toBe("복구됨");
  });

  it("abort된 번들 요청은 네임스페이스 폴백으로 번지지 않는다", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      expect(String(input)).toBe("/priority-bundle-abort/i18n/studio/ko.json");
      controller.abort();
      throw new DOMException("aborted", "AbortError");
    });

    const report = await preloadStudioI18nCore({
      locale: "ko",
      baseUrl: "/priority-bundle-abort/",
      fetchImpl: fetchMock as typeof fetch,
      preferBundle: true,
      signal: controller.signal,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(report.loadedNamespaces).toEqual([]);
    expect(report.failedNamespaces).toEqual(STUDIO_I18N_CORE_NAMESPACES);
  });

  it("동시 signal/비-signal 번들 요청을 1회로 병합하고 별칭 로케일(ko-KR)에도 엔트리를 등록한다", async () => {
    const controller = new AbortController();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      expect(String(input)).toBe("/priority-bundle-dedup/i18n/studio/ko.json");
      await gate;
      return new Response(JSON.stringify({ "studio.bundle.shared": "공유됨" }), { status: 200 });
    });

    const first = preloadStudioI18nCore({
      locale: "ko",
      baseUrl: "/priority-bundle-dedup/",
      fetchImpl: fetchMock as typeof fetch,
      preferBundle: true,
    });
    const second = preloadStudioI18nCore({
      locale: "ko-KR",
      baseUrl: "/priority-bundle-dedup/",
      fetchImpl: fetchMock as typeof fetch,
      preferBundle: true,
      signal: controller.signal,
    });
    release();
    const [r1, r2] = await Promise.all([first, second]);
    const third = await loadStudioI18nDeferred({
      locale: "ko-KR",
      baseUrl: "/priority-bundle-dedup/",
      fetchImpl: fetchMock as typeof fetch,
      preferBundle: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(r1.failedNamespaces).toEqual([]);
    expect(r2.failedNamespaces).toEqual([]);
    expect(third.failedNamespaces).toEqual([]);
    expect(resolveTranslation("ko", "studio.bundle.shared")).toBe("공유됨");
    expect(resolveTranslation("ko-KR", "studio.bundle.shared")).toBe("공유됨");
  });

  it.each([false, true])("shares fallback namespace requests and isolates subscriber abort=%s", async (abort) => {
    const controller = new AbortController();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const baseUrl = `/priority-fallback-dedup-${abort}/`;
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input) === `${baseUrl}i18n/studio/ko.json`) return new Response("missing", { status: 404 });
      await gate;
      if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
      return dictionaryResponse(namespaceFromUrl(input));
    });
    const options = { locale: "ko", baseUrl, fetchImpl: fetchMock as typeof fetch, preferBundle: true };
    const route = preloadStudioI18nCore(options);
    const mounted = preloadStudioI18nCore({ ...options, locale: "ko-KR", signal: controller.signal });
    try {
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
      if (abort) {
        controller.abort();
        // Subscriber settles while the shared transport is still pending.
        expect((await mounted).failedNamespaces).toEqual(STUDIO_I18N_CORE_NAMESPACES);
      }
    } finally {
      release();
    }
    expect((await route).failedNamespaces).toEqual([]);
    expect((await mounted).failedNamespaces).toEqual(abort ? STUDIO_I18N_CORE_NAMESPACES : []);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(resolveTranslation("ko", "studio.mainMenu.ready")).toBe("mainMenu ready");
  });

  it("does not publish aborted namespace results, but a later boot can apply the valid dictionary", async () => {
    const controller = new AbortController();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const key = "studio.priority.fallback.aborted.cached";
    const baseUrl = "/priority-fallback-all-abort/";
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      if (String(input) === `${baseUrl}i18n/studio/ko.json`) return new Response("missing", { status: 404 });
      await gate;
      return new Response(JSON.stringify({ [key]: "verified fallback" }));
    });
    const options = { locale: "ko-KR", baseUrl, fetchImpl: fetchMock as typeof fetch, preferBundle: true };
    let settled = false;
    const first = preloadStudioI18nCore({ ...options, signal: controller.signal }).then((report) => {
      settled = true;
      return report;
    });
    try {
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
      controller.abort();
      await vi.waitFor(() => expect(settled).toBe(true));
      expect((await first).failedNamespaces).toEqual(STUDIO_I18N_CORE_NAMESPACES);
      expect(resolveTranslation("ko-KR", key)).not.toBe("verified fallback");
    } finally {
      release();
    }
    // The next caller joins remaining shared work or reuses validated dictionaries.
    const retry = await preloadStudioI18nCore(options);
    expect(retry.failedNamespaces).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(resolveTranslation("ko-KR", key)).toBe("verified fallback");
  });

  it("retries only malformed or failed fallback namespaces instead of caching readiness", async () => {
    const baseUrl = "/priority-fallback-invalid-retry/";
    const key = "studio.priority.fallback.valid.retry";
    const attempts = new Map<string, number>();
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      if (String(input) === `${baseUrl}i18n/studio/fr.json`) return new Response("missing", { status: 404 });
      const namespace = namespaceFromUrl(input);
      const count = (attempts.get(namespace) ?? 0) + 1;
      attempts.set(namespace, count);
      if (count === 1) return namespace === "mainMenu" ? new Response("malformed") : new Response("error", { status: 503 });
      return new Response(JSON.stringify({ [key]: "retry verified" }));
    });
    const options = { locale: "fr", baseUrl, fetchImpl: fetchMock as typeof fetch, preferBundle: true };
    expect((await preloadStudioI18nCore(options)).failedNamespaces).toEqual(STUDIO_I18N_CORE_NAMESPACES);
    expect(resolveTranslation("fr", key)).not.toBe("retry verified");
    expect((await preloadStudioI18nCore(options)).failedNamespaces).toEqual([]);
    expect(resolveTranslation("fr", key)).toBe("retry verified");
    expect((await preloadStudioI18nCore({ ...options, signal: AbortSignal.abort() })).failedNamespaces)
      .toEqual(STUDIO_I18N_CORE_NAMESPACES);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

});
