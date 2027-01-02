import { describe, expect, it } from "vitest";

import {
  computeAgsScoreGiven,
  hasAgsScoreScope,
  ltiRolesToClassRole,
  validateDeepLinkContentItems,
  validateLtiPlatformInput,
} from "./education-lti.policy";

describe("validateLtiPlatformInput", () => {
  it("올바른 플랫폼 입력을 받는다", () => {
    expect(
      validateLtiPlatformInput({
        name: "Canvas",
        issuer: "https://canvas.example.edu",
        clientId: "toonstudio-lti-client",
        authLoginUrl: "https://canvas.example.edu/api/lti/authorize_redirect",
        authTokenUrl: "https://canvas.example.edu/login/oauth2/token",
        keySetUrl: "https://canvas.example.edu/api/lti/security/jwks",
        deploymentId: "deployment-1",
      }),
    ).toEqual({
      name: "Canvas",
      issuer: "https://canvas.example.edu",
      clientId: "toonstudio-lti-client",
      authLoginUrl: "https://canvas.example.edu/api/lti/authorize_redirect",
      authTokenUrl: "https://canvas.example.edu/login/oauth2/token",
      keySetUrl: "https://canvas.example.edu/api/lti/security/jwks",
      deploymentId: "deployment-1",
      learnerAgeAttested: false,
    });
  });

  it("http 주소는 거절한다", () => {
    expect(
      validateLtiPlatformInput({
        name: "Canvas",
        issuer: "http://canvas.example.edu",
        clientId: "client",
        authLoginUrl: "https://canvas.example.edu/api/lti/authorize_redirect",
        authTokenUrl: "https://canvas.example.edu/login/oauth2/token",
        keySetUrl: "https://canvas.example.edu/api/lti/security/jwks",
        deploymentId: "deployment-1",
      }),
    ).toBeNull();
  });

  it("사설·루프백 주소는 거절한다", () => {
    const credentialedJwksUrl = new URL("https://canvas.example.edu/jwks");
    credentialedJwksUrl.username = "demo-user";
    credentialedJwksUrl.password = "demo-pass";

    for (const keySetUrl of [
      "https://127.0.0.1/jwks",
      "https://10.0.0.5/jwks",
      "https://192.168.1.10/jwks",
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/jwks",
      credentialedJwksUrl.toString(),
    ]) {
      expect(
        validateLtiPlatformInput({
          name: "Canvas",
          issuer: "https://canvas.example.edu",
          clientId: "client",
          authLoginUrl: "https://canvas.example.edu/api/lti/authorize_redirect",
          authTokenUrl: "https://canvas.example.edu/login/oauth2/token",
          keySetUrl,
          deploymentId: "deployment-1",
        }),
        keySetUrl,
      ).toBeNull();
    }
  });

  it("빈 필드는 거절한다", () => {
    expect(
      validateLtiPlatformInput({
        name: "Canvas",
        issuer: "https://canvas.example.edu",
        clientId: "",
        authLoginUrl: "https://canvas.example.edu/api/lti/authorize_redirect",
        authTokenUrl: "https://canvas.example.edu/login/oauth2/token",
        keySetUrl: "https://canvas.example.edu/api/lti/security/jwks",
        deploymentId: "deployment-1",
      }),
    ).toBeNull();
  });
});

describe("ltiRolesToClassRole", () => {
  it("Instructor URI는 강사다", () => {
    expect(
      ltiRolesToClassRole([
        "http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor",
        "http://purl.imsglobal.org/vocab/lis/v2/membership#Learner",
      ]),
    ).toBe("instructor");
  });

  it("Learner만 있으면 학생이다", () => {
    expect(ltiRolesToClassRole(["http://purl.imsglobal.org/vocab/lis/v2/membership#Learner"])).toBe("student");
  });

  it("역할이 없으면 null이다", () => {
    expect(ltiRolesToClassRole([])).toBeNull();
    expect(ltiRolesToClassRole(["http://purl.imsglobal.org/vocab/lis/v2/membership#Member"])).toBeNull();
  });
});

describe("computeAgsScoreGiven", () => {
  it("25점 만점을 lineitem 만점으로 환산한다", () => {
    expect(computeAgsScoreGiven(25, 100)).toBe(100);
    expect(computeAgsScoreGiven(20, 100)).toBe(80);
    expect(computeAgsScoreGiven(23, 100)).toBe(92);
    expect(computeAgsScoreGiven(25, 25)).toBe(25);
  });

  it("범위 밖 점수는 null이다", () => {
    expect(computeAgsScoreGiven(4, 100)).toBeNull();
    expect(computeAgsScoreGiven(26, 100)).toBeNull();
    expect(computeAgsScoreGiven(20, 0)).toBeNull();
  });
});

describe("validateDeepLinkContentItems", () => {
  it("리소스 링크 항목을 받는다", () => {
    expect(
      validateDeepLinkContentItems([
        {
          type: "ltiResourceLink",
          title: "1주차 과제",
          url: "https://toonstudio.example/api/education/lti/launch?link=abc",
        },
      ]),
    ).toEqual([
      {
        type: "ltiResourceLink",
        title: "1주차 과제",
        url: "https://toonstudio.example/api/education/lti/launch?link=abc",
      },
    ]);
  });

  it("http URL이나 다른 종류는 거절한다", () => {
    expect(
      validateDeepLinkContentItems([{ type: "ltiResourceLink", title: "과제", url: "http://example.com/x" }]),
    ).toBeNull();
    expect(
      validateDeepLinkContentItems([{ type: "file", title: "과제", url: "https://example.com/x" }]),
    ).toBeNull();
    expect(validateDeepLinkContentItems([])).toBeNull();
  });
});

describe("hasAgsScoreScope", () => {
  it("score 스코프를 찾는다", () => {
    expect(hasAgsScoreScope(["https://purl.imsglobal.org/spec/lti-ags/scope/score"])).toBe(true);
    expect(hasAgsScoreScope(["https://purl.imsglobal.org/spec/lti-ags/scope/lineitem"])).toBe(false);
    expect(hasAgsScoreScope([])).toBe(false);
  });
});
