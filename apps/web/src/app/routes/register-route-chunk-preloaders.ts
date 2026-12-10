import { resolveStudioRoute } from "@/domains/creator/studio-router/studio-route-manifest";
import {
  preloadRouteChunkForHref,
  registerRouteChunkLoaders,
  type RouteChunkLoaderEntry,
} from "@/shared/lib/route-chunk-preload";

/**
 * 접두사 → 청크 로더. 가장 긴 접두사가 먼저 매칭된다.
 * 무거운 에디터(`/studio/comic`, `/studio/brushes`, `/studio`) 및 3D(`/studio/bg3d`, `/studio/space`)는
 * 프리로드 경계 정책에 따라 의도적으로 자동/접두사 프리로더에서 제외한다.
 */
export const APP_ROUTE_CHUNK_LOADERS: readonly RouteChunkLoaderEntry[] = [
  ["/studio/motion-webtoon", () => import("@/domains/creator/motion-webtoon/MotionWebtoonPage")],
  ["/studio/easy-comic", () => import("@/domains/creator/easy-comic/EasyComicStudioPage")],
  ["/studio/publish", () => import("@/domains/creator/StudioPublishingCommandCenter")],
  ["/studio/growth", () => import("@/domains/engagement/CreatorGrowthLabPage")],
  ["/studio/ai-lab", () => import("@/domains/creator/ai/PersonalInferencePage")],
  ["/studio/manual", () => import("@/domains/creator/manual/StudioManualPage")],
  ["/studio/poser", () => import("@/domains/creator/scene-3d/StudioPoserPage")],
  ["/studio/new", () => import("@/domains/creator/studio-shell/StudioModeProjectCreatePage")],
  ["/showcase/promo", () => import("@/domains/creator/promo/StudioPromoPage")],
  ["/story-lab", () => import("@/domains/creator-resources/StoryLabPage")],
  ["/community", () => import("@/domains/community/CommunityPage")],
  ["/discover", () => import("@/domains/catalog/DiscoverHubPage")],
  ["/explore", () => import("@/domains/catalog/ExplorePage")],
  ["/search", () => import("@/domains/catalog/SearchPage")],
  ["/library", () => import("@/domains/catalog/LibraryPage")],
  ["/ranking", () => import("@/domains/catalog/RankingPage")],
  ["/create", () => import("@/domains/creator/CreateStartPage")],
  ["/pricing", () => import("./pricing-page")],
];

/** 초기 페인트가 끝난 유휴 시간대에 순차 예열할 6단계 전환·가이드·스토리 경로 목록. */
export const IDLE_PRELOAD_PRIORITY_ROUTES: readonly string[] = [
  "/create",
  "/studio/easy-comic",
  "/studio/motion-webtoon",
  "/showcase/promo",
  "/studio/publish",
  "/story-lab",
  "/studio/growth",
  "/studio/ai-lab",
  "/studio/manual",
];

registerRouteChunkLoaders(APP_ROUTE_CHUNK_LOADERS);

type IdleWindowLike = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

function isTestRuntime(): boolean {
  const meta = import.meta as unknown as { readonly env?: { readonly MODE?: string; readonly VITEST?: unknown } };
  return meta.env?.MODE === "test" || Boolean(meta.env?.VITEST);
}

function shouldSkipPreloadForNetwork(): boolean {
  if (typeof navigator === "undefined") return false;
  const conn = (navigator as unknown as {
    readonly connection?: { readonly saveData?: boolean; readonly effectiveType?: string };
  }).connection;
  return Boolean(conn && (conn.saveData === true || conn.effectiveType === "slow-2g" || conn.effectiveType === "2g"));
}

/**
 * 유휴 시간에 6단계 창작·가이드·스토리 경로 청크를 분산 예열해 화면 전환 대기 시간을 줄인다.
 * 데이터 절약/저속 연결에서는 자동으로 건너뛴다.
 */
export function scheduleIdleRouteChunkPreload(options?: {
  readonly routes?: readonly string[];
  readonly stepDelayMs?: number;
}): () => void {
  if (typeof window === "undefined" || shouldSkipPreloadForNetwork()) return () => undefined;
  const queue = [...(options?.routes ?? IDLE_PRELOAD_PRIORITY_ROUTES)];
  const stepDelayMs = Math.max(0, options?.stepDelayMs ?? 120);
  const idleWin = window as IdleWindowLike;
  let cancelled = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let idleId: number | null = null;

  const pumpNext = () => {
    if (cancelled || queue.length === 0) return;
    const nextHref = queue.shift();
    // 원고 편집 중에는 게시 의도가 있을 때만 선택적 일정 엔진을 내려받는다.
    const deferPublish = nextHref === "/studio/publish" && resolveStudioRoute(window.location).kind === "editor";
    if (nextHref && !deferPublish) preloadRouteChunkForHref(nextHref);
    if (queue.length === 0) return;
    if (typeof idleWin.requestIdleCallback === "function") {
      idleId = idleWin.requestIdleCallback(pumpNext, { timeout: 1_500 });
    } else {
      timerId = setTimeout(pumpNext, stepDelayMs);
    }
  };

  if (typeof idleWin.requestIdleCallback === "function") {
    idleId = idleWin.requestIdleCallback(pumpNext, { timeout: 1_200 });
  } else {
    timerId = setTimeout(pumpNext, stepDelayMs);
  }

  return () => {
    cancelled = true;
    if (idleId !== null && typeof idleWin.cancelIdleCallback === "function") {
      idleWin.cancelIdleCallback(idleId);
    }
    if (timerId !== null) clearTimeout(timerId);
  };
}

/**
 * 일반 `<a href="/...">` 요소까지 포괄해 hover/focus 의도 시점에 라우트 청크를 즉시 선로딩한다.
 */
export function installHoverRouteChunkPreloadDelegation(root: Document | HTMLElement = document): () => void {
  if (typeof root === "undefined" || typeof root.addEventListener !== "function") {
    return () => undefined;
  }
  const warmed = new Set<string>();
  const handleEvent = (event: Event) => {
    if (shouldSkipPreloadForNetwork()) return;
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!anchor) return;
    const href = anchor.getAttribute("href") ?? "";
    if (!href.startsWith("/") || href.startsWith("//") || warmed.has(href)) return;
    if (preloadRouteChunkForHref(href)) warmed.add(href);
  };
  root.addEventListener("pointerover", handleEvent, { passive: true });
  root.addEventListener("focusin", handleEvent, { passive: true });
  return () => {
    root.removeEventListener("pointerover", handleEvent);
    root.removeEventListener("focusin", handleEvent);
  };
}

if (typeof window !== "undefined" && typeof document !== "undefined" && !isTestRuntime()) {
  installHoverRouteChunkPreloadDelegation(document);
  scheduleIdleRouteChunkPreload();
}
