// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrganizationSsoPanel } from "./OrganizationSsoPanel";
import type { OrganizationSsoProviderDetail } from "@toonstudio/contracts/organization-sso";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  revoke: vi.fn(),
  spMetadata: vi.fn(),
  parseMetadata: vi.fn(),
}));
vi.mock("./organization-sso-api", () => ({
  listSsoProviders: mocks.list,
  getSsoProvider: mocks.get,
  createSsoProvider: mocks.create,
  updateSsoProvider: mocks.update,
  deleteSsoProvider: mocks.remove,
  revokeSsoMember: mocks.revoke,
  getSamlServiceProviderMetadata: mocks.spMetadata,
  parseSamlIdpMetadata: mocks.parseMetadata,
}));
vi.mock("@/platform/api", () => ({ getApiErrorMessage: async (_error: unknown, fallback: string) => fallback }));

function provider(overrides: Record<string, unknown> = {}) {
  return {
    id: "provider-1", organizationId: "org-1", kind: "oidc", displayName: "예시 회사 SSO",
    issuer: "https://login.example.test/tenant-1", issuerHost: "login.example.test",
    clientIdMasked: "clie…", samlSsoUrl: null, samlCertificateFingerprint: null,
    samlSignAuthnRequest: false, samlSignatureAlgorithm: null, samlSigningCertificateFingerprint: null,
    allowedDomains: ["example.com"], autoProvision: false,
    requireSso: false, enabled: true, linkedMemberCount: 1,
    createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}
function detail(overrides: Record<string, unknown> = {}): OrganizationSsoProviderDetail {
  return {
    provider: provider(),
    members: [{ userId: "user-member", displayName: "구성원", email: "hee@example.com" }],
    ...overrides,
  } as OrganizationSsoProviderDetail;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.list.mockResolvedValue({ providers: [provider()] });
  mocks.get.mockResolvedValue(detail());
  mocks.create.mockResolvedValue(provider({ id: "provider-2" }));
  mocks.update.mockResolvedValue(provider());
  mocks.remove.mockResolvedValue({ deleted: true });
  mocks.revoke.mockResolvedValue({ revokedCount: 1 });
  mocks.spMetadata.mockResolvedValue({ metadataXml: "<md:EntityDescriptor>sp</md:EntityDescriptor>" });
  mocks.parseMetadata.mockResolvedValue({
    ok: true,
    entityId: "https://idp.example.test/saml",
    ssoUrl: "https://idp.example.test/sso/saml",
    certificate: "-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----",
  });
});
afterEach(() => { cleanup(); });

