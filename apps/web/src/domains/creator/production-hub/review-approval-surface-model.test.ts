import { describe, expect, it } from "vitest";

import {
  buildReviewDecisionRecords,
  countStageDecisions,
  createReviewAnchoredComment,
  deriveCutReviewStatus,
  evaluateReviewStages,
  extractReviewMentionSpans,
  normalizeReviewRegion,
  reviewRegionCenter,
  reviewRegionContainsPoint,
  setReviewCommentResolved,
  summarizeEpisodeApproval,
  summarizeReviewComments,
} from "./review-approval-surface-model";

describe("컷 상태 배지 판정", () => {
  it("제출 전은 작업 중, 제출 뒤는 검토 요청이다", () => {
    expect(deriveCutReviewStatus({ submitted: false, approved: false, changeRequested: false })).toBe("working");
    expect(deriveCutReviewStatus({ submitted: true, approved: false, changeRequested: false })).toBe("review-requested");
  });

  it("승인 뒤 수정 요청이 오면 수정 요청이 이긴다", () => {
    expect(deriveCutReviewStatus({ submitted: true, approved: true, changeRequested: true })).toBe("changes-requested");
    expect(deriveCutReviewStatus({ submitted: true, approved: true, changeRequested: false })).toBe("approved");
  });

  it("회차 요약은 개수·비율·전체 상태를 함께 낸다", () => {
    const summary = summarizeEpisodeApproval(["approved", "approved", "review-requested", "working"]);
    expect(summary.total).toBe(4);
    expect(summary.approvedPercent).toBe(50);
    expect(summary.status).toBe("review-requested");
    expect(summarizeEpisodeApproval(["approved", "changes-requested"]).status).toBe("changes-requested");
    expect(summarizeEpisodeApproval([])).toMatchObject({ total: 0, approvedPercent: 0, status: "working" });
  });
});

describe("검토 단계 규칙", () => {
  const stages = [
    { id: "story", label: "스토리", reviewerCount: 2, quorum: "all" as const, approvals: 2, changeRequests: 0 },
    { id: "art", label: "그림", reviewerCount: 3, quorum: "any" as const, approvals: 0, changeRequests: 0 },
  ];

  it("전원 승인과 한 명 승인을 구분한다", () => {
    const evaluation = evaluateReviewStages("parallel", [
      { ...stages[0]!, approvals: 1 },
      { ...stages[1]!, approvals: 1 },
    ]);
    expect(evaluation.stages[0]).toMatchObject({ requiredApprovals: 2, status: "waiting" });
    expect(evaluation.stages[1]).toMatchObject({ requiredApprovals: 1, status: "approved" });
    expect(evaluation.finalStatus).toBe("review-requested");
    expect(evaluation.nextStageId).toBe("story");
  });

  it("순차 모드에서는 앞 단계가 승인되기 전 뒤 단계가 막힌다", () => {
    const blocked = evaluateReviewStages("sequential", [
      { ...stages[0]!, approvals: 1 },
      stages[1]!,
    ]);
    expect(blocked.stages[1]).toMatchObject({ status: "blocked", canDecide: false });

    const open = evaluateReviewStages("sequential", stages);
    expect(open.stages[1]).toMatchObject({ status: "waiting", canDecide: true });
    expect(open.nextStageId).toBe("art");
  });

  it("병렬 모드에서는 모든 단계가 동시에 열린다", () => {
    const evaluation = evaluateReviewStages("parallel", [
      { ...stages[0]!, approvals: 0 },
      stages[1]!,
    ]);
    expect(evaluation.stages.every((stage) => stage.canDecide)).toBe(true);
  });

  it("수정 요청이 하나라도 있으면 최종 상태는 수정 요청이다", () => {
    const evaluation = evaluateReviewStages("parallel", [
      stages[0]!,
      { ...stages[1]!, approvals: 1, changeRequests: 1 },
    ]);
    expect(evaluation.finalStatus).toBe("changes-requested");
  });

  it("같은 검토자의 최신 결정만 센다", () => {
    const counts = countStageDecisions([
      { stageId: "art", reviewerId: "a", value: "approve", createdAt: "2026-12-16T01:00:00.000Z" },
      { stageId: "art", reviewerId: "a", value: "request-changes", createdAt: "2026-12-16T02:00:00.000Z" },
      { stageId: "art", reviewerId: "b", value: "approve-with-conditions", createdAt: "2026-12-16T01:30:00.000Z" },
    ]);
    expect(counts.get("art")).toEqual({ approvals: 1, changeRequests: 1 });
  });
});

