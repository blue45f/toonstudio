import { describe, expect, it } from "vitest";

import type { StudioReviewSummary, StudioRevisionRecord } from "../project-graph/studio-project-graph-contract";
import type { ProductionManuscriptCurrentRecordInput } from "./production-manuscript-model";
import { productionManuscriptFlow } from "./production-manuscript-next-action";

function revision(id: string, kind: StudioRevisionRecord["kind"], minute: number): StudioRevisionRecord {
  return {
    id, artifactId: "manuscript", kind, parentIds: [], rootGraphHash: "a".repeat(64),
    operationFirst: null, operationLast: null, createdBy: "owner", deviceId: "device",
    createdAt: `2026-12-14T03:${String(minute).padStart(2, "0")}:00.000Z`, message: id,
    compatibilityReportId: null, provenanceManifestId: null, blobRefs: [],
  };
}

function review(status: StudioReviewSummary["status"]): StudioReviewSummary {
  return {
    id: "review", artifactId: "manuscript", revisionId: "submitted", requestedBy: "owner", title: "수정 검수",
    status, decidedAt: null, decidedBy: null, reviewerIds: ["reviewer"], openRequiredCommentCount: 0,
    createdAt: "2026-12-14T03:02:00.000Z", updatedAt: "2026-12-14T03:03:00.000Z",
  };
}

function process(overrides: Partial<ProductionManuscriptCurrentRecordInput> = {}): ProductionManuscriptCurrentRecordInput {
  return {
    headRevision: null, submissionRevision: null, reviewSnapshotRevision: null, approvedRevision: null,
    releaseRevision: null, latestReview: null, hasUnapprovedChanges: false, openReviewCount: 0,
    openRequiredFeedbackCount: 0, ...overrides,
  };
}

