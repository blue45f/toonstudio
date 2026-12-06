// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { VersionSharePage } from "./VersionSharePage";
import {
  buildVersionShareMetadataCsv,
  escapeVersionShareCsvCell,
  parseVersionSharePanelParam,
} from "./version-share-csv";

const resolveMock = vi.hoisted(() => vi.fn());

vi.mock("./production-manuscript-version-share-api", () => ({
  resolveVersionShare: (...args: unknown[]) => resolveMock(...args),
}));

afterEach(() => {
  cleanup();
  resolveMock.mockReset();
});

const sampleShare = {
  workId: "work-1",
  workTitle: "=달빛 연대기",
  artifactTitle: "1화 통합본",
  permission: "comment" as const,
  watermark: true,
  snapshot: {
    id: "snap-1",
    name: "편집부 1차 공유본",
    memo: "@리뷰용 스냅샷",
    createdAt: "2026-12-01T09:00:00.000Z",
  },
  revision: {
    id: "rev-1",
    kind: "manuscript-save",
    message: "식자 반영",
    rootGraphHash: "abcdef1234567890",
    createdAt: "2026-12-01T08:50:00.000Z",
  },
};

describe("VersionSharePage panel filter & manifest CSV", () => {
  it("builds BOM-prefixed manifest CSV without exposing secret share tokens", () => {
    expect(parseVersionSharePanelParam("details")).toBe("details");
    expect(parseVersionSharePanelParam("voice")).toBe("voice");
    expect(parseVersionSharePanelParam("other")).toBe("all");
    expect(escapeVersionShareCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");

    const csv = buildVersionShareMetadataCsv(sampleShare);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=달빛 연대기");
    expect(csv).toContain("'@리뷰용 스냅샷");
    expect(csv).not.toContain("secret-share-token");
  });

  it("filters panels via query param and exports manifest CSV", async () => {
    resolveMock.mockResolvedValue({ status: "ok", share: sampleShare });
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:version-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/share/version/secret-share-token?panel=details"]}>
        <Routes>
          <Route path="/share/version/:token" element={<VersionSharePage />} />
        </Routes>
      </MemoryRouter>,
    );

    const detailsTab = await screen.findByRole("button", { name: "버전 명세" });
    expect(detailsTab.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("region", { name: "공유된 버전 정보" })).toBeTruthy();

    const exportBtn = screen.getByRole("button", { name: "버전 명세 CSV" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
