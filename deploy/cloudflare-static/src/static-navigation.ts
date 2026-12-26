import { resolveDocumentCanonicalUrl, withDocumentCanonical } from "./document-canonical";
import { matchesIfNoneMatch, type AssetsBinding } from "./large-static-assets";
import {
  CROSS_ORIGIN_ISOLATION_HEADERS,
  isCrossOriginIsolatedRoute,
  matchesRoutePrefix,
  normalizeDocumentPath,
  readEarlyHintTarget,
  resolveRouteEarlyHintLinks,
} from "./route-early-hints";

const FILE_NAMESPACE = /^\/(?:assets|brand|data|fonts|icons|speculation-rules\.json|vrm|wasm)(?:\/|$)/iu;
const FILE_SUFFIX = /\.[^/]+\/?$/u;
const EXPLICIT_HTML_ACCEPT = /(?:^|,)\s*(?:text\/html|application\/xhtml\+xml)(?=\s*(?:[;,]|$))/iu;
const WILDCARD_OR_HTML_ACCEPT = /(?:^|,)\s*(?:text\/html|application\/xhtml\+xml|\*\/\*)(?=\s*(?:[;,]|$))/iu;
const DOCUMENT_COMPATIBLE_DESTINATIONS = new Set(["document", "iframe", "empty"]);

declare const __TOONSTUDIO_ROOT_PRELOAD_LINKS__: readonly string[] | undefined;

const ROOT_FONT_PRELOAD_PATH = "/fonts/space-grotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4C_k3HqU.woff2";
const ROOT_FONT_PRELOAD_LINK =
  `<${ROOT_FONT_PRELOAD_PATH}>; rel=preload; as=font; type="font/woff2"; crossorigin`;
const ROOT_SPECULATION_RULES_HEADER = '"/speculation-rules.json"';

function parseConfiguredPreloadLinks(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0);
}

export function resolveConfiguredRootPreloadLinks(): readonly string[] {
  const configured = typeof __TOONSTUDIO_ROOT_PRELOAD_LINKS__ === "undefined"
    ? []
    : parseConfiguredPreloadLinks(__TOONSTUDIO_ROOT_PRELOAD_LINKS__);
  if (configured.length === 0) return [ROOT_FONT_PRELOAD_LINK];
  return configured.some((entry) => entry.includes(`<${ROOT_FONT_PRELOAD_PATH}>`))
    ? configured
    : [ROOT_FONT_PRELOAD_LINK, ...configured];
}

const NOINDEX_NOFOLLOW_PREFIXES = [
  "/studio",
  "/admin",
  "/production",
  "/library",
  "/messages",
  "/me",
  "/my",
  "/settings",
  "/auth",
] as const;
const NOINDEX_NOFOLLOW_EXACT = new Set([
  "/market/library",
  "/market/manage",
  "/market/publish",
  "/market/wishlist",
]);
const NOINDEX_FOLLOW_EXACT = new Set([
  "/search",
  "/compare",
  "/random",
  "/market/compare",
]);

function collectExistingLinkInfo(existingHeader: string | null): {
  readonly targets: Set<string>;
  readonly entries: Set<string>;
} {
  const targets = new Set<string>();
  const entries = new Set<string>();
  if (!existingHeader) return { targets, entries };
  for (const rawEntry of existingHeader.split(",")) {
    const trimmed = rawEntry.trim();
    if (!trimmed) continue;
    entries.add(trimmed);
    const target = readEarlyHintTarget(trimmed);
    if (target) targets.add(target);
  }
  return { targets, entries };
}

export function applyRootHintHeaders(
  headers: Headers,
  preloadLinks: readonly string[] = resolveConfiguredRootPreloadLinks(),
): void {
  const { targets, entries } = collectExistingLinkInfo(headers.get("link"));
  for (const link of preloadLinks) {
    const trimmed = link.trim();
    if (!trimmed) continue;
    const target = readEarlyHintTarget(trimmed);
    if (entries.has(trimmed) || (target !== null && targets.has(target))) {
      continue;
    }
    headers.append("link", trimmed);
    entries.add(trimmed);
    if (target) targets.add(target);
  }
  if (!headers.has("speculation-rules")) {
    headers.set("speculation-rules", ROOT_SPECULATION_RULES_HEADER);
  }
}

/**
 * 루트(`/`) 셸을 폴백으로 재사용할 때도 `config/http-response-headers.json`의
 * 경로별 격리 헤더(COOP/COEP)와 검색엔진 색인 제어(X-Robots-Tag), 초기 힌트를 동일하게 보존한다.
 * 초기 힌트는 빌드 동기화된 루트 공통 힌트 뒤에 경로 전용 힌트(`route-early-hints.ts`)를 덧붙여
 * Cloudflare가 경로마다 다른 `103 Early Hints`를 내보내게 한다.
 */
export function applyDocumentRouteHeaders(
  pathname: string,
  headers: Headers,
  acceptLanguage?: string | null,
): void {
  const normalizedPath = normalizeDocumentPath(pathname);
  applyRootHintHeaders(headers, [
    ...resolveConfiguredRootPreloadLinks(),
    ...resolveRouteEarlyHintLinks(normalizedPath, undefined, acceptLanguage),
  ]);
  if (isCrossOriginIsolatedRoute(normalizedPath)) {
    for (const [name, value] of Object.entries(CROSS_ORIGIN_ISOLATION_HEADERS)) headers.set(name, value);
  }
  if (
    NOINDEX_NOFOLLOW_PREFIXES.some((prefix) => matchesRoutePrefix(normalizedPath, prefix))
    || normalizedPath.startsWith("/market/checkout/")
    || NOINDEX_NOFOLLOW_EXACT.has(normalizedPath)
  ) {
    headers.set("x-robots-tag", "noindex, nofollow, noarchive");
  } else if (NOINDEX_FOLLOW_EXACT.has(normalizedPath)) {
    headers.set("x-robots-tag", "noindex, follow");
  }
}

