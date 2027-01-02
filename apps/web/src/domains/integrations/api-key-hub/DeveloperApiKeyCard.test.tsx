// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DeveloperApiKeyCard } from "./DeveloperApiKeyCard";

const {
  fetchDeveloperApiKeys,
  fetchDeveloperApiStatus,
  issueDeveloperApiKey,
  revokeDeveloperApiKey,
  koOnly,
} = vi.hoisted(() => ({
  fetchDeveloperApiKeys: vi.fn(),
  fetchDeveloperApiStatus: vi.fn(),
  issueDeveloperApiKey: vi.fn(),
  revokeDeveloperApiKey: vi.fn(),
  koOnly: (ko: string) => ko,
}));

vi.mock("./developer-api-key-client", () => ({
  fetchDeveloperApiKeys,
  fetchDeveloperApiStatus,
  issueDeveloperApiKey,
  revokeDeveloperApiKey,
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => koOnly,
}));

const KEY = {
  id: "key-1",
  name: "읽기 전용",
  displayPrefix: "ts_test_abcd",
  scopes: ["profile.read"] as const,
  status: "active",
  expiresAt: "2027-04-02T00:00:00.000Z",
  lastUsedAt: null,
  revokedAt: null,
  createdAt: "2027-01-02T00:00:00.000Z",
};

describe("DeveloperApiKeyCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("활성화 전에는 발급 폼을 열지 않는다", async () => {
    fetchDeveloperApiStatus.mockResolvedValue({
      enabled: false,
      beta: true,
      issuableScopes: ["profile.read"],
      limits: { perMinute: 10, perDay: 200 },
    });
    render(<DeveloperApiKeyCard />);

    await waitFor(() => {
      expect(screen.getByText(/운영자 활성화가 필요한 단계/u)).not.toBeNull();
    });
    expect(fetchDeveloperApiKeys).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "키 발급" })).toBeNull();
  });

  it("활성화 뒤 발급한 키를 한 번만 보여주고 폐기할 수 있다", async () => {
    fetchDeveloperApiStatus.mockResolvedValue({
      enabled: true,
      beta: true,
      issuableScopes: ["profile.read"],
      limits: { perMinute: 10, perDay: 200 },
    });
    fetchDeveloperApiKeys.mockResolvedValue([]);
    issueDeveloperApiKey.mockResolvedValue({ key: KEY, apiKey: "ts_test_secret-value" });
    revokeDeveloperApiKey.mockResolvedValue({ ...KEY, status: "revoked" });
    render(<DeveloperApiKeyCard />);

    await waitFor(() => {
      expect(screen.getByText(/아직 발급된 키가 없어요/u)).not.toBeNull();
    });
    fireEvent.change(screen.getByLabelText("키 이름"), { target: { value: "읽기 전용" } });
    fireEvent.click(screen.getByRole("button", { name: "profile.read" }));
    fireEvent.click(screen.getByRole("button", { name: "키 발급" }));

    await waitFor(() => {
      expect(screen.getByText("ts_test_secret-value")).not.toBeNull();
    });
    expect(issueDeveloperApiKey).toHaveBeenCalledWith({
      name: "읽기 전용",
      scopes: ["profile.read"],
      expiresInDays: 90,
    });
    fireEvent.click(screen.getByRole("button", { name: "확인했어요, 숨기기" }));
    expect(screen.queryByText("ts_test_secret-value")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "읽기 전용 키 폐기" }));
    await waitFor(() => {
      expect(revokeDeveloperApiKey).toHaveBeenCalledWith("key-1");
      expect(screen.queryByRole("button", { name: "읽기 전용 키 폐기" })).toBeNull();
    });
  });
});
