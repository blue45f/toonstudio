import { fileURLToPath } from "node:url";

import { BadGatewayException, BadRequestException, Logger, ServiceUnavailableException } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AllExceptionsFilter } from "./all-exceptions.filter";
import {
  normalizeSafeHttpPathname,
  safeHttpRequestPathname,
} from "./http-request-path";

import type { ArgumentsHost } from "@nestjs/common";
import type { Request, Response } from "express";

const API_SOURCE = fileURLToPath(new URL("./all-exceptions.filter.ts", import.meta.url));

function boundary(requestUrl: string) {
  const json = vi.fn();
  const setHeader = vi.fn();
  const status = vi.fn(() => ({ json }));
  const response = { setHeader, status } as unknown as Response;
  const request = {
    method: "GET",
    originalUrl: requestUrl,
    url: requestUrl,
  } as Request;
  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;
  return { host, json, setHeader, status };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("safe HTTP request pathname", () => {
  it("removes query credentials and fragments from relative and absolute URLs", () => {
    expect(
      normalizeSafeHttpPathname(
        "/api/auth/oauth/google/callback?code=oauth-secret&state=state-secret#fragment",
      ),
    ).toBe("/api/auth/oauth/google/callback");
    expect(
      normalizeSafeHttpPathname(
        "https://www.toonstudio.cloud/api/auth/session?token=secret",
      ),
    ).toBe("/api/auth/session");
  });

  it("fails to a non-sensitive root pathname instead of returning an unsafe URL", () => {
    expect(
      safeHttpRequestPathname({
        originalUrl: "not-an-http-path?code=secret",
        url: "also-not-a-path?state=secret",
      }),
    ).toBe("/");
  });
});

describe("AllExceptionsFilter credential boundary", () => {
  it("keeps OAuth query credentials out of 5xx responses and logs", () => {
    const logger = vi
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const { host, json, status } = boundary(
      "/api/auth/oauth/google/callback?code=oauth-secret&state=state-secret",
    );

    new AllExceptionsFilter().catch(
      new Error(
        "unexpected /api/auth/oauth/google/callback?code=oauth-secret&state=state-secret",
      ),
      host,
    );

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/api/auth/oauth/google/callback",
        statusCode: 500,
      }),
    );
    expect(JSON.stringify(json.mock.calls)).not.toContain("oauth-secret");
    expect(JSON.stringify(json.mock.calls)).not.toContain("state-secret");
    expect(JSON.stringify(logger.mock.calls)).not.toContain("oauth-secret");
    expect(JSON.stringify(logger.mock.calls)).not.toContain("state-secret");
  });

  it("preserves the existing HttpException envelope while normalizing its path", () => {
    const { host, json, status } = boundary(
      "/api/auth/login?password=never-return-this",
    );

    new AllExceptionsFilter().catch(
      new BadRequestException({ error: "invalid-login" }),
      host,
    );

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: "invalid-login",
        path: "/api/auth/login",
        statusCode: 400,
      }),
    );
    expect(JSON.stringify(json.mock.calls)).not.toContain("never-return-this");
  });

  it("redacts nested upstream details from an explicit 5xx HttpException envelope", () => {
    vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const { host, json, status } = boundary("/api/catalog/unknown");

    new AllExceptionsFilter().catch(
      new BadGatewayException({
        error: "postgresql://operator:secret@db.example/internal",
        message: "https://storage.example/object?signature=secret",
      }),
      host,
    );

    expect(status).toHaveBeenCalledWith(502);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({
      statusCode: 502,
      message: "Request could not be completed",
      path: "/api/catalog/unknown",
    }));
    expect(JSON.stringify(json.mock.calls)).not.toContain("operator");
    expect(JSON.stringify(json.mock.calls)).not.toContain("signature");
  });


  it("preserves only allow-listed 5xx recovery metadata and emits retry headers", () => {
    vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const { host, json, setHeader } = boundary("/api/community/posts");

    new AllExceptionsFilter().catch(
      new ServiceUnavailableException({
        code: "DATABASE_UNAVAILABLE",
        capability: "community.read",
        retryable: true,
        retryAfterSeconds: 45,
        incidentId: "inc_12345678-1234-1234-1234-123456789abc",
        message: "postgresql://operator:secret@db.example/internal",
      }),
      host,
    );

    expect(json).toHaveBeenCalledWith(expect.objectContaining({
      statusCode: 503,
      code: "DATABASE_UNAVAILABLE",
      capability: "community.read",
      retryable: true,
      retryAfterSeconds: 45,
      incidentId: "inc_12345678-1234-1234-1234-123456789abc",
      requestId: expect.stringMatching(/^req_/u),
    }));
    expect(setHeader).toHaveBeenCalledWith("Retry-After", "45");
    expect(setHeader).toHaveBeenCalledWith(
      "X-Incident-Id",
      "inc_12345678-1234-1234-1234-123456789abc",
    );
    expect(JSON.stringify(json.mock.calls)).not.toContain("operator");
  });

  it("maps an uncaught database availability error to a retryable 503 without driver details", () => {
    const logger = vi
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const { host, json, setHeader, status } = boundary("/api/legacy-db-path");
    const driverError = Object.assign(new Error("compute time quota exceeded"), {
      code: "53000",
    });
    driverError.stack =
      "Error: compute time quota exceeded\n"
      + `    at runQuery (${API_SOURCE}:88:9)`;

    new AllExceptionsFilter().catch(driverError, host);

    expect(status).toHaveBeenCalledWith(503);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({
      statusCode: 503,
      code: "DATABASE_UNAVAILABLE",
      capability: "database",
      retryable: true,
      requestId: expect.stringMatching(/^req_/u),
    }));
    expect(setHeader).toHaveBeenCalledWith("Retry-After", "30");
    expect(JSON.stringify(json.mock.calls)).not.toContain("quota");
    // 503으로 치환돼도 서버 로그에는 원본 드라이버 오류의 스택이 남는다.
    const log = JSON.parse(String(logger.mock.calls[0]?.[0])) as { stack?: string };
    expect(log.stack).toContain("platform/http/all-exceptions.filter.ts:88:9");
    expect(JSON.stringify(logger.mock.calls)).not.toContain("quota");
  });

  it("keeps root-cause stack frames in the 5xx server log without leaking them or messages", () => {
    const logger = vi
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const { host, json, status } = boundary("/api/catalog/unknown");
    const rootCause = new Error("database failed for operator\n    at user-supplied-message (/private/session-fragment.ts:1:1)");
    rootCause.stack =
      `Error: ${rootCause.message}\n`
      + "    at injected (/private/stack-fragment.ts:2:1)\n"
      + `    at queryCatalog (${API_SOURCE}:42:11)`;
    const failure = new Error("catalog load failed", { cause: rootCause });
    failure.stack =
      "Error: catalog load failed\n"
      + `    at loadCatalog (${API_SOURCE}:17:5)`;

    new AllExceptionsFilter().catch(failure, host);

    expect(status).toHaveBeenCalledWith(500);
    const log = JSON.parse(String(logger.mock.calls[0]?.[0])) as { stack?: string };
    expect(log.stack).toContain("platform/http/all-exceptions.filter.ts:17:5");
    expect(log.stack).toContain("Caused by: Error");
    expect(log.stack).toContain("platform/http/all-exceptions.filter.ts:42:11");
    expect(JSON.stringify(logger.mock.calls)).not.toMatch(/operator|user-supplied-message|session-fragment|stack-fragment|loadCatalog|queryCatalog/u);
    expect(JSON.stringify(json.mock.calls)).not.toContain("loadCatalog");
    expect(JSON.stringify(json.mock.calls)).not.toContain("operator");
  });

  it("overrides shared cache policies with no-store on 5xx so outages are never edge-cached", () => {
    const logger = vi
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const { host, setHeader } = boundary("/api/creator/marketplace/resources");

    new AllExceptionsFilter().catch(new Error("neon quota exhausted"), host);

    expect(setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(logger).toHaveBeenCalled();
  });

  it("본문 파서 4xx는 500으로 바꾸지 않고 상태만 보존한다", () => {
    const parseError = Object.assign(new SyntaxError("Unexpected token } in JSON at position 12"), {
      status: 400,
      type: "entity.parse.failed",
    });
    const first = boundary("/api/creator/works");
    new AllExceptionsFilter().catch(parseError, first.host);
    expect(first.status).toHaveBeenCalledWith(400);
    expect(JSON.stringify(first.json.mock.calls[0]?.[0])).not.toContain("Unexpected token");

    const tooLarge = Object.assign(new Error("request entity too large"), {
      statusCode: 413,
      type: "entity.too.large",
    });
    const second = boundary("/api/creator/works");
    new AllExceptionsFilter().catch(tooLarge, second.host);
    expect(second.status).toHaveBeenCalledWith(413);
  });

  it("leaves 4xx responses untouched for route cache policies", () => {
    const { host, setHeader } = boundary("/api/creator/marketplace/resources");

    new AllExceptionsFilter().catch(
      new BadRequestException({ error: "invalid-query" }),
      host,
    );

    expect(setHeader).toHaveBeenCalledWith(
      "X-Request-Id",
      expect.stringMatching(/^req_/u),
    );
    expect(setHeader).not.toHaveBeenCalledWith("Cache-Control", "no-store");
  });
});