describe("OrganizationSsoPanel", () => {
  it("일반 구성원에게는 설정 안내만 보여 주고 목록을 부르지 않는다", async () => {
    render(<OrganizationSsoPanel organizationId="org-1" myRole="member" />);
    expect(await screen.findByText(/대표·운영 관리자만 할 수 있어요/)).toBeTruthy();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("관리자는 제공자 목록을 본다", async () => {
    render(<OrganizationSsoPanel organizationId="org-1" myRole="admin" />);
    expect(await screen.findByText("예시 회사 SSO")).toBeTruthy();
    expect(screen.getByText(/example\.com/)).toBeTruthy();
  });

  it("제공자를 등록하면 도메인을 쉼표로 나눠 보낸다", async () => {
    render(<OrganizationSsoPanel organizationId="org-1" myRole="owner" />);
    await screen.findByText("예시 회사 SSO");
    fireEvent.change(screen.getByLabelText("표시 이름"), { target: { value: "새 회사 SSO" } });
    fireEvent.change(screen.getByLabelText("Issuer URL (https)"), { target: { value: "https://accounts.google.com" } });
    fireEvent.change(screen.getByLabelText("Client ID"), { target: { value: "new-client-id" } });
    fireEvent.change(screen.getByLabelText("Client Secret"), { target: { value: "new-secret" } });
    fireEvent.change(screen.getByLabelText(/허용 도메인 \(쉼표로 구분, 최대 10개\)/), { target: { value: "Example.com, sub.example.com " } });
    fireEvent.click(screen.getByRole("button", { name: "제공자 등록" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith("org-1", {
      kind: "oidc",
      displayName: "새 회사 SSO",
      issuer: "https://accounts.google.com",
      clientId: "new-client-id",
      clientSecret: "new-secret",
      allowedDomains: ["example.com", "sub.example.com"],
      autoProvision: false,
      requireSso: false,
      enabled: true,
    }));
  });

  it("SAML 제공자를 등록하면 종류와 SAML 필드를 보낸다", async () => {
    render(<OrganizationSsoPanel organizationId="org-1" myRole="owner" />);
    await screen.findByText("예시 회사 SSO");
    fireEvent.change(screen.getByLabelText("종류"), { target: { value: "saml" } });
    fireEvent.change(screen.getByLabelText("표시 이름"), { target: { value: "새 SAML IdP" } });
    fireEvent.change(screen.getByLabelText("엔티티 ID (IdP Issuer)"), { target: { value: "https://idp.example.test/saml" } });
    fireEvent.change(screen.getByLabelText("SAML SSO URL (https)"), { target: { value: "https://idp.example.test/sso/saml" } });
    fireEvent.change(screen.getByLabelText("서명 인증서 (PEM)"), { target: { value: "-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----" } });
    fireEvent.change(screen.getByLabelText(/허용 도메인 \(쉼표로 구분, 최대 10개\)/), { target: { value: "example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "제공자 등록" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith("org-1", {
      kind: "saml",
      displayName: "새 SAML IdP",
      issuer: "https://idp.example.test/saml",
      samlSsoUrl: "https://idp.example.test/sso/saml",
      samlCertificate: "-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----",
      allowedDomains: ["example.com"],
      autoProvision: false,
      requireSso: false,
      enabled: true,
    }));
  });

  it("SAML 제공자를 서명 켜짐으로 등록하면 서명 필드를 함께 보낸다", async () => {
    render(<OrganizationSsoPanel organizationId="org-1" myRole="owner" />);
    await screen.findByText("예시 회사 SSO");
    fireEvent.change(screen.getByLabelText("종류"), { target: { value: "saml" } });
    fireEvent.change(screen.getByLabelText("표시 이름"), { target: { value: "새 SAML IdP" } });
    fireEvent.change(screen.getByLabelText("엔티티 ID (IdP Issuer)"), { target: { value: "https://idp.example.test/saml" } });
    fireEvent.change(screen.getByLabelText("SAML SSO URL (https)"), { target: { value: "https://idp.example.test/sso/saml" } });
    fireEvent.change(screen.getByLabelText("서명 인증서 (PEM)"), { target: { value: "-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----" } });
    fireEvent.click(screen.getByLabelText(/AuthnRequest에 서명하기/));
    fireEvent.change(screen.getByLabelText("SP 서명 개인키 (PEM)"), { target: { value: "-----BEGIN PRIVATE KEY-----\nQUJD\n-----END PRIVATE KEY-----" } });
    fireEvent.change(screen.getByLabelText("SP 서명 인증서 (PEM)"), { target: { value: "-----BEGIN CERTIFICATE-----\nREVG\n-----END CERTIFICATE-----" } });
    fireEvent.change(screen.getByLabelText(/허용 도메인 \(쉼표로 구분, 최대 10개\)/), { target: { value: "example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "제공자 등록" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith("org-1", {
      kind: "saml",
      displayName: "새 SAML IdP",
      issuer: "https://idp.example.test/saml",
      samlSsoUrl: "https://idp.example.test/sso/saml",
      samlCertificate: "-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----",
      samlSignAuthnRequest: true,
      samlSignatureAlgorithm: "rsa-sha256",
      samlSigningPrivateKey: "-----BEGIN PRIVATE KEY-----\nQUJD\n-----END PRIVATE KEY-----",
      samlSigningCertificate: "-----BEGIN CERTIFICATE-----\nREVG\n-----END CERTIFICATE-----",
      allowedDomains: ["example.com"],
      autoProvision: false,
      requireSso: false,
      enabled: true,
    }));
  });

  it("IdP 메타데이터를 붙여넣으면 SAML 필드가 채워진다", async () => {
    render(<OrganizationSsoPanel organizationId="org-1" myRole="owner" />);
    await screen.findByText("예시 회사 SSO");
    fireEvent.change(screen.getByLabelText("종류"), { target: { value: "saml" } });
    fireEvent.change(screen.getByLabelText(/IdP 메타데이터 XML/), { target: { value: "<md:EntityDescriptor>idp</md:EntityDescriptor>" } });
    fireEvent.click(screen.getByRole("button", { name: "메타데이터에서 채우기" }));
    await waitFor(() => expect(mocks.parseMetadata).toHaveBeenCalledWith("org-1", "<md:EntityDescriptor>idp</md:EntityDescriptor>"));
    expect((screen.getByLabelText("엔티티 ID (IdP Issuer)") as HTMLInputElement).value).toBe("https://idp.example.test/saml");
    expect((screen.getByLabelText("SAML SSO URL (https)") as HTMLInputElement).value).toBe("https://idp.example.test/sso/saml");
  });

  it("SAML 제공자를 고르면 지문과 SP 메타데이터 버튼이 보인다", async () => {
    mocks.list.mockResolvedValue({
      providers: [provider({
        id: "provider-saml", kind: "saml", displayName: "예시 SAML IdP",
        issuer: "https://idp.example.test/saml", issuerHost: "idp.example.test",
        clientIdMasked: null, samlSsoUrl: "https://idp.example.test/sso/saml",
        samlCertificateFingerprint: "AA:BB:CC",
      })],
    });
    mocks.get.mockResolvedValue(detail({
      provider: provider({
        id: "provider-saml", kind: "saml", displayName: "예시 SAML IdP",
        issuer: "https://idp.example.test/saml", issuerHost: "idp.example.test",
        clientIdMasked: null, samlSsoUrl: "https://idp.example.test/sso/saml",
        samlCertificateFingerprint: "AA:BB:CC",
      }),
    }));
    render(<OrganizationSsoPanel organizationId="org-1" myRole="admin" />);
    fireEvent.click(await screen.findByRole("button", { name: /예시 SAML IdP/ }));
    expect(await screen.findByText("AA:BB:CC")).toBeTruthy();
    expect(screen.getByLabelText("SAML SSO URL")).toBeTruthy();
    expect(screen.queryByLabelText("Client Secret (바꿀 때만 입력)")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "SP 메타데이터 보기" }));
    await waitFor(() => expect(mocks.spMetadata).toHaveBeenCalledWith("org-1", "provider-saml"));
    expect(await screen.findByDisplayValue("<md:EntityDescriptor>sp</md:EntityDescriptor>")).toBeTruthy();
  });

  it("서명을 켠 SAML 제공자를 고르면 서명 상태와 SP 서명 지문이 보인다", async () => {
    const samlProvider = provider({
      id: "provider-saml", kind: "saml", displayName: "예시 SAML IdP",
      issuer: "https://idp.example.test/saml", issuerHost: "idp.example.test",
      clientIdMasked: null, samlSsoUrl: "https://idp.example.test/sso/saml",
      samlCertificateFingerprint: "AA:BB:CC",
      samlSignAuthnRequest: true, samlSignatureAlgorithm: "rsa-sha1", samlSigningCertificateFingerprint: "DD:EE:FF",
    });
    mocks.list.mockResolvedValue({ providers: [samlProvider] });
    mocks.get.mockResolvedValue(detail({ provider: samlProvider }));
    render(<OrganizationSsoPanel organizationId="org-1" myRole="admin" />);
    fireEvent.click(await screen.findByRole("button", { name: /예시 SAML IdP/ }));
    expect(await screen.findByText("DD:EE:FF")).toBeTruthy();
    expect(screen.getByText(/켜짐 \(RSA-SHA1\)/)).toBeTruthy();
    expect((screen.getByLabelText(/AuthnRequest 서명 켜기/) as HTMLInputElement).checked).toBe(true);
  });

  it("제공자를 고르면 연결된 구성원과 연결 해제 버튼이 보인다", async () => {
    render(<OrganizationSsoPanel organizationId="org-1" myRole="admin" />);
    fireEvent.click(await screen.findByRole("button", { name: /예시 회사 SSO/ }));
    expect(await screen.findByText("구성원 · hee@example.com")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "연결 해제" }));
    await waitFor(() => expect(mocks.revoke).toHaveBeenCalledWith("org-1", "user-member"));
  });
});
