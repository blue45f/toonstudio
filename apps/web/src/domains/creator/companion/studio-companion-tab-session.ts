/**
 * 이 탭의 편집기가 보조 창과 쓰던 연결 번호.
 *
 * 편집기를 새로고침해도 열어 둔 보조 창이 다시 이어지게 탭 저장소에 남긴다. 복제한 탭이나 다른 원고까지 되찾으면
 * 편집기 둘이 보조 창 하나를 다투므로, 같은 주소를 새로고침했을 때만 되찾는다.
 */
const COMPANION_SESSION_KEY = "toonstudio.companion-session";

const pageOf = ({ location }: Window): string => `${location.pathname}${location.search}`;

export function rememberStudioCompanionSession(view: Window, sessionId: string): void {
  try {
    view.sessionStorage.setItem(COMPANION_SESSION_KEY, JSON.stringify({ sessionId, page: pageOf(view) }));
  } catch {
    // 저장이 막힌 브라우저에서는 새로고침한 뒤 메뉴에서 보조 창을 다시 연다.
  }
}

/** 보조 창을 이을 주소 뒷부분. 되찾을 번호가 없으면 지금 주소를 그대로 돌려준다. */
export function studioCompanionResumeSearch(view: Window): string {
  const { search } = view.location;
  try {
    const params = new URLSearchParams(search);
    const [navigation] = view.performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    if (params.has("session") || navigation?.type !== "reload") return search;
    const saved = JSON.parse(view.sessionStorage.getItem(COMPANION_SESSION_KEY) ?? "null") as { sessionId?: unknown; page?: unknown } | null;
    if (typeof saved?.sessionId !== "string" || saved.page !== pageOf(view)) return search;
    params.set("session", saved.sessionId);
    return `?${params}`;
  } catch {
    return search;
  }
}
