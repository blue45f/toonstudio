import { describe, expect, it } from "vitest";

import { buildStudioCandidateComparison } from "./generation-detail-model";
import {
  appendAdoptionApprovalRecord,
  buildAdoptionApprovalRecord,
  deriveAdoptedCutReviewState,
  summarizeAdoptionApprovals,
} from "./generation-approval-wiring";

const CANDIDATES = [
  { id: "out-1", label: "후보 1" },
  { id: "out-2", label: "후보 2" },
] as const;

describe("후보 채택 승인 연결", () => {
  it("채택안은 검토 요청, 승인 뒤에는 승인 배지가 된다", () => {
    const adopted = buildStudioCandidateComparison(CANDIDATES, { "out-2": "adopt" });
    const review = deriveAdoptedCutReviewState({
      jobStatus: "preview-ready",
      comparison: adopted,
    });
    expect(review.status).toBe("review-requested");
    expect(review.labelKo).toBe("검토 요청");
    expect(review.canApprove).toBe(true);
    expect(review.approvalCandidateId).toBe("out-2");

    const approved = deriveAdoptedCutReviewState({
      jobStatus: "approved",
      comparison: adopted,
    });
    expect(approved.status).toBe("approved");
    expect(approved.canApprove).toBe(false);
  });

  it("재생성만 남으면 수정 요청, 실패는 작업 중으로 남는다", () => {
    const regenerate = buildStudioCandidateComparison(CANDIDATES, {
      "out-1": "regenerate",
      "out-2": "hold",
    });
    expect(
      deriveAdoptedCutReviewState({ jobStatus: "preview-ready", comparison: regenerate })
        .status,
    ).toBe("changes-requested");
    expect(
      deriveAdoptedCutReviewState({ jobStatus: "failed", comparison: regenerate }).status,
    ).toBe("working");
  });

  it("후보가 하나면 채택 없이도 승인 기록 대상이 된다", () => {
    const single = buildStudioCandidateComparison([CANDIDATES[0]], {});
    const review = deriveAdoptedCutReviewState({
      jobStatus: "preview-ready",
      comparison: single,
    });
    expect(review.approvalCandidateId).toBe("out-1");
    expect(review.canApprove).toBe(true);
  });

  it("승인 기록은 중복 없이 쌓이고 다른 후보 기록은 현재 승인으로 세지 않는다", () => {
    const first = buildAdoptionApprovalRecord({
      jobId: "job-1",
      candidateId: "out-1",
      actorName: "담당자",
      at: "2026-12-16T10:00:00.000Z",
      revisionNumber: 2,
    });
    const second = buildAdoptionApprovalRecord({
      jobId: "job-1",
      candidateId: "out-2",
      actorName: "담당자",
      at: "2026-12-16T11:00:00.000Z",
    });
    let records = appendAdoptionApprovalRecord([], first);
    records = appendAdoptionApprovalRecord(records, first);
    records = appendAdoptionApprovalRecord(records, second);
    expect(records).toHaveLength(2);
    expect(records[0]?.candidateId).toBe("out-2");
    expect(first.value).toBe("approve");
    expect(first.revisionNumber).toBe(2);

    const summary = summarizeAdoptionApprovals(records, "out-2");
    expect(summary.current?.id).toBe(second.id);
    expect(summary.supersededCount).toBe(1);
    expect(summarizeAdoptionApprovals(records, "out-9").current).toBeNull();
  });

  it("빈 승인자·잘못된 시각으로는 기록을 만들지 않는다", () => {
    expect(() =>
      buildAdoptionApprovalRecord({
        jobId: "job-1",
        candidateId: "out-1",
        actorName: " ",
        at: "2026-12-16T10:00:00.000Z",
      }),
    ).toThrow();
    expect(() =>
      buildAdoptionApprovalRecord({
        jobId: "job-1",
        candidateId: "out-1",
        actorName: "담당자",
        at: "어제",
      }),
    ).toThrow();
  });
});
