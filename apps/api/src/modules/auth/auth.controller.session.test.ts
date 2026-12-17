import { ServiceUnavailableException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signSession } from "../../server/session";
import { AUTH_SESSION_COOKIE_NAME, resolveSessionCookieName } from "../../session-cookie";

import { resolveAuthSessionUser } from "./auth-session-profile";
import { AuthController, authResponseUser, isValidSignupEmail } from "./auth.controller";
import { AuthSessionResponseSchema } from "./auth.dto";

import type { Request, Response } from "express";

const revokeUserSessions = vi.hoisted(() => vi.fn());
const isSessionAllowed = vi.hoisted(() => vi.fn());
const revokeRealtimeSession = vi.fn();

describe("signup email validation", () => {
  it("bounds hostile dotted domains and rejects malformed separators", () => {
    expect(isValidSignupEmail(`reader@${".".repeat(100_000)}`)).toBe(false);
    for (const value of ["reader@", "reader@@example.com", "reader@example.", "reader@.com", "a b@example.com"]) {
      expect(isValidSignupEmail(value)).toBe(false);
    }
    expect(isValidSignupEmail("reader+studio@example.co.kr")).toBe(true);
  });
});

vi.mock("../../server/user-lifecycle", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../server/user-lifecycle")>()),
  revokeUserSessions,
  isSessionAllowed,
}));

vi.mock("./auth-session-profile", () => ({
  resolveAuthSessionUser: vi.fn(),
}));

function controller(): AuthController {
  return new AuthController(
    { distributed: false },
    { mode: "direct" },
    null,
    {
      revokeSessionVersion: revokeRealtimeSession,
    } as never,
  );
}

function request(cookie?: string): Request {
  return {
    headers: cookie === undefined ? {} : { cookie },
  } as Request;
}

function response(): Response {
  return {
    clearCookie: vi.fn(),
  } as unknown as Response;
}

