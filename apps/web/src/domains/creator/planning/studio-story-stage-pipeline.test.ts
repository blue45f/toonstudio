import { describe, expect, it } from "vitest";
import {
  approveStoryStage,
  canWriteStoryStage,
  createStoryStagePipeline,
  parseStoryKeywords,
  requestStoryStageChanges,
  storyStagePipelineProgress,
  submitStoryStageForReview,
  toWorkSynopsisSeed,
  writeStoryStageDraft,
  type StoryStagePipeline,
} from "./studio-story-stage-pipeline";

function must(result: ReturnType<typeof createStoryStagePipeline>): StoryStagePipeline {
  if (!result.ok) throw new Error(result.reason);
  return result.pipeline;
}

function approveStage(p: StoryStagePipeline, stageId: "keywords" | "logline" | "synopsis", text: string) {
  let next = must(writeStoryStageDraft(p, stageId, text, 1));
  next = must(submitStoryStageForReview(next, stageId, 2));
  return must(approveStoryStage(next, stageId, { decidedBy: "작가", now: 3 }));
}

describe("단계 생성 파이프라인", () => {
  it("빈 작품 id는 만들지 않는다", () => {
    expect(createStoryStagePipeline({ workId: " " })).toMatchObject({ ok: false, reason: "empty_work_id" });
  });

  it("앞 단계 승인 전에는 뒤 단계를 쓸 수 없다", () => {
    const p = must(createStoryStagePipeline({ workId: "work-1", now: 0 }));
    expect(canWriteStoryStage(p, "keywords")).toBe(true);
    expect(canWriteStoryStage(p, "logline")).toBe(false);
    expect(writeStoryStageDraft(p, "logline", "한 줄")).toMatchObject({
      ok: false,
      reason: "previous_not_approved",
    });
  });

  it("초안→검토→승인 흐름과 결정 기록이 남는다", () => {
    let p = must(createStoryStagePipeline({ workId: "work-1", now: 0 }));
    p = approveStage(p, "keywords", "복수, 학원");
    expect(p.stages.keywords.status).toBe("approved");
    expect(p.stages.keywords.decisions[0]).toMatchObject({ kind: "approved", decidedBy: "작가" });
    expect(canWriteStoryStage(p, "logline")).toBe(true);
    const progress = storyStagePipelineProgress(p);
    expect(progress.approvedCount).toBe(1);
    expect(progress.currentStageId).toBe("logline");
  });

  it("검토 중에는 고칠 수 없고 사유 없는 수정 요청은 막힌다", () => {
    let p = must(createStoryStagePipeline({ workId: "work-1", now: 0 }));
    p = must(writeStoryStageDraft(p, "keywords", "복수", 1));
    p = must(submitStoryStageForReview(p, "keywords", 2));
    expect(writeStoryStageDraft(p, "keywords", "다른 것", 3)).toMatchObject({ ok: false, reason: "not_draft" });
    expect(requestStoryStageChanges(p, "keywords", { decidedBy: "편집자", note: " " })).toMatchObject({
      ok: false,
      reason: "missing_note",
    });
    p = must(requestStoryStageChanges(p, "keywords", { decidedBy: "편집자", note: "소재를 좁혀 주세요", now: 4 }));
    expect(p.stages.keywords.status).toBe("changes-requested");
    p = must(writeStoryStageDraft(p, "keywords", "복수, 학원", 5));
    expect(p.stages.keywords.status).toBe("draft");
  });

  it("승인된 단계를 다시 쓰면 뒤 단계에 다시 확인 표시가 붙고 본문은 남는다", () => {
    let p = must(createStoryStagePipeline({ workId: "work-1", now: 0 }));
    p = approveStage(p, "keywords", "복수");
    p = approveStage(p, "logline", "복수를 다짐한 학생의 이야기");
    p = must(writeStoryStageDraft(p, "keywords", "용서", 10));
    expect(p.stages.keywords.revision).toBe(1);
    expect(p.stages.keywords.status).toBe("draft");
    expect(p.stages.logline.stale).toBe(true);
    expect(p.stages.logline.text).toContain("복수");
    expect(storyStagePipelineProgress(p).staleStageIds).toEqual(["logline"]);
  });

  it("승인된 로그라인·시놉시스만 작품 시놉시스로 넘어간다", () => {
    let p = must(createStoryStagePipeline({ workId: "work-1", now: 0 }));
    p = approveStage(p, "keywords", "복수");
    p = must(writeStoryStageDraft(p, "logline", "초안 로그라인", 1));
    expect(toWorkSynopsisSeed(p, 5)?.logline).toBe("");
    p = must(submitStoryStageForReview(p, "logline", 2));
    p = must(approveStoryStage(p, "logline", { decidedBy: "작가", now: 3 }));
    p = approveStage(p, "synopsis", "전체 줄거리");
    const seed = toWorkSynopsisSeed(p, 5);
    expect(seed?.logline).toBe("초안 로그라인");
    expect(seed?.synopsis).toBe("전체 줄거리");
  });

  it("키워드 목록은 중복과 빈 항목을 걷어낸다", () => {
    expect(parseStoryKeywords("#복수, 학원\n복수, , 성장")).toEqual(["복수", "학원", "성장"]);
  });
});
