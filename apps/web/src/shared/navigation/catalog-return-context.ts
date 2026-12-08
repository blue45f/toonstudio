import { sanitizeReturnTo } from "./return-context";

const CATALOG_RETURN_PREFIXES = [
  "/discover",
  "/explore",
  "/ranking",
  "/calendar",
  "/search",
  "/library",
  "/recommend",
  "/random",
  "/compare",
  "/tags",
  "/authors",
  "/insights",
  "/news",
  "/author/",
  "/my",
] as const;

const SESSION_KEY_PREFIX = "toonstudio:catalog-return:";
const MAX_MEMORY_ENTRIES = 40;
const rememberedBySlug = new Map<string, string>();

export interface CatalogReturnTarget {
  readonly href: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly isDefaultExplore: boolean;
}

function splitPathAndSearch(target: string): { pathname: string; search: string } {
  const queryIndex = target.indexOf("?");
  if (queryIndex < 0) return { pathname: target, search: "" };
  return {
    pathname: target.slice(0, queryIndex),
    search: target.slice(queryIndex),
  };
}

export function extractTitleSlugFromHref(target: string): string | null {
  const sanitized = sanitizeReturnTo(target);
  if (!sanitized) return null;
  const { pathname } = splitPathAndSearch(sanitized);
  const match = /^\/title\/([^/]+)$/u.exec(pathname);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function sanitizeCatalogOrigin(candidate: unknown): string | null {
  const sanitized = sanitizeReturnTo(typeof candidate === "string" ? candidate : null);
  if (!sanitized) return null;
  const { pathname } = splitPathAndSearch(sanitized);
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/u, "") : pathname;
  const isCatalogOrigin = CATALOG_RETURN_PREFIXES.some(
    (prefix) =>
      prefix.endsWith("/")
        ? normalized.startsWith(prefix)
        : normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
  return isCatalogOrigin ? sanitized : null;
}

export function rememberCatalogReturnContext(slug: string, rawOrigin: string | null | undefined): void {
  const origin = sanitizeCatalogOrigin(rawOrigin);
  if (!slug || !origin) return;
  if (rememberedBySlug.has(slug)) {
    rememberedBySlug.delete(slug);
  }
  rememberedBySlug.set(slug, origin);
  while (rememberedBySlug.size > MAX_MEMORY_ENTRIES) {
    const oldest = rememberedBySlug.keys().next().value;
    if (oldest === undefined) break;
    rememberedBySlug.delete(oldest);
  }
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      window.sessionStorage.setItem(`${SESSION_KEY_PREFIX}${slug}`, origin);
    }
  } catch {
    // 스토리지 접근이 제한된 환경에서도 메모리 기록만으로 복귀 동선을 유지한다.
  }
}

export function rememberCatalogReturnContextFromNavigation(targetHref: string, currentLocation: string): void {
  const slug = extractTitleSlugFromHref(targetHref);
  if (!slug) return;
  rememberCatalogReturnContext(slug, currentLocation);
}

export function readRememberedCatalogReturn(slug: string | undefined): string | null {
  if (!slug) return null;
  const fromMemory = rememberedBySlug.get(slug);
  if (fromMemory) return sanitizeCatalogOrigin(fromMemory);
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return sanitizeCatalogOrigin(window.sessionStorage.getItem(`${SESSION_KEY_PREFIX}${slug}`));
    }
  } catch {
    return null;
  }
  return null;
}

export function clearRememberedCatalogReturnForTest(): void {
  rememberedBySlug.clear();
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      for (const key of Object.keys(window.sessionStorage)) {
        if (key.startsWith(SESSION_KEY_PREFIX)) {
          window.sessionStorage.removeItem(key);
        }
      }
    }
  } catch {
    // 무시
  }
}

function originLabelsForPath(pathname: string): readonly [string, string] {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/u, "") : pathname;
  if (normalized === "/discover" || normalized.startsWith("/discover/")) return ["작품 찾기", "Discover"];
  if (normalized === "/explore" || normalized.startsWith("/explore/")) return ["조건 탐색", "Explore"];
  if (normalized === "/ranking" || normalized.startsWith("/ranking/")) return ["통합 랭킹", "Rankings"];
  if (normalized === "/calendar" || normalized.startsWith("/calendar/")) return ["연재 캘린더", "Calendar"];
  if (normalized === "/search" || normalized.startsWith("/search/")) return ["작품 검색", "Search"];
  if (normalized === "/library" || normalized.startsWith("/library/")) return ["내 서재", "My library"];
  if (normalized === "/recommend" || normalized.startsWith("/recommend/")) return ["취향 추천", "Recommendations"];
  if (normalized === "/random" || normalized.startsWith("/random/")) return ["랜덤 작품", "Surprise pick"];
  if (normalized === "/compare" || normalized.startsWith("/compare/")) return ["작품 비교", "Compare"];
  if (normalized === "/tags" || normalized.startsWith("/tags/")) return ["태그 탐색", "Tags"];
  if (normalized === "/authors" || normalized.startsWith("/authors/") || normalized.startsWith("/author/")) {
    return ["작가 작품", "Author works"];
  }
  if (normalized === "/insights" || normalized.startsWith("/insights/")) return ["트렌드", "Trends"];
  if (normalized === "/news" || normalized.startsWith("/news/")) return ["새 소식", "News"];
  if (normalized === "/my" || normalized.startsWith("/my/")) return ["내 공간", "My space"];
  return ["작품 목록", "Story list"];
}

export function resolveCatalogReturnTarget(options: {
  readonly slug?: string;
  readonly stateReturnTo?: unknown;
  readonly queryReturnTo?: string | null;
}): CatalogReturnTarget {
  const origin =
    sanitizeCatalogOrigin(options.stateReturnTo)
    ?? sanitizeCatalogOrigin(options.queryReturnTo)
    ?? readRememberedCatalogReturn(options.slug);

  if (!origin) {
    return {
      href: "/explore",
      labelKo: "작품 목록",
      labelEn: "Story list",
      isDefaultExplore: true,
    };
  }

  const { pathname } = splitPathAndSearch(origin);
  const [labelKo, labelEn] = originLabelsForPath(pathname);
  return {
    href: origin,
    labelKo,
    labelEn,
    isDefaultExplore: false,
  };
}
