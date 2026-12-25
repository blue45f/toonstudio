/** 직전 결과로 돌아갈 때만 필요한 조건. 상세·공유 URL이나 영구 저장소에 검색어를 덧붙이지 않는다. */
const RESULT_KEYS = {
  "/market": ["section", "preset", "rights"],
  "/market/browse": [
    "q", "kind", "tag", "license", "publisher", "sort", "containsAi", "commercial", "engine",
    "origin", "exclude", "hideAcquired", "layout", "displaySort",
  ],
  "/market/wishlist": ["collection", "q"],
  "/market/compare": ["ids", "diff", "row"],
} as const;

export interface MarketResultOrigin {
  readonly pathname: keyof typeof RESULT_KEYS;
  readonly search: string;
}

export function marketResultHref(origin: MarketResultOrigin): string {
  const input = new URLSearchParams(origin.search);
  const selected = new URLSearchParams();
  for (const key of RESULT_KEYS[origin.pathname]) {
    const value = input.get(key);
    if (value) selected.set(key, value);
  }
  const query = selected.toString();
  return query ? `${origin.pathname}?${query}` : origin.pathname;
}

/** 이동 기록도 외부에서 주입될 수 있으므로 허용된 마켓 목록 경로와 공개 필터만 복원한다. */
export function resolveMarketReturn(state: unknown): string {
  if (state && typeof state === "object" && "marketReturnTo" in state && typeof state.marketReturnTo === "string") {
    const [pathname, search = ""] = state.marketReturnTo.split("?");
    if (
      pathname === "/market"
      || pathname === "/market/browse"
      || pathname === "/market/wishlist"
      || pathname === "/market/compare"
    ) {
      return marketResultHref({ pathname, search });
    }
  }
  return "/market/browse";
}

/** 앱 Link가 내부 이동에 전달하는 React Router state만 이용한다. 새 탭·직접 방문은 기본 목록으로 연결된다. */
export function marketDetailLink(id: string, returnTo?: string, terms = false) {
  const href = `/market/resource/${encodeURIComponent(id)}${terms ? "#market-trust-guarantee-heading" : ""}`;
  return returnTo ? { href, state: { marketReturnTo: returnTo } } : { href };
}
