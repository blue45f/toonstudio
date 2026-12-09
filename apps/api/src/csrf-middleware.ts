import {
  TOONSPECTRUM_CSRF_HEADER,
  TOONSPECTRUM_CSRF_HEADER_VALUE,
  isCsrfProtectedMethod,
} from "@toonstudio/contracts/security/csrf";

import { allowedCorsOrigins } from "./config/cors";
import { getSessionAuthenticationSource } from "./session-middleware";

import type { NextFunction, Request, Response } from "express";

const ALLOWED_MISSING_ORIGIN_FETCH_SITES = new Set(["same-origin"]);
const ALLOWED_MISSING_ORIGIN_FETCH_MODES = new Set(["cors", "same-origin"]);

function normalizedRequestPath(value: string): string | null {
  const withoutQuery = value.split("?", 1)[0] ?? "";
  let decoded: string;
  try {
    decoded = decodeURIComponent(withoutQuery);
  } catch {
    return null;
  }
  const rooted = decoded.startsWith("/") ? decoded : `/${decoded}`;
  let end = rooted.length;
  while (end > 1 && rooted[end - 1] === "/") end -= 1;
  const normalized = rooted.slice(0, end);
  // Nest/Express routes are case-insensitive by default, so the security
  // classifier must canonicalize case before matching the same route family.
  return normalized.toLowerCase();
}

/**
 * Authentication POSTs can establish or replace an ambient HttpOnly session even
 * before a cookie exists. They therefore need login-CSRF protection as well as
 * the ordinary cookie-authenticated mutation boundary.
 */
export function isAuthMutationRequest(req: Request): boolean {
  const candidates = [
    normalizedRequestPath(req.path),
    normalizedRequestPath(req.originalUrl),
  ];
  return candidates.some((path) =>
    path === "/auth"
    || path === "/api/auth"
    || path?.startsWith("/auth/") === true
    || path?.startsWith("/api/auth/") === true
  );
}

/**
 * Guest jam tickets are minted without a session cookie. They still need the
 * same Origin + CSRF-header proof as login POSTs so a foreign site cannot
 * drive ticket issuance from the victim's browser.
 */
export function isStudioRealtimeTicketMutationRequest(req: Request): boolean {
  const candidates = [
    normalizedRequestPath(req.path),
    normalizedRequestPath(req.originalUrl),
  ];
  return candidates.some(
    (path) =>
      path === "/studio-realtime/tickets"
      || path === "/api/studio-realtime/tickets",
  );
}

/** 비로그인 설문과 철회에도 브라우저의 허용 출처와 앱 헤더 증명을 요구한다. */
export function isCommunityParticipationMutationRequest(req: Request): boolean {
  const candidates = [normalizedRequestPath(req.path), normalizedRequestPath(req.originalUrl)];
  return candidates.some((path) =>
    path === "/community/participation"
    || path === "/api/community/participation"
    || path === "/community/participation/withdraw"
    || path === "/api/community/participation/withdraw",
  );
}

/**
 * Sign in with Apple is the one intentional cross-site unsafe-method callback.
 * Apple posts the authorization response as form-urlencoded when name/email
 * scopes are requested. The controller still requires a signed, browser-bound
 * state cookie and validates the ID-token nonce, so this exception is limited
 * to the exact callback transport rather than weakening auth POSTs generally.
 */
export function isAppleOAuthFormPostCallback(req: Request): boolean {
  if (req.method.toUpperCase() !== "POST") return false;
  const contentType = singleHeaderValue(req.headers["content-type"])
    ?.toLowerCase()
    .split(";", 1)[0]
    ?.trim();
  if (contentType !== "application/x-www-form-urlencoded") return false;
  const candidates = [
    normalizedRequestPath(req.path),
    normalizedRequestPath(req.originalUrl),
  ];
  return candidates.some(
    (path) =>
      path === "/auth/oauth/apple/callback"
      || path === "/api/auth/oauth/apple/callback",
  );
}

/**
 * 조직 SSO SAML도 Apple과 같은 cross-site form_post 콜백이다. IdP가
 * SAMLResponse를 application/x-www-form-urlencoded로 POST한다. 컨트롤러가
 * 서명된 브라우저 바운드 state 쿠키를 요구하고 SAML Assertion 서명을
 * 검증하므로, 예외는 정확한 콜백 경로에만 둔다. 제공자 id는 경로의
 * 한 세그먼트이며, 다른 /api/auth/sso/* 경로는 예외가 아니다.
 */
