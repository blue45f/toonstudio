import {
  BadRequestException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { Request, Response } from "express";

import { db, users } from "../../platform/database";
import {
  resolveOAuthLinkSessionCookieValue,
} from "../../oauth-state-cookie";
import {
  buildAuthorizeUrl,
  createPkceCodeChallenge,
  GoogleAuthConfigurationError,
  GoogleAuthCredentialError,
  handleGoogleIdToken,
  isAuthorizationCodeFlowConfigured,
  isOAuthProvider,
  issuePkceVerifier,
  issueState,
  OAuthAccountBlockedError,
  OAuthReauthenticationMismatchError,
  resolveOAuthReauthReturnPath,
  webAppBaseUrl,
  type OAuthProviderId,
} from "../../server/oauth";
import {
  decryptSessionCookieToken,
  signSession,
  verifySessionToken,
  type VerifiedSessionToken,
} from "../../server/session";
import {
  getUserAuthBlock,
  normalizeSessionVersion,
} from "../../server/user-lifecycle";
import {
  applyAuthSessionCookie,
  resolveSessionCookieValue,
} from "../../session-cookie";
import { resolveAuthSessionUser } from "./auth-session-profile";
import {
  applyOAuthLinkSessionCookie,
  applyOAuthPkceVerifierCookie,
  applyOAuthStateCookie,
} from "./auth-oauth-cookies";

/**
 * OAuth 재인증(step-up) 동선. 비밀번호가 없는 계정도 연결된 제공자로
 * 다시 인증해 최근 인증 시각을 새로 받을 수 있게 한다. 제공자 신원이
 * 현재 사용자의 연결과 다르면 거부하며, 복귀 경로는 허용 목록으로 제한한다.
 */

/** 재인증 결과 표식을 복귀 경로 쿼리에 붙인다(해시 앞). */
export function buildOAuthReauthReturnUrl(
  returnPath: string | null,
  marker: { readonly reauthenticated?: true; readonly reauthError?: string },
): string {
  const safePath = resolveOAuthReauthReturnPath(returnPath);
  const [pathAndQuery, hash] = safePath.split("#", 2);
  const separator = pathAndQuery.includes("?") ? "&" : "?";
  const query = marker.reauthenticated
    ? "reauthenticated=1"
    : `reauthError=${encodeURIComponent(marker.reauthError ?? "oauth_failed")}`;
  return `${webAppBaseUrl()}${pathAndQuery}${separator}${query}${hash ? `#${hash}` : ""}`;
}

/**
 * state에 바인딩된 사용자와 현재 세션 주체가 같은지 확인한다.
 * Apple form_post 콜백은 SameSite=Lax 세션 쿠키가 오지 않으므로
 * 연결 흐름과 같은 10분짜리 링크 세션 쿠키를 함께 본다.
 */
export function resolveStateBoundPrincipal(
  request: Request,
  provider: OAuthProviderId,
  stateUserId: string | null,
): VerifiedSessionToken | null {
  const principal = verifySessionToken(
    resolveSessionCookieValue(request.headers.cookie)
      ?? (provider === "apple"
        ? decryptSessionCookieToken(
            resolveOAuthLinkSessionCookieValue(request.headers.cookie, provider),
            "apple-link",
          )
        : null),
  );
  return principal && principal.userId === stateUserId ? principal : null;
}

/** 연결 흐름의 세션 버전·계정 상태 대조(기존 동작 유지). */
export async function resolveLinkCallbackUserId(
  principal: VerifiedSessionToken,
): Promise<string | null> {
  const [linkingUser] = await db
    .select({
      id: users.id,
      status: users.status,
      sessionVersion: users.sessionVersion,
    })
    .from(users)
    .where(eq(users.id, principal.userId))
    .limit(1);
  if (
    !linkingUser
    || getUserAuthBlock(linkingUser)
    || normalizeSessionVersion(linkingUser.sessionVersion)
      !== principal.sessionVersion
  ) {
    return null;
  }
  return linkingUser.id;
}

/**
 * 재인증 시작: 사용자 바인딩 state를 발급하고 제공자 인가 화면으로 보낸다.
 * 연결되지 않은 제공자로 인증하면 콜백에서 신원 불일치로 거부된다.
 */
export async function beginOAuthProviderReauthentication(params: {
  readonly provider: string;
  readonly userId: string | undefined;
  readonly returnTo: unknown;
  readonly request: Request;
  readonly response: Response;
  readonly enforceRateLimit: () => Promise<void>;
}): Promise<void> {
  const { provider, userId, returnTo, request, response } = params;
  if (!userId) {
    throw new UnauthorizedException({ error: "다시 로그인해 주세요." });
  }
  if (!isOAuthProvider(provider)) {
    throw new BadRequestException({ error: "지원하지 않는 제공자예요." });
  }
  await params.enforceRateLimit();
  if (!isAuthorizationCodeFlowConfigured(provider)) {
    throw new ServiceUnavailableException({
      error: "이 제공자의 재인증이 아직 설정되지 않았어요.",
    });
  }
  const state = issueState(provider, {
    purpose: "reauth",
    userId,
    returnPath: resolveOAuthReauthReturnPath(returnTo),
  });
  const pkceVerifier = provider === "github" ? issuePkceVerifier() : undefined;
  const url = buildAuthorizeUrl(provider, state, {
    reauthenticate: true,
    ...(pkceVerifier
      ? { pkceCodeChallenge: createPkceCodeChallenge(pkceVerifier) }
      : {}),
  });
  if (!url) {
    throw new ServiceUnavailableException({
      error: "이 제공자의 재인증을 시작하지 못했어요.",
    });
  }
  if (provider === "apple") {
    const sessionToken = resolveSessionCookieValue(request.headers.cookie);
    const principal = verifySessionToken(sessionToken);
    if (!sessionToken || !principal || principal.userId !== userId) {
      throw new UnauthorizedException({
        error: "Apple 계정으로 재인증하려면 다시 로그인해 주세요.",
      });
    }
    applyOAuthLinkSessionCookie(response, provider, sessionToken);
  }
  applyOAuthStateCookie(response, provider, state);
  if (pkceVerifier) {
    applyOAuthPkceVerifierCookie(response, provider, pkceVerifier);
  }
  response.redirect(url);
}

/**
 * Google GIS ID 토큰 재인증. 리다이렉트 없이 연결된 Google subject와
 * 일치할 때만 최근 인증 시각을 새로 발급한다.
 */
export async function reauthenticateWithGoogleIdToken(params: {
  readonly idToken: string;
  readonly userId: string | undefined;
  readonly request: Request;
  readonly response: Response;
  readonly enforceRateLimit: () => Promise<void>;
}): Promise<{ ok: true; authenticatedAt: string }> {
  const { idToken, userId, request, response } = params;
  if (!userId) {
    throw new UnauthorizedException({ error: "다시 로그인해 주세요." });
  }
  await params.enforceRateLimit();
  const principal = verifySessionToken(
    resolveSessionCookieValue(request.headers.cookie),
  );
  let user;
  try {
    user = await handleGoogleIdToken(idToken, {
      reauthenticateUserId: userId,
      ...(principal && principal.userId === userId
        ? { expectedSessionVersion: principal.sessionVersion }
        : {}),
    });
  } catch (error: unknown) {
    if (error instanceof OAuthReauthenticationMismatchError) {
      throw new HttpException(
        {
          code: "reauth_identity_mismatch",
          error: "연결된 Google 계정과 다른 계정으로 인증했어요. 연결된 계정으로 다시 시도해 주세요.",
        },
        HttpStatus.FORBIDDEN,
      );
    }
    if (error instanceof GoogleAuthConfigurationError) {
      throw new ServiceUnavailableException({
        error: "Google 재인증이 아직 설정되지 않았어요.",
      });
    }
    if (error instanceof GoogleAuthCredentialError) {
      throw new UnauthorizedException({
        error: "Google 인증 정보가 만료되었거나 올바르지 않아요.",
      });
    }
    if (error instanceof OAuthAccountBlockedError) {
      throw new HttpException({ error: error.publicMessage }, HttpStatus.FORBIDDEN);
    }
    throw new ServiceUnavailableException({
      error: "Google 재인증을 완료하지 못했어요. 잠시 후 다시 시도해 주세요.",
    });
  }
  const authenticatedAt = Date.now();
  applyAuthSessionCookie(
    response,
    signSession(
      user.id,
      normalizeSessionVersion(user.sessionVersion),
      authenticatedAt,
      { authenticatedAt },
    ),
  );
  return { ok: true, authenticatedAt: new Date(authenticatedAt).toISOString() };
}

/** 계정 연결 시작. 재인증과 같은 사용자 바인딩 state·쿠키 규약을 쓴다. */
export async function beginOAuthProviderLink(params: {
  readonly provider: string;
  readonly userId: string | undefined;
  readonly request: Request;
  readonly response: Response;
  readonly enforceRateLimit: () => Promise<void>;
}): Promise<void> {
  const { provider, userId, request, response } = params;
  if (!userId) {
    throw new UnauthorizedException({
      error: "계정을 연결하려면 다시 로그인해 주세요.",
    });
  }
  if (!isOAuthProvider(provider)) {
    throw new BadRequestException({ error: "지원하지 않는 제공자예요." });
  }
  await params.enforceRateLimit();
  if (!await resolveAuthSessionUser(userId)) {
    throw new UnauthorizedException({
      error: "계정을 연결하려면 다시 로그인해 주세요.",
    });
  }
  if (!isAuthorizationCodeFlowConfigured(provider)) {
    throw new ServiceUnavailableException({
      error: "이 제공자의 계정 연결이 아직 설정되지 않았어요.",
    });
  }
  const state = issueState(provider, { purpose: "link", userId });
  const pkceVerifier = provider === "github" ? issuePkceVerifier() : undefined;
  const url = buildAuthorizeUrl(provider, state, {
    ...(pkceVerifier
      ? { pkceCodeChallenge: createPkceCodeChallenge(pkceVerifier) }
      : {}),
  });
  if (!url) {
    throw new ServiceUnavailableException({
      error: "이 제공자의 계정 연결을 시작하지 못했어요.",
    });
  }
  if (provider === "apple") {
    const linkSessionToken = resolveSessionCookieValue(request.headers.cookie);
    const linkPrincipal = verifySessionToken(linkSessionToken);
    if (!linkSessionToken || !linkPrincipal || linkPrincipal.userId !== userId) {
      throw new UnauthorizedException({
        error: "Apple 계정을 연결하려면 다시 로그인해 주세요.",
      });
    }
    applyOAuthLinkSessionCookie(response, provider, linkSessionToken);
  }
  applyOAuthStateCookie(response, provider, state);
  if (pkceVerifier) {
    applyOAuthPkceVerifierCookie(response, provider, pkceVerifier);
  }
  response.redirect(url);
}
