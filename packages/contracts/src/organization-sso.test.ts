import { describe, expect, it } from "vitest";

import {
  canManageOrganizationSso,
  maskSsoClientId,
  normalizeSamlCertificate,
  normalizeSamlEntityId,
  normalizeSamlPrivateKey,
  normalizeSamlSignatureAlgorithm,
  normalizeSamlSsoUrl,
  normalizeSsoAllowedDomains,
  normalizeSsoDomain,
  normalizeSsoIssuer,
  ssoAccountProvider,
  ssoDomainOfEmail,
  ssoIssuerHost,
} from "./organization-sso";

describe("organization-sso contract", () => {
  it("SSO 설정은 대표·운영 관리자만 할 수 있다", () => {
    expect(canManageOrganizationSso("owner")).toBe(true);
    expect(canManageOrganizationSso("admin")).toBe(true);
    expect(canManageOrganizationSso("manager")).toBe(false);
    expect(canManageOrganizationSso("member")).toBe(false);
    expect(canManageOrganizationSso("guest")).toBe(false);
  });

  it("도메인을 소문자로 정규화하고 잘못된 형태를 거른다", () => {
    expect(normalizeSsoDomain("  Example.COM ")).toBe("example.com");
    expect(normalizeSsoDomain("회사.kr")).toBeNull();
    expect(normalizeSsoDomain("no-dot")).toBeNull();
    expect(normalizeSsoDomain("a..b.com")).toBeNull();
    expect(normalizeSsoDomain("")).toBeNull();
    expect(normalizeSsoDomain(42)).toBeNull();
  });

  it("허용 도메인 목록은 1~10개, 중복·잘못된 값 불가", () => {
    expect(normalizeSsoAllowedDomains(["a.com", "b.com"])).toEqual(["a.com", "b.com"]);
    expect(normalizeSsoAllowedDomains([])).toBeNull();
    expect(normalizeSsoAllowedDomains(["a.com", "A.COM"])).toBeNull();
    expect(normalizeSsoAllowedDomains(["a.com", "bad"])).toBeNull();
    expect(normalizeSsoAllowedDomains(Array.from({ length: 11 }, (_, i) => `d${i}.com`))).toBeNull();
  });

  it("이메일에서 도메인을 뽑는다", () => {
    expect(ssoDomainOfEmail("hee@Example.com")).toBe("example.com");
    expect(ssoDomainOfEmail("no-at")).toBeNull();
    expect(ssoDomainOfEmail("a@b@c.com")).toBeNull();
  });

  it("issuer는 https만 허용하고 끝 슬래시를 제거한다", () => {
    expect(normalizeSsoIssuer("https://accounts.google.com")).toBe("https://accounts.google.com");
    expect(normalizeSsoIssuer("https://login.microsoftonline.com/tenant-1/v2.0/")).toBe(
      "https://login.microsoftonline.com/tenant-1/v2.0",
    );
    expect(normalizeSsoIssuer("http://accounts.google.com")).toBeNull();
    expect(normalizeSsoIssuer("https://example.com/?x=1")).toBeNull();
    expect(normalizeSsoIssuer("https://example.com/#section")).toBeNull();
    expect(normalizeSsoIssuer("https://example.com:8443")).toBeNull();
    expect(normalizeSsoIssuer("not a url")).toBeNull();
    // 서버가 직접 호출하므로 사설·루프백·메타데이터 주소 issuer는 거절한다.
    expect(normalizeSsoIssuer("https://169.254.169.254")).toBeNull();
    expect(normalizeSsoIssuer("https://localhost")).toBeNull();
    expect(normalizeSsoIssuer("https://10.0.0.5/tenant")).toBeNull();
    expect(ssoIssuerHost("https://login.microsoftonline.com/tenant-1/v2.0")).toBe("login.microsoftonline.com");
  });

  it("client_id는 앞 4자리만 노출한다", () => {
    expect(maskSsoClientId("abcdef-1234.apps.googleusercontent.com")).toBe("abcd…");
  });

  it("SSO 계정 provider 값은 제공자마다 구분된다", () => {
    expect(ssoAccountProvider("provider-1")).toBe("sso:provider-1");
    expect(ssoAccountProvider("provider-1")).not.toBe(ssoAccountProvider("provider-2"));
  });

  it("SAML 엔티티 ID는 공백 없는 1~320자면 받고 http·URN도 허용한다", () => {
    expect(normalizeSamlEntityId("https://idp.example.test/saml")).toBe("https://idp.example.test/saml");
    expect(normalizeSamlEntityId("http://www.okta.com/exk1example")).toBe("http://www.okta.com/exk1example");
    expect(normalizeSamlEntityId("urn:example:idp")).toBe("urn:example:idp");
    expect(normalizeSamlEntityId("  https://idp.example.test/saml  ")).toBe("https://idp.example.test/saml");
    expect(normalizeSamlEntityId("")).toBeNull();
    expect(normalizeSamlEntityId("has space")).toBeNull();
    expect(normalizeSamlEntityId("x".repeat(321))).toBeNull();
    expect(normalizeSamlEntityId(42)).toBeNull();
  });

  it("SAML SSO URL은 https만 허용하고 쿼리는 허용한다", () => {
    expect(normalizeSamlSsoUrl("https://idp.example.test/sso/saml")).toBe("https://idp.example.test/sso/saml");
    expect(normalizeSamlSsoUrl("https://idp.example.test/sso?param=1")).toBe("https://idp.example.test/sso?param=1");
    expect(normalizeSamlSsoUrl("http://idp.example.test/sso")).toBeNull();
    expect(normalizeSamlSsoUrl(["https://", "user", ":", "pass", "@idp.example.test/sso"].join(""))).toBeNull();
    expect(normalizeSamlSsoUrl("https://idp.example.test/sso#frag")).toBeNull();
    expect(normalizeSamlSsoUrl("https://idp.example.test:8443/sso")).toBeNull();
    expect(normalizeSamlSsoUrl("not a url")).toBeNull();
  });

  it("SAML 인증서는 PEM 형태만 받고 본문이 base64가 아니면 거른다", () => {
    const body = "QUJD".repeat(16);
    const pem = `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`;
    expect(normalizeSamlCertificate(pem)).toBe(pem);
    expect(normalizeSamlCertificate(`  ${pem}  `)).toBe(pem);
    expect(normalizeSamlCertificate("-----BEGIN CERTIFICATE-----\n!!!\n-----END CERTIFICATE-----")).toBeNull();
    expect(normalizeSamlCertificate("-----BEGIN PUBLIC KEY-----\nQUJD\n-----END PUBLIC KEY-----")).toBeNull();
    expect(normalizeSamlCertificate("plain text")).toBeNull();
    expect(normalizeSamlCertificate("")).toBeNull();
  });

  it("서명 알고리즘은 RSA-SHA256이 기본이고 RSA-SHA1만 따로 허용한다", () => {
    expect(normalizeSamlSignatureAlgorithm("rsa-sha256")).toBe("rsa-sha256");
    expect(normalizeSamlSignatureAlgorithm("rsa-sha1")).toBe("rsa-sha1");
    expect(normalizeSamlSignatureAlgorithm(undefined)).toBe("rsa-sha256");
    expect(normalizeSamlSignatureAlgorithm("sha256")).toBe("rsa-sha256");
    expect(normalizeSamlSignatureAlgorithm("rsa-sha512")).toBe("rsa-sha256");
    expect(normalizeSamlSignatureAlgorithm(42)).toBe("rsa-sha256");
  });

  it("SP 서명 개인키는 PKCS#8·PKCS#1 PEM만 받고 암호화 키는 거른다", () => {
    const body = "QUJD".repeat(16);
    const pkcs8 = `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`;
    const pkcs1 = `-----BEGIN RSA PRIVATE KEY-----\n${body}\n-----END RSA PRIVATE KEY-----`;
    expect(normalizeSamlPrivateKey(pkcs8)).toBe(pkcs8);
    expect(normalizeSamlPrivateKey(pkcs1)).toBe(pkcs1);
    expect(normalizeSamlPrivateKey(`  ${pkcs8}  `)).toBe(pkcs8);
    expect(normalizeSamlPrivateKey("-----BEGIN ENCRYPTED PRIVATE KEY-----\nQUJD\n-----END ENCRYPTED PRIVATE KEY-----")).toBeNull();
    expect(normalizeSamlPrivateKey("-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----")).toBeNull();
    expect(normalizeSamlPrivateKey("plain text")).toBeNull();
    expect(normalizeSamlPrivateKey("")).toBeNull();
  });
});
