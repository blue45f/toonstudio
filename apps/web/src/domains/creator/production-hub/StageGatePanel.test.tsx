// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const listStageGates = vi.fn();
vi.mock("./production-api", () => ({
  listStageGates: (...args: unknown[]) => listStageGates(...args),
  executeStageGateCommand: vi.fn(),
}));

import { StageGatePanel } from "./StageGatePanel";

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
