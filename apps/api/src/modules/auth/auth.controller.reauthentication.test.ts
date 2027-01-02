import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { oauthStateCookieName } from "../../oauth-state-cookie";
import {
  assertReauthenticationIdentity,
  issueState,
  OAuthReauthenticationMismatchError,
  readOAuthStateContext,
  resolveOAuthReauthReturnPath,
  verifyBrowserBoundState,
} from "../../server/oauth";
import { decryptSessionCookieToken, signSession, verifySessionToken } from "../../server/session";
import { resolveSessionCookieName } from "../../session-cookie";
import { AuthController } from "./auth.controller";
import { isRecentAuthentication, STEP_UP_MAX_AGE_MS } from "./step-up";

import type { CookieOptions, Request, Response } from "express";

const handleGoogleIdToken = vi.hoisted(() => vi.fn());
const handleOAuthCallback = vi.hoisted(() => vi.fn());

vi.mock("../../server/oauth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../server/oauth")>()),
  handleGoogleIdToken,
  handleOAuthCallback,
}));

function controller(): AuthController {
  return new AuthController({ distributed: false }, { mode: "direct" }, null);
}

function response() {
  const cookie = vi.fn<(name: string, value: unknown, options?: CookieOptions) => Response>();
  return {
    cookie,
    clearCookie: vi.fn(),
    redirect: vi.fn((url: string) => url),
  } as unknown as Response & { cookie: typeof cookie };
}

let ipCounter = 0;
function request(cookie?: string): Request {
  ipCounter += 1;
  return {
    headers: cookie ? { cookie } : {},
    socket: { remoteAddress: `127.0.1.${ipCounter}` },
  } as Request;
}

function configureKakao() {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("KAKAO_REST_API_KEY", "kakao-rest-key");
  vi.stubEnv("KAKAO_CLIENT_SECRET", "kakao-client-secret");
  vi.stubEnv("WEB_APP_BASE_URL", "https://www.toonstudio.cloud");
}

