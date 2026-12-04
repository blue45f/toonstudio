import { createServer, type Server } from "node:http";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { encryptSessionCookieToken, signSession, verifySessionToken } from "./server/session";
import { getSessionAuthenticationPrincipal, sessionAuth } from "./session-middleware";

import type { Request, Response } from "express";

vi.mock("./server/user-lifecycle", () => ({
  isSessionAllowed: vi.fn(async () => true),
}));

describe("운영 세션 쿠키 HTTP 인증 경계", () => {
  let server: Server;
  let origin: string;
  let attacker: string;
  let hostUser: string;

  beforeAll(async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SESSION_SECRET", "cookie-http-integration-test-secret-123456789");
    attacker = signSession("attacker-user", 1);
    hostUser = signSession("host-user", 1);
    server = createServer((req, res) => {
      if (req.method !== "GET" || req.url !== "/api/auth/session") {
        res.writeHead(404).end();
        return;
      }
      const expressReq = req as unknown as Request;
      const expressRes = res as unknown as Response;
      sessionAuth(expressReq, expressRes, (error?: unknown) => {
        if (error) {
          res.writeHead(500).end();
          return;
        }
        const principal = getSessionAuthenticationPrincipal(expressReq);
        res.writeHead(principal ? 200 : 401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ userId: principal?.userId ?? null }));
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.listen(0, "127.0.0.1", () => resolve());
      server.once("error", reject);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("테스트 API 주소가 없습니다.");
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    vi.unstubAllEnvs();
  });

  it("서명된 공격자 토큰도 레거시 이름으로 보내면 인증되지 않는다", async () => {
    const response = await fetch(`${origin}/api/auth/session`, {
      headers: { Cookie: `toonstudio-auth-session=${attacker}` },
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ userId: null });
  });

  it("더 긴 Path의 Domain 쿠키가 앞서 와도 __Host- 사용자만 인증한다", async () => {
    const response = await fetch(`${origin}/api/auth/session`, {
      headers: { Cookie: `toonstudio-auth-session=${attacker}; __Host-toonstudio-auth-session=${hostUser}` },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ userId: "host-user" });
  });

  it("메인 API는 신규 암호화 쿠키를 읽고 구버전 서명 검증기는 이를 인증하지 않는다", async () => {
    const encrypted = encryptSessionCookieToken(hostUser);
    const response = await fetch(`${origin}/api/auth/session`, {
      headers: { Cookie: `__Host-toonstudio-auth-session=${encrypted}` },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ userId: "host-user" });
    // Rollback boundary: the pre-envelope API sent raw cookie bytes to this unchanged validator.
    expect(verifySessionToken(encrypted)).toBeNull();
    expect(verifySessionToken(hostUser)).toMatchObject({ userId: "host-user" });
  });
});
