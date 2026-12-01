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
}));
vi.mock("./organization-sso-api", () => ({
  listSsoProviders: mocks.list,
  getSsoProvider: mocks.get,
  createSsoProvider: mocks.create,
  updateSsoProvider: mocks.update,
  deleteSsoProvider: mocks.remove,
  revokeSsoMember: mocks.revoke,
}));
vi.mock("@/platform/api", () => ({ getApiErrorMessage: async (_error: unknown, fallback: string) => fallback }));

function provider(overrides: Record<string, unknown> = {}) {
  return {
    id: "provider-1", organizationId: "org-1", kind: "oidc", displayName: "예시 회사 SSO",
    issuer: "https://login.example.test/tenant-1", issuerHost: "login.example.test",
    clientIdMasked: "clie…", allowedDomains: ["example.com"], autoProvision: false,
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

  it("제공자를 고르면 연결된 구성원과 연결 해제 버튼이 보인다", async () => {
    render(<OrganizationSsoPanel organizationId="org-1" myRole="admin" />);
    fireEvent.click(await screen.findByRole("button", { name: /예시 회사 SSO/ }));
    expect(await screen.findByText("구성원 · hee@example.com")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "연결 해제" }));
    await waitFor(() => expect(mocks.revoke).toHaveBeenCalledWith("org-1", "user-member"));
  });
});