function decodeNavigationPath(url: URL): string | null {
  try {
    return decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
}

function isDocumentNavigation(request: Request, path: string): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (FILE_NAMESPACE.test(path) || FILE_SUFFIX.test(path)) return false;
  const mode = request.headers.get("sec-fetch-mode")?.trim().toLowerCase() ?? null;
  const destination = request.headers.get("sec-fetch-dest")?.trim().toLowerCase() ?? null;
  const accept = request.headers.get("accept");
  if (mode === "navigate") return true;
  if (mode === null && (destination === "document" || destination === "iframe")) return true;
  // Node.js fetch(undici) 배포 스모크 및 SW 문서 프리워밍은 sec-fetch-mode: cors를 동반하되 HTML Accept를 명시한다.
  if (
    accept !== null
    && EXPLICIT_HTML_ACCEPT.test(accept)
    && (destination === null || DOCUMENT_COMPATIBLE_DESTINATIONS.has(destination))
  ) {
    return true;
  }
  if (mode !== null || destination !== null) return false;
  // Fetch Metadata를 보내지 않는 브라우저·크롤러·curl도 문서를 열 수 있다.
  return WILDCARD_OR_HTML_ACCEPT.test(accept ?? "*/*");
}

const FNV1A_OFFSET_BASIS = 0x811c9dc5;
const FNV1A_PRIME = 0x01000193;

function fnv1aHex(value: string): string {
  let hash = FNV1A_OFFSET_BASIS;
  for (let i = 0; i < value.length; i += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(i), FNV1A_PRIME);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function buildCanonicalShellWeakEtag(
  shellEtag: string | null,
  canonicalUrl: string,
): string | null {
  const trimmed = shellEtag?.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/^W\//u, "").replace(/^"+|"+$/gu, "");
  if (!normalized) return null;
  return `W/"${normalized}-${fnv1aHex(canonicalUrl)}"`;
}

export async function serveStaticNavigation(
  request: Request,
  url: URL,
  assets: AssetsBinding,
): Promise<Response> {
  const response = await assets.fetch(request);
  const decodedPath = decodeNavigationPath(url);
  if (response.status !== 404) {
    const isHtml = /^text\/html(?:\s*;|$)/iu.test(response.headers.get("content-type") ?? "");
    const isDocumentPath = decodedPath !== null && !FILE_NAMESPACE.test(decodedPath) && !FILE_SUFFIX.test(decodedPath);
    if (response.ok && isHtml && isDocumentPath && (request.method === "GET" || request.method === "HEAD")) {
      const headers = new Headers(response.headers);
      // 프리렌더된 문서도 SPA 셸 폴백과 같은 경로별 힌트·격리·색인 계약을 받는다.
      applyDocumentRouteHeaders(decodedPath, headers, request.headers.get("accept-language"));
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }
    return response;
  }
  if (url.pathname !== "/" && decodedPath !== null && isDocumentNavigation(request, decodedPath)) {
    const shell = await assets.fetch(new Request(new URL("/", url), { method: request.method }));
    if (shell.ok && /^text\/html(?:\s*;|$)/iu.test(shell.headers.get("content-type") ?? "")) {
      const headers = new Headers(shell.headers);
      applyDocumentRouteHeaders(decodedPath, headers, request.headers.get("accept-language"));
      headers.set("cache-control", "no-cache");
      headers.append("vary", "Accept, Sec-Fetch-Mode, Sec-Fetch-Dest");
      const canonicalUrl = resolveDocumentCanonicalUrl(url.pathname);
      if (canonicalUrl === null) {
        const shellEtag = headers.get("etag");
        if (shellEtag && matchesIfNoneMatch(request, shellEtag)) {
          await shell.body?.cancel().catch(() => undefined);
          headers.delete("content-length");
          return new Response(null, { status: 304, headers });
        }
        return new Response(shell.body, { status: shell.status, headers });
      }
      // 본문이 경로마다 달라지므로 루트 ETag에 canonical URL 해시를 결합한 결정적 약한 ETag를 부여한다.
      const weakEtag = buildCanonicalShellWeakEtag(shell.headers.get("etag"), canonicalUrl);
      headers.delete("content-length");
      if (weakEtag) {
        headers.set("etag", weakEtag);
        if (matchesIfNoneMatch(request, weakEtag)) {
          await shell.body?.cancel().catch(() => undefined);
          return new Response(null, { status: 304, headers });
        }
      } else {
        headers.delete("etag");
      }
      if (request.method === "HEAD") {
        await shell.body?.cancel().catch(() => undefined);
        return new Response(null, { status: shell.status, headers });
      }
      const body = withDocumentCanonical(await shell.text(), canonicalUrl);
      return new Response(body, { status: shell.status, headers });
    }
  }
  // 존재하지 않는 청크에 HTML이나 장기 캐시를 주면 새로고침으로도 복구되지 않는다.
  return new Response(request.method === "HEAD" ? null : "Not Found", {
    status: 404,
    headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" },
  });
}
