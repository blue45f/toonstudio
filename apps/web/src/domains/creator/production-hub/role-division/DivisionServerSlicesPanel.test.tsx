// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DivisionServerSlicesPanel } from "./DivisionServerSlicesPanel";
import type { DivisionServerSlice } from "./division-server-api";

const {
  fetchDivisionServerSlices,
  inspectDivisionServerSliceQa,
  partitionDivisionServerSlices,
  stitchDivisionServerStage,
  transitionDivisionServerSlice,
  koOnly,
} = vi.hoisted(() => ({
  fetchDivisionServerSlices: vi.fn(),
  inspectDivisionServerSliceQa: vi.fn(),
  partitionDivisionServerSlices: vi.fn(),
  stitchDivisionServerStage: vi.fn(),
  transitionDivisionServerSlice: vi.fn(),
  koOnly: (ko: string) => ko,
}));

vi.mock("./division-server-api", () => ({
  fetchDivisionServerSlices,
  inspectDivisionServerSliceQa,
  partitionDivisionServerSlices,
  stitchDivisionServerStage,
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

  it("제출된 슬라이스를 QA 승인하고 공정 합본까지 연결한다", async () => {
    const submitted = { ...SLICE, status: "submitted" as const };
    const approved = { ...SLICE, status: "approved" as const, latestRevHash: "sha256:abc" };
    fetchDivisionServerSlices
      .mockResolvedValueOnce([submitted])
      .mockResolvedValueOnce([{ ...approved, status: "stitched" as const }]);
    inspectDivisionServerSliceQa.mockResolvedValue({
      slice: approved,
      verdict: "approved",
      accrued: true,
      cutsAdded: 20,
      amountAddedKrw: 240_000,
    });
    stitchDivisionServerStage.mockResolvedValue({
      masterManuscriptHash: "sha256:0123456789abcdef",
      totalCuts: 20,
      alreadyStitched: false,
      stitchedSliceIds: ["slice-1"],
    });
    render(<DivisionServerSlicesPanel projectId="project-1" episodeId="episode-1" />);

    await waitFor(() => {
      expect(screen.getByLabelText("리비전 해시")).not.toBeNull();
    });
    fireEvent.change(screen.getByLabelText("리비전 해시"), { target: { value: "sha256:abc" } });
    fireEvent.change(screen.getByLabelText("팔레트 편차"), { target: { value: "1.5" } });
    fireEvent.change(screen.getByLabelText("선폭 변동계수"), { target: { value: "0.1" } });
    fireEvent.click(screen.getByLabelText("모바일 가독성 확인"));
    fireEvent.click(screen.getByLabelText("권리 확인 완료"));
    fireEvent.click(screen.getByRole("button", { name: "검수 저장" }));

    await waitFor(() => {
      expect(inspectDivisionServerSliceQa).toHaveBeenCalledWith("slice-1", {
        projectId: "project-1",
        revisionHash: "sha256:abc",
        paletteDriftMax: 1.5,
        lineWidthCv: 0.1,
        colorscriptMoodDrift: 0,
        mobile375Ok: true,
        rightsBomOk: true,
        verdict: "approved",
      });
      expect(screen.getByText(/원장에 20컷 240,000원 적립됐어요/u)).not.toBeNull();
    });

    const stitch = screen.getByRole("button", { name: "공정 합본" }) as HTMLButtonElement;
    expect(stitch.disabled).toBe(false);
    fireEvent.click(stitch);
    await waitFor(() => {
      expect(stitchDivisionServerStage).toHaveBeenCalledWith("slice-1", "project-1");
      expect(screen.getByText(/합본 완료 · 20컷/u)).not.toBeNull();
    });
  });

  it("샘플 프로젝트는 서버를 조회하지 않는다", () => {
    render(<DivisionServerSlicesPanel projectId="sample-project" episodeId="episode-1" />);
    expect(fetchDivisionServerSlices).not.toHaveBeenCalled();
    expect(screen.getByText(/샘플 프로젝트에는 서버 슬라이스가 없어요/u)).not.toBeNull();
  });

  it("실제 회차가 없으면 가짜 회차 요청이나 분할 폼을 만들지 않는다", () => {
    render(<DivisionServerSlicesPanel projectId="project-1" episodeId="" />);
    expect(fetchDivisionServerSlices).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "서버에 분할하기" })).toBeNull();
    expect(screen.getByText(/먼저 실제 회차를 추가/u)).not.toBeNull();
  });

  it("회차 전환 시 이전 회차의 컷 수·담당자·응답을 새 회차에 섞지 않는다", async () => {
    fetchDivisionServerSlices.mockResolvedValue([]);
    let resolveOld!: (rows: readonly DivisionServerSlice[]) => void;
    partitionDivisionServerSlices.mockReturnValue(new Promise<readonly DivisionServerSlice[]>((resolve) => { resolveOld = resolve; }));
    const { rerender } = render(
      <DivisionServerSlicesPanel projectId="project-1" episodeId="episode-1" suggestedTotalCuts={80} assigneeOptions={[{ userId: "user-1", name: "박서윤" }]} />,
    );
    await screen.findByText(/아직 서버에 분할된 슬라이스가 없어요/u);
    fireEvent.click(screen.getByRole("button", { name: "박서윤" }));
    fireEvent.click(screen.getByRole("button", { name: "서버에 분할하기" }));
    expect(partitionDivisionServerSlices).toHaveBeenCalledTimes(1);
    rerender(<DivisionServerSlicesPanel projectId="project-1" episodeId="episode-2" suggestedTotalCuts={35} assigneeOptions={[{ userId: "user-2", name: "최도현" }]} />);
    await screen.findByText(/아직 서버에 분할된 슬라이스가 없어요/u);
    expect((screen.getByLabelText("총 컷 수") as HTMLInputElement).value).toBe("35");
    expect(screen.getByRole("button", { name: "최도현" }).getAttribute("aria-pressed")).toBe("false");
    expect((screen.getByRole("button", { name: "서버에 분할하기" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { resolveOld([SLICE]); });
    expect(screen.queryByRole("button", { name: "선화 1–20컷 작업 시작" })).toBeNull();
    expect(fetchDivisionServerSlices).toHaveBeenLastCalledWith("project-1", "episode-2");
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
