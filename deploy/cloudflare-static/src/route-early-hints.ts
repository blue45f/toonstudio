/**
 * 경로별 `103 Early Hints` 정책.
 *
 * Cloudflare는 HTML 응답의 `Link: rel=preload|preconnect` 헤더를 읽어 같은 요청의 `103 Early Hints`로
 * 먼저 내보낸다. Worker가 103을 직접 쓰지 않고, 문서 응답의 `Link`를 경로별로 정확히 고르는 것이
 * 이 모듈의 책임이다. 모든 SPA 경로는 같은 셸(`index.html`)을 쓰므로 빌드 동기화된 루트 힌트(폰트·부트스트랩
 * 엔트리)는 공통이고, 여기서는 해시가 없는 안정 경로만 경로별로 덧붙인다(해시 청크를 하드코딩하면 배포마다
 * 404 preload가 된다).
 *
 * 원칙
 * - 경로별 추가 힌트는 {@link MAX_ROUTE_SPECIFIC_EARLY_HINTS}개 이하. 103 바이트와 경쟁 대역폭을 줄인다.
 * - `as=fetch` 힌트는 반드시 `crossorigin`을 붙인다. 앱의 `fetch()` 기본 자격 모드(same-origin)와 맞아야
 *   preload 캐시가 재사용되고 이중 다운로드가 생기지 않는다.
 * - Worker 호출(무료 일일 한도)을 새로 만드는 힌트는 금지한다. 대상은 Static Assets가 직접 내주는 경로만 쓴다.
 * - `/studio`·`/draw-app`은 `SharedArrayBuffer`가 필요한 교차 출처 격리(COOP/COEP) 경로다.
 */

export const MAX_ROUTE_SPECIFIC_EARLY_HINTS = 2;

/** `SharedArrayBuffer`·`Atomics.wait`가 필요한 교차 출처 격리 문서 경로. */
export const CROSS_ORIGIN_ISOLATED_ROUTE_PREFIXES = ["/studio", "/draw-app"] as const;

export const CROSS_ORIGIN_ISOLATION_HEADERS = Object.freeze({
  "cross-origin-opener-policy": "same-origin",
  // require-corp 대신 credentialless: 교차 출처 이미지·폰트가 CORP 헤더 없이도 자격 증명 없이 로드된다.
  "cross-origin-embedder-policy": "credentialless",
});

export interface RouteEarlyHintRule {
  /** 정확히 같은 경로이거나(exact가 아닐 때) `${prefix}/` 하위 경로에 적용한다. */
  readonly prefix: string;
  readonly exact?: boolean;
  readonly links: readonly string[];
}

/**
 * 저장소에 커밋되지 않고 `pnpm catalog:gen`(`scripts/build-static-catalog.ts`)이 `apps/web/public/data/`에
 * 만드는 힌트 대상. 계약 테스트와 `verify:early-hints`는 이 목록을 생성기 출력 목록과 대조한다.
 */
export const BUILD_GENERATED_EARLY_HINT_TARGETS = Object.freeze([
  "/data/catalog/manifest.json",
  "/data/home.json",
  "/data/ranking/popular-all.json",
]);

/**
 * 저장소에 커밋되지 않고 `scripts/materialize-studio-wasm.mjs`가 `config/studio-wasm-artifacts.json`의
 * `path`로 `apps/web/public/wasm/`에 내려받는(predev·prebuild·test:root) 힌트 대상.
 */
export const MATERIALIZED_WASM_EARLY_HINT_TARGETS = Object.freeze(["/wasm/studio-wasm64-drawing-core.wasm"]);

const STATIC_CATALOG_MANIFEST_HINT =
  '</data/catalog/manifest.json>; rel=preload; as=fetch; type="application/json"; crossorigin';
const HOME_SNAPSHOT_HINT =
  '</data/home.json>; rel=preload; as=fetch; type="application/json"; crossorigin';
