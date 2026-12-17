import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  buildDeepLinkingResponsePayload,
  buildLtiLoginUrl,
  buildLtiToolJwks,
  getAgsLineitemScoreMaximum,
  loadLtiToolKey,
  postAgsScore,
  requestAgsAccessToken,
  signLtiToolJwt,
  verifyLtiIdToken,
  EducationLtiLaunchError,
} from "./education-lti.launch";

const ISSUER = "https://canvas.example.edu";
const CLIENT_ID = "toonstudio-lti-client";
const DEPLOYMENT_ID = "deployment-1";
const KEY_SET_URL = "https://canvas.example.edu/api/lti/security/jwks";
const NONCE = "0123456789abcdef0123456789abcdef";
const NOW = Date.now();

function signJwt(
  privateKeyPem: string,
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
): string {
  const headerPart = Buffer.from(JSON.stringify(header)).toString("base64url");
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${headerPart}.${payloadPart}`, "ascii");
  return `${headerPart}.${payloadPart}.${signer.sign(privateKeyPem).toString("base64url")}`;
}

function platformFixture() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const jwk = publicKey.export({ format: "jwk" }) as Record<string, unknown>;
  const kid = "platform-key-1";
  const keySetUrl = `${KEY_SET_URL}?fixture=${randomUUID()}`;
  const fetchImpl = (async () => {
    return new Response(JSON.stringify({ keys: [{ ...jwk, kid, alg: "RS256", use: "sig" }] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return { privateKeyPem, kid, fetchImpl, keySetUrl };
}

function launchPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const nowSeconds = Math.floor(NOW / 1000);
  return {
    iss: ISSUER,
    aud: CLIENT_ID,
    sub: "lms-user-42",
    email: "student@example.edu",
    name: "학습자",
    iat: nowSeconds - 10,
    exp: nowSeconds + 300,
    nonce: NONCE,
    "https://purl.imsglobal.org/spec/lti/claim/deployment_id": DEPLOYMENT_ID,
    "https://purl.imsglobal.org/spec/lti/claim/version": "1.3.0",
    "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiResourceLinkRequest",
    "https://purl.imsglobal.org/spec/lti/claim/target_link_uri": "https://toonstudio.example/api/education/lti/launch",
    "https://purl.imsglobal.org/spec/lti/claim/context": { id: "course-7", title: "웹툰 기초" },
    "https://purl.imsglobal.org/spec/lti/claim/resource_link": { id: "link-3", title: "1주차 과제" },
    "https://purl.imsglobal.org/spec/lti/claim/roles": [
      "http://purl.imsglobal.org/vocab/lis/v2/membership#Learner",
    ],
    "https://purl.imsglobal.org/spec/lti/claim/custom": { classCode: "WT-101" },
    "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint": {
      scope: ["https://purl.imsglobal.org/spec/lti-ags/scope/score"],
      lineitems: "https://canvas.example.edu/api/lti/courses/7/line_items",
      lineitem: "https://canvas.example.edu/api/lti/courses/7/line_items/9",
    },
    ...overrides,
  };
}

describe("verifyLtiIdToken", () => {
  it("서명·발급자·nonce·deployment_id가 맞으면 LTI 런치 클레임을 돌려준다", async () => {
    const { privateKeyPem, kid, fetchImpl, keySetUrl } = platformFixture();
    const idToken = signJwt(privateKeyPem, { alg: "RS256", typ: "JWT", kid }, launchPayload());
    const claims = await verifyLtiIdToken(idToken, {
      issuer: ISSUER,
      audience: CLIENT_ID,
      deploymentId: DEPLOYMENT_ID,
      nonce: NONCE,
      keySetUrl,
      fetchImpl,
      now: NOW,
    });
    expect(claims.sub).toBe("lms-user-42");
    expect(claims.email).toBe("student@example.edu");
    expect(claims.messageType).toBe("LtiResourceLinkRequest");
    expect(claims.context).toEqual({ id: "course-7", title: "웹툰 기초" });
    expect(claims.resourceLink).toEqual({ id: "link-3", title: "1주차 과제" });
    expect(claims.roles).toEqual(["http://purl.imsglobal.org/vocab/lis/v2/membership#Learner"]);
    expect(claims.custom).toEqual({ classCode: "WT-101" });
    expect(claims.ags?.lineitem).toBe("https://canvas.example.edu/api/lti/courses/7/line_items/9");
  });

  it("deployment_id가 다르면 거절한다", async () => {
    const { privateKeyPem, kid, fetchImpl, keySetUrl } = platformFixture();
    const idToken = signJwt(
      privateKeyPem,
      { alg: "RS256", typ: "JWT", kid },
      launchPayload({ "https://purl.imsglobal.org/spec/lti/claim/deployment_id": "other-deployment" }),
    );
    await expect(
      verifyLtiIdToken(idToken, {
        issuer: ISSUER,
        audience: CLIENT_ID,
        deploymentId: DEPLOYMENT_ID,
        nonce: NONCE,
        keySetUrl,
        fetchImpl,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: "invalid_deployment" });
  });

  it("nonce가 다르면 거절한다", async () => {
    const { privateKeyPem, kid, fetchImpl, keySetUrl } = platformFixture();
    const idToken = signJwt(privateKeyPem, { alg: "RS256", typ: "JWT", kid }, launchPayload());
    await expect(
      verifyLtiIdToken(idToken, {
        issuer: ISSUER,
        audience: CLIENT_ID,
        deploymentId: DEPLOYMENT_ID,
        nonce: "ffffffffffffffffffffffffffffffff",
        keySetUrl,
        fetchImpl,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: "invalid_nonce" });
  });

  it("만료된 토큰은 거절한다", async () => {
    const { privateKeyPem, kid, fetchImpl, keySetUrl } = platformFixture();
    const nowSeconds = Math.floor(NOW / 1000);
    const idToken = signJwt(
      privateKeyPem,
      { alg: "RS256", typ: "JWT", kid },
      launchPayload({ iat: nowSeconds - 600, exp: nowSeconds - 10 }),
    );
    await expect(
      verifyLtiIdToken(idToken, {
        issuer: ISSUER,
        audience: CLIENT_ID,
        deploymentId: DEPLOYMENT_ID,
        nonce: NONCE,
        keySetUrl,
        fetchImpl,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: "expired_id_token" });
  });

  it("다른 키로 서명한 토큰은 거절한다", async () => {
    const { fetchImpl, keySetUrl } = platformFixture();
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const otherPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const idToken = signJwt(otherPem, { alg: "RS256", typ: "JWT", kid: "platform-key-1" }, launchPayload());
    await expect(
      verifyLtiIdToken(idToken, {
        issuer: ISSUER,
        audience: CLIENT_ID,
        deploymentId: DEPLOYMENT_ID,
        nonce: NONCE,
        keySetUrl,
        fetchImpl,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: "invalid_signature" });
  });

  it("이메일이 없는 런치는 거절한다", async () => {
    const { privateKeyPem, kid, fetchImpl, keySetUrl } = platformFixture();
    const payload = launchPayload();
    delete payload.email;
    const idToken = signJwt(privateKeyPem, { alg: "RS256", typ: "JWT", kid }, payload);
    await expect(
      verifyLtiIdToken(idToken, {
        issuer: ISSUER,
        audience: CLIENT_ID,
        deploymentId: DEPLOYMENT_ID,
        nonce: NONCE,
        keySetUrl,
        fetchImpl,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: "email_required" });
  });

  it("딥 링킹 런치는 반환 주소가 없으면 거절한다", async () => {
    const { privateKeyPem, kid, fetchImpl, keySetUrl } = platformFixture();
    const idToken = signJwt(
      privateKeyPem,
      { alg: "RS256", typ: "JWT", kid },
      launchPayload({ "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiDeepLinkingRequest" }),
    );
    await expect(
      verifyLtiIdToken(idToken, {
        issuer: ISSUER,
        audience: CLIENT_ID,
        deploymentId: DEPLOYMENT_ID,
        nonce: NONCE,
        keySetUrl,
        fetchImpl,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: "invalid_deep_linking" });
  });

  it("딥 링킹 런치는 설정이 있으면 통과한다", async () => {
    const { privateKeyPem, kid, fetchImpl, keySetUrl } = platformFixture();
    const idToken = signJwt(
      privateKeyPem,
      { alg: "RS256", typ: "JWT", kid },
      launchPayload({
        "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiDeepLinkingRequest",
        "https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings": {
          deep_link_return_url: "https://canvas.example.edu/courses/7/deep_linking",
          data: "round-trip-data",
          accept_types: ["ltiResourceLink"],
          accept_multiple: false,
        },
      }),
    );
    const claims = await verifyLtiIdToken(idToken, {
      issuer: ISSUER,
      audience: CLIENT_ID,
      deploymentId: DEPLOYMENT_ID,
      nonce: NONCE,
      keySetUrl,
      fetchImpl,
      now: NOW,
    });
    expect(claims.messageType).toBe("LtiDeepLinkingRequest");
    expect(claims.deepLinkingSettings?.deepLinkReturnUrl).toBe(
      "https://canvas.example.edu/courses/7/deep_linking",
    );
    expect(claims.deepLinkingSettings?.data).toBe("round-trip-data");
  });
});

describe("도구 키 서명", () => {
  function toolKeyFixture() {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const env = {
      LTI_TOOL_PRIVATE_KEY: Buffer.from(privateKeyPem, "utf8").toString("base64"),
      LTI_TOOL_KEY_ID: "lti-tool-test",
    } as NodeJS.ProcessEnv;
    return { privateKeyPem, key: loadLtiToolKey(env)! };
  }

  it("base64 PEM 키를 읽고 RS256 JWT에 서명한다", () => {
    const { key } = toolKeyFixture();
    const jwt = signLtiToolJwt(key, { iss: CLIENT_ID, aud: ISSUER, sub: CLIENT_ID }, NOW);
    const [headerPart, payloadPart] = jwt.split(".");
    expect(JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8"))).toMatchObject({
      alg: "RS256",
      kid: "lti-tool-test",
    });
    const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as Record<string, unknown>;
    expect(payload.iss).toBe(CLIENT_ID);
    expect(payload.exp).toBeGreaterThan(payload.iat as number);
  });

  it("키가 없으면 null을 돌려준다", () => {
    expect(loadLtiToolKey({} as NodeJS.ProcessEnv)).toBeNull();
  });

  it("공개 JWKS를 만든다", () => {
    const { key } = toolKeyFixture();
    const jwks = buildLtiToolJwks(key);
    expect(jwks.keys).toHaveLength(1);
    expect(jwks.keys[0]).toMatchObject({ kty: "RSA", alg: "RS256", use: "sig", kid: "lti-tool-test" });
    expect(typeof jwks.keys[0].n).toBe("string");
  });

  it("잘못된 키는 거절한다", () => {
    expect(() =>
      loadLtiToolKey({ LTI_TOOL_PRIVATE_KEY: Buffer.from("not-a-key", "utf8").toString("base64") } as NodeJS.ProcessEnv),
    ).toThrow(EducationLtiLaunchError);
  });
});

describe("buildLtiLoginUrl", () => {
  it("OIDC 로그인 개시 URL을 만든다", () => {
    const url = buildLtiLoginUrl("https://canvas.example.edu/api/lti/authorize_redirect", {
      clientId: CLIENT_ID,
      redirectUri: "https://toonstudio.example/api/education/lti/launch",
      state: "state-value",
      nonce: NONCE,
      loginHint: "hint-1",
    });
    const parsed = new URL(url);
    expect(parsed.searchParams.get("response_type")).toBe("id_token");
    expect(parsed.searchParams.get("response_mode")).toBe("form_post");
    expect(parsed.searchParams.get("prompt")).toBe("none");
    expect(parsed.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(parsed.searchParams.get("state")).toBe("state-value");
    expect(parsed.searchParams.get("nonce")).toBe(NONCE);
    expect(parsed.searchParams.get("login_hint")).toBe("hint-1");
  });
});

describe("AGS", () => {
  function toolKeyFixture() {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    return loadLtiToolKey({
      LTI_TOOL_PRIVATE_KEY: Buffer.from(privateKeyPem, "utf8").toString("base64"),
    } as NodeJS.ProcessEnv)!;
  }

  it("클라이언트 단언으로 접근 토큰을 받는다", async () => {
    const toolKey = toolKeyFixture();
    let capturedBody = "";
    const fetchImpl = (async () => {
      return new Response(JSON.stringify({ access_token: "ags-token", token_type: "Bearer" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;
    const wrappedFetch = (async (url: string, init?: RequestInit) => {
      capturedBody = String(init?.body ?? "");
      return fetchImpl(url, init);
    }) as typeof fetch;
    const token = await requestAgsAccessToken({
      tokenEndpoint: "https://canvas.example.edu/login/oauth2/token",
      clientId: CLIENT_ID,
      toolKey,
      scope: "https://purl.imsglobal.org/spec/lti-ags/scope/score",
      fetchImpl: wrappedFetch,
      now: NOW,
    });
    expect(token).toBe("ags-token");
    expect(capturedBody).toContain("grant_type=client_credentials");
    expect(capturedBody).toContain("client_assertion_type=urn%3Aietf%3Aparams%3Aoauth%3Aclient-assertion-type%3Ajwt-bearer");
  });

  it("lineitem 만점을 읽는다", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ scoreMaximum: 100 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;
    const maximum = await getAgsLineitemScoreMaximum({
      lineitemUrl: "https://canvas.example.edu/api/lti/courses/7/line_items/9",
      accessToken: "ags-token",
      fetchImpl,
    });
    expect(maximum).toBe(100);
  });

  it("점수를 LMS에 보낸다", async () => {
    let capturedUrl = "";
    let capturedBody = "";
    let capturedHeaders: Record<string, string> = {};
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      capturedUrl = url;
      capturedBody = String(init?.body ?? "");
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response("", { status: 200 });
    }) as typeof fetch;
    await postAgsScore({
      lineitemUrl: "https://canvas.example.edu/api/lti/courses/7/line_items/9",
      accessToken: "ags-token",
      userId: "lms-user-42",
      scoreGiven: 80,
      scoreMaximum: 100,
      comment: "구도·마무리 좋아요.",
      fetchImpl,
      now: NOW,
    });
    expect(capturedUrl).toBe("https://canvas.example.edu/api/lti/courses/7/line_items/9");
    expect(capturedHeaders["Content-Type"]).toBe("application/vnd.ims.lis.v2.score+json");
    const body = JSON.parse(capturedBody) as Record<string, unknown>;
    expect(body).toMatchObject({
      userId: "lms-user-42",
      scoreGiven: 80,
      scoreMaximum: 100,
      activityProgress: "Completed",
      gradingProgress: "FullyGraded",
      comment: "구도·마무리 좋아요.",
    });
  });

  it("내부 주소 lineitem은 토큰을 붙여 호출하지 않는다", async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response(JSON.stringify({ scoreMaximum: 100 }), { status: 200 });
    }) as typeof fetch;
    await expect(
      getAgsLineitemScoreMaximum({
        lineitemUrl: "https://169.254.169.254/latest/meta-data/",
        accessToken: "ags-token",
        fetchImpl,
      }),
    ).resolves.toBeNull();
    await expect(
      postAgsScore({
        lineitemUrl: "https://localhost:8443/line_items/9",
        accessToken: "ags-token",
        userId: "lms-user-42",
        scoreGiven: 80,
        scoreMaximum: 100,
        fetchImpl,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: "ags_post_failed" });
    expect(called).toBe(false);
  });

  it("LMS가 거절하면 오류를 낸다", async () => {
    const fetchImpl = (async () => new Response("forbidden", { status: 403 })) as typeof fetch;
    await expect(
      postAgsScore({
        lineitemUrl: "https://canvas.example.edu/api/lti/courses/7/line_items/9",
        accessToken: "ags-token",
        userId: "lms-user-42",
        scoreGiven: 80,
        scoreMaximum: 100,
        fetchImpl,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: "ags_post_failed" });
  });
});

describe("buildDeepLinkingResponsePayload", () => {
  it("딥 링킹 응답 payload를 만든다", () => {
    const payload = buildDeepLinkingResponsePayload({
      issuer: CLIENT_ID,
      audience: ISSUER,
      deploymentId: DEPLOYMENT_ID,
      data: "round-trip-data",
      contentItems: [
        {
          type: "ltiResourceLink",
          title: "1주차 과제",
          url: "https://toonstudio.example/api/education/lti/launch?link=abc",
        },
      ],
      now: NOW,
    });
    expect(payload["https://purl.imsglobal.org/spec/lti/claim/message_type"]).toBe("LtiDeepLinkingResponse");
    expect(payload["https://purl.imsglobal.org/spec/lti/claim/deployment_id"]).toBe(DEPLOYMENT_ID);
    expect(payload["https://purl.imsglobal.org/spec/lti-dl/claim/data"]).toBe("round-trip-data");
    const items = payload["https://purl.imsglobal.org/spec/lti-dl/claim/content_items"] as unknown[];
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: "ltiResourceLink", title: "1주차 과제" });
  });
});
