import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { registerRouteChunkLoaders } from "@/shared/lib/route-chunk-preload";
import { getSharedResourceCache, resetSharedResourceCacheForTest } from "@/shared/runtime/intelligent-resource-cache";

import {
  createDwellPrefetchHandlers,
  getPrefetchIntentCacheSizeForTest,
  PREFETCH_DEDUP_CHANNEL_NAME,
  prefetchCatalogTitleIntent,
  prefetchRouteIntent,
  prefetchStudio3dToolIntent,
  prefetchStudioExportIntent,
  resetPredictivePrefetchForTest,
  scheduleDwellRoutePrefetch,
} from "./predictive-prefetch";

function createFakeBroadcastChannelClass() {
  const rooms = new Map<string, Set<FakeBroadcastChannel>>();
  const closedNames: string[] = [];

  class FakeBroadcastChannel {
    readonly name: string;
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
    private readonly listeners = new Set<(event: MessageEvent<unknown>) => void>();
    private closed = false;

    constructor(name: string) {
      this.name = name;
      let peers = rooms.get(name);
      if (!peers) {
        peers = new Set();
        rooms.set(name, peers);
      }
      peers.add(this);
    }

    addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void): void {
      if (type === "message") this.listeners.add(listener);
    }

    removeEventListener(type: string, listener: (event: MessageEvent<unknown>) => void): void {
      if (type === "message") this.listeners.delete(listener);
    }

    postMessage(data: unknown): void {
      if (this.closed) throw new Error("channel closed");
      const peers = rooms.get(this.name);
      if (!peers) return;
      const event = { data } as MessageEvent<unknown>;
      for (const peer of peers) {
        if (peer === this || peer.closed) continue;
        peer.onmessage?.(event);
        for (const listener of peer.listeners) {
          listener(event);
        }
      }
    }

    close(): void {
      if (this.closed) return;
      this.closed = true;
      closedNames.push(this.name);
      rooms.get(this.name)?.delete(this);
    }
  }

  return { FakeBroadcastChannel, rooms, closedNames };
}

