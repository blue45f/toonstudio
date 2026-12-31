import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { startStudioBg3dDirectEntryPreload } from "./studio-bg3d-direct-entry-preload";

const direct = { pathname: "/studio/bg3d", search: "", hash: "" };
const routeSource = readFileSync(new URL("./creator-route-pages.ts", import.meta.url), "utf8");
const editorRouteSource = readFileSync(
  new URL("../../../domains/creator/studio-router/routes/StudioEditorRoute.tsx", import.meta.url), "utf8",
);

describe("Studio direct BG3D cold adapter preload", () => {
  it("starts the actual adapter request before waiting for the lazy router", () => {
    const lazy = routeSource.slice(routeSource.indexOf("export const StudioRouter = lazyRetry("));
    expect(lazy).toMatch(/startStudioBg3dDirectEntryPreload\(\s*typeof window === "undefined" \? undefined : window\.location,\s*\(\) => import\("@\/domains\/creator\/studio-legacy-editor-adapter"\),\s*\);/u);
    expect(lazy.indexOf("startStudioBg3dDirectEntryPreload(")).toBeLessThan(
      lazy.indexOf('return import("@/domains/creator/studio-router/StudioRouter")'),
    );
    expect(lazy).not.toMatch(/await startStudioBg3dDirectEntryPreload/u);
    expect(routeSource).not.toMatch(/from\s+["']@\/domains\/creator\/studio-legacy-editor-adapter["']/u);
    // Both specifiers resolve to the same module; the editor retains lazyRetry's
    // permission/document lifecycle and chunk-error recovery ownership.
    expect(editorRouteSource).toMatch(/const LegacyStudioEditorAdapter = lazyRetry\(\s*\(\) => import\("\.\.\/\.\.\/studio-legacy-editor-adapter"\)/u);
  });

  it("does not delay router work and does not assign ownership of the lazy import", async () => {
    let resolveAdapter!: () => void;
    const pending = new Promise<void>((resolve) => { resolveAdapter = resolve; });
    const events: string[] = [];
    const load = vi.fn(() => { events.push("adapter-request"); return pending; });
    expect(startStudioBg3dDirectEntryPreload(direct, load)).toBeUndefined();
    events.push("router-request");
    expect(events).toEqual(["adapter-request", "router-request"]);
    expect(load).toHaveBeenCalledOnce();
    resolveAdapter();
    await pending;
  });

  it("leaves named, alias, query, hash and nonbrowser entries to normal routing", () => {
    const load = vi.fn(async () => undefined);
    for (const location of [
      undefined,
      { ...direct, pathname: "/studio/bg3d/" },
      { ...direct, pathname: "/studio/canvas" },
      { ...direct, pathname: "/studio/work/123/bg3d" },
      { ...direct, pathname: "/studio/remix/source/bg3d" },
      { ...direct, search: "?workId=123" },
      { ...direct, search: "?preset=test" },
      { ...direct, hash: "#history" },
    ]) startStudioBg3dDirectEntryPreload(location, load);
    expect(load).not.toHaveBeenCalled();
  });

  it("does not intercept normal lazyRetry recovery after speculation fails", async () => {
    const error = new Error("offline module");
    const load = vi.fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce("loaded by the route");
    expect(startStudioBg3dDirectEntryPreload(direct, load)).toBeUndefined();
    await Promise.resolve();
    await expect(load()).resolves.toBe("loaded by the route");
    expect(load).toHaveBeenCalledTimes(2);
  });
  it("overlaps the router and adapter delays instead of paying both serially", async () => {
    vi.useFakeTimers();
    try {
      const delay = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
      const start = async (early: boolean) => {
        let adapterRequest: Promise<void> | undefined;
        const loadAdapter = () => adapterRequest ??= delay(240);
        if (early) startStudioBg3dDirectEntryPreload(direct, loadAdapter);
        await delay(120);
        await loadAdapter();
      };
      const serialStarted = Date.now();
      const serial = start(false);
      await vi.advanceTimersByTimeAsync(360);
      await serial;
      expect(Date.now() - serialStarted).toBe(360);
      const parallelStarted = Date.now();
      const parallel = start(true);
      let mounted = false;
      void parallel.then(() => { mounted = true; });
      await vi.advanceTimersByTimeAsync(239);
      expect(mounted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await parallel;
      expect(mounted).toBe(true);
      expect(Date.now() - parallelStarted).toBe(240);
    } finally {
      vi.useRealTimers();
    }
  });

});