const RANKING_POPULAR_ALL_HINT =
  '</data/ranking/popular-all.json>; rel=preload; as=fetch; type="application/json"; crossorigin';
const STUDIO_WASM_CORE_HINT =
  '</wasm/studio-wasm64-drawing-core.wasm>; rel=preload; as=fetch; type="application/wasm"; crossorigin';
const STUDIO_KO_I18N_HINT =
  '</i18n/studio/ko.json>; rel=preload; as=fetch; type="application/json"; crossorigin';
const EARLY_HINT_TARGET_PATTERN = /<([^>]+)>/u;
const EMPTY_EARLY_HINTS: readonly string[] = Object.freeze([]);

/**
 * 경로 우선순위대로 첫 일치 규칙만 적용한다.
 * `/`는 `CreatorHomeExperience`를 즉시 그려 `/data/home.json`을 요청하지 않으므로 제외하고,
 * 실제로 `/data/home.json`을 첫 페인트에서 무조건 읽는 `/discover`에만 힌트를 둔다.
 */
export const ROUTE_EARLY_HINT_RULES: readonly RouteEarlyHintRule[] = Object.freeze([
  { prefix: "/studio", links: Object.freeze([STUDIO_WASM_CORE_HINT, STUDIO_KO_I18N_HINT]) },
  { prefix: "/draw-app", links: Object.freeze([STUDIO_WASM_CORE_HINT, STUDIO_KO_I18N_HINT]) },
  { prefix: "/search", links: Object.freeze([STATIC_CATALOG_MANIFEST_HINT]) },
  { prefix: "/discover", exact: true, links: Object.freeze([HOME_SNAPSHOT_HINT]) },
  { prefix: "/explore", links: Object.freeze([STATIC_CATALOG_MANIFEST_HINT]) },
  { prefix: "/ranking", links: Object.freeze([RANKING_POPULAR_ALL_HINT, STATIC_CATALOG_MANIFEST_HINT]) },
]);

const DEFAULT_RULE_LINKS_WITHOUT_KO: ReadonlyMap<RouteEarlyHintRule, readonly string[]> = new Map(
  ROUTE_EARLY_HINT_RULES.map((rule) => [
    rule,
    Object.freeze(rule.links.filter((link) => link !== STUDIO_KO_I18N_HINT).slice(0, MAX_ROUTE_SPECIFIC_EARLY_HINTS)),
  ]),
);

const DEFAULT_RULE_LINKS_WITHOUT_RANKING_POPULAR: ReadonlyMap<RouteEarlyHintRule, readonly string[]> = new Map(
  ROUTE_EARLY_HINT_RULES.map((rule) => [
    rule,
    Object.freeze(rule.links.filter((link) => link !== RANKING_POPULAR_ALL_HINT).slice(0, MAX_ROUTE_SPECIFIC_EARLY_HINTS)),
  ]),
);

function isDefaultRankingSearch(search: string | null | undefined): boolean {
  if (!search || search === "?") return true;
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return (params.get("axis") ?? "popular").trim().toLowerCase() === "popular"
    && (params.get("type") ?? "all").trim().toLowerCase() === "all"
    && (params.get("period") ?? "weekly").trim().toLowerCase() === "weekly"
    && (params.get("platform") ?? "all").trim().toLowerCase() === "all"
    && (params.get("genre") ?? "all").trim().toLowerCase() === "all"
    && (params.get("status") ?? "all").trim().toLowerCase() === "all"
    && (params.get("pricing") ?? "all").trim().toLowerCase() === "all"
    && !params.get("minRating")
    && params.get("rising") !== "true"
    && params.get("refresh") !== "true";
}

export function normalizeDocumentPath(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

export function matchesRoutePrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix
    || (pathname.length > prefix.length && pathname.charCodeAt(prefix.length) === 47 && pathname.startsWith(prefix));
}

