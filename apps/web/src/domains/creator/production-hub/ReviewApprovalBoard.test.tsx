// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReviewApprovalBoard } from "./ReviewApprovalBoard";
import {
  buildReviewDecisionRecords,
  createReviewAnchoredComment,
  evaluateReviewStages,
} from "./review-approval-surface-model";

afterEach(() => {
  cleanup();
});

describe("ReviewApprovalBoard", () => {
  it("큰 숫자와 컷 배지, 단계 순서를 보여 준다", () => {
    const onSelectCut = vi.fn();
    render(
      <ReviewApprovalBoard
        cuts={[
          { id: "cut-1", label: "1컷", status: "approved" },
          { id: "cut-2", label: "2컷", status: "review-requested" },
          { id: "cut-3", label: "3컷", status: "changes-requested" },
          { id: "cut-4", label: "4컷", status: "working" },
        ]}
        stages={evaluateReviewStages("sequential", [
          { id: "story", label: "스토리", reviewerCount: 1, quorum: "any", approvals: 0, changeRequests: 0 },
          { id: "art", label: "그림", reviewerCount: 2, quorum: "all", approvals: 0, changeRequests: 0 },
        ])}
        onSelectCut={onSelectCut}
      />,
    );
    expect(screen.getByText("25%")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
    const cutButton = screen.getByRole("button", { name: /2컷/ });
    expect(cutButton.textContent).toContain("검토 요청");
    expect(cutButton.className).toContain("min-h-11");
    fireEvent.click(cutButton);
    expect(onSelectCut).toHaveBeenCalledWith("cut-2");
    expect(screen.getByText("앞 단계 대기")).toBeTruthy();
  });

  it("영역 댓글 멘션과 해결 버튼, 결정 기록을 보여 준다", () => {
    const onToggle = vi.fn();
    const comment = createReviewAnchoredComment({
      id: "c1",
      anchor: { kind: "region", region: { x: 0.1, y: 0.1, width: 0.3, height: 0.2 } },
      body: "@김편집 말풍선 위치 봐 주세요",
      authorName: "한작가",
      createdAt: "2026-12-16T01:00:00.000Z",
    });
    render(
      <ReviewApprovalBoard
        cuts={[{ id: "cut-1", label: "1컷", status: "approved" }]}
        comments={[comment]}
        decisions={buildReviewDecisionRecords([
          {
            id: "d1",
            actorName: "김편집",
            value: "approve",
            createdAt: "2026-12-16T02:00:00.000Z",
            revisionNumber: 2,
            currentRevisionNumber: 3,
          },
        ])}
        onToggleCommentResolved={onToggle}
      />,
    );
    expect(screen.getByText("@김편집")).toBeTruthy();
    const resolveButton = screen.getByRole("button", { name: "해결로 표시" });
    expect(resolveButton.className).toContain("min-h-11");
    fireEvent.click(resolveButton);
    expect(onToggle).toHaveBeenCalledWith(comment);
    expect(screen.getByText(/2차 · 구버전/)).toBeTruthy();
  });
});
