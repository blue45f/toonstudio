import { createSign, generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  buildOidcAuthorizeUrl,
  discoverOidcConfiguration,
  exchangeOidcCode,
  OrganizationSsoOidcError,
  verifyOidcIdToken,
} from "./organization-sso-oidc";

const ISSUER = "https://login.example.test/tenant-1";
const JWKS_URI = "https://login.example.test/tenant-1/discovery/v2.0/keys";
const CLIENT_ID = "client-123";
const NOW = new Date("2026-12-01T12:00:00Z").getTime();
const NOW_SECONDS = Math.floor(NOW / 1000);

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicJwk = publicKey.export({ format: "jwk" }) as { kty: string; n: string; e: string };
const KID = "test-key-1";

function signJwt(payload: Record<string, unknown>, header: Record<string, unknown> = {}): string {
  const headerPart = Buffer.from(JSON.stringify({ alg: "RS256", kid: KID, typ: "JWT", ...header })).toString("base64url");
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createSign("RSA-SHA256").update(`${headerPart}.${payloadPart}`, "ascii").sign(privateKey);
  return `${headerPart}.${payloadPart}.${signature.toString("base64url")}`;
}

function basePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: ISSUER,
    aud: CLIENT_ID,
    sub: "user-sub-1",
    email: "hee@example.com",
    email_verified: true,
    name: "김희준",
    iat: NOW_SECONDS - 10,
    exp: NOW_SECONDS + 300,
    nonce: "nonce-123",
    ...overrides,
  };
}

