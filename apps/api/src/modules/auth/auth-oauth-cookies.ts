import type { Response } from "express";

import {
  oauthLinkSessionCookieName,
  oauthPkceVerifierCookieName,
  oauthStateCookieName,
  resolveOAuthLinkSessionCookieClearOptions,
  resolveOAuthLinkSessionCookieOptions,
  resolveOAuthPkceVerifierCookieClearOptions,
  resolveOAuthPkceVerifierCookieOptions,
  resolveOAuthStateCookieClearOptions,
  resolveOAuthStateCookieOptions,
} from "../../oauth-state-cookie";
import type { OAuthProviderId } from "../../server/oauth";
import { encryptSessionCookieToken } from "../../server/session";

// OAuth 시작/콜백 흐름에서 쓰는 state, 링크 세션, PKCE verifier 쿠키 적용·삭제 헬퍼.

export function applyOAuthStateCookie(
  response: Response,
  provider: OAuthProviderId,
  state: string,
): void {
  response.cookie(
    oauthStateCookieName(provider),
    state,
    {
      ...resolveOAuthStateCookieOptions(provider),
      httpOnly: true,
      secure: true,
    },
  );
}

export function applyOAuthLinkSessionCookie(
  response: Response,
  provider: OAuthProviderId,
  token: string,
): void {
  response.cookie(
    oauthLinkSessionCookieName(provider),
    encryptSessionCookieToken(token, "apple-link"),
    {
      ...resolveOAuthLinkSessionCookieOptions(provider),
      httpOnly: true,
      secure: true,
    },
  );
}

export function applyOAuthPkceVerifierCookie(
  response: Response,
  provider: OAuthProviderId,
  verifier: string,
): void {
  response.cookie(
    oauthPkceVerifierCookieName(provider),
    verifier,
    {
      ...resolveOAuthPkceVerifierCookieOptions(provider),
      httpOnly: true,
      secure: true,
    },
  );
}

export function clearOAuthStateCookie(
  response: Response,
  provider: OAuthProviderId,
): void {
  response.clearCookie(
    oauthStateCookieName(provider),
    resolveOAuthStateCookieClearOptions(provider),
  );
}

export function clearOAuthLinkSessionCookie(
  response: Response,
  provider: OAuthProviderId,
): void {
  response.clearCookie(
    oauthLinkSessionCookieName(provider),
    resolveOAuthLinkSessionCookieClearOptions(provider),
  );
}

export function clearOAuthPkceVerifierCookie(
  response: Response,
  provider: OAuthProviderId,
): void {
  response.clearCookie(
    oauthPkceVerifierCookieName(provider),
    resolveOAuthPkceVerifierCookieClearOptions(provider),
  );
}
