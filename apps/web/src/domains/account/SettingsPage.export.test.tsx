// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildSettingsLibrarySummaryCsv } from "./settings-library-csv";
import { SettingsPage } from "./SettingsPage";
import { useApp } from "@/shared/lib/store";

vi.mock("@/platform/me-client", () => ({
  getMyProfile: vi.fn(async () => { throw new Error("offline"); }),
  updateMyProfile: vi.fn(async () => { throw new Error("offline"); }),
}));
vi.mock("@/shared/components/appearance/AppearanceSettings", () => ({ AppearanceSettings: () => <div data-testid="appearance" /> }));
vi.mock("@/shared/components/RegionalPreferences", () => ({ RegionalPreferences: () => <div data-testid="regional" /> }));
vi.mock("@/shared/voice", () => ({ VoiceGuideSettingsSection: () => <section aria-label="음성 안내 설정" /> }));
vi.mock("@/shared/ambient", () => ({ AmbientSettingsSection: () => <section aria-label="앰비언트 설정" /> }));
vi.mock("./ConnectedAccountsSettings", () => ({ ConnectedAccountsSettings: () => <div data-testid="connected-accounts" /> }));
vi.mock("./AccountMergeSettings", () => ({ AccountMergeSettings: () => <div data-testid="account-merge" /> }));
vi.mock("./DeleteAccountSection", () => ({ DeleteAccountSection: () => <div data-testid="delete-account" /> }));
vi.mock("./LibraryBackupImport", () => ({ LibraryBackupImport: () => <div data-testid="backup-import" /> }));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}${location.hash}`}</output>;
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SettingsPage 서재 요약 CSV 및 탭 주소 복사", () => {
  it("buildSettingsLibrarySummaryCsv가 UTF-8 BOM과 수식 인젝션 방어 전처리를 적용한다", () => {
    const csv = buildSettingsLibrarySummaryCsv({
      exportedAt: "2026-12-05T00:00:00.000Z",
      ratingScale: "star",
      experienceMode: "calm",
      ratings: { "title-b": 4, "=title-a": 5 },
      reads: { "@read-1": "done" },
      subscriptions: ["+sub-1"],
      collections: [
        { id: "-col-1", name: '=HYPERLINK("/leak")', titleIds: ["t1", "t2"] },
      ],
      recentlyViewedCount: 3,
      recentSearchesCount: 2,
    });

    expect(csv.startsWith("\uFEFFsection,itemKey,value,note\r\n")).toBe(true);
    expect(csv).toContain("summary,ratingsCount,2,");
    expect(csv).toContain("rating,'=title-a,5,");
    expect(csv).toContain("read,'@read-1,done,");
    expect(csv).toContain("subscription,'+sub-1,subscribed,");
    expect(csv).toContain("\"'=HYPERLINK(\"\"/leak\"\")\"");
  });

  it("데이터 탭에서 서재 요약 CSV 버튼을 클릭하면 CSV 다운로드를 실행한다", () => {
    useApp.setState({
      ratings: { "wt-101": 5 },
      reads: { "wt-101": "done" },
      subscriptions: { "wt-101": true },
    });

    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:settings-csv");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/settings?view=data"]}>
        <SettingsPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    const csvButton = screen.getByTestId("settings-export-library-csv");
    expect(csvButton.className).toContain("min-h-11");
    fireEvent.click(csvButton);

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrlSpy).not.toHaveBeenCalled();
  });

  it("더보기의 주소 복사가 location.search를 변조하지 않고 클립보드에 주소를 복사한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(
      <MemoryRouter initialEntries={["/settings?project=keep&view=region"]}>
        <SettingsPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    // 주소 복사는 더보기에 있다(넓은 화면: 단추 곁 목록).
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "주소 복사" }));

    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=region");
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/settings?project=keep&view=region");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    await waitFor(() => expect(screen.getByRole("menuitem", { name: "복사됨" })).toBeTruthy());
  });
});
