// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DivisionServerSlicesPanel } from "./DivisionServerSlicesPanel";
import type { DivisionServerSlice } from "./division-server-api";

const { fetchDivisionServerSlices, partitionDivisionServerSlices, transitionDivisionServerSlice, koOnly } =
  vi.hoisted(() => ({
    fetchDivisionServerSlices: vi.fn(),
    partitionDivisionServerSlices: vi.fn(),
    transitionDivisionServerSlice: vi.fn(),
    koOnly: (ko: string) => ko,
  }));

vi.mock("./division-server-api", () => ({
  fetchDivisionServerSlices,
  partitionDivisionServerSlices,
  transitionDivisionServerSlice,
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => koOnly,
  formatI18nTemplate: (template: string, values: Record<string, string | number>) =>
    template.replace(/\{(\w+)\}/gu, (_match, key: string) => String(values[key] ?? "")),
}));

const SLICE: DivisionServerSlice = {
  id: "slice-1",
  projectId: "project-1",
  episodeId: "episode-1",
  stageCode: "line",
  cutStart: 1,
  cutEnd: 20,
  allowedFolders: ["20_LINE"],
  assigneeUserId: "user-1",
  status: "assigned",
  leaseExpiresAt: null,
  latestRevHash: null,
  dueAt: null,
  updatedAt: "2027-01-02T00:00:00.000Z",
};

describe("DivisionServerSlicesPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("서버 슬라이스를 불러와 상태 전이를 저장한다", async () => {
    fetchDivisionServerSlices.mockResolvedValue([SLICE]);
    transitionDivisionServerSlice.mockResolvedValue({ ...SLICE, status: "in_progress" });
    render(<DivisionServerSlicesPanel projectId="project-1" episodeId="episode-1" />);

    await waitFor(() => {
      expect(screen.getAllByText("선화").length).toBeGreaterThan(0);
    });
    expect(fetchDivisionServerSlices).toHaveBeenCalledWith("project-1", "episode-1");
    fireEvent.click(screen.getByRole("button", { name: "선화 1–20컷 작업 시작" }));

    await waitFor(() => {
      expect(transitionDivisionServerSlice).toHaveBeenCalledWith("slice-1", "in_progress");
      expect(screen.getByRole("button", { name: "선화 1–20컷 검수 제출" })).not.toBeNull();
    });
  });

  it("담당자를 골라 서버에 분할한다", async () => {
    fetchDivisionServerSlices.mockResolvedValue([]);
    partitionDivisionServerSlices.mockResolvedValue([SLICE]);
    render(
      <DivisionServerSlicesPanel
        projectId="project-1"
        episodeId="episode-1"
        assigneeOptions={[{ userId: "user-1", name: "박서윤" }]}
        suggestedTotalCuts={80}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/아직 서버에 분할된 슬라이스가 없어요/u)).not.toBeNull();
    });
    const submit = screen.getByRole("button", { name: "서버에 분할하기" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "박서윤" }));
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);

    await waitFor(() => {
      expect(partitionDivisionServerSlices).toHaveBeenCalledWith("episode-1", {
        projectId: "project-1",
        stageCode: "line",
        totalCuts: 80,
        cutsPerSlice: 20,
        assigneeUserIds: ["user-1"],
        preset: "studio-9-role",
        dueAt: null,
      });
      expect(screen.getAllByText("선화").length).toBeGreaterThan(0);
    });
  });

  it("샘플 프로젝트는 서버를 조회하지 않는다", () => {
    render(<DivisionServerSlicesPanel projectId="sample-project" episodeId="episode-1" />);
    expect(fetchDivisionServerSlices).not.toHaveBeenCalled();
    expect(screen.getByText(/샘플 프로젝트에는 서버 슬라이스가 없어요/u)).not.toBeNull();
  });

  it("조회 실패를 알리고 다시 불러올 수 있다", async () => {
    fetchDivisionServerSlices
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([]);
    render(<DivisionServerSlicesPanel projectId="project-1" episodeId="episode-1" />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("불러오지 못했어요");
    });
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    await waitFor(() => {
      expect(screen.getByText(/아직 서버에 분할된 슬라이스가 없어요/u)).not.toBeNull();
    });
  });
});
