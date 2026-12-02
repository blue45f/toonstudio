/**
 * 경량 컴패니언 해시·쿼리 라우트 판정기 (QR 폰 팔레트 리모컨 · E-Ink 흑백 교정 보드).
 *
 * `qrcode` 등 무거운 라이브러리에 의존하지 않는 순수 리프 모듈이므로
 * `StudioRouter`가 `/studio/tools-companion#session=...&mode=qr-palette` 리다이렉트 직후
 * 대형 컴패니언 청크를 기다리지 않고 즉시 인터랙티브 팔레트를 렌더링할 수 있다.
 */

export const QR_REMOTE_CHANNEL_NAME = "toonstudio-hardware-remote-v1";

export interface ParsedCompanionHashAndQuery {
  readonly searchWithHashFallback: string;
  readonly qrSessionId: string | null;
  readonly isQrPaletteMode: boolean;
  readonly isEinkRedlineMode: boolean;
  readonly einkEpisode: string;
  readonly einkPage: number;
}

export function resolveEffectiveCompanionHash(locationHash: string): string {
  if (locationHash && locationHash !== "#") return locationHash;
  if (typeof window !== "undefined" && window.location?.hash && window.location.hash !== "#") {
    return window.location.hash;
  }
  return locationHash;
}

export function parseCompanionQueryAndHash(
  pathname: string,
  search: string,
  hash: string,
): ParsedCompanionHashAndQuery {
  const queryParams = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const hashRaw = hash.startsWith("#") ? hash.slice(1) : hash;
  const hashParams = new URLSearchParams(hashRaw);

  const merged = new URLSearchParams(queryParams);
  for (const [key, value] of hashParams.entries()) {
    if (!merged.has(key)) {
      merged.set(key, value);
    }
  }
  const mergedStr = merged.toString();

  const rawMode = (hashParams.get("mode") ?? queryParams.get("mode") ?? "").trim();
  const rawHashSession = (hashParams.get("session") ?? "").trim();
  const rawQuerySession = (queryParams.get("session") ?? "").trim();
  const candidateSession = rawHashSession || rawQuerySession || null;
  const isQrSessionToken = candidateSession !== null && /^qr-[a-z0-9_-]{3,}$/iu.test(candidateSession);
  const rawView = (queryParams.get("view") ?? "").trim();
  // 정본 리다이렉트(/studio/tools-companion -> /studio/companion/workspace?view=workspace) 뒤에도
  // QR 토큰 기반 팔레트 모드가 유지되도록 기본 view=workspace를 허용한다.
  const isQrPaletteMode =
    rawMode === "qr-palette"
    || (isQrSessionToken && (rawView === "" || rawView === "workspace"));

  const isEinkRedlineMode =
    rawView === "eink-redline"
    || (pathname.endsWith("/companion/review")
      && queryParams.get("contrast") === "mono"
      && queryParams.get("motion") === "none");

  const parsedPage = Number.parseInt(queryParams.get("page") ?? "1", 10);

  return {
    searchWithHashFallback: mergedStr ? `?${mergedStr}` : search,
    qrSessionId: candidateSession,
    isQrPaletteMode,
    isEinkRedlineMode,
    einkEpisode: (queryParams.get("episode") ?? "ep-01").slice(0, 48) || "ep-01",
    einkPage: Number.isFinite(parsedPage) && parsedPage > 0 ? Math.min(999, parsedPage) : 1,
  };
}
