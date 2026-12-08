import { beforeEach, describe, expect, it, vi } from "vitest";

import { getSharedResourceCache, resetSharedResourceCacheForTest } from "@/shared/runtime/intelligent-resource-cache";

import {
  createDwellPrefetchHandlers,
  prefetchCatalogTitleIntent,
  prefetchRouteIntent,
  prefetchStudio3dToolIntent,
  prefetchStudioExportIntent,
  resetPredictivePrefetchForTest,
} from "./predictive-prefetch";

describe("predictive-prefetch", () => {
  beforeEach(() => {
    resetSharedResourceCacheForTest();
    resetPredictivePrefetchForTest();
  });

  it("작품 카드 hover·focus 시 3D·상세 라우트/커버 의도 프리페치와 쿨다운 중복 억제를 수행한다", () => {
    const first = prefetchCatalogTitleIntent({
      slug: "crimson-atelier",
      coverImage: "https://cdn.toonstudio.cloud/covers/a.webp",
    });
    expect(first).toBe(true);

    // 쿨다운 내 중복 호출은 네트워크 낭비 없이 스킵됨
    const second = prefetchCatalogTitleIntent({
      slug: "crimson-atelier",
      coverImage: "https://cdn.toonstudio.cloud/covers/a.webp",
    });
    expect(second).toBe(false);
  });

  it("3D 도구 hover 시 포즈/스테이지 메타데이터를 지능형 캐시에 적재한다", () => {
    expect(prefetchStudio3dToolIntent("bg3d")).toBe(true);
    expect(prefetchStudio3dToolIntent("mannequin3d")).toBe(true);
    expect(prefetchStudio3dToolIntent("hybrid-dcc")).toBe(true);

    const cache = getSharedResourceCache();
    expect(cache.has("pose-meta:bg3d-default-stage")).toBe(true);
    expect(cache.has("pose-meta:mannequin3d-starter")).toBe(true);
    expect(cache.has("mesh-glb:hybrid-dcc-profile")).toBe(true);
  });

  it("내보내기 hover 프리페치와 라우트 인텐트 캐시 등록이 동작한다", () => {
    const preloadCb = vi.fn();
    expect(prefetchStudioExportIntent(preloadCb)).toBe(true);
    expect(preloadCb).toHaveBeenCalledTimes(1);
    expect(getSharedResourceCache().get("editor-preset:export-formats")).toEqual([
      "png",
      "webp",
      "svg",
      "jpg",
    ]);

    prefetchRouteIntent("/discover");
    expect(getSharedResourceCache().has("route-intent:/discover")).toBe(true);
  });

  it("메모리 압력이 critical일 때는 예측 프리페치를 중단해 메모리 안전을 우선한다", () => {
    getSharedResourceCache().applyMemoryPressure("critical");
    expect(prefetchStudio3dToolIntent("bg3d")).toBe(false);
    expect(prefetchStudioExportIntent()).toBe(false);
  });

  it("createDwellPrefetchHandlers는 빠른 통과(pass-through)를 취소하고 일정 시간 머무를 때만 발화한다", async () => {
    const trigger = vi.fn();
    const handlers = createDwellPrefetchHandlers(trigger, 25);

    handlers.onMouseEnter();
    handlers.onMouseLeave();
    await new Promise((r) => setTimeout(r, 35));
    expect(trigger).not.toHaveBeenCalled();

    handlers.onMouseEnter();
    await new Promise((r) => setTimeout(r, 40));
    expect(trigger).toHaveBeenCalledTimes(1);
  });
});
