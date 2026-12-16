import { Injectable } from "@nestjs/common";
import { tap } from "rxjs";

import { getCatalogState } from "@toonstudio/contracts/catalog";

import type { CallHandler, ExecutionContext, NestInterceptor } from "@nestjs/common";
import type { Request, Response } from "express";

// Public catalog read endpoints that safely bypass user/session personalization when anonymous.
const PUBLIC_CATALOG_PATHS = new Set([
  "/api/home",
  "/api/calendar",
  "/api/insights",
  "/api/ranking",
  "/api/explore",
  "/api/tags",
  "/api/authors",
  "/api/titles",
  "/api/search",
  "/api/kmas/book-webtoons",
]);

export function isPublicCatalogReadPath(rawPath: string): boolean {
  const normalized = rawPath.replace(/\/+$/, "").toLowerCase();
  if (PUBLIC_CATALOG_PATHS.has(normalized)) return true;
  if (normalized.startsWith("/api/titles/")) {
    const rest = normalized.slice("/api/titles/".length);
    return rest.length > 0 && !rest.includes("/");
  }
  if (normalized.startsWith("/api/authors/")) {
    const rest = normalized.slice("/api/authors/".length);
    return rest.length > 0 && !rest.includes("/");
  }
  return false;
}
const NO_STORE = "no-store, max-age=0";
const PRIVATE_NO_STORE = "private, no-store, max-age=0";
const PUBLIC_STALE_IF_ERROR_SECONDS = 86_400;

const EXACT_SENSITIVE_HEADERS = new Set([
  "cookie",
  "authorization",
  "proxy-authorization",
  "x-user-id",
  "x-session-token",
  "x-api-key",
  "range",
]);

const SENSITIVE_HEADER_PREFIXES = [
  "x-session-",
  "x-auth-",
  "x-user-",
  "x-admin-",
  "x-csrf-",
] as const;

type CacheEnvironment = Partial<Record<
  "CATALOG_PUBLIC_CACHE_SECONDS" | "KMAS_PRV_KEY" | "KMAS_MERGE_ON_ACCESS",
  string | undefined
>>;

export function catalogPublicCacheSeconds(environment: CacheEnvironment): number {
  // Request-time KMAS enrichment mutates the read model; do not edge-cache it.
  if (environment.KMAS_PRV_KEY?.trim() && environment.KMAS_MERGE_ON_ACCESS !== "0") return 0;
  const raw = environment.CATALOG_PUBLIC_CACHE_SECONDS?.trim();
  if (!raw) return 30;
  const seconds = Number(raw);
  return Number.isInteger(seconds) && seconds >= 0 && seconds <= 300 ? seconds : 0;
}

function hasCredentialOrRangeHeaders(headers: Request["headers"] | undefined): boolean {
  if (!headers) return false;
  for (const rawName of Object.keys(headers)) {
    if (headers[rawName] === undefined) continue;
    const name = rawName.toLowerCase();
    if (EXACT_SENSITIVE_HEADERS.has(name)) return true;
    if (SENSITIVE_HEADER_PREFIXES.some((prefix) => name.startsWith(prefix))) return true;
  }
  return false;
}

function appendVaryIfMissing(res: Response, headerName: string): void {
  const existing = res.getHeader("Vary");
  const existingText = Array.isArray(existing)
    ? existing.join(", ")
    : typeof existing === "string"
      ? existing
      : "";
  const tokens = existingText
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
  if (!tokens.includes(headerName.toLowerCase())) {
    res.vary(headerName);
  }
}

export function buildAnonymousCatalogCacheControl(seconds: number): string {
  const browserMaxAge = seconds;
  const edgeSMaxAge = Math.min(600, Math.max(120, seconds * 4));
  const swrSeconds = Math.min(3_600, Math.max(600, seconds * 20));
  return `public, max-age=${browserMaxAge}, s-maxage=${edgeSMaxAge}, stale-while-revalidate=${swrSeconds}, stale-if-error=${PUBLIC_STALE_IF_ERROR_SECONDS}`;
}

@Injectable()
export class CatalogPublicCacheInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    if (typeof context.getType === "function" && context.getType() !== "http") return next.handle();
    const http = context.switchToHttp();
    const req = http.getRequest<Request | undefined>();
    const res = http.getResponse<Response>();
    if (typeof req?.path !== "string" || !isPublicCatalogReadPath(req.path)) {
      return next.handle();
    }

    const method = (req.method ?? "").toUpperCase();
    const safeReadMethod = method === "GET" || method === "HEAD";
    const credentialed = hasCredentialOrRangeHeaders(req.headers);

    const markCredentialedPrivate = () => {
      if (res.headersSent) return;
      appendVaryIfMissing(res, "Cookie");
      appendVaryIfMissing(res, "Authorization");
      appendVaryIfMissing(res, "X-User-Id");
      res.setHeader("Cache-Control", PRIVATE_NO_STORE);
      res.removeHeader("CDN-Cache-Control");
    };

    const noStore = () => {
      if (res.headersSent) return;
      res.setHeader("Cache-Control", credentialed ? PRIVATE_NO_STORE : NO_STORE);
      res.removeHeader("CDN-Cache-Control");
    };

    if (credentialed || !safeReadMethod) {
      // 인증·쿠키·범위 요청이나 변경 요청은 절대 공유 캐시에 넣지 않고 Vary에 인증 축을 보존한다.
      markCredentialedPrivate();
    } else {
      // 익명 공개 카탈로그 GET/HEAD는 CDN/엣지가 안전하게 공유 캐시할 수 있도록
      // Cookie·Authorization·X-User-Id를 Vary에 추가하지 않고 Origin·Accept-Encoding만 유지한다.
      appendVaryIfMissing(res, "Accept-Encoding");
      noStore();
    }

    return next.handle().pipe(tap({
      next: () => {
        if (res.headersSent) return;
        const hasSetCookie = res.getHeader("Set-Cookie") !== undefined;
        if (hasSetCookie) {
          markCredentialedPrivate();
          return;
        }
        const seconds = catalogPublicCacheSeconds(process.env);
        if (
          !seconds || credentialed || !safeReadMethod || res.statusCode !== 200
          || getCatalogState().titleCount === 0
        ) return;
        res.setHeader("Cache-Control", buildAnonymousCatalogCacheControl(seconds));
      },
      error: noStore,
    }));
  }
}