function discoveryFetch(): typeof fetch {
  return (async (url: unknown) => {
    if (String(url).endsWith("/.well-known/openid-configuration")) {
      return new Response(JSON.stringify({
        issuer: ISSUER,
        authorization_endpoint: "https://login.example.test/tenant-1/oauth2/v2.0/authorize",
        token_endpoint: "https://login.example.test/tenant-1/oauth2/v2.0/token",
        jwks_uri: JWKS_URI,
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (String(url) === JWKS_URI) {
      return new Response(JSON.stringify({ keys: [{ ...publicJwk, kid: KID, alg: "RS256", use: "sig" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

describe("organization-sso OIDC client", () => {
  it("discovery 문서를 읽어 issuer와 https 엔드포인트를 검증한다", async () => {
    const discovery = await discoverOidcConfiguration(ISSUER, discoveryFetch());
    expect(discovery.authorizationEndpoint).toContain("authorize");
    expect(discovery.tokenEndpoint).toContain("token");
    expect(discovery.jwksUri).toBe(JWKS_URI);
  });

  it("issuer가 다른 discovery 문서는 거절한다", async () => {
    const fetchImpl = (async (url: unknown) => {
      if (String(url).endsWith("/.well-known/openid-configuration")) {
        return new Response(JSON.stringify({
          issuer: "https://evil.example.test",
          authorization_endpoint: "https://evil.example.test/authorize",
          token_endpoint: "https://evil.example.test/token",
          jwks_uri: JWKS_URI,
        }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
    await expect(discoverOidcConfiguration(ISSUER, fetchImpl)).rejects.toMatchObject({
      code: "issuer_mismatch",
    });
  });

  it("유효한 id_token을 검증해 프로필을 돌려준다", async () => {
    const identity = await verifyOidcIdToken(signJwt(basePayload()), {
      issuer: ISSUER,
      audience: CLIENT_ID,
      nonce: "nonce-123",
      fetchImpl: discoveryFetch(),
      now: NOW,
    });
    expect(identity).toEqual({ sub: "user-sub-1", email: "hee@example.com", name: "김희준", picture: null, emailTrust: "verified-assertion" });
  });

  it("Entra ID처럼 preferred_username에 이메일이 있어도 받는다", async () => {
    const payload = basePayload();
    delete payload.email;
    payload.preferred_username = "hee@example.com";
    payload.xms_edov = true;
    const identity = await verifyOidcIdToken(signJwt(payload), {
      issuer: ISSUER,
      audience: CLIENT_ID,
      nonce: "nonce-123",
      fetchImpl: discoveryFetch(),
      now: NOW,
    });
    expect(identity.email).toBe("hee@example.com");
  });

  it("검증 단언 없는 preferred_username 이메일은 거절한다", async () => {
    const payload = basePayload();
    delete payload.email;
    delete payload.email_verified;
    payload.preferred_username = "victim@example.com";
    await expect(verifyOidcIdToken(signJwt(payload), {
      issuer: ISSUER,
      audience: CLIENT_ID,
      nonce: "nonce-123",
      fetchImpl: discoveryFetch(),
      now: NOW,
    })).rejects.toMatchObject({ code: "email_required" });
  });

  it("검증 단언 없는 이메일은 idp-asserted 등급으로 표시한다", async () => {
    const payload = basePayload();
    delete payload.email_verified;
    const identity = await verifyOidcIdToken(signJwt(payload), {
      issuer: ISSUER,
      audience: CLIENT_ID,
      nonce: "nonce-123",
      fetchImpl: discoveryFetch(),
      now: NOW,
    });
    expect(identity.emailTrust).toBe("idp-asserted");
  });

  it("문자열 false 검증 단언은 거절한다", async () => {
    await expect(verifyOidcIdToken(signJwt(basePayload({ email_verified: "false" })), {
      issuer: ISSUER,
      audience: CLIENT_ID,
      nonce: "nonce-123",
      fetchImpl: discoveryFetch(),
      now: NOW,
    })).rejects.toMatchObject({ code: "email_required" });
  });

  it("만료된 토큰·잘못된 발급자·대상·nonce·서명을 거절한다", async () => {
    const fetchImpl = discoveryFetch();
    const cases: { token: string; code: string }[] = [
      { token: signJwt(basePayload({ exp: NOW_SECONDS - 1 })), code: "expired_id_token" },
      { token: signJwt(basePayload({ iss: "https://other.example.test" })), code: "invalid_issuer_audience" },
      { token: signJwt(basePayload({ aud: "other-client" })), code: "invalid_issuer_audience" },
      { token: signJwt(basePayload(), { kid: "unknown-key" }), code: "unknown_signing_key" },
      { token: signJwt(basePayload({ nonce: "other-nonce" })), code: "invalid_nonce" },
      { token: signJwt(basePayload({ email_verified: false })), code: "email_required" },
    ];
    for (const { token, code } of cases) {
      await expect(verifyOidcIdToken(token, {
        issuer: ISSUER, audience: CLIENT_ID, nonce: "nonce-123", fetchImpl, now: NOW,
      })).rejects.toMatchObject({ code });
    }
    // HS256 등 RS256이 아닌 서명은 헤더 단계에서 거절한다.
    const hsHeader = Buffer.from(JSON.stringify({ alg: "HS256", kid: KID, typ: "JWT" })).toString("base64url");
    const hsPayload = Buffer.from(JSON.stringify(basePayload())).toString("base64url");
    await expect(verifyOidcIdToken(`${hsHeader}.${hsPayload}.AAAA`, {
      issuer: ISSUER, audience: CLIENT_ID, nonce: "nonce-123", fetchImpl, now: NOW,
    })).rejects.toMatchObject({ code: "unsupported_id_token" });
    // 서명을 바꾸면 검증이 실패한다.
    const valid = signJwt(basePayload());
    const tampered = `${valid.slice(0, -4)}AAAA`;
    await expect(verifyOidcIdToken(tampered, {
      issuer: ISSUER, audience: CLIENT_ID, nonce: "nonce-123", fetchImpl, now: NOW,
    })).rejects.toMatchObject({ code: "invalid_signature" });
  });

  it("인가 URL에 PKCE 챌린지와 nonce를 넣는다", () => {
    const url = buildOidcAuthorizeUrl(
      {
        issuer: ISSUER,
        authorizationEndpoint: "https://login.example.test/tenant-1/oauth2/v2.0/authorize",
        tokenEndpoint: "https://login.example.test/tenant-1/oauth2/v2.0/token",
        jwksUri: JWKS_URI,
      },
      {
        clientId: CLIENT_ID,
        redirectUri: "https://toonstudio.cloud/api/auth/sso/provider-1/callback",
        state: "state-1",
        nonce: "nonce-123",
        codeChallenge: "challenge-abc",
      },
    );
    const parsed = new URL(url);
    expect(parsed.searchParams.get("response_type")).toBe("code");
    expect(parsed.searchParams.get("scope")).toBe("openid email profile");
    expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
    expect(parsed.searchParams.get("code_challenge")).toBe("challenge-abc");
    expect(parsed.searchParams.get("nonce")).toBe("nonce-123");
  });

  it("인가 코드를 교환해 id_token을 받는다", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id_token: "id-token-xyz", token_type: "Bearer" }), { status: 200 }));
    const result = await exchangeOidcCode({
      tokenEndpoint: "https://login.example.test/token",
      clientId: CLIENT_ID,
      clientSecret: "secret-1",
      code: "code-1",
      redirectUri: "https://toonstudio.cloud/api/auth/sso/provider-1/callback",
      codeVerifier: "verifier-1",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.idToken).toBe("id-token-xyz");
    const body = await new URLSearchParams(await (fetchImpl.mock.calls[0][1] as RequestInit).body as string).toString();
    expect(body).toContain("code_verifier=verifier-1");
  });

  it("토큰 교환 307/308 리디렉션에 인가 코드와 클라이언트 비밀을 전달하지 않는다", async () => {
    const forwarded: string[] = [];
    const fetchImpl = vi.fn<typeof fetch>(async (_input, init) => {
      // Request defaults to follow, including the POST body for 307 and 308.
      if (new Request("https://login.example.test/token", init).redirect === "error") {
        throw new TypeError("redirect refused");
      }
      forwarded.push(String(init?.body));
      return new Response(JSON.stringify({ id_token: "redirected-token" }), { status: 200 });
    });
    await expect(exchangeOidcCode({
      tokenEndpoint: "https://login.example.test/token",
      clientId: CLIENT_ID,
      clientSecret: "synthetic-client-secret",
      code: "synthetic-code",
      redirectUri: "https://toonstudio.cloud/api/auth/sso/provider-1/callback",
      codeVerifier: "synthetic-verifier",
      fetchImpl,
    })).rejects.toBeInstanceOf(OrganizationSsoOidcError);
    expect(forwarded).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://login.example.test/token",
      expect.objectContaining({ redirect: "error", method: "POST", signal: expect.any(AbortSignal) }),
    );
  });

  it("제공자가 거절하면 코드 교환이 실패한다", async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })) as unknown as typeof fetch;
    await expect(exchangeOidcCode({
      tokenEndpoint: "https://login.example.test/token",
      clientId: CLIENT_ID,
      clientSecret: "secret-1",
      code: "bad-code",
      redirectUri: "https://toonstudio.cloud/api/auth/sso/provider-1/callback",
      codeVerifier: "verifier-1",
      fetchImpl,
    })).rejects.toBeInstanceOf(OrganizationSsoOidcError);
  });
});
