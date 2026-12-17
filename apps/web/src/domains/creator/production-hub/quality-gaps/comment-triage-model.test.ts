import { describe, expect, it } from "vitest";

import {
  createCommentTriageItem,
  isAwaitingVerification,
  isCommentBlocking,
  isCommentClosed,
  markCommentResolved,
  rejectCommentVerification,
  setCommentSeverity,
  sortCommentTriageItems,
  summarizeCommentTriage,
  triageComment,
  verifyCommentResolution,
  type CommentSeverity,
  type CommentTriageItem,
} from "./comment-triage-model";

function item(
  partial: Partial<CommentTriageItem> & { id: string },
): CommentTriageItem {
  return {
    authorId: "reviewer-1",
    severity: "fix-required",
    status: "untriaged",
    createdAt: "2026-12-17T10:00:00+09:00",
    ...partial,
  };
}

function mustOk(result: ReturnType<typeof triageComment>): CommentTriageItem {
  if (!result.ok) throw new Error(`expected ok, got ${result.code}`);
  return result.item;
}

describe("comment-triage-model 생성·트리아지", () => {
  it("새 댓글은 미분류·미해결로 시작한다", () => {
    const created = createCommentTriageItem({
      id: "c1",
      cutId: "cut-3",
      authorId: "reviewer-1",
      severity: "blocker",
      createdAt: "2026-12-17T10:00:00+09:00",
    });
    expect(created.status).toBe("untriaged");
    expect(created.resolution).toBeUndefined();
    expect(created.verification).toBeUndefined();
    expect(isCommentBlocking(created)).toBe(true);
    expect(created.title).toBeUndefined();
  });

  it("제목을 등록하고 상태 전이를 거쳐도 그대로 둔다", () => {
    const created = createCommentTriageItem({
      id: "c1",
      title: "  말풍선 위치 확인  ",
      authorId: "reviewer-1",
      severity: "blocker",
      createdAt: "2026-12-17T10:00:00+09:00",
    });
    expect(created.title).toBe("말풍선 위치 확인");

    const accepted = mustOk(
      triageComment(created, "accepted", { actorId: "creator", at: "t1" }),
    );
    const resolved = mustOk(
      markCommentResolved(accepted, { actorId: "creator", at: "t2" }),
    );
    const verified = mustOk(
      verifyCommentResolution(resolved, { actorId: "reviewer-1", at: "t3" }),
    );
    expect(accepted.title).toBe("말풍선 위치 확인");
    expect(resolved.title).toBe("말풍선 위치 확인");
    expect(verified.title).toBe("말풍선 위치 확인");

    const blank = createCommentTriageItem({
      id: "c2",
      title: "   ",
      authorId: "reviewer-1",
      severity: "suggestion",
      createdAt: "2026-12-17T10:00:00+09:00",
    });
    expect(blank.title).toBeUndefined();
  });

  it("수락이 아닌 상태로 옮기면 해결 표시가 지워지고, 같은 상태 전이는 오류다", () => {
    const accepted = mustOk(
      triageComment(item({ id: "c1" }), "accepted", { actorId: "creator", at: "t1" }),
    );
    const resolved = mustOk(
      markCommentResolved(accepted, { actorId: "creator", at: "t2" }),
    );
    const held = mustOk(
      triageComment(resolved, "on-hold", { actorId: "creator", at: "t3" }),
    );
    expect(held.status).toBe("on-hold");
    expect(held.resolution).toBeUndefined();
    expect(held.triagedBy).toBe("creator");

    const same = triageComment(held, "on-hold", { actorId: "creator", at: "t4" });
    expect(same.ok).toBe(false);
    if (!same.ok) expect(same.code).toBe("same-status");
  });

  it("반려된 차단 댓글은 출고를 막지 않고, 보류된 차단 댓글은 막는다", () => {
    const blocker = item({ id: "c1", severity: "blocker" });
    const held = mustOk(triageComment(blocker, "on-hold", { actorId: "creator", at: "t1" }));
    expect(isCommentBlocking(held)).toBe(true);
    const rejected = mustOk(
      triageComment(blocker, "rejected", { actorId: "creator", at: "t1" }),
    );
    expect(isCommentBlocking(rejected)).toBe(false);
    expect(isCommentClosed(rejected)).toBe(true);
  });
});

