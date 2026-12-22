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
  kind: "ok" as const,
  workId: "work-1",
  projectId: "proj-1",
  artifactId: "art-1",
  workTitle: "=달빛 연대기",
  artifactTitle: "1화 통합본",
  permission: "comment" as const,
  watermark: true,
  snapshot: {
    id: "snap-1",
    artifactId: "art-1",
    name: "편집부 1차 공유본",
    memo: "@리뷰용 스냅샷",
    revisionId: "rev-1",
    rootGraphHash: "abcdef1234567890",
    revisionKind: "manuscript-save",
    revisionMessage: "식자 반영",
    createdBy: "creator-1",
    createdAt: "2026-12-01T09:00:00.000Z",
  },
  revision: {
    id: "rev-1",
    artifactId: "art-1",
    kind: "manuscript-save",
    parentIds: [],
    message: "식자 반영",
    rootGraphHash: "abcdef1234567890",
    operationFirst: 1,
    operationLast: 10,
    createdBy: "creator-1",
    deviceId: "device-1",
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

    // ?panel=details 주소는 버전 명세를 바로 연다.
    expect(await screen.findByRole("dialog", { name: "버전 명세" })).toBeTruthy();
    expect(screen.queryByTestId("version-share-brief-voice-card")).toBeNull();
    expect(screen.getByRole("region", { name: "공유된 버전 정보" })).toBeTruthy();

    const exportBtn = screen.getByRole("button", { name: "버전 명세 CSV" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("link", { name: "스튜디오에서 이 작품 열기" }).getAttribute("href")).toBe("/studio/p/work-1");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "연재 관리로 가기" }).getAttribute("href")).toBe("/production");
    fireEvent.click(screen.getByRole("menuitem", { name: "음성 브리핑" }));
    expect(await screen.findByTestId("version-share-brief-voice-card")).toBeTruthy();

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
