import { describe, expect, it } from "vitest";

import {
  isAppleOAuthFormPostCallback,
  isAuthMutationRequest,
  isAllowedCsrfOrigin,
  isSamlFormPostCallback,
  isSameRequestOrigin,
  isStudioRealtimeTicketMutationRequest,
} from "./csrf-middleware";

const PRODUCTION_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  API_CORS_ALLOWED_ORIGINS: "https://app.toonstudio.example",
};

describe("CSRF Origin policy", () => {
  it("accepts the exact request Origin or an explicitly configured Origin", () => {
    const request = { headers: { host: "api.toonstudio.example" } } as never;

    expect(
      isSameRequestOrigin(
        "https://api.toonstudio.example",
        request,
        PRODUCTION_ENV,
      ),
    ).toBe(true);
    expect(
      isAllowedCsrfOrigin(
        "https://app.toonstudio.example",
        PRODUCTION_ENV,
      ),
    ).toBe(true);
  });

  it("rejects lookalikes, noncanonical values, and production HTTP", () => {
    const request = { headers: { host: "api.toonstudio.example" } } as never;

    expect(
      isSameRequestOrigin(
        "https://api.toonstudio.example.evil.test",
        request,
        PRODUCTION_ENV,
      ),
    ).toBe(false);
    expect(
      isSameRequestOrigin(
        "https://api.toonstudio.example/path",
        request,
        PRODUCTION_ENV,
      ),
    ).toBe(false);
    expect(
      isSameRequestOrigin(
        "http://api.toonstudio.example",
        request,
        PRODUCTION_ENV,
      ),
    ).toBe(false);
    expect(
      isAllowedCsrfOrigin(
        "https://app.toonstudio.example/",
        PRODUCTION_ENV,
      ),
    ).toBe(false);
  });
});

describe("auth mutation path recognition", () => {
  it("classifies long trailing separators without regexp backtracking", () => {
    const path = `/api/auth/login${"/".repeat(100_000)}`;
    expect(isAuthMutationRequest({ path, originalUrl: path, query: {} } as never)).toBe(true);
    const ticketPath = `/api/studio-realtime/tickets${"/".repeat(100_000)}`;
    expect(isStudioRealtimeTicketMutationRequest({
      path: ticketPath, originalUrl: ticketPath, query: {},
    } as never)).toBe(true);
  });
  it("recognizes direct, trailing-slash, and case-insensitive auth requests", () => {
    expect(
      isAuthMutationRequest({
        path: "/api/auth/login",
        originalUrl: "/api/auth/login",
        query: {},
      } as never),
    ).toBe(true);
    expect(
      isAuthMutationRequest({
        path: "/api/auth/oauth/kakao/demo/",
        originalUrl: "/api/auth/oauth/kakao/demo/",
        query: {},
      } as never),
    ).toBe(true);
    expect(
      isAuthMutationRequest({
        path: "/API/AUTH/LOGIN",
        originalUrl: "/API/AUTH/LOGIN",
        query: {},
      } as never),
    ).toBe(true);
  });

  it("does not widen the anonymous mutation boundary outside auth", () => {
    expect(
      isAuthMutationRequest({
        path: "/api/community/posts",
        originalUrl: "/api/community/posts",
        query: {},
      } as never),
    ).toBe(false);
    expect(
      isAuthMutationRequest({
        path: "/api/studio-realtime/tickets",
        originalUrl: "/api/studio-realtime/tickets",
        query: {},
      } as never),
    ).toBe(false);
  });
});

describe("studio realtime ticket mutation path recognition", () => {
  it("recognizes direct and case-insensitive ticket POSTs", () => {
    expect(
      isStudioRealtimeTicketMutationRequest({
        path: "/api/studio-realtime/tickets",
        originalUrl: "/api/studio-realtime/tickets",
        query: {},
      } as never),
    ).toBe(true);
    expect(
      isStudioRealtimeTicketMutationRequest({
        path: "/API/STUDIO-REALTIME/TICKETS",
        originalUrl: "/API/STUDIO-REALTIME/TICKETS",
        query: {},
      } as never),
    ).toBe(true);
    expect(
      isStudioRealtimeTicketMutationRequest({
        path: "/api/community/posts",
        originalUrl: "/api/community/posts",
        query: {},
      } as never),
    ).toBe(false);
  });
});

describe("cross-site form_post callback recognition", () => {
  const formPost = (path: string, method = "POST") =>
    ({
      method,
      path,
      originalUrl: path,
      query: {},
      headers: { "content-type": "application/x-www-form-urlencoded" },
    }) as never;

  it("recognizes the SAML callback for any provider id", () => {
    expect(isSamlFormPostCallback(formPost("/api/auth/sso/provider-1/callback"))).toBe(true);
    expect(isSamlFormPostCallback(formPost("/API/AUTH/SSO/PROVIDER-1/CALLBACK"))).toBe(true);
    expect(isSamlFormPostCallback(formPost("/api/auth/sso/provider-1/callback", "GET"))).toBe(false);
    expect(isSamlFormPostCallback(formPost("/api/auth/sso/provider-1/start"))).toBe(false);
    expect(isSamlFormPostCallback(formPost("/api/auth/sso/callback"))).toBe(false);
    expect(isSamlFormPostCallback(formPost("/api/auth/sso/a/b/callback"))).toBe(false);
    expect(
      isSamlFormPostCallback({
        method: "POST",
        path: "/api/auth/sso/provider-1/callback",
        originalUrl: "/api/auth/sso/provider-1/callback",
        query: {},
        headers: { "content-type": "application/json" },
      } as never),
    ).toBe(false);
  });

  it("keeps the Apple callback recognition unchanged", () => {
    expect(isAppleOAuthFormPostCallback(formPost("/api/auth/oauth/apple/callback"))).toBe(true);
    expect(isAppleOAuthFormPostCallback(formPost("/api/auth/sso/provider-1/callback"))).toBe(false);
    expect(isSamlFormPostCallback(formPost("/api/auth/oauth/apple/callback"))).toBe(false);
  });
});
