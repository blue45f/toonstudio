import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { APP_I18N_NAMESPACES, STUDIO_I18N_NAMESPACES } from "../i18n-asset-manifest";

function deferredFetch() {
  const requests: Array<(response: Response) => void> = [];
  const fetchImpl = vi.fn(() => new Promise<Response>((resolve) => {
    requests.push(resolve);
  }));
  return { requests, fetchImpl: fetchImpl as unknown as typeof fetch };
}

describe("namespace translation loading", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it("loads the single app locale bundle in one request when available", async () => {
    const { loadAppI18nLocale } = await import("../i18n-asset-loader");
    const { resolveI18nValue } = await import("../i18n");
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ "recovery.namespace": "bundle" })));
    const status = await loadAppI18nLocale("fr", { fetchImpl: fetchImpl as unknown as typeof fetch });

    expect(status.state).toBe("loaded");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith("/i18n/app/fr.json", {
      cache: "force-cache",
      credentials: "same-origin",
    });
    expect(resolveI18nValue("fr", "recovery.namespace")).toBe("bundle");
  });

  it("falls back to concurrent app namespace loading in manifest order when the bundle returns 404", async () => {
    const { loadAppI18nLocale } = await import("../i18n-asset-loader");
    const { resolveI18nValue } = await import("../i18n");
    const { requests, fetchImpl } = deferredFetch();
    const pending = loadAppI18nLocale("fr", { fetchImpl });

    // First request is the single locale bundle; return 404 to trigger namespace fallback.
    expect(requests).toHaveLength(1);
    requests.shift()?.(new Response("", { status: 404 }));
    await vi.waitFor(() => {
      expect(requests).toHaveLength(APP_I18N_NAMESPACES.length);
    });
    for (let index = requests.length - 1; index >= 0; index -= 1) {
      requests[index](new Response(JSON.stringify({ "recovery.namespace": String(index) })));
    }
    expect((await pending).state).toBe("loaded");
    expect(resolveI18nValue("fr", "recovery.namespace")).toBe(String(requests.length - 1));
  });

  it("loads the single Studio locale bundle in one request when available", async () => {
    const { loadStudioAssetIfAvailable } = await import("../i18n-asset-loader");
    const { resolveI18nValue } = await import("../i18n");
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ "studio.recovery.bundle": "Disponible" })));
    vi.stubGlobal("fetch", fetchSpy);

    await loadStudioAssetIfAvailable("fr");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith("/i18n/studio/fr.json", {
      cache: "force-cache",
      credentials: "same-origin",
    });
    expect(resolveI18nValue("fr", "studio.recovery.bundle")).toBe("Disponible");
  });

  it("keeps available optional Studio namespaces when the bundle fails and another request rejects", async () => {
    const { loadStudioAssetIfAvailable } = await import("../i18n-asset-loader");
    const { resolveI18nValue } = await import("../i18n");
    let index = 0;
    vi.stubGlobal("fetch", vi.fn(() => {
      index += 1;
      if (index === 1) return Promise.resolve(new Response("", { status: 404 }));
      if (index === 2) return Promise.reject(new Error("temporary transport failure"));
      if (index === 3) {
        return Promise.resolve(new Response(JSON.stringify({ "studio.recovery.available": "Disponible" })));
      }
      return Promise.resolve(new Response("", { status: 404 }));
    }));

    await loadStudioAssetIfAvailable("fr");
    expect(index).toBe(1 + STUDIO_I18N_NAMESPACES.length);
    expect(resolveI18nValue("fr", "studio.recovery.available")).toBe("Disponible");
  });
});
