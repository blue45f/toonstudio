// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioAiJobQueuePanel } from "./StudioAiJobQueuePanel";
import {
  createStudioAiJob,
  transitionStudioAiJob,
  type StudioAiJob,
} from "../studio-ai-job";

afterEach(cleanup);

function previewJob(prompt = "골목 배경을 그려줘"): StudioAiJob {
  const draft = createStudioAiJob({
    id: "job-wiring",
    skill: "flat-color",
    providerId: "local-v1",
    privacy: "local",
    cost: "free",
    request: { prompt, inputSnapshotId: "snap-1", references: [] },
    at: "2026-12-16T09:00:00.000Z",
  });
  const queued = transitionStudioAiJob(
    transitionStudioAiJob(draft, {
      type: "request-confirmation",
      at: "2026-12-16T09:00:01.000Z",
    }),
    { type: "confirm", accepted: true, at: "2026-12-16T09:00:02.000Z" },
  );
  const running = transitionStudioAiJob(queued, {
    type: "start",
    at: "2026-12-16T09:00:03.000Z",
  });
  return transitionStudioAiJob(running, {
    type: "preview",
    at: "2026-12-16T09:00:04.000Z",
    preview: {
      previewId: "prev-1",
      outputRefs: ["asset-out-1", "asset-out-2"],
      estimatedCreditsUsed: 2,
      warnings: [],
    },
  });
}

describe("후보 채택 승인 연결 표시", () => {
  it("채택하면 검토 요청 배지가 뜨고 승인하면 기록이 남는다", () => {
    const onApprove = vi.fn();
    const onApprovalRecord = vi.fn();
    render(
      <StudioAiJobQueuePanel
        jobs={[previewJob()]}
        onApprove={onApprove}
        approvalActorName="담당자"
        onApprovalRecord={onApprovalRecord}
      />,
    );
    expect(screen.getByTestId("studio-ai-provenance-label").textContent).toContain(
      "AI 생성 · 밑색 채색",
    );

    const second = screen.getByTestId("studio-generation-candidate-asset-out-2");
    fireEvent.click(within(second).getByRole("button", { name: "채택" }));
    const badge = screen.getByTestId("studio-cut-review-badge");
    expect(badge.getAttribute("data-status")).toBe("review-requested");
    expect(badge.textContent).toContain("검토 요청");

    fireEvent.click(screen.getByRole("button", { name: /채택안 승인/u }));
    expect(onApprove).toHaveBeenCalledWith("job-wiring");
    expect(onApprovalRecord).toHaveBeenCalledTimes(1);
    expect(onApprovalRecord.mock.calls[0]?.[0]).toMatchObject({
      jobId: "job-wiring",
      candidateId: "asset-out-2",
      actorName: "담당자",
      value: "approve",
    });
    const records = screen.getByTestId("studio-adoption-approval-records");
    expect(records.textContent).toContain("담당자 승인");
    expect(records.textContent).toContain("후보 2");
  });

  it("차단 지시는 승인을 막고 이유와 대안을 보인다", () => {
    const onApprove = vi.fn();
    render(
      <StudioAiJobQueuePanel
        jobs={[previewJob("연예인 얼굴 합성해줘")]}
        onApprove={onApprove}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("가상의 캐릭터");
    const approve = screen.getByRole("button", { name: /결과 승인/u });
    expect((approve as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(approve);
    expect(onApprove).not.toHaveBeenCalled();
  });
});