export function isCrossOriginIsolatedRoute(pathname: string): boolean {
  const normalized = normalizeDocumentPath(pathname);
  return CROSS_ORIGIN_ISOLATED_ROUTE_PREFIXES.some((prefix) => matchesRoutePrefix(normalized, prefix));
}

/** `<target>; rel=preload; ...` 한 줄에서 대상 경로를 꺼낸다. */
export function readEarlyHintTarget(linkValue: string): string | null {
  const match = EARLY_HINT_TARGET_PATTERN.exec(linkValue);
  return match ? match[1] ?? null : null;
}

function prefersKoreanAcceptLanguage(acceptLanguage: string | null | undefined): boolean {
  if (!acceptLanguage || acceptLanguage.trim() === "") return true;
  let bestKoQ = -1;
  let bestOtherQ = -1;
  let wildcardQ = -1;
  for (const rawPart of acceptLanguage.split(",")) {
    const [rawTag, ...params] = rawPart.split(";");
    const tag = rawTag?.trim().toLowerCase() ?? "";
    if (!tag) continue;
    let q = 1;
    for (const param of params) {
      const eqIdx = param.indexOf("=");
      if (eqIdx <= 0 || param.slice(0, eqIdx).trim().toLowerCase() !== "q") continue;
      const parsed = Number(param.slice(eqIdx + 1).trim());
      q = Number.isFinite(parsed) ? parsed : 0;
      break;
    }
    if (tag === "ko" || tag.startsWith("ko-")) {
      if (q === 0) return false;
      bestKoQ = Math.max(bestKoQ, q);
    } else if (tag === "*") {
      wildcardQ = Math.max(wildcardQ, q);
    } else {
      bestOtherQ = Math.max(bestOtherQ, q);
    }
  }
  if (bestKoQ > 0) return bestKoQ >= bestOtherQ;
  if (wildcardQ > 0 && bestOtherQ < wildcardQ) return true;
  return false;
}

/** 경로 전용 힌트(루트 공통 힌트 제외). 첫 일치 규칙만 쓰고 상한을 넘는 항목은 잘라낸다. */
export function resolveRouteEarlyHintLinks(
  pathname: string,
  rules: readonly RouteEarlyHintRule[] = ROUTE_EARLY_HINT_RULES,
  acceptLanguage?: string | null,
  search?: string | null,
): readonly string[] {
  const normalized = normalizeDocumentPath(pathname);
  const rule = rules.find((candidate) => (
    candidate.exact ? normalized === candidate.prefix : matchesRoutePrefix(normalized, candidate.prefix)
  ));
  if (!rule) return EMPTY_EARLY_HINTS;
  const includeKoreanStudioI18n = acceptLanguage === undefined || prefersKoreanAcceptLanguage(acceptLanguage);
  const includeRankingPopularAll = isDefaultRankingSearch(search);
  if (rules === ROUTE_EARLY_HINT_RULES) {
    if (!includeKoreanStudioI18n && rule.links.includes(STUDIO_KO_I18N_HINT)) {
      return DEFAULT_RULE_LINKS_WITHOUT_KO.get(rule) ?? EMPTY_EARLY_HINTS;
    }
    if (!includeRankingPopularAll && rule.links.includes(RANKING_POPULAR_ALL_HINT)) {
      return DEFAULT_RULE_LINKS_WITHOUT_RANKING_POPULAR.get(rule) ?? EMPTY_EARLY_HINTS;
    }
    return rule.links;
  }
  return rule.links
    .map((link) => link.trim())
    .filter((link) => link.length > 0 && readEarlyHintTarget(link) !== null)
    .filter((link) => includeKoreanStudioI18n || link !== STUDIO_KO_I18N_HINT)
    .filter((link) => includeRankingPopularAll || link !== RANKING_POPULAR_ALL_HINT)
    .slice(0, MAX_ROUTE_SPECIFIC_EARLY_HINTS);
}