describe("AuthController session truth source", () => {
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    vi.mocked(resolveAuthSessionUser).mockReset();
    revokeUserSessions.mockReset();
    revokeUserSessions.mockResolvedValue({ ok: true, sessionVersion: 2 });
    isSessionAllowed.mockReset();
    isSessionAllowed.mockResolvedValue(true);
    revokeRealtimeSession.mockReset();
    revokeRealtimeSession.mockResolvedValue({
      enabled: true,
      roomsRevoked: 0,
      connectionsRevoked: 0,
    });
  });

  it("returns an explicit logged-out response and expires a stale cookie", async () => {
    const res = response();

    const result = await controller().getSession(undefined, res);

    expect(AuthSessionResponseSchema.parse(result)).toEqual({
      authenticated: false,
      user: null,
    });
    expect(res.clearCookie).toHaveBeenCalledWith(
      AUTH_SESSION_COOKIE_NAME,
      expect.objectContaining({
        httpOnly: true,
        path: "/",
        sameSite: "lax",
        maxAge: 0,
      }),
    );
    expect(resolveAuthSessionUser).not.toHaveBeenCalled();
  });

  it("운영 로그아웃은 __Host- 이름을 읽고 같은 이름의 쿠키만 지운다", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SESSION_SECRET", "production-cookie-session-test-secret-123456789");
    const res = response();
    const token = signSession("host-cookie-user", 1);
    await controller().logout(undefined, request(
      `${AUTH_SESSION_COOKIE_NAME}=legacy-token; ${resolveSessionCookieName()}=${token}`,
    ), res);
    expect(revokeUserSessions).toHaveBeenCalledWith("host-cookie-user");
    expect(res.clearCookie).toHaveBeenCalledWith(
      "__Host-toonstudio-auth-session",
      expect.objectContaining({ secure: true, httpOnly: true, path: "/", maxAge: 0 }),
    );
    expect(vi.mocked(res.clearCookie).mock.calls[0]?.[1]).not.toHaveProperty("domain");
  });

  it("hydrates only the public user projection for a verified session id", async () => {
    const res = response();
    vi.mocked(resolveAuthSessionUser).mockResolvedValueOnce({
      id: "verified-user",
      name: "웹툰 독자",
      email: "reader@example.com",
      image: null,
      role: "creator",
    });

    const result = await controller().getSession("verified-user", res);

    expect(AuthSessionResponseSchema.parse(result)).toEqual({
      authenticated: true,
      user: {
        id: "verified-user",
        name: "웹툰 독자",
        email: "reader@example.com",
        image: null,
        role: "creator",
      },
    });
    expect(JSON.stringify(result)).not.toContain("token");
    expect(res.clearCookie).not.toHaveBeenCalled();
  });

  it("turns a deleted or missing profile race into logged-out state", async () => {
    const res = response();
    vi.mocked(resolveAuthSessionUser).mockResolvedValueOnce(null);

    await expect(controller().getSession("removed-user", res)).resolves.toEqual({
      authenticated: false,
      user: null,
    });
    expect(res.clearCookie).toHaveBeenCalledOnce();
  });

  it("preserves the HttpOnly cookie and a 503 when durable revocation fails", async () => {
    const res = response();
    revokeUserSessions.mockRejectedValueOnce(
      new Error("postgresql://user:secret@example.invalid/database"),
    );

    const error = await controller()
      .logout("verified-user", request(), res)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(revokeUserSessions).toHaveBeenCalledWith("verified-user");
    expect(revokeRealtimeSession).not.toHaveBeenCalled();
    expect(res.clearCookie).not.toHaveBeenCalled();
    expect(JSON.stringify((error as ServiceUnavailableException).getResponse()))
      .not.toContain("postgresql");
  });

  it("also expires an already-anonymous browser cookie", async () => {
    const res = response();

    await expect(
      controller().logout(undefined, request(), res),
    ).resolves.toEqual({ ok: true });
    expect(revokeUserSessions).not.toHaveBeenCalled();
    expect(res.clearCookie).toHaveBeenCalledOnce();
  });

  it("이미 회수된 쿠키로는 다시 로그아웃을 일으키지 못한다", async () => {
    const res = response();
    const token = signSession("retry-user", 1);
    const cookieRequest = request(
      `${AUTH_SESSION_COOKIE_NAME}=${token}`,
    );
    revokeUserSessions.mockResolvedValueOnce({ ok: true, sessionVersion: 2 });
    revokeRealtimeSession.mockRejectedValueOnce(new Error("edge unavailable"));
    // 첫 로그아웃으로 세션 버전이 넘어가 같은 쿠키는 더 이상 현재 세션이 아니다.
    isSessionAllowed.mockResolvedValue(false);
    const subject = controller();

    await expect(
      subject.logout("retry-user", cookieRequest, res),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(res.clearCookie).not.toHaveBeenCalled();

    await expect(
      subject.logout(undefined, cookieRequest, res),
    ).resolves.toEqual({ ok: true });
    // 옛 쿠키 재호출은 새 세션을 건드리지 않고 쿠키만 정리한다.
    expect(revokeUserSessions).toHaveBeenCalledOnce();
    expect(revokeUserSessions).toHaveBeenCalledWith("retry-user");
    expect(revokeRealtimeSession).toHaveBeenCalledOnce();
    expect(res.clearCookie).toHaveBeenCalledOnce();
  });

  it("never exposes bearer or lifecycle internals in an auth completion user", () => {
    const result = authResponseUser({
      id: "cookie-user",
      name: "쿠키 사용자",
      email: "cookie@example.com",
      image: null,
      role: "CREATOR",
      sessionVersion: 7,
      token: "must-not-leave-the-server",
    } as never);

    expect(result).toEqual({
      id: "cookie-user",
      name: "쿠키 사용자",
      email: "cookie@example.com",
      image: null,
      role: "creator",
    });
    expect(JSON.stringify(result)).not.toContain("token");
    expect(JSON.stringify(result)).not.toContain("sessionVersion");
  });

  it("never grants administrator privileges from an email address", () => {
    const result = authResponseUser({
      id: "owner",
      name: "Owner",
      email: "blue45f@gmail.com",
      image: null,
      role: "user",
    });

    expect(result).toEqual({
      id: "owner",
      name: "Owner",
      email: "blue45f@gmail.com",
      image: null,
      role: "user",
    });
  });
});
