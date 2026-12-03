import { createVerify, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { ValidateInResponseTo } from "@node-saml/node-saml";
import { describe, expect, it } from "vitest";
import { TEST_IDP_CERTIFICATE, mintTestSelfSignedCertificate } from "./organization-sso-saml.fixtures";
import {
  buildSamlClient,
  buildSamlLoginUrl,
  buildSamlServiceProviderMetadata,
  clearSamlRequestCachesForTest,
  normalizeSamlCertificatePem,
  normalizeSpSigningPrivateKeyPem,
  OrganizationSsoSamlError,
  parseSamlIdpMetadata,
  samlCertificateFingerprint,
  verifySamlResponse,
  verifySpSigningKeyPair,
  type SamlProviderConfig,
} from "./organization-sso-saml";

/**
 * 테스트용 가상 IdP(idp.example.test) fixture.
 * 인증서·키는 테스트 전용으로 openssl로 만든 자체 서명 쌍이며, 실제 IdP와
 * 무관하다. 개인키는 커밋하지 않는다. Response fixture는 2036년까지
 * 유효한 조건(NotOnOrAfter)으로 서명돼 있어 만료되지 않는다.
 */
const fixturePath = (name: string) =>
  new URL(`./organization-sso-saml.fixtures/${name}`, import.meta.url);

const IDP_CERT = TEST_IDP_CERTIFICATE;
const VALID_RESPONSE = readFileSync(fixturePath("saml-response-valid.xml"), "utf8");
const EXPIRED_RESPONSE = readFileSync(fixturePath("saml-response-expired.xml"), "utf8");
const NO_EMAIL_RESPONSE = readFileSync(fixturePath("saml-response-no-email.xml"), "utf8");

const BASE_URL = "https://toonstudio.test";
const PROVIDER: SamlProviderConfig = {
  id: "provider-1",
  issuer: "https://idp.example.test/saml",
  samlSsoUrl: "https://idp.example.test/sso/saml",
  samlCertificate: IDP_CERT,
};

const toBase64 = (xml: string) => Buffer.from(xml, "utf8").toString("base64");

/** SP 서명 테스트용 키 쌍. 테스트 안에서 생성하고, 개인키는 커밋하지 않는다. */
const { privateKey: SP_PRIVATE_KEY, publicKey: SP_PUBLIC_KEY } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const SP_PRIVATE_KEY_PEM = SP_PRIVATE_KEY.export({ type: "pkcs8", format: "pem" }) as string;
const SP_PUBLIC_KEY_PEM = SP_PUBLIC_KEY.export({ type: "spki", format: "pem" }) as string;
const SP_CERTIFICATE = mintTestSelfSignedCertificate(SP_PRIVATE_KEY, "sp.example.test");
const { privateKey: OTHER_PRIVATE_KEY } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const OTHER_PRIVATE_KEY_PEM = OTHER_PRIVATE_KEY.export({ type: "pkcs8", format: "pem" }) as string;

const SIGNED_PROVIDER: SamlProviderConfig = {
  ...PROVIDER,
  signAuthnRequest: true,
  signingPrivateKey: SP_PRIVATE_KEY_PEM,
  signingCertificate: SP_CERTIFICATE,
};

describe("organization sso saml", () => {
  it("인증서 지문을 계산하고 가짜 PEM은 거부한다", () => {
    expect(samlCertificateFingerprint(IDP_CERT)).toBe(
      "D1:EE:5E:7E:E7:B3:A7:EE:80:29:F8:0D:A0:47:CD:1F:5C:9D:85:48:6A:E9:F5:E6:A4:9C:39:F4:49:47:F4:08",
    );
    expect(normalizeSamlCertificatePem(IDP_CERT)).toBe(IDP_CERT.trim());
    expect(normalizeSamlCertificatePem("-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----")).toBeNull();
    expect(normalizeSamlCertificatePem("not a cert")).toBeNull();
    expect(samlCertificateFingerprint("not a cert")).toBeNull();
  });

  it("잘못된 제공자 설정으로는 클라이언트를 만들지 않는다", () => {
    expect(() => buildSamlClient({ ...PROVIDER, samlCertificate: "not a cert" }, BASE_URL)).toThrowError(
      OrganizationSsoSamlError,
    );
    expect(() => buildSamlClient({ ...PROVIDER, samlSsoUrl: "http://idp.example.test/sso" }, BASE_URL)).toThrowError(
      OrganizationSsoSamlError,
    );
    expect(() => buildSamlClient({ ...PROVIDER, issuer: "has space" }, BASE_URL)).toThrowError(
      OrganizationSsoSamlError,
    );
  });

  it("서명된 SAML Response를 검증해 정체성을 꺼낸다", async () => {
    clearSamlRequestCachesForTest();
    const client = buildSamlClient(PROVIDER, BASE_URL, { validateInResponseTo: ValidateInResponseTo.never });
    const identity = await verifySamlResponse(client, toBase64(VALID_RESPONSE), "");
    expect(identity.email).toBe("hee@example.com");
    expect(identity.nameId).toBe("hee@example.com");
    expect(identity.name).toBe("희준 김");
  });

  it("만료된 Response와 변조된 Response를 거부한다", async () => {
    clearSamlRequestCachesForTest();
    const client = buildSamlClient(PROVIDER, BASE_URL, { validateInResponseTo: ValidateInResponseTo.never });
    await expect(verifySamlResponse(client, toBase64(EXPIRED_RESPONSE), "")).rejects.toThrowError(
      OrganizationSsoSamlError,
    );
    const tampered = VALID_RESPONSE.replace("hee@example.com", "evil@example.com");
    await expect(verifySamlResponse(client, toBase64(tampered), "")).rejects.toThrowError(OrganizationSsoSamlError);
  });

  it("이메일이 없는 Response를 거부한다", async () => {
    clearSamlRequestCachesForTest();
    const client = buildSamlClient(PROVIDER, BASE_URL, { validateInResponseTo: ValidateInResponseTo.never });
    await expect(verifySamlResponse(client, toBase64(NO_EMAIL_RESPONSE), "")).rejects.toThrowError(
      /이메일이 없습니다/u,
    );
  });

  it("InResponseTo 검사를 켜면 InResponseTo 없는 Response를 거부한다", async () => {
    clearSamlRequestCachesForTest();
    const client = buildSamlClient(PROVIDER, BASE_URL, { validateInResponseTo: ValidateInResponseTo.always });
    await expect(verifySamlResponse(client, toBase64(VALID_RESPONSE), "")).rejects.toThrowError(
      OrganizationSsoSamlError,
    );
  });

  it("로그인 시작 URL은 IdP SSO URL에 SAMLRequest를 붙인다", async () => {
    clearSamlRequestCachesForTest();
    const client = buildSamlClient(PROVIDER, BASE_URL, { validateInResponseTo: ValidateInResponseTo.never });
    const url = await buildSamlLoginUrl(client, "state-123");
    expect(url.startsWith("https://idp.example.test/sso/saml?")).toBe(true);
    expect(url).toContain("SAMLRequest=");
    expect(url).toContain("RelayState=state-123");
  });

  it("SP 메타데이터에 엔티티 ID와 ACS URL이 들어간다", () => {
    const client = buildSamlClient(PROVIDER, BASE_URL);
    const metadata = buildSamlServiceProviderMetadata(client);
    expect(metadata).toContain("https://toonstudio.test/api/auth/sso/saml");
    expect(metadata).toContain("https://toonstudio.test/api/auth/sso/provider-1/callback");
    expect(metadata).toContain("urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress");
  });

  it("서명을 켠 제공자의 로그인 URL은 RSA-SHA256으로 서명된다", async () => {
    clearSamlRequestCachesForTest();
    const client = buildSamlClient(SIGNED_PROVIDER, BASE_URL, { validateInResponseTo: ValidateInResponseTo.never });
    const url = await buildSamlLoginUrl(client, "state-123");
    const query = new URL(url).search.slice(1);
    expect(query).toContain("SigAlg=");
    expect(query).toContain("Signature=");
    const params = new URLSearchParams(query);
    expect(decodeURIComponent(params.get("SigAlg") ?? "")).toBe(
      "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    );
    // 서명은 Signature 앞의 쿼리 문자열 전체(SAMLRequest·RelayState·SigAlg)에 대한 것이다.
    const signed = query.split("&Signature=")[0] ?? "";
    const signature = Buffer.from(params.get("Signature") ?? "", "base64");
    expect(createVerify("RSA-SHA256").update(signed, "utf8").verify(SP_PUBLIC_KEY_PEM, signature)).toBe(true);
  });

  it("서명을 끄면 로그인 URL에 서명이 붙지 않는다", async () => {
    clearSamlRequestCachesForTest();
    const client = buildSamlClient(PROVIDER, BASE_URL, { validateInResponseTo: ValidateInResponseTo.never });
    const url = await buildSamlLoginUrl(client, "state-123");
    expect(url).not.toContain("Signature=");
    expect(url).not.toContain("SigAlg=");
  });

  it("SP 메타데이터는 서명 인증서를 포함하고, 끄면 포함하지 않는다", () => {
    const signed = buildSamlClient(SIGNED_PROVIDER, BASE_URL);
    const withCert = buildSamlServiceProviderMetadata(signed, SP_CERTIFICATE);
    const certBody = SP_CERTIFICATE.replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s+/gu, "");
    expect(withCert).toContain(certBody);
    expect(withCert).toContain("use=\"signing\"");
    const unsigned = buildSamlClient(PROVIDER, BASE_URL);
    expect(buildSamlServiceProviderMetadata(unsigned)).not.toContain("KeyDescriptor");
  });

  it("개인키·인증서 짝 검사는 같은 쌍만 통과시킨다", () => {
    expect(verifySpSigningKeyPair(SP_PRIVATE_KEY_PEM, SP_CERTIFICATE)).toBe(true);
    expect(verifySpSigningKeyPair(OTHER_PRIVATE_KEY_PEM, SP_CERTIFICATE)).toBe(false);
    expect(verifySpSigningKeyPair(SP_PRIVATE_KEY_PEM, IDP_CERT)).toBe(false);
    expect(verifySpSigningKeyPair("not a key", SP_CERTIFICATE)).toBe(false);
    expect(verifySpSigningKeyPair(SP_PRIVATE_KEY_PEM, "not a cert")).toBe(false);
  });

  it("SP 서명 개인키는 파싱되는 PEM만 받는다", () => {
    expect(normalizeSpSigningPrivateKeyPem(SP_PRIVATE_KEY_PEM)).toBe(SP_PRIVATE_KEY_PEM.trim());
    expect(normalizeSpSigningPrivateKeyPem("-----BEGIN PRIVATE KEY-----\nQUJD\n-----END PRIVATE KEY-----")).toBeNull();
    expect(normalizeSpSigningPrivateKeyPem("not a key")).toBeNull();
  });

  it("서명을 켰는데 키·인증서가 없거나 짝이 맞지 않으면 클라이언트를 만들지 않는다", () => {
    expect(() => buildSamlClient({ ...PROVIDER, signAuthnRequest: true }, BASE_URL)).toThrowError(
      /SP 서명 개인키/u,
    );
    expect(() =>
      buildSamlClient(
        { ...PROVIDER, signAuthnRequest: true, signingPrivateKey: SP_PRIVATE_KEY_PEM, signingCertificate: IDP_CERT },
        BASE_URL,
      ),
    ).toThrowError(/같은 키 쌍/u);
  });

  it("IdP 메타데이터에서 엔티티 ID·SSO URL·인증서를 꺼낸다", () => {
    const certBody = IDP_CERT.replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s+/gu, "");
    const metadata = `<?xml version="1.0" encoding="UTF-8"?>
<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="https://idp.example.test/saml">
  <md:IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <md:KeyDescriptor use="signing">
      <ds:KeyInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
        <ds:X509Data><ds:X509Certificate>${certBody}</ds:X509Certificate></ds:X509Data>
      </ds:KeyInfo>
    </md:KeyDescriptor>
    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="https://idp.example.test/sso/redirect"/>
    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="https://idp.example.test/sso/saml"/>
  </md:IDPSSODescriptor>
</md:EntityDescriptor>`;
    const parsed = parseSamlIdpMetadata(metadata);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.entityId).toBe("https://idp.example.test/saml");
      expect(parsed.ssoUrl).toBe("https://idp.example.test/sso/saml");
      expect(parsed.certificate).toBe(IDP_CERT.trim());
    }
  });

  it("IdP 메타데이터가 빠진 부분은 이유와 함께 실패한다", () => {
    expect(parseSamlIdpMetadata("not xml")).toEqual({ ok: false, reason: expect.any(String) });
    expect(parseSamlIdpMetadata("<md:EntityDescriptor xmlns:md=\"urn:oasis:names:tc:SAML:2.0:metadata\"/>")).toEqual({
      ok: false,
      reason: expect.any(String),
    });
    const noCert = `<?xml version="1.0"?>
<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="https://idp.example.test/saml">
  <md:IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="https://idp.example.test/sso/saml"/>
  </md:IDPSSODescriptor>
</md:EntityDescriptor>`;
    expect(parseSamlIdpMetadata(noCert).ok).toBe(false);
  });
});