export function isSamlFormPostCallback(req: Request): boolean {
  if (req.method.toUpperCase() !== "POST") return false;
  const contentType = singleHeaderValue(req.headers["content-type"])
    ?.toLowerCase()
    .split(";", 1)[0]
    ?.trim();
  if (contentType !== "application/x-www-form-urlencoded") return false;
  const candidates = [
    normalizedRequestPath(req.path),
    normalizedRequestPath(req.originalUrl),
  ];
  return candidates.some(
    (path) =>
      path !== null && /^\/api\/auth\/sso\/[^/]+\/callback$/u.test(path),
  );
}

function singleHeaderValue(value: string | string[] | undefined): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parseCanonicalBrowserOrigin(
  origin: string,
  env: NodeJS.ProcessEnv,
): URL | null {
  try {
    const parsed = new URL(origin);
    if (parsed.origin !== origin) return null;
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (env.NODE_ENV === "production" && parsed.protocol !== "https:") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isAllowedCsrfOrigin(
  origin: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!parseCanonicalBrowserOrigin(origin, env)) return false;
  return allowedCorsOrigins(env).includes(origin);
}

export function isSameRequestOrigin(
  origin: string,
  req: Request,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const parsed = parseCanonicalBrowserOrigin(origin, env);
  const host = singleHeaderValue(req.headers.host);
  return Boolean(
    parsed
      && host
      && parsed.host.toLowerCase() === host.toLowerCase(),
  );
}

function hasAllowedMissingOriginFetchMetadata(req: Request): boolean {
  const site = singleHeaderValue(req.headers["sec-fetch-site"]);
  const mode = singleHeaderValue(req.headers["sec-fetch-mode"]);
  return Boolean(
    site
      && mode
      && ALLOWED_MISSING_ORIGIN_FETCH_SITES.has(site)
      && ALLOWED_MISSING_ORIGIN_FETCH_MODES.has(mode),
  );
}

function rejectCsrfRequest(res: Response): void {
  res.setHeader("Cache-Control", "no-store");
  res.status(403).json({
    statusCode: 403,
    error: "Forbidden",
    message: "요청 출처를 확인할 수 없어요.",
  });
}

/**
 * Protect ambient-cookie mutations before Nest route matching.
 *
 * Header-authenticated CLI/server calls bypass this browser-only boundary.
 * Unsafe-method path exceptions are forbidden except the exact Apple form_post
 * callback and the exact SAML form_post callback above; those routes carry
 * their own signed state + signature proof.
 */
export function createCsrfProtectionMiddleware(
  env: NodeJS.ProcessEnv = process.env,
) {
  return function csrfProtection(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    if (!isCsrfProtectedMethod(req.method)) {
      next();
      return;
    }
    if (isAppleOAuthFormPostCallback(req)) {
      next();
      return;
    }
    if (isSamlFormPostCallback(req)) {
      next();
      return;
    }

    const authenticationSource = getSessionAuthenticationSource(req);
    // A verified signed header is an explicit, non-ambient server/CLI credential.
    // Cookie requests and anonymous auth mutations are browser-forgeable and must
    // prove both an allowed Origin and the non-safelisted application header.
    if (authenticationSource === "header") {
      next();
      return;
    }
    const authMutation = isAuthMutationRequest(req);
    const ticketMutation = isStudioRealtimeTicketMutationRequest(req);
    const participationMutation = isCommunityParticipationMutationRequest(req);
    if (authenticationSource !== "cookie" && !authMutation && !ticketMutation && !participationMutation) {
      next();
      return;
    }

    const proof = singleHeaderValue(req.headers[TOONSPECTRUM_CSRF_HEADER]);
    if (proof !== TOONSPECTRUM_CSRF_HEADER_VALUE) {
      rejectCsrfRequest(res);
      return;
    }

    const origin = singleHeaderValue(req.headers.origin);
    if (origin) {
      if (
        !isSameRequestOrigin(origin, req, env)
        && !isAllowedCsrfOrigin(origin, env)
      ) {
        rejectCsrfRequest(res);
        return;
      }
    } else if (
      authMutation
      || ticketMutation
      || participationMutation
      || !hasAllowedMissingOriginFetchMetadata(req)
    ) {
      rejectCsrfRequest(res);
      return;
    }

    next();
  };
}