describe("comment-triage-model 해결·검증 분리", () => {
  it("수락되지 않은 댓글은 해결 표시할 수 없다", () => {
    const result = markCommentResolved(item({ id: "c1" }), { actorId: "creator", at: "t1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not-accepted");
  });

  it("해결 표시자 본인은 검증할 수 없고(자기 검증 금지), 다른 사람은 검증할 수 있다", () => {
    const accepted = mustOk(
      triageComment(item({ id: "c1", severity: "blocker" }), "accepted", {
        actorId: "creator",
        at: "t1",
      }),
    );
    const resolved = mustOk(
      markCommentResolved(accepted, { actorId: "creator", at: "t2" }),
    );
    expect(isAwaitingVerification(resolved)).toBe(true);
    // 해결 표시만으로는 닫히지 않는다.
    expect(isCommentClosed(resolved)).toBe(false);
    expect(isCommentBlocking(resolved)).toBe(true);

    const selfVerify = verifyCommentResolution(resolved, { actorId: "creator", at: "t3" });
    expect(selfVerify.ok).toBe(false);
    if (!selfVerify.ok) expect(selfVerify.code).toBe("self-verification");

    const verified = mustOk(
      verifyCommentResolution(resolved, { actorId: "reviewer-1", at: "t3" }),
    );
    expect(isCommentClosed(verified)).toBe(true);
    expect(isCommentBlocking(verified)).toBe(false);
    expect(verified.verification?.verifiedBy).toBe("reviewer-1");
  });

  it("해결 표시 없이 검증할 수 없고, 검증 완료 후에는 상태·심각도를 바꿀 수 없다", () => {
    const accepted = mustOk(
      triageComment(item({ id: "c1" }), "accepted", { actorId: "creator", at: "t1" }),
    );
    const early = verifyCommentResolution(accepted, { actorId: "reviewer-1", at: "t2" });
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.code).toBe("not-resolved");

    const resolved = mustOk(markCommentResolved(accepted, { actorId: "creator", at: "t2" }));
    const verified = mustOk(
      verifyCommentResolution(resolved, { actorId: "reviewer-1", at: "t3" }),
    );
    const retriage = triageComment(verified, "on-hold", { actorId: "creator", at: "t4" });
    expect(retriage.ok).toBe(false);
    if (!retriage.ok) expect(retriage.code).toBe("already-verified");
    const reseverity = setCommentSeverity(verified, "suggestion");
    expect(reseverity.ok).toBe(false);
  });

  it("다시 해결 표시하면 이전 검증이 무효가 되고, 검증 되돌리기는 열린 댓글로 돌린다", () => {
    const accepted = mustOk(
      triageComment(item({ id: "c1" }), "accepted", { actorId: "creator", at: "t1" }),
    );
    const resolved = mustOk(markCommentResolved(accepted, { actorId: "creator", at: "t2" }));
    const verified = mustOk(
      verifyCommentResolution(resolved, { actorId: "reviewer-1", at: "t3" }),
    );
    const reResolved = mustOk(
      markCommentResolved(verified, { actorId: "creator", at: "t4", note: "다시 고침" }),
    );
    expect(reResolved.verification).toBeUndefined();
    expect(isAwaitingVerification(reResolved)).toBe(true);

    const sentBack = mustOk(rejectCommentVerification(verified));
    expect(sentBack.resolution).toBeUndefined();
    expect(sentBack.verification).toBeUndefined();
    expect(sentBack.status).toBe("accepted");
    expect(isCommentClosed(sentBack)).toBe(false);
  });
});

describe("comment-triage-model 정렬·집계", () => {
  it("차단 먼저, 그다음 상태 순으로 정렬하고 입력 배열은 바꾸지 않는다", () => {
    const severities: CommentSeverity[] = ["suggestion", "blocker", "fix-required"];
    const items = severities.map((severity, index) =>
      item({ id: `c${index}`, severity }),
    );
    const withHeldBlocker = [
      ...items,
      item({ id: "held", severity: "blocker", status: "on-hold" }),
      item({ id: "rejected-blocker", severity: "blocker", status: "rejected" }),
    ];
    const sorted = sortCommentTriageItems(withHeldBlocker);
    expect(sorted.map((entry) => entry.id)).toEqual([
      "c1",
      "held",
      "rejected-blocker",
      "c2",
      "c0",
    ]);
    expect(withHeldBlocker[0]?.id).toBe("c0");
  });

  it("심각도·상태·교차 집계와 열린/차단/검증 대기 수를 센다", () => {
    const summary = summarizeCommentTriage([
      item({ id: "a", severity: "blocker" }),
      item({ id: "b", severity: "blocker", status: "rejected" }),
      item({
        id: "c",
        severity: "fix-required",
        status: "accepted",
        resolution: { resolvedBy: "creator", resolvedAt: "t2" },
      }),
      item({
        id: "d",
        severity: "suggestion",
        status: "accepted",
        resolution: { resolvedBy: "creator", resolvedAt: "t2" },
        verification: { verifiedBy: "reviewer-1", verifiedAt: "t3" },
      }),
    ]);
    expect(summary.total).toBe(4);
    expect(summary.bySeverity).toEqual({ blocker: 2, "fix-required": 1, suggestion: 1 });
    expect(summary.byStatus).toEqual({
      untriaged: 1,
      accepted: 2,
      "on-hold": 0,
      rejected: 1,
    });
    expect(summary.bySeverityAndStatus.blocker.rejected).toBe(1);
    expect(summary.openCount).toBe(2);
    expect(summary.blockingCount).toBe(1);
    expect(summary.awaitingVerificationCount).toBe(1);
    expect(summary.verifiedCount).toBe(1);
  });

  it("빈 목록은 전부 0이다", () => {
    const summary = summarizeCommentTriage([]);
    expect(summary.total).toBe(0);
    expect(summary.openCount).toBe(0);
    expect(summary.bySeverity.blocker).toBe(0);
  });
});

describe("comment-triage-model 오류 전이와 정렬 동점", () => {
  it("이미 검증된 댓글은 다시 검증할 수 없고, 표시 없는 댓글은 되돌릴 수 없다", () => {
    const verified = item({
      id: "c1",
      status: "accepted",
      resolution: { resolvedBy: "creator", resolvedAt: "t1" },
      verification: { verifiedBy: "reviewer", verifiedAt: "t2" },
    });
    expect(verifyCommentResolution(verified, { actorId: "other", at: "t3" })).toMatchObject({
      ok: false,
      code: "already-verified",
    });
    expect(rejectCommentVerification(item({ id: "c2" }))).toMatchObject({
      ok: false,
      code: "not-resolved",
    });
  });

  it("심각도·상태·작성 시각이 같으면 id 순으로 정렬해 순서가 흔들리지 않는다", () => {
    const sorted = sortCommentTriageItems([item({ id: "c-b" }), item({ id: "c-a" })]);
    expect(sorted.map((entry) => entry.id)).toEqual(["c-a", "c-b"]);
  });
});
