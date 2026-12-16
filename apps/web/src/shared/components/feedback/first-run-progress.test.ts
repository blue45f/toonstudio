import { describe, expect, it } from "vitest";

import { deriveFirstRunProgress } from "./first-run-progress";

const EMPTY = {
  projectCount: 0,
  maxPageCount: 0,
  maxDocumentCount: 0,
  submissionStatuses: [],
  distributionStates: [],
} as const;

describe("첫 진입 진행 판정", () => {
  it("신호가 없으면 자동 항목은 완료가 아니고 초대는 직접 체크다", () => {
    const steps = deriveFirstRunProgress(EMPTY);
    expect(steps.map((step) => [step.id, step.source, step.done])).toEqual([
      ["create-work", "auto", false],
      ["add-cut", "auto", false],
      ["invite-collaborator", "manual", false],
      ["request-review", "auto", false],
      ["publish-work", "auto", false],
    ]);
  });

  it("작품·페이지·심사·배포 기록으로 자동 항목을 판정한다", () => {
    const steps = deriveFirstRunProgress({
      projectCount: 2,
      maxPageCount: 3,
      maxDocumentCount: 1,
      submissionStatuses: ["under-review"],
      distributionStates: ["none", "exported"],
    });
    expect(steps.filter((step) => step.done).map((step) => step.id)).toEqual([
      "create-work",
      "add-cut",
      "request-review",
      "publish-work",
    ]);
  });

  it("문서가 둘이면 컷 항목이 완료고, 준비 중 제출은 검토·출고가 아니다", () => {
    const steps = deriveFirstRunProgress({
      projectCount: 1,
      maxPageCount: 1,
      maxDocumentCount: 2,
      submissionStatuses: ["preparing"],
      distributionStates: ["none"],
    });
    expect(steps.find((step) => step.id === "add-cut")?.done).toBe(true);
    expect(steps.find((step) => step.id === "request-review")?.done).toBe(false);
    expect(steps.find((step) => step.id === "publish-work")?.done).toBe(false);
  });
});
