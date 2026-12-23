// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  buildStudioAssetHubViewsCsv,
  escapeStudioAssetHubCsvCell,
} from "./studio-asset-hub-csv";
import { StudioAssetHubPage } from "./StudioAssetHubPage";

const copyTextMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

vi.mock("./StudioFrontDoorPages", () => ({
  StudioAssetsPage: () => <div>asset overview content</div>,
}));
vi.mock("./StudioSeriesKitPanel", () => ({
  StudioSeriesKitPanel: ({ projectId }: { projectId: string }) => <div>series kit for {projectId}</div>,
}));
vi.mock("@/domains/market/public/market-browse-page", () => ({
  MarketBrowsePage: () => <div>market browse content</div>,
}));
vi.mock("@/domains/market/public/market-cloud-library-page", () => ({
  MarketLibraryPage: () => <div>cloud library content</div>,
}));
vi.mock("@/domains/market/public/market-owned-resources-page", () => ({
  MarketManagePage: () => <div>seller center content</div>,
}));

const openMenu = (name: RegExp) => fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });

beforeEach(() => {
  vi.clearAllMocks();
  useI18n.getState().setLang("ko");
});

afterEach(cleanup);

describe("studio-asset-hub-csv", () => {
  it("prepends UTF-8 BOM and neutralizes spreadsheet formula injection", () => {
    expect(escapeStudioAssetHubCsvCell("=SUM(1,2)")).toBe('"\'=SUM(1,2)"');
    const csv = buildStudioAssetHubViewsCsv(
      [
        {
          view: "library",
          labelKo: "=내 소재",
          labelEn: "My assets",
          href: "/studio/assets?project=proj-1&view=library",
          active: true,
        },
      ],
      "proj-1",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("library,'=내 소재,My assets,선택됨,proj-1");
  });
});

describe("StudioAssetHubPage link copy & CSV export", () => {
  it("copies canonical view link with project query and downloads views CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:asset-hub");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/studio/assets?view=library&project=project-12"]}>
        <StudioAssetHubPage />
      </MemoryRouter>,
    );

    openMenu(/^더보기$/u);
    fireEvent.click(screen.getByRole("menuitem", { name: "현재 화면 링크 복사" }));
    await waitFor(() => {
      expect(copyTextMock).toHaveBeenCalledWith(
        `${window.location.origin}/studio/assets?project=project-12&view=library`,
      );
    });
    expect(await screen.findByText("화면 링크를 복사했어요.")).toBeTruthy();

    openMenu(/^더보기$/u);
    fireEvent.click(screen.getByRole("menuitem", { name: "소재 화면 구성 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