describe("핀·영역 댓글", () => {
  it("드래그 방향과 무관하게 영역을 정규화하고, 작은 드래그는 핀으로 넘긴다", () => {
    const region = normalizeReviewRegion({ x: 0.75, y: 0.875 }, { x: 0.25, y: 0.375 });
    expect(region).toEqual({ x: 0.25, y: 0.375, width: 0.5, height: 0.5 });
    expect(reviewRegionCenter(region!)).toEqual({ x: 0.5, y: 0.625 });
    expect(reviewRegionContainsPoint(region!, { x: 0.5, y: 0.5 })).toBe(true);
    expect(reviewRegionContainsPoint(region!, { x: 0.1, y: 0.5 })).toBe(false);
    expect(normalizeReviewRegion({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.8 })).toBeNull();
  });

  it("댓글 생성 시 멘션을 뽑고, 해결·다시 열기가 원본을 바꾸지 않는다", () => {
    const comment = createReviewAnchoredComment({
      id: "c1",
      anchor: { kind: "region", region: { x: 0.1, y: 0.1, width: 0.3, height: 0.2 } },
      body: "@김편집 이 영역 말풍선 위치 봐 주세요",
      authorName: "한작가",
      createdAt: "2026-12-16T01:00:00.000Z",
    });
    expect(comment.mentions).toEqual(["김편집"]);
    const resolved = setReviewCommentResolved(comment, true, "김편집", "2026-12-16T02:00:00.000Z");
    expect(resolved).toMatchObject({ resolved: true, resolvedByName: "김편집" });
    expect(comment.resolved).toBe(false);
    const reopened = setReviewCommentResolved(resolved, false, "한작가", "2026-12-16T03:00:00.000Z");
    expect(reopened.resolved).toBe(false);
    expect(reopened.resolvedAt).toBeUndefined();
  });

  it("멘션 위치를 뽑되 이메일 안의 @는 제외한다", () => {
    const body = "@김편집 확인 부탁해요. 메일은 a@b.co 입니다. @한작가님도요.";
    const spans = extractReviewMentionSpans(body);
    expect(spans.map((span) => span.name)).toEqual(["김편집", "한작가님도요"]);
    expect(body.slice(spans[0]!.start, spans[0]!.end)).toBe("@김편집");
  });

  it("댓글 요약을 낸다", () => {
    const pin = createReviewAnchoredComment({
      id: "p1",
      anchor: { kind: "pin", point: { x: 2, y: -1 } },
      body: "@김편집 여기요",
      authorName: "한작가",
      createdAt: "2026-12-16T01:00:00.000Z",
    });
    expect(pin.anchor).toEqual({ kind: "pin", point: { x: 1, y: 0 } });
    const summary = summarizeReviewComments([
      pin,
      setReviewCommentResolved(pin, true, "김편집", "2026-12-16T02:00:00.000Z"),
    ]);
    expect(summary).toMatchObject({ total: 2, open: 1, resolved: 1, pinCount: 2, regionCount: 0 });
    expect(summary.mentionedNames).toEqual(["김편집"]);
  });
});

describe("결정 기록 표시 모델", () => {
  it("최신부터 정렬하고 구버전 결정을 구분한다", () => {
    const records = buildReviewDecisionRecords([
      {
        id: "d1",
        actorName: "김편집",
        value: "approve",
        createdAt: "2026-12-15T01:00:00.000Z",
        revisionNumber: 2,
        currentRevisionNumber: 3,
      },
      {
        id: "d2",
        actorName: "한작가",
        value: "request-changes",
        createdAt: "2026-12-16T01:00:00.000Z",
        revisionNumber: 3,
        currentRevisionNumber: 3,
      },
    ]);
    expect(records.map((record) => record.id)).toEqual(["d2", "d1"]);
    expect(records[0]).toMatchObject({
      isCurrent: true,
      versionLabel: { ko: "{v0}차", en: "Rev. {v0}", values: { v0: 3 } },
    });
    expect(records[0]!.label.ko).toBe("수정 요청");
    expect(records[1]).toMatchObject({ isCurrent: false });
  });

  it("차수를 모르면 버전 미확인으로 둔다", () => {
    const [record] = buildReviewDecisionRecords([
      {
        id: "d1",
        actorName: "김편집",
        value: "approve-with-conditions",
        createdAt: "2026-12-16T01:00:00.000Z",
        revisionNumber: null,
        currentRevisionNumber: null,
      },
    ]);
    expect(record!.versionLabel.ko).toBe("버전 미확인");
    expect(record!.isCurrent).toBe(true);
  });
});