beforeEach(() => {
  handleGoogleIdToken.mockReset();
  handleOAuthCallback.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("재인증 state", () => {
  it("사용자 바인딩과 허용 목록 복귀 경로를 서명에 담는다", () => {
    const state = issueState("kakao", {
      purpose: "reauth",
      userId: "user-1",
      returnPath: "/settings?view=account#settings-account-delete",
    });
    expect(readOAuthStateContext("kakao", state)).toEqual({
      purpose: "reauth",
      userId: "user-1",
      ageConfirmed: false,
      returnPath: "/settings?view=account#settings-account-delete",
    });
  });

  it("사용자 없이 재인증 state를 발급하지 않는다", () => {
    expect(() => issueState("kakao", { purpose: "reauth" })).toThrow();
  });

  it("허용 목록 밖 복귀 경로는 기본 경로로 대체한다", () => {
    for (const evil of [
      "https://evil.example/phish",
      "//evil.example/phish",
      "/settings?view=account&next=https://evil.example",
      "/admin",
      "javascript:alert(1)",
    ]) {
      expect(resolveOAuthReauthReturnPath(evil))
        .toBe("/settings?view=account#account-security");
      const state = issueState("kakao", {
        purpose: "reauth",
        userId: "user-1",
        returnPath: evil,
      });
      expect(readOAuthStateContext("kakao", state)?.returnPath)
        .toBe("/settings?view=account#account-security");
    }
  });

  it("만료된 state와 쿠키가 소비된 재사용 state를 거부한다", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-02T00:00:00.000Z"));
    const state = issueState("kakao", { purpose: "reauth", userId: "user-1" });
    expect(verifyBrowserBoundState("kakao", state, state)).toBe(true);
    // 콜백이 state 쿠키를 지운 뒤 같은 state를 다시 보내면 거부된다.
    expect(verifyBrowserBoundState("kakao", state, null)).toBe(false);
    vi.setSystemTime(new Date("2027-01-02T00:11:00.000Z"));
    expect(readOAuthStateContext("kakao", state)).toBeNull();
    expect(verifyBrowserBoundState("kakao", state, state)).toBe(false);
  });
});

describe("재인증 신원 대조", () => {
  it("연결된 본인만 통과하고 타인·미연결은 거부한다", () => {
    expect(() => assertReauthenticationIdentity("apple", "user-1", "user-1"))
      .not.toThrow();
    expect(() => assertReauthenticationIdentity("apple", "user-2", "user-1"))
      .toThrow(OAuthReauthenticationMismatchError);
    expect(() => assertReauthenticationIdentity("apple", null, "user-1"))
      .toThrow(OAuthReauthenticationMismatchError);
  });
});

describe("OAuth 재인증 콜백", () => {
  it("연결된 계정과 일치하면 최근 인증 세션을 발급하고 복귀한다", async () => {
    configureKakao();
    const userId = "reauth-user-ok";
    const state = issueState("kakao", {
      purpose: "reauth",
      userId,
      returnPath: "/settings?view=account#settings-account-delete",
    });
    handleOAuthCallback.mockResolvedValue({
      id: userId,
      name: "독자",
      email: "reader@example.com",
      image: null,
      role: "user",
      sessionVersion: 3,
    });
    const res = response();
    const session = signSession(userId, 3, Date.now() - STEP_UP_MAX_AGE_MS - 60_000, {
      authenticatedAt: Date.now() - STEP_UP_MAX_AGE_MS - 60_000,
    });
    await controller().oauthCallback(
      "kakao",
      "auth-code",
      state,
      undefined,
      request(
        `${oauthStateCookieName("kakao")}=${encodeURIComponent(state)}; ${resolveSessionCookieName()}=${session}`,
      ),
      res,
    );
    expect(handleOAuthCallback).toHaveBeenCalledWith(
      "kakao",
      "auth-code",
      state,
      undefined,
      expect.objectContaining({
        reauthenticateUserId: userId,
        expectedSessionVersion: 3,
      }),
    );
    const cookieCall = vi.mocked(res.cookie).mock.calls
      .find(([name]) => name === resolveSessionCookieName());
    const issued = verifySessionToken(decryptSessionCookieToken(String(cookieCall?.[1])));
    expect(issued?.userId).toBe(userId);
    expect(isRecentAuthentication(issued?.authenticatedAt ?? null)).toBe(true);
    expect(res.redirect).toHaveBeenCalledWith(
      "https://www.toonstudio.cloud/settings?view=account&reauthenticated=1#settings-account-delete",
    );
  });

  it("다른 계정으로 인증하면 거부하고 세션을 새로 발급하지 않는다", async () => {
    configureKakao();
    const userId = "reauth-user-mismatch";
    const state = issueState("kakao", { purpose: "reauth", userId });
    handleOAuthCallback.mockRejectedValue(
      new OAuthReauthenticationMismatchError("kakao"),
    );
    const res = response();
    const session = signSession(userId, 1);
    await controller().oauthCallback(
      "kakao",
      "auth-code",
      state,
      undefined,
      request(
        `${oauthStateCookieName("kakao")}=${encodeURIComponent(state)}; ${resolveSessionCookieName()}=${session}`,
      ),
      res,
    );
    expect(vi.mocked(res.cookie).mock.calls
      .some(([name]) => name === resolveSessionCookieName())).toBe(false);
    expect(res.redirect).toHaveBeenCalledWith(
      "https://www.toonstudio.cloud/settings?view=account&reauthError=identity_mismatch#account-security",
    );
  });

  it("세션 주체가 state 사용자와 다르면 콜백을 처리하지 않는다", async () => {
    configureKakao();
    const state = issueState("kakao", {
      purpose: "reauth",
      userId: "reauth-owner",
    });
    const res = response();
    const otherSession = signSession("someone-else", 1);
    await controller().oauthCallback(
      "kakao",
      "auth-code",
      state,
      undefined,
      request(
        `${oauthStateCookieName("kakao")}=${encodeURIComponent(state)}; ${resolveSessionCookieName()}=${otherSession}`,
      ),
      res,
    );
    expect(handleOAuthCallback).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith(
      expect.stringContaining("reauthError=bad_state"),
    );
  });

  it("재인증 시작은 허용 목록 밖 복귀 경로를 기본 경로로 바꾼다", async () => {
    configureKakao();
    const res = response();
    await controller().oauthReauthStart(
      "kakao",
      "https://evil.example/phish",
      "reauth-start-user",
      request(),
      res,
    );
    const stateCall = vi.mocked(res.cookie).mock.calls
      .find(([name]) => name === oauthStateCookieName("kakao"));
    const context = readOAuthStateContext("kakao", String(stateCall?.[1]));
    expect(context?.purpose).toBe("reauth");
    expect(context?.userId).toBe("reauth-start-user");
    expect(context?.returnPath).toBe("/settings?view=account#account-security");
    const authorizeUrl = new URL(String(vi.mocked(res.redirect).mock.calls[0]?.[0]));
    expect(authorizeUrl.searchParams.get("prompt")).toBe("login");
  });
});

describe("Google GIS 재인증", () => {
  it("연결된 계정과 일치하면 최근 인증 시각을 발급한다", async () => {
    const userId = "google-reauth-ok";
    handleGoogleIdToken.mockResolvedValue({
      id: userId,
      name: "독자",
      email: "reader@example.com",
      image: null,
      role: "user",
      sessionVersion: 2,
    });
    const res = response();
    const session = signSession(userId, 2, Date.now() - STEP_UP_MAX_AGE_MS - 1_000, {
      authenticatedAt: Date.now() - STEP_UP_MAX_AGE_MS - 1_000,
    });
    const result = await controller().reauthenticateGoogleAccount(
      { idToken: "google-id-token" },
      userId,
      undefined,
      request(`${resolveSessionCookieName()}=${session}`),
      res,
    );
    expect(result.ok).toBe(true);
    expect(handleGoogleIdToken).toHaveBeenCalledWith("google-id-token", {
      reauthenticateUserId: userId,
      expectedSessionVersion: 2,
    });
    const cookieCall = vi.mocked(res.cookie).mock.calls
      .find(([name]) => name === resolveSessionCookieName());
    const issued = verifySessionToken(decryptSessionCookieToken(String(cookieCall?.[1])));
    expect(isRecentAuthentication(issued?.authenticatedAt ?? null)).toBe(true);
  });

  it("다른 Google 계정이면 identity mismatch로 거부한다", async () => {
    handleGoogleIdToken.mockRejectedValue(
      new OAuthReauthenticationMismatchError("google"),
    );
    const res = response();
    await expect(controller().reauthenticateGoogleAccount(
      { idToken: "google-id-token" },
      "google-reauth-mismatch",
      undefined,
      request(),
      res,
    )).rejects.toMatchObject({
      response: { code: "reauth_identity_mismatch" },
    });
    expect(res.cookie).not.toHaveBeenCalled();
  });
});
