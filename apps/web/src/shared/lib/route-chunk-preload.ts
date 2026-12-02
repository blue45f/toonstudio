/**
 * 무거운 진입 청크 의도 시점 미리 받기.
 *
 * 문제: /create·/studio/new·/studio/poser 같은 무거운 진입은 첫 이동 때 청크를
 * 내려받느라 6~10초의 빈 화면이 생긴다. 링크에 마우스를 올리거나 키보드 포커스를
 * 두는 것은 이동 의도의 가장 이른 신호라, 그 시점에 청크만 미리 받는다.
 *
 * 규칙:
 * - 호버·포커스에서만 동작한다. 페이지 진입과 무관하게 미리 받지 않는다.
 * - 같은 청크는 한 번만 받는다(모듈·진행 중 프로미스 캐시).
 * - 데이터 절약 모드(saveData)나 느린 연결(2G)에서는 받지 않는다.
 * - 로딩 실패는 조용히 무시한다 — 실제 이동 때 lazy 경계가 다시 시도한다.
 * - 실제 진행률은 청크 로딩에서 얻을 수 없어 가짜 %를 만들지 않는다.
 *
 * 호출부: 공용 Link(공유 내비게이션)가 호버·포커스에서
 * `preloadRouteChunkForHref`를 부른다. `prefetch={false}`면 받지 않는다.
 */

type RouteChunkLoader = () => Promise<unknown>;

/** 접두사 → 청크 로더. 가장 긴 접두사가 먼저 매칭된다. */
const ROUTE_CHUNK_LOADERS: readonly (readonly [string, RouteChunkLoader])[] = [
  ["/studio/new", () => import("@/domains/creator/studio-shell/StudioModeProjectCreatePage")],
  ["/studio/poser", () => import("@/domains/creator/scene-3d/StudioPoserPage")],
  ["/community", () => import("@/domains/community/CommunityPage")],
  ["/discover", () => import("@/domains/catalog/DiscoverHubPage")],
  ["/explore", () => import("@/domains/catalog/ExplorePage")],
  ["/search", () => import("@/domains/catalog/SearchPage")],
  ["/library", () => import("@/domains/catalog/LibraryPage")],
  ["/ranking", () => import("@/domains/catalog/RankingPage")],
  ["/create", () => import("@/domains/creator/CreateStartPage")],
  ["/pricing", () => import("@/app/routes/pricing-page")],
];

const preloaded = new Set<string>();
const inFlight = new Map<string, Promise<unknown>>();

function pathnameOf(href: string): string | null {
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  const queryIndex = href.indexOf("?");
  const withoutQuery = queryIndex < 0 ? href : href.slice(0, queryIndex);
  const hashIndex = withoutQuery.indexOf("#");
  return hashIndex < 0 ? withoutQuery : withoutQuery.slice(0, hashIndex);
}

function isLowDataConnection(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as unknown as {
    readonly connection?: {
      readonly saveData?: boolean;
      readonly effectiveType?: string;
    };
  }).connection;
  if (!connection) return false;
  if (connection.saveData === true) return true;
  return connection.effectiveType === "slow-2g" || connection.effectiveType === "2g";
}

/** href에 매칭되는 청크 로더를 돌려준다. 매칭되는 진입이 없으면 null이다. */
export function resolveRouteChunkLoader(href: string): RouteChunkLoader | null {
  return resolveRouteChunkEntry(href)?.loader ?? null;
}

function resolveRouteChunkEntry(href: string): { readonly prefix: string; readonly loader: RouteChunkLoader } | null {
  const pathname = pathnameOf(href);
  if (pathname === null) return null;
  let best: { readonly prefix: string; readonly loader: RouteChunkLoader } | null = null;
  for (const [prefix, loader] of ROUTE_CHUNK_LOADERS) {
    const matches = pathname === prefix || pathname.startsWith(`${prefix}/`);
    if (matches && (best === null || prefix.length > best.prefix.length)) {
      best = { prefix, loader };
    }
  }
  return best;
}

/**
 * href의 진입 청크를 미리 받는다. 매칭되는 진입이 없거나 받을 수 없는
 * 조건이면 false를 돌려준다. 이미 받았거나 받는 중이면 다시 받지 않는다.
 */
export function preloadRouteChunkForHref(href: string): boolean {
  if (isLowDataConnection()) return false;
  const entry = resolveRouteChunkEntry(href);
  if (entry === null) return false;
  const { prefix, loader } = entry;
  if (preloaded.has(prefix)) return true;
  if (inFlight.has(prefix)) return true;
  const pending = loader()
    .then(() => {
      preloaded.add(prefix);
      inFlight.delete(prefix);
    })
    .catch(() => {
      inFlight.delete(prefix);
    });
  inFlight.set(prefix, pending);
  return true;
}
