import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AUTH_SESSION_COOKIE_NAME,
  applyAuthSessionCookie,
  resolveSessionCookieClearOptions,
  resolveSessionCookieName,
  resolveSessionCookieOptions,
  resolveSessionCookieValue,
} from "./session-cookie";

import type { Response } from "express";

describe("auth session cookie parser", () => {
  beforeEach(() => vi.stubEnv("NODE_ENV", "test"));
  afterEach(() => vi.unstubAllEnvs());

  it("extracts the configured cookie value from a raw Cookie header", () => {
    expect(
      resolveSessionCookieValue(
        `other=1; ${AUTH_SESSION_COOKIE_NAME}=abc.123; path=/;`,
      ),
    ).toBe("abc.123");
  });

  it("supports repeated header arrays by concatenating entries", () => {
    expect(
      resolveSessionCookieValue(
        [
          `other=1; ${AUTH_SESSION_COOKIE_NAME}=from-first`,
          `${AUTH_SESSION_COOKIE_NAME}=from-second`,
        ],
      ),
    ).toBe("from-first");
  });

  it("returns null when cookie is absent", () => {
    expect(resolveSessionCookieValue(`other=1; demo=x`)).toBeNull();
    expect(resolveSessionCookieValue(undefined)).toBeNull();
  });

  it("운영에서는 __Host- 쿠키의 필수 속성을 발급과 삭제에 똑같이 적용한다", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(resolveSessionCookieName()).toBe("__Host-toonstudio-auth-session");
    expect(resolveSessionCookieOptions()).toMatchObject({
      secure: true, httpOnly: true, path: "/", sameSite: "lax",
    });
    expect(resolveSessionCookieOptions()).not.toHaveProperty("domain");
    expect(resolveSessionCookieClearOptions()).toEqual({
      ...resolveSessionCookieOptions(), maxAge: 0,
    });
  });

  it("운영에서는 앞에 삽입된 레거시 Domain 쿠키를 무시하고 호스트 쿠키만 읽는다", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(resolveSessionCookieValue(`${AUTH_SESSION_COOKIE_NAME}=injected`)).toBeNull();
    expect(resolveSessionCookieValue(
      `${AUTH_SESSION_COOKIE_NAME}=injected; __Host-toonstudio-auth-session=trusted`,
    )).toBe("trusted");
  });

  it("세션 발급은 암호화한 토큰에 기존 강화된 쿠키 옵션을 적용한다", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SESSION_SECRET", "synthetic-cookie-fixture-secret-at-least-32");
    const cookie = vi.fn();
    applyAuthSessionCookie(
      { cookie } as unknown as Response,
      "header.payload.signature",
    );
    expect(cookie).toHaveBeenCalledTimes(1);
    expect(cookie).toHaveBeenCalledWith(
      "__Host-toonstudio-auth-session",
      expect.stringMatching(/^enc1\./u),
      resolveSessionCookieOptions(),
    );
  });

  it("로컬 HTTP 개발은 기존 이름과 비 Secure 쿠키를 유지한다", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(resolveSessionCookieName()).toBe(AUTH_SESSION_COOKIE_NAME);
    expect(resolveSessionCookieOptions()).toMatchObject({ secure: false, path: "/" });
    expect(resolveSessionCookieValue(`${AUTH_SESSION_COOKIE_NAME}=local`)).toBe("local");
    expect(resolveSessionCookieValue("__Host-toonstudio-auth-session=other")).toBeNull();
  });
});

describe("encrypted auth cookie", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("roundtrips issued claims across independent reads, keeps legacy expiry, and isolates the Apple bridge", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SESSION_SECRET", "synthetic-cookie-fixture-secret-at-least-32");
    const { decryptSessionCookieToken, encryptSessionCookieToken, signSession, verifySessionToken } =
      await import("./server/session");
    const now = 1_800_000_000_000;
    const jwt = signSession("fictional-artist", 3, now);
    const issued = encryptSessionCookieToken(jwt);
    expect(issued).not.toContain(jwt.split(".")[1]);
    expect(encryptSessionCookieToken(jwt)).not.toBe(issued);
    const header = (value: string) => `${resolveSessionCookieName()}=${value}`;
    expect(verifySessionToken(resolveSessionCookieValue(header(issued)), now)).toEqual(verifySessionToken(jwt, now));
    expect(verifySessionToken(resolveSessionCookieValue(header(jwt)), now)).toMatchObject({ sessionVersion: 3 });
    expect(verifySessionToken(resolveSessionCookieValue(header(issued)), now + 31 * 86_400_000)).toBeNull();
    expect(decryptSessionCookieToken(issued, "apple-link")).toBeNull();
    expect(decryptSessionCookieToken(encryptSessionCookieToken(jwt, "apple-link"), "apple-link")).toBe(jwt);
    expect(decryptSessionCookieToken(issued + ".")).toBeNull();
  });
});
