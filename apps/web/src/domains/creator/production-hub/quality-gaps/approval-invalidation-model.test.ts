import { describe, expect, it } from "vitest";

import {
  changedCutBadge,
  evaluateApprovalInvalidation,
  evaluateCutApproval,
  needsReapproval,
  partitionApprovalsByValidity,
  type CurrentCutState,
  type CutApproval,
} from "./approval-invalidation-model";

function approval(partial: Partial<CutApproval> & { cutId: string }): CutApproval {
  return { approvedBy: "editor-1", approvedAt: "2026-12-17T10:00:00+09:00", ...partial };
}

function current(partial: Partial<CurrentCutState> & { cutId: string }): CurrentCutState {
  return { ...partial };
}

describe("evaluateCutApproval 해시 비교", () => {
  it("해시가 같으면 승인 유지, 다르면 해제되고 재승인이 필요하다", () => {
    const same = evaluateCutApproval(
      approval({ cutId: "c1", approvedHash: "abc123" }),
      current({ cutId: "c1", currentHash: "abc123" }),
    );
    expect(same.validity).toBe("valid");
    expect(same.badge).toBe("approved");
    expect(needsReapproval(same)).toBe(false);

    const changed = evaluateCutApproval(
      approval({ cutId: "c1", approvedHash: "abc123" }),
      current({ cutId: "c1", currentHash: "def456" }),
    );
    expect(changed.validity).toBe("invalidated");
    expect(changed.badge).toBe("changed-after-approval");
    expect(needsReapproval(changed)).toBe(true);
  });

  it("해시가 같으면 리비전이 올라도 승인 유지다(내용이 결정한다)", () => {
    const result = evaluateCutApproval(
      approval({ cutId: "c1", approvedHash: "abc123", approvedRevision: 3 }),
      current({ cutId: "c1", currentHash: "ABC123", currentRevision: 4 }),
    );
    expect(result.validity).toBe("valid");
    expect(result.comparedByHash).toBe(true);
    expect(result.comparedByRevision).toBe(true);
  });

  it("해시가 다르면 리비전이 같아도 해제된다", () => {
    const result = evaluateCutApproval(
      approval({ cutId: "c1", approvedHash: "abc123", approvedRevision: 3 }),
      current({ cutId: "c1", currentHash: "zzz999", currentRevision: 3 }),
    );
    expect(result.validity).toBe("invalidated");
  });
});

describe("evaluateCutApproval 리비전·재료 없음", () => {
  it("해시가 없으면 리비전으로 비교한다", () => {
    const same = evaluateCutApproval(
      approval({ cutId: "c1", approvedRevision: 5 }),
      current({ cutId: "c1", currentRevision: 5 }),
    );
    expect(same.validity).toBe("valid");
    expect(same.comparedByHash).toBe(false);
    expect(same.comparedByRevision).toBe(true);

    const changed = evaluateCutApproval(
      approval({ cutId: "c1", approvedRevision: 5 }),
      current({ cutId: "c1", currentRevision: 6 }),
    );
    expect(changed.validity).toBe("invalidated");
  });

  it("한쪽에만 해시가 있고 리비전도 비교할 수 없으면 unknown이다(통과로 치지 않음)", () => {
    const result = evaluateCutApproval(
      approval({ cutId: "c1", approvedHash: "abc123" }),
      current({ cutId: "c1" }),
    );
    expect(result.validity).toBe("unknown");
    expect(result.badge).toBe("needs-check");
    expect(needsReapproval(result)).toBe(false);
  });

  it("빈 해시 문자열은 재료 없음으로 본다", () => {
    const result = evaluateCutApproval(
      approval({ cutId: "c1", approvedHash: "  ", approvedRevision: 2 }),
      current({ cutId: "c1", currentHash: "", currentRevision: 2 }),
    );
    expect(result.comparedByHash).toBe(false);
    expect(result.validity).toBe("valid");
  });

  it("현재 목록에 컷이 없으면 missing-cut이다", () => {
    const result = evaluateCutApproval(approval({ cutId: "gone", approvedHash: "abc" }), undefined);
    expect(result.validity).toBe("missing-cut");
    expect(result.badge).toBe("needs-check");
  });
});

describe("changedCutBadge", () => {
  it("승인 기록이 없으면 not-approved다", () => {
    expect(changedCutBadge(undefined, current({ cutId: "c1", currentHash: "abc" }))).toBe(
      "not-approved",
    );
  });

  it("승인 후 변경된 컷은 changed-after-approval 배지를 받는다", () => {
    expect(
      changedCutBadge(
        approval({ cutId: "c1", approvedHash: "abc" }),
        current({ cutId: "c1", currentHash: "def" }),
      ),
    ).toBe("changed-after-approval");
  });
});

