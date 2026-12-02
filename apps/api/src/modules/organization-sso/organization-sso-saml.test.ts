import { readFileSync } from "node:fs";
import { ValidateInResponseTo } from "@node-saml/node-saml";
import { describe, expect, it } from "vitest";
import { TEST_IDP_CERTIFICATE } from "./organization-sso-saml.fixtures";
import {
  buildSamlClient,
  buildSamlLoginUrl,
  buildSamlServiceProviderMetadata,
  clearSamlRequestCachesForTest,
  normalizeSamlCertificatePem,
  OrganizationSsoSamlError,
  parseSamlIdpMetadata,
  samlCertificateFingerprint,
  verifySamlResponse,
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
