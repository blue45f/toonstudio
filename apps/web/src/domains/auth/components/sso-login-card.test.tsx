// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SsoLoginCard } from "./sso-login-card";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  apiPath: vi.fn((path: string) => `/api${path}`),
  assign: vi.fn(),
}));
vi.mock("@/platform/api", () => ({ apiFetch: mocks.apiFetch, apiPath: mocks.apiPath }));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, "location", {
    value: { ...window.location, assign: mocks.assign },
    writable: true,
  });
});
afterEach(() => { cleanup(); });

function discoverResponse(providers: { providerId: string; organizationId: string; displayName: string; issuerHost: string }[]) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ providers }),
  };
}

describe("SsoLoginCard", () => {
  it("회사 이메일을 입력하면 SSO 제공자를 찾는다", async () => {
    mocks.apiFetch.mockResolvedValue(discoverResponse([
      { providerId: "provider-1", organizationId: "org-1", displayName: "예시 회사 SSO", issuerHost: "login.example.test" },
    ]));
    render(<SsoLoginCard />);
    fireEvent.change(screen.getByLabelText("회사 이메일"), { target: { value: "hee@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "회사 계정 찾기" }));
    await waitFor(() => expect(mocks.apiFetch).toHaveBeenCalledWith("/api/auth/sso/discover?email=hee%40example.com"));
    await waitFor(() => expect(mocks.assign).toHaveBeenCalledWith("/api/auth/sso/provider-1/start"));
  });

  it("제공자가 없으면 안내를 보여 준다", async () => {
    mocks.apiFetch.mockResolvedValue(discoverResponse([]));
    render(<SsoLoginCard />);
    fireEvent.change(screen.getByLabelText("회사 이메일"), { target: { value: "hee@other.com" } });
    fireEvent.click(screen.getByRole("button", { name: "회사 계정 찾기" }));
    expect((await screen.findByRole("alert")).textContent).toContain("이 이메일로 로그인할 수 있는 회사 계정이 없어요.");
    expect(mocks.assign).not.toHaveBeenCalled();
  });

  it("제공자가 여러 개면 골라서 들어간다", async () => {
    mocks.apiFetch.mockResolvedValue(discoverResponse([
      { providerId: "provider-1", organizationId: "org-1", displayName: "예시 회사 A", issuerHost: "a.example.test" },
      { providerId: "provider-2", organizationId: "org-2", displayName: "예시 회사 B", issuerHost: "b.example.test" },
    ]));
    render(<SsoLoginCard />);
    fireEvent.change(screen.getByLabelText("회사 이메일"), { target: { value: "hee@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "회사 계정 찾기" }));
    fireEvent.click(await screen.findByRole("button", { name: /예시 회사 B/ }));
    expect(mocks.assign).toHaveBeenCalledWith("/api/auth/sso/provider-2/start");
  });

  it("로그인 화면의 채운 강조는 로그인 단추 하나라, 회사 계정 찾기는 외곽선 보조 단추다", () => {
    render(<SsoLoginCard />);
    const find = screen.getByRole("button", { name: "회사 계정 찾기" });
    expect(find.className).not.toMatch(/\bbg-accent\b/u);
    expect(find.className).toContain("border-line-strong");
    expect(find.className).toContain("min-h-11");
  });

  it("이메일 형식이 아니면 요청하지 않는다", async () => {
    render(<SsoLoginCard />);
    fireEvent.change(screen.getByLabelText("회사 이메일"), { target: { value: "not-an-email" } });
    fireEvent.click(screen.getByRole("button", { name: "회사 계정 찾기" }));
    expect((await screen.findByRole("alert")).textContent).toContain("회사 이메일 주소를 입력해 주세요.");
    expect(mocks.apiFetch).not.toHaveBeenCalled();
  });
});