describe("evaluateApprovalInvalidation 집계", () => {
  it("유지·해제·확인 필요를 세고 재승인 목록과 중복 승인을 돌려준다", () => {
    const summary = evaluateApprovalInvalidation(
      [
        approval({ cutId: "keep", approvedHash: "h1" }),
        approval({ cutId: "changed", approvedHash: "h2" }),
        approval({ cutId: "changed", approvedHash: "h2", approvedBy: "editor-2" }),
        approval({ cutId: "no-material" }),
        approval({ cutId: "gone", approvedHash: "h3" }),
      ],
      [
        current({ cutId: "keep", currentHash: "h1" }),
        current({ cutId: "changed", currentHash: "h2-new" }),
        current({ cutId: "no-material", currentHash: "h4" }),
      ],
    );
    expect(summary.totalApprovals).toBe(5);
    expect(summary.validCount).toBe(1);
    expect(summary.invalidatedCount).toBe(2);
    expect(summary.unknownCount).toBe(1);
    expect(summary.missingCutCount).toBe(1);
    expect(summary.reapprovalRequiredCutIds).toEqual(["changed"]);
    expect(summary.verificationNeededCutIds).toEqual(["no-material", "gone"]);
    expect(summary.duplicateApprovalCutIds).toEqual(["changed"]);
    expect(summary.duplicateCurrentCutIds).toEqual([]);
    expect(summary.evaluations.map((entry) => entry.cutId)).toEqual([
      "keep",
      "changed",
      "changed",
      "no-material",
      "gone",
    ]);
  });

  it("현재 컷이 중복되면 명시하고 해당 승인을 unknown으로 판정한다", () => {
    const approvals = [
      approval({ cutId: "dup", approvedHash: "h1" }),
      approval({ cutId: "keep", approvedHash: "h2" }),
    ];
    const currents = [
      current({ cutId: "dup", currentHash: "h1" }),
      current({ cutId: "dup", currentHash: "h1-changed" }),
      current({ cutId: "keep", currentHash: "h2" }),
    ];
    const summary = evaluateApprovalInvalidation(approvals, currents);
    expect(summary.duplicateCurrentCutIds).toEqual(["dup"]);
    // 한쪽 기록이 승인 해시와 같아도 어느 상태가 정본인지 몰라 unknown이다.
    expect(summary.evaluations[0]?.validity).toBe("unknown");
    expect(summary.evaluations[0]?.badge).toBe("needs-check");
    expect(summary.evaluations[0]?.detail.ko).toContain("{cutId}");
    expect(summary.evaluations[0]?.detailValues).toEqual({ cutId: "dup" });
    expect(summary.evaluations[1]?.validity).toBe("valid");
    expect(summary.unknownCount).toBe(1);
    expect(summary.verificationNeededCutIds).toEqual(["dup"]);
    expect(summary.reapprovalRequiredCutIds).toEqual([]);

    const partition = partitionApprovalsByValidity(approvals, currents);
    expect(partition.kept.map((entry) => entry.cutId)).toEqual(["keep"]);
    expect(partition.invalidated).toEqual([]);
    expect(partition.heldForCheck.map((entry) => entry.cutId)).toEqual(["dup"]);
  });

  it("빈 입력은 전부 0이다", () => {
    const summary = evaluateApprovalInvalidation([], []);
    expect(summary.totalApprovals).toBe(0);
    expect(summary.reapprovalRequiredCutIds).toEqual([]);
  });
});

describe("partitionApprovalsByValidity", () => {
  it("유지/해제/확인 보류로 나누고 입력은 바꾸지 않는다", () => {
    const approvals = [
      approval({ cutId: "keep", approvedRevision: 1 }),
      approval({ cutId: "changed", approvedRevision: 1 }),
      approval({ cutId: "unknown" }),
    ];
    const partition = partitionApprovalsByValidity(approvals, [
      current({ cutId: "keep", currentRevision: 1 }),
      current({ cutId: "changed", currentRevision: 2 }),
      current({ cutId: "unknown", currentRevision: 1 }),
    ]);
    expect(partition.kept.map((entry) => entry.cutId)).toEqual(["keep"]);
    expect(partition.invalidated.map((entry) => entry.cutId)).toEqual(["changed"]);
    expect(partition.heldForCheck.map((entry) => entry.cutId)).toEqual(["unknown"]);
    expect(approvals).toHaveLength(3);
  });
});