describe("현재 원고의 다음 협업 행동", () => {
  it("원고가 없으면 완료 기록 없이 편집기 시작으로 안내한다", () => {
    const flow = productionManuscriptFlow(process());
    expect(flow.action.kind).toBe("editor");
    expect(flow.action.label.ko).toBe("편집기에서 시작");
    expect(flow.stages.every((stage) => stage.state === "missing")).toBe(true);
    expect(flow.activeStepIndex).toBe(0);
  });

  it("필수 댓글을 모두 해결해도 남아 있는 수정 요청을 0개 수정으로 안내하지 않는다", () => {
    const submitted = revision("submitted", "submission", 2);
    const flow = productionManuscriptFlow(process({
      headRevision: submitted, submissionRevision: submitted, latestReview: review("changes-requested"), openReviewCount: 1,
    }));
    expect(flow.action.kind).toBe("feedback");
    expect(flow.action.title.ko).toBe("수정 요청을 확인하고 재검수를 준비하세요");
    expect(flow.action.title.ko).not.toContain("0개");
    expect(flow.currentApproval).toBe(false);
  });

  it("필수 수정 의견이 있으면 과거 승인·전달보다 우선해 연결한다", () => {
    const release = revision("released", "release", 6);
    const flow = productionManuscriptFlow(process({
      headRevision: release, approvedRevision: revision("approved", "approved", 5), releaseRevision: release,
      openRequiredFeedbackCount: 2,
    }));
    expect(flow.action.kind).toBe("feedback");
    expect(flow.action.title).toEqual({ ko: "필수 수정 {v0}개를 처리하세요", en: "Resolve {v0} required changes", values: { v0: 2 } });
    expect(flow.currentApproval).toBe(false);
    expect(flow.currentRelease).toBe(false);
  });

  it("승인본 이후 새 작업본이 있으면 보존된 기록을 현재 완료로 표시하지 않는다", () => {
    const flow = productionManuscriptFlow(process({
      headRevision: revision("edited", "checkpoint", 8), submissionRevision: revision("submitted", "submission", 2),
      approvedRevision: revision("approved", "approved", 5), releaseRevision: revision("released", "release", 6),
      hasUnapprovedChanges: true,
    }));
    expect(flow.action.kind).toBe("editor");
    expect(flow.action.label.ko).toBe("검수 제출 준비");
    expect(flow.activeStepIndex).toBe(0);
    expect(flow.stages.map(({ id, state }) => ({ id, state }))).toEqual([
      { id: "work", state: "current" }, { id: "submission", state: "preserved" },
      { id: "approval", state: "preserved" }, { id: "release", state: "preserved" },
    ]);
    expect(flow.hasPreservedRecords).toBe(true);
  });

  it("첫 승인 전에도 제출 이후 편집한 작업본은 다시 제출하도록 안내한다", () => {
    const flow = productionManuscriptFlow(process({
      headRevision: revision("edited", "checkpoint", 8), reviewSnapshotRevision: revision("submitted", "review-snapshot", 2),
    }));
    expect(flow.action.kind).toBe("editor");
    expect(flow.stages.find((stage) => stage.id === "submission")?.state).toBe("preserved");
  });

  it("submission 형식도 현재 검수 대상으로 인정하되 과거 승인을 새 승인으로 쓰지 않는다", () => {
    const submitted = revision("new-submission", "submission", 7);
    const flow = productionManuscriptFlow(process({
      headRevision: submitted, submissionRevision: submitted,
      approvedRevision: revision("old-approval", "approved", 5), hasUnapprovedChanges: true,
    }));
    expect(flow.action.kind).toBe("feedback");
    expect(flow.action.label.ko).toBe("검수 결정 확인");
    expect(flow.stages.find((stage) => stage.id === "submission")?.state).toBe("current");
    expect(flow.stages.find((stage) => stage.id === "approval")?.state).toBe("preserved");
  });

  it("새 최종 승인본은 과거 release가 있어도 다시 출력·전달로 이어간다", () => {
    const approved = revision("new-approval", "approved", 8);
    const flow = productionManuscriptFlow(process({
      headRevision: approved, approvedRevision: approved,
      reviewSnapshotRevision: revision("new-submission", "review-snapshot", 7),
      releaseRevision: revision("old-release", "release", 5),
    }));
    expect(flow.action.kind).toBe("delivery");
    expect(flow.action.label.ko).toBe("출력·전달");
    expect(flow.currentApproval).toBe(true);
    expect(flow.currentRelease).toBe(false);
    expect(flow.activeStepIndex).toBe(2);
    expect(flow.stages.find((stage) => stage.id === "release")?.state).toBe("preserved");
  });

  it("현재 승인본만 있어도 없는 제출본을 새로 만들라고 하지 않는다", () => {
    const approved = revision("approved", "approved", 5);
    const flow = productionManuscriptFlow(process({ headRevision: approved, approvedRevision: approved }));
    expect(flow.action.kind).toBe("delivery");
    expect(flow.currentApproval).toBe(true);
  });

  it("전달 기록이 있어도 상대의 수신 완료를 자동 확정하지 않고 확인 화면으로 연결한다", () => {
    const release = revision("released", "release", 6);
    const flow = productionManuscriptFlow(process({
      headRevision: release, approvedRevision: revision("approved", "approved", 5), releaseRevision: release,
      submissionRevision: revision("submitted", "submission", 2),
    }));
    expect(flow.currentRelease).toBe(true);
    expect(flow.currentApproval).toBe(true);
    expect(flow.action.kind).toBe("delivery");
    expect(flow.action.label.ko).toBe("전달·수신 확인");
    expect(flow.stages.find((stage) => stage.id === "release")?.status.ko).toBe("기록 있음");
  });

  it("다른 버전의 시간이 잘못됐으면 승인·전달의 최신성을 추정하지 않는다", () => {
    const flow = productionManuscriptFlow(process({
      headRevision: revision("new-work", "checkpoint", 8),
      approvedRevision: { ...revision("approved", "approved", 5), createdAt: "unknown" },
      releaseRevision: { ...revision("released", "release", 6), createdAt: "unknown" },
    }));
    expect(flow.currentApproval).toBe(false);
    expect(flow.currentRelease).toBe(false);
    expect(flow.action.kind).toBe("editor");
  });
});
