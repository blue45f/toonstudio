// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StageGatePanel } from "./StageGatePanel";
import { AppApiError } from "@/platform/api-error";

const listStageGates = vi.fn();
const executeStageGateCommand = vi.fn();
vi.mock("./production-api", () => ({
  listStageGates: (...args: unknown[]) => listStageGates(...args),
  executeStageGateCommand: (...args: unknown[]) => executeStageGateCommand(...args),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("StageGatePanel", () => {
  it("리드 미지정 게이트를 빈 상태로 보여 준다", async () => {
    listStageGates.mockResolvedValue({
      projectId: "p1",
      episodeId: "e1",
      gates: [
        {
          id: "stage-gate:e1:plan",
          projectId: "p1",
          episodeId: "e1",
          stageId: "plan",
          leadReviewerId: null,
          leadReviewerName: "",
          rounds: [],
          revision: 0,
        },
      ],
      serverTime: "2027-01-02T00:00:00.000Z",
    });
    render(
      <StageGatePanel
        projectId="p1"
        episodeId="e1"
        members={[{ userId: "u1", name: "리드 후보" }]}
        canEdit
      />,
    );
    expect(await screen.findByText("기획 합의")).toBeTruthy();
    expect(screen.getAllByText("리드 미지정").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "리드 지정" }).length).toBe(3);
  });

  it("불러오기에 실패하면 안내를 보여 준다", async () => {
    listStageGates.mockRejectedValue(new Error("network"));
    render(
      <StageGatePanel projectId="p1" episodeId="e1" members={[]} canEdit={false} />,
    );
    expect(
      await screen.findByText(/합의 게이트를 불러오지 못했어요/),
    ).toBeTruthy();
  });
});

const gates = (episodeId: string, name: string) => ({ projectId: "p1", episodeId, gates: [{
  id: `stage-gate:${episodeId}:plan`, projectId: "p1", episodeId, stageId: "plan", leadReviewerId: "u1", leadReviewerName: name,
  rounds: [], revision: 1,
}], serverTime: "2027-01-02T00:00:00.000Z" });

describe("stage consensus refresh", () => {
  it("does not claim refresh after command and query both fail", async () => {
    listStageGates.mockReset().mockResolvedValueOnce(gates("e1", "기존 리드")).mockRejectedValue(new Error("network"));
    executeStageGateCommand.mockRejectedValue(new Error("network"));
    render(<StageGatePanel projectId="p1" episodeId="e1" members={[]} canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "라운드 제출" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("확인하지 못했어요"));
    expect(screen.queryByText(/최신 상태로 맞췄어요/)).toBeNull();
  });
  it("prevents another mutation until an accepted change can be refreshed", async () => {
    listStageGates.mockReset().mockResolvedValueOnce(gates("e1", "기존 리드"))
      .mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(gates("e1", "새 리드"));
    executeStageGateCommand.mockReset().mockResolvedValue({ gateId: "stage-gate:e1:plan", revision: 2 });
    render(<StageGatePanel projectId="p1" episodeId="e1" members={[]} canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "라운드 제출" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("변경은 접수됐지만"));
    expect((screen.getByRole("button", { name: "라운드 제출" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    await screen.findByText(/새 리드/);
    expect((screen.getByRole("button", { name: "라운드 제출" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("reports a real conflict after a successful refresh only", async () => {
    listStageGates.mockReset().mockResolvedValueOnce(gates("e1", "이전 리드")).mockResolvedValueOnce(gates("e1", "갱신 리드"));
    executeStageGateCommand.mockReset().mockRejectedValue(new AppApiError("conflict", { kind: "conflict", status: 409 }));
    render(<StageGatePanel projectId="p1" episodeId="e1" members={[]} canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "라운드 제출" }));
    await screen.findByText(/갱신 리드/);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("최신 상태로 맞췄어요"));
  });
  it("keeps new episode state if an old request finishes later", async () => {
    let complete!: (value: ReturnType<typeof gates>) => void;
    listStageGates.mockReset().mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
      .mockResolvedValueOnce(gates("e2", "새 회차 리드"));
    const { rerender } = render(<StageGatePanel projectId="p1" episodeId="e1" members={[]} canEdit />);
    rerender(<StageGatePanel projectId="p1" episodeId="e2" members={[]} canEdit />);
    await screen.findByText(/새 회차 리드/);
    await act(async () => complete(gates("e1", "이전 회차 리드")));
    expect(screen.queryByText(/이전 회차 리드/)).toBeNull();
    expect(screen.getByText(/새 회차 리드/)).toBeTruthy();
  });
});