describe("predictive-prefetch", () => {
  beforeEach(() => {
    resetSharedResourceCacheForTest();
    resetPredictivePrefetchForTest();
  });

  afterEach(() => {
    registerRouteChunkLoaders([]);
    resetPredictivePrefetchForTest();
    vi.useRealTimers();
    vi.unstubAllGlobals();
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

  it("BroadcastChannel을 통해 형제 탭과 프리페치 쿨다운을 동기화해 중복 요청을 차단한다", () => {
    const { FakeBroadcastChannel, closedNames } = createFakeBroadcastChannelClass();
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

    const discoverLoader = vi.fn(async () => undefined);
    const exploreLoader = vi.fn(async () => undefined);
    const catalogLoader = vi.fn(async () => undefined);
    registerRouteChunkLoaders([
      ["/discover", discoverLoader],
      ["/explore", exploreLoader],
      ["/catalog", catalogLoader],
    ]);

    const sibling = new FakeBroadcastChannel(PREFETCH_DEDUP_CHANNEL_NAME);
    const receivedFromLocal: unknown[] = [];
    sibling.addEventListener("message", (event) => {
      receivedFromLocal.push(event.data);
    });

    // 로컬 프리페치 발화 시 형제 탭으로 warmed 브로드캐스트 전송
    expect(prefetchRouteIntent("/discover")).toBe(true);
    expect(discoverLoader).toHaveBeenCalledTimes(1);
    expect(receivedFromLocal).toHaveLength(1);
    expect(receivedFromLocal[0]).toEqual(
      expect.objectContaining({ type: "warmed", key: "route:/discover" }),
    );

    // 형제 탭이 먼저 워밍한 경로·작품은 로컬 쿨다운 동안 중복 실행하지 않음
    sibling.postMessage({ type: "warmed", key: "route:/explore", at: Date.now() });
    expect(prefetchRouteIntent("/explore")).toBe(false);
    expect(exploreLoader).not.toHaveBeenCalled();

    sibling.postMessage({ type: "warmed", key: "title:moonlit-ink", at: Date.now() });
    expect(
      prefetchCatalogTitleIntent({
        slug: "moonlit-ink",
        coverImage: "https://cdn.toonstudio.cloud/covers/moonlit.webp",
      }),
    ).toBe(false);

    // 잘못된 스키마·길이 초과·비유한 타임스탬프 메시지는 엄격히 무시함
    sibling.postMessage(null);
    sibling.postMessage({ type: "unknown", key: "route:/catalog", at: Date.now() });
    sibling.postMessage({ type: "warmed", key: "", at: Date.now() });
    sibling.postMessage({ type: "warmed", key: "route:/" + "x".repeat(250), at: Date.now() });
    sibling.postMessage({ type: "warmed", key: "route:/catalog", at: Number.NaN });
    sibling.postMessage({ type: "warmed", key: "route:/catalog", at: Number.POSITIVE_INFINITY });
    expect(prefetchRouteIntent("/catalog")).toBe(true);
    expect(catalogLoader).toHaveBeenCalledTimes(1);

    // resetPredictivePrefetchForTest 호출 시 채널을 안전하게 닫고 정리함
    sibling.close();
    resetPredictivePrefetchForTest();
    expect(closedNames).toContain(PREFETCH_DEDUP_CHANNEL_NAME);
  });

  it("미래 타임스탬프 브로드캐스트를 거부·클램프하고 시계 역전 시 쿨다운 잠금을 방지한다", () => {
    vi.useFakeTimers();
    const baseNow = 1_770_000_000_000;
    vi.setSystemTime(baseNow);

    const { FakeBroadcastChannel } = createFakeBroadcastChannelClass();
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

    const futureLoader = vi.fn(async () => undefined);
    const clampedLoader = vi.fn(async () => undefined);
    const skewLoader = vi.fn(async () => undefined);
    registerRouteChunkLoaders([
      ["/future-route", futureLoader],
      ["/clamped-route", clampedLoader],
      ["/skew-route", skewLoader],
    ]);

    // 채널 초기화
    expect(prefetchRouteIntent("/seed")).toBe(false);
    const sibling = new FakeBroadcastChannel(PREFETCH_DEDUP_CHANNEL_NAME);

    // 1) 1시간 미래 타임스탬프 메시지는 거부되어 로컬 프리페치를 억제하지 않는다
    sibling.postMessage({ type: "warmed", key: "route:/future-route", at: baseNow + 3_600_000 });
    expect(prefetchRouteIntent("/future-route")).toBe(true);
    expect(futureLoader).toHaveBeenCalledTimes(1);

    // 2) 허용 범위 내 소폭 미래(at = now + 500)는 now로 클램프되어 3000ms 뒤 즉시 만료된다
    sibling.postMessage({ type: "warmed", key: "route:/clamped-route", at: baseNow + 500 });
    expect(prefetchRouteIntent("/clamped-route")).toBe(false);
    expect(clampedLoader).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3_000);
    expect(prefetchRouteIntent("/clamped-route")).toBe(true);
    expect(clampedLoader).toHaveBeenCalledTimes(1);

    // 3) 시스템 시계가 과거로 역전되면(nowMs < prev) 기존 항목을 만료로 간주해 잠기지 않는다
    expect(prefetchRouteIntent("/skew-route")).toBe(true);
    expect(skewLoader).toHaveBeenCalledTimes(1);
    expect(prefetchRouteIntent("/skew-route")).toBe(false);
    vi.setSystemTime(baseNow - 10_000);
    expect(prefetchRouteIntent("/skew-route")).toBe(true);
    expect(
      getSharedResourceCache().get<{ readonly warmedAt: number }>("route-intent:/skew-route")?.warmedAt,
    ).toBe(baseNow - 10_000);

    sibling.close();
  });

  it("장시간 세션에서 인텐트 타임스탬프 맵이 512개 상한을 넘기면 가장 오래된 항목부터 정리한다", () => {
    const { FakeBroadcastChannel } = createFakeBroadcastChannelClass();
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

    // 채널 초기화
    prefetchRouteIntent("/seed");
    expect(getSharedResourceCache().has("route-intent:/seed")).toBe(true);
    const sibling = new FakeBroadcastChannel(PREFETCH_DEDUP_CHANNEL_NAME);
    const baseAt = Date.now();
    for (let i = 0; i < 600; i += 1) {
      sibling.postMessage({ type: "warmed", key: `route:/title/item-${String(i)}`, at: baseAt + i });
    }
    expect(getPrefetchIntentCacheSizeForTest()).toBe(512);
    sibling.close();
  });

  it("BroadcastChannel 미지원 또는 생성 실패 환경에서도 로컬 프리페치는 예외 없이 동작한다", () => {
    registerRouteChunkLoaders([
      ["/discover", async () => undefined],
      ["/explore", async () => undefined],
    ]);
    vi.stubGlobal("BroadcastChannel", undefined);
    expect(prefetchRouteIntent("/discover")).toBe(true);

    resetPredictivePrefetchForTest();
    vi.stubGlobal(
      "BroadcastChannel",
      class BlockedBroadcastChannel {
        constructor() {
          throw new Error("opaque origin blocked");
        }
      },
    );
    expect(prefetchRouteIntent("/explore")).toBe(true);
  });

  it("scheduleDwellRoutePrefetch는 빠른 커서 스침에서 0건만 발화하고 머무름 후에만 라우트를 프리페치한다", () => {
    vi.useFakeTimers();

    // 밀집 그리드 12개 카드를 빠르게 스쳐 지나가며 즉시 취소(멱등 cancel 포함)
    for (let i = 0; i < 12; i += 1) {
      const cancel = scheduleDwellRoutePrefetch(`/title/fast-${String(i)}`, { dwellMs: 65 });
      vi.advanceTimersByTime(15);
      cancel();
      cancel();
    }
    vi.advanceTimersByTime(500);
    const cache = getSharedResourceCache();
    for (let i = 0; i < 12; i += 1) {
      expect(cache.has(`route-intent:/title/fast-${String(i)}`)).toBe(false);
    }

    // 기본 dwellMs(65ms) 이상 머무르면 정확히 1회 발화
    const cancelStationary = scheduleDwellRoutePrefetch("/title/focused-card", {
      scopeId: "discover-grid",
    });
    vi.advanceTimersByTime(64);
    expect(cache.has("route-intent:/title/focused-card")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(cache.has("route-intent:/title/focused-card")).toBe(true);
    cancelStationary();

    // dwellMs 상한(1000ms) 및 하한(0ms) 클램프 검증
    scheduleDwellRoutePrefetch("/title/clamped-high", { dwellMs: 9_999 });
    vi.advanceTimersByTime(999);
    expect(cache.has("route-intent:/title/clamped-high")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(cache.has("route-intent:/title/clamped-high")).toBe(true);

    scheduleDwellRoutePrefetch("/title/clamped-low", { dwellMs: -50 });
    vi.advanceTimersByTime(0);
    expect(cache.has("route-intent:/title/clamped-low")).toBe(true);
  });
});
