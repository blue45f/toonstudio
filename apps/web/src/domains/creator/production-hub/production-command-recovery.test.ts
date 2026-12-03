// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProductionDemoProject } from "./production-demo";
import { clearProductionCommandRecoveriesForActor, loadProductionCommandRecovery, productionCommandRecoveryKey,
  PRODUCTION_COMMAND_RECOVERY_TTL_MS, saveProductionCommandRecovery, type PendingProductionCommand } from "./production-command-recovery";

const request = (): PendingProductionCommand => ({ mutationId: "11111111-1111-4111-8111-111111111111", expectedRevision: 3,
  command: { type: "upsert-task", task: createProductionDemoProject().tasks[0] }, confirmedRevision: null, queuedAt: Date.now() });
beforeEach(() => window.sessionStorage.clear());
afterEach(() => { vi.restoreAllMocks(); window.sessionStorage.clear(); });

describe("탭 한정 제작 명령 복구 기록", () => {
  it("비밀값 없는 참여 역할 원문만 보관하고 헌장·비밀 필드는 허용을 넓히지 않는다", () => {
    const aggregate = createProductionDemoProject();
    const command = { type: "configure-collaboration", parties: aggregate.parties, assignments: aggregate.assignments, authorityRules: aggregate.authorityRules };
    const pending = { ...request(), command };
    expect(saveProductionCommandRecovery("actor-a", "project-a", pending)).toBe(true);
    expect(loadProductionCommandRecovery("actor-a", "project-a")).toEqual(pending);
    expect(saveProductionCommandRecovery("actor-a", "project-a", { ...pending, command: { ...command, charter: {} } })).toBe(false);
    expect(saveProductionCommandRecovery("actor-a", "project-a", { ...pending, command: { ...command, parties: [{ privateKey: "placeholder" }] } })).toBe(false);
    expect(loadProductionCommandRecovery("actor-a", "project-a")).toEqual(pending);
  });
  it("setItem이 성공해도 같은 원문의 readback이 없으면 복구 보존 성공으로 표시하지 않는다", () => {
    vi.spyOn(Storage.prototype, "getItem").mockReturnValue(null);
    expect(saveProductionCommandRecovery("actor-a", "project-a", request())).toBe(false);
  });
  it("재제출의 이전 제출본과 선택한 컷을 동일 요청으로 복구한다", () => {
    const pending = { ...request(), command: {
      type: "resubmit-for-review", previousSubmissionId: "submission-r2", submittedByAssignmentId: "assignment-art",
      changedCutIds: ["cut-02"], resolveClarificationIds: [], resolutionNote: "두 번째 컷의 구도를 수정",
    } };
    expect(saveProductionCommandRecovery("actor-a", "project-a", pending)).toBe(true);
    expect(loadProductionCommandRecovery("actor-a", "project-a")).toEqual(pending);
  });
  it("첫 제출의 원래 ID·원고 선택·페이지·입력 정책을 같은 요청으로 복원한다", () => {
    const command = { type: "submit-task-output", taskId: "task-one", submissionId: "submission-one",
      submittedByAssignmentId: "assignment-one", documentRole: "thumbnail",
      source: { subject: { schemaVersion: 1, projectId: "graph-project", workId: "work-one", artifactId: "capture-one",
        reviewId: "review-one", revisionId: "snapshot-one", rootGraphHash: "a".repeat(64) } },
      selection: { mode: "pages", pages: [{ pageId: "page-one", ordinal: 0 }] }, inputs: { mode: "current" },
      target: { kind: "create", deliverableId: "output-one", type: "콘티", expectedFormat: "image/png", completionCriteria: ["구도 확인"] } };
    const pending = { ...request(), command };
    expect(saveProductionCommandRecovery("actor-a", "project-a", pending)).toBe(true);
    expect(loadProductionCommandRecovery("actor-a", "project-a")).toEqual(pending);
    expect(loadProductionCommandRecovery("actor-b", "project-a")).toBeNull();
    expect(saveProductionCommandRecovery("actor-a", "project-a", { ...pending,
      command: { ...command, source: { ...command.source, signedUrl: "https://example.test/image?signature=placeholder" } } })).toBe(false);
    expect(loadProductionCommandRecovery("actor-a", "project-a")).toEqual(pending);
  });
  it("손상된 제출 영수증 기준은 이전 버전의 기록으로 낮추지 않고 원래 요청을 보존한다", () => {
    const key = productionCommandRecoveryKey("actor-a", "project-a");
    const original = { ...request(), command: { type: "submit-task-output", taskId: "task-one" } };
    window.sessionStorage.setItem(key, JSON.stringify({ version: 1, actorId: "actor-a", projectId: "project-a",
      request: { ...original, taskOutputSaveExpectation: { projectId: "wrong-project" } } }));
    expect(loadProductionCommandRecovery("actor-a", "project-a")).toEqual({ ...original, taskOutputSaveExpectation: null });
    expect(window.sessionStorage.getItem(key)).not.toBeNull();
  });
  it("원래 요청과 confirmedRevision을 보존하고 다른 계정·프로젝트에는 반환하지 않는다", () => {
    const pending = { ...request(), confirmedRevision: 4 };
    expect(saveProductionCommandRecovery("actor-a", "project-a", pending)).toBe(true);
    expect(loadProductionCommandRecovery("actor-a", "project-a")).toEqual(pending);
    expect(loadProductionCommandRecovery("actor-b", "project-a")).toBeNull();
    expect(loadProductionCommandRecovery("actor-a", "project-b")).toBeNull();
    saveProductionCommandRecovery("actor-b", "project-a", pending);
    clearProductionCommandRecoveriesForActor("actor-a");
    expect(loadProductionCommandRecovery("actor-a", "project-a")).toBeNull();
    expect(loadProductionCommandRecovery("actor-b", "project-a")).toEqual(pending);
  });
  it("버전·계정·TTL·요청 형식이 잘못된 기록은 폐기한다", () => {
    const pending = request();
    const key = productionCommandRecoveryKey("actor-a", "project-a");
    for (const value of [
      { version: 2, actorId: "actor-a", projectId: "project-a", request: pending },
      { version: 1, actorId: "other", projectId: "project-a", request: pending },
      { version: 1, actorId: "actor-a", projectId: "project-a", request: { ...pending, mutationId: "bad" } },
      { version: 1, actorId: "actor-a", projectId: "project-a", request: { ...pending, expectedRevision: -1 } },
    ]) {
      window.sessionStorage.setItem(key, JSON.stringify(value));
      expect(loadProductionCommandRecovery("actor-a", "project-a")).toBeNull();
      expect(window.sessionStorage.getItem(key)).toBeNull();
    }
    saveProductionCommandRecovery("actor-a", "project-a", pending);
    expect(loadProductionCommandRecovery("actor-a", "project-a", pending.queuedAt + PRODUCTION_COMMAND_RECOVERY_TTL_MS)).toBeNull();
  });
  it("상업·통합·외부 검수 명령과 비밀 필드가 섞인 본문은 보관하지 않는다", () => {
    for (const command of [
      { type: "upsert-commercial-record", record: {} },
      { type: "upsert-operations-record", record: { kind: "integration" } },
      { type: "create-external-review", review: {} },
      { type: "upsert-task", task: { ...createProductionDemoProject().tasks[0], accessToken: "placeholder" } },
    ]) expect(saveProductionCommandRecovery("actor-a", "project-a", { ...request(), command })).toBe(false);
    expect(window.sessionStorage.length).toBe(0);
  });
  it("저장소 quota 오류를 성공으로 표시하지 않는다", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("quota", "QuotaExceededError"); });
    expect(saveProductionCommandRecovery("actor-a", "project-a", request())).toBe(false);
  });
});
