import { describe, expect, it, vi } from "vitest";

import { STUDIO_AI_SKILLS, type StudioAiSkillId } from "../studio-ai-job";

import {
  canApplyStudioAiJob,
  createStudioAiGenerationQueueStore,
  studioAiJobUserState,
  type StudioAiQueueJobRunner,
} from "./studio-ai-generation-queue-store";

/** 주입 실행기(장래 실제 실행기 자리). 기본 실행기는 어떤 종류든 결과를 만들지 않는다. */
const injectedImageRunner: StudioAiQueueJobRunner = async ({ job, reportProgress }) => {
  reportProgress(0.5);
  return {
    preview: { previewId: `prev-${job.id}`, outputRefs: [`out-${job.id}`], estimatedCreditsUsed: 0, warnings: [] },
    artifact: { previewId: `prev-${job.id}`, kind: "image", title: "주입 결과", dataUrl: "data:image/png;base64,AAAA", width: 8, height: 8 },
  };
};

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

describe("studio-ai-generation-queue-store (AC-001 9-state lifecycle)", () => {
  it("빈 저장소에서 시작한 연속 초안은 복원 호출 전에도 같은 인스턴스가 계속 저장한다", () => {
    const storage = createMemoryStorage();
    const store = createStudioAiGenerationQueueStore({ documentId: "new-queue", storage });
    store.createDraft({ id: "first", skill: "story-outline", prompt: "첫 초안" });
    store.createDraft({ id: "second", skill: "story-outline", prompt: "다음 초안" });
    const payload = JSON.parse(storage.getItem("toonstudio.ai-generation-queue.v1:new-queue") ?? "null");
    expect(payload.jobs.map((job: { id: string }) => job.id)).toEqual(["second", "first"]);
  });

  it("문서별로 초안을 분리하고 복원 전에 만든 초안도 기존 대기열과 함께 보존한다", async () => {
    const storage = createMemoryStorage();
    const first = createStudioAiGenerationQueueStore({ documentId: "queue-a", storage });
    await first.hydrate();
    first.createDraft({ id: "saved", skill: "story-outline", prompt: "기존 초안" });
    const original = storage.getItem("toonstudio.ai-generation-queue.v1:queue-a");
    const reopened = createStudioAiGenerationQueueStore({ documentId: "queue-a", storage });
    reopened.createDraft({ id: "early", skill: "story-outline", prompt: "복원 중 새 초안" });
    expect(storage.getItem("toonstudio.ai-generation-queue.v1:queue-a")).toBe(original);
    expect(await reopened.hydrate()).toBe(true);
    expect(reopened.getSnapshot().jobs.map(job => job.id)).toEqual(["early", "saved"]);
    const other = createStudioAiGenerationQueueStore({ documentId: "queue-b", storage });
    await other.hydrate();
    expect(other.getSnapshot().jobs).toEqual([]);
    const payload = JSON.parse(storage.getItem("toonstudio.ai-generation-queue.v1:queue-a") ?? "null");
    expect(payload.documentId).toBe("queue-a");
    expect(payload.jobs.map((job: { id: string }) => job.id)).toEqual(["early", "saved"]);
  });

  it.each([
    "{broken", "null", JSON.stringify({ schemaVersion: 2, jobs: [], artifacts: {} }),
    JSON.stringify({ schemaVersion: 1, documentId: "another-document", jobs: [], artifacts: {} }),
    JSON.stringify({ schemaVersion: 1, jobs: [{}], artifacts: {} }),
  ])("손상·미지원·다른 문서 대기열 원본을 새 초안으로 덮지 않는다: %s", async original => {
    const storage = createMemoryStorage(), key = "toonstudio.ai-generation-queue.v1:protected";
    storage.setItem(key, original);
    const store = createStudioAiGenerationQueueStore({ documentId: "protected", storage });
    expect(await store.hydrate()).toBe(false);
    store.createDraft({ id: "memory", skill: "story-outline", prompt: "메모리 초안" });
    expect(store.getSnapshot().jobs[0]?.id).toBe("memory");
    expect(store.getSnapshot().storageError).not.toBeNull();
    expect(storage.getItem(key)).toBe(original);
  });

  it("저장 거부 시 이전 원본과 메모리 초안을 보존하며 저장 성공을 보고하지 않는다", async () => {
    const storage = createMemoryStorage(), key = "toonstudio.ai-generation-queue.v1:quota";
    const store = createStudioAiGenerationQueueStore({ documentId: "quota", storage });
    await store.hydrate();
    store.createDraft({ id: "saved", skill: "story-outline", prompt: "저장된 초안" });
    const original = storage.getItem(key);
    vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("quota"); });
    store.createDraft({ id: "memory", skill: "story-outline", prompt: "새 초안" });
    expect(storage.getItem(key)).toBe(original);
    expect(store.getSnapshot().jobs.map(job => job.id)).toEqual(["memory", "saved"]);
    expect(store.getSnapshot().storageError).not.toBeNull();
  });

  it("최초 읽기 실패 후 편집해도 원본을 유지하고 재시도에서 두 대기열을 병합한다", async () => {
    const storage = createMemoryStorage(), key = "toonstudio.ai-generation-queue.v1:read-retry";
    const initial = createStudioAiGenerationQueueStore({ documentId: "read-retry", storage });
    initial.createDraft({ id: "saved", skill: "story-outline", prompt: "저장된 초안" });
    const original = storage.getItem(key);
    const reopened = createStudioAiGenerationQueueStore({ documentId: "read-retry", storage });
    vi.spyOn(storage, "getItem").mockImplementationOnce(() => { throw new Error("read unavailable"); });
    expect(await reopened.hydrate()).toBe(false);
    reopened.createDraft({ id: "memory", skill: "story-outline", prompt: "읽기 실패 후 새 초안" });
    expect(storage.getItem(key)).toBe(original);
    expect(reopened.getSnapshot().storageError).not.toBeNull();
    expect(await reopened.hydrate()).toBe(true);
    expect(reopened.getSnapshot().jobs.map(job => job.id)).toEqual(["memory", "saved"]);
    expect(reopened.getSnapshot().storageError).toBeNull();
    expect(JSON.parse(storage.getItem(key) ?? "null").jobs.map((job: { id: string }) => job.id)).toEqual(["memory", "saved"]);
  });

  it("기존 키의 문서 ID 없는 v1 기록은 복원하고 작업 사본은 24개로 제한한다", async () => {
    const storage = createMemoryStorage(), key = "toonstudio.ai-generation-queue.v1:legacy";
    storage.setItem(key, JSON.stringify({ schemaVersion: 1, jobs: [], artifacts: {} }));
    const store = createStudioAiGenerationQueueStore({ documentId: "legacy", storage });
    expect(await store.hydrate()).toBe(true);
    for (let index = 0; index < 25; index += 1) store.createDraft({ id: `job-${index}`, skill: "story-outline", prompt: "초안" });
    expect(store.getSnapshot().jobs).toHaveLength(24);
    expect(JSON.parse(storage.getItem(key) ?? "null").jobs).toHaveLength(24);
  });

  it("runs all 9 canonical states cleanly and blocks apply until approved", async () => {
    const storage = createMemoryStorage();
    let tick = 0;
    const now = () => new Date(Date.UTC(2026, 10, 21, 12, 0, tick++)).toISOString();

    const store = createStudioAiGenerationQueueStore({
      documentId: "page-1",
      storage,
      now,
    });
    await store.hydrate();

    // 1. draft
    const draft = store.createDraft({
      id: "job-1",
      skill: "line-cleanup",
      prompt: "연필 러프 선화 정리",
      privacy: "cloud-provider",
      estimatedCredits: 2,
      selectionId: "sel-1",
    });
    expect(draft.status).toBe("draft");
    expect(draft.requiresExternalTransfer).toBe(true);
    expect(canApplyStudioAiJob(draft)).toBe(false);
    expect(studioAiJobUserState(draft).labelKo).toBe("요청 준비");

    // 2. awaiting-confirmation
    const awaiting = store.requestConfirmation("job-1");
    expect(awaiting.status).toBe("awaiting-confirmation");
    expect(studioAiJobUserState(awaiting).requiresAttention).toBe(true);

    // 3. queued
    const queued = store.confirm("job-1", true);
    expect(queued.status).toBe("queued");

    // 4. running + monotonic progress
    const running = store.start("job-1");
    expect(running.status).toBe("running");
    const prog1 = store.reportProgress("job-1", 0.4);
    expect(prog1.progress).toBe(0.4);
    const prog2 = store.reportProgress("job-1", 0.2); // clamped monotonically
    expect(prog2.progress).toBe(0.4);

    // 5. preview-ready
    const previewReady = store.deliverPreview(
      "job-1",
      {
        previewId: "prev-1",
        outputRefs: ["draft-layer-1"],
        estimatedCreditsUsed: 2,
        warnings: ["외부 모델 결과입니다."],
      },
      {
        previewId: "prev-1",
        kind: "image",
        title: "선화 정리 초안 레이어",
        dataUrl: "data:image/png;base64,AAAA",
        width: 512,
        height: 512,
      },
    );
    expect(previewReady.status).toBe("preview-ready");
    expect(previewReady.preview?.outputPreviewUrls).toEqual(["data:image/png;base64,AAAA"]);
    expect(canApplyStudioAiJob(previewReady)).toBe(false);

    // Refuses to apply before explicit approval
    const blockedApply = await store.apply("job-1", "copy", vi.fn());
    expect(blockedApply.ok).toBe(false);

    // 6. approved
    const approved = store.approve("job-1");
    expect(approved.status).toBe("approved");
    expect(canApplyStudioAiJob(approved)).toBe(true);

    // 7. applied (non-destructive document insertion)
    const executor = vi.fn().mockResolvedValue({
      mode: "copy" as const,
      targetDocumentId: "page-1",
      createdObjectIds: ["layer-ai-1"],
    });
    const appliedResult = await store.apply("job-1", "copy", executor);
    expect(appliedResult.ok).toBe(true);
    expect(appliedResult.job?.status).toBe("applied");
    expect(executor).toHaveBeenCalledTimes(1);

    // 8. failed -> retry -> queued -> execute -> preview-ready
    const job2 = store.submitForConfirmation({
      id: "job-2",
      skill: "flat-color",
      prompt: "교복 밑색 채색",
      privacy: "local",
    });
    expect(job2.status).toBe("awaiting-confirmation");
    store.confirm("job-2", true);
    store.start("job-2");
    const failed = store.fail("job-2", "TIMEOUT", "응답 시간 초과");
    expect(failed.status).toBe("failed");
    const retried = store.retry("job-2");
    expect(retried.status).toBe("queued");
    const ran = await store.executeQueuedJob("job-2", { runner: injectedImageRunner });
    expect(ran.status).toBe("preview-ready");
    expect(store.getSnapshot().artifacts["job-2"]?.dataUrl).toBe("data:image/png;base64,AAAA");

    // 9. cancelled via confirmation decline
    const job3 = store.submitForConfirmation({
      id: "job-3",
      skill: "dialogue-rewrite",
      prompt: "대사 자연스럽게 다듬기",
      privacy: "cloud-provider",
    });
    const cancelled = store.confirm(job3.id, false);
    expect(cancelled.status).toBe("cancelled");
  });

  it("영역 채우기·캔버스 확장은 자리표시 없이 실패하고, 저장돼 있던 미완료 작업은 불러올 때 취소한다", async () => {
    const storage = createMemoryStorage();
    const store = createStudioAiGenerationQueueStore({ documentId: "moved", storage });
    await store.hydrate();
    store.submitForConfirmation({ id: "fill-1", skill: "image-fill", prompt: "창밖 노을", privacy: "local" });
    store.confirm("fill-1", true);
    const ran = await store.executeQueuedJob("fill-1");
    expect(ran.status).toBe("failed");
    expect(ran.error?.message).toContain("AI로 지우기·채우기·넓히기");
    expect(store.getSnapshot().artifacts["fill-1"]).toBeUndefined();

    store.submitForConfirmation({ id: "expand-1", skill: "image-expand", prompt: "아래로 넓히기", privacy: "local" });
    store.submitForConfirmation({ id: "keep-1", skill: "line-cleanup", prompt: "선화 정리", privacy: "local" });
    const reopened = createStudioAiGenerationQueueStore({ documentId: "moved", storage });
    expect(await reopened.hydrate()).toBe(true);
    const jobs = new Map(reopened.getSnapshot().jobs.map((job) => [job.id, job]));
    expect(jobs.get("expand-1")?.status).toBe("cancelled");
    expect(jobs.get("expand-1")?.audit.at(-1)?.detail).toBe("moved-to-layer-edit");
    expect(jobs.get("fill-1")?.status).toBe("failed");
    // 선화 정리도 이제 실제 도구(채우기·선화 탭)로 옮겨 불러올 때 취소한다.
    expect(jobs.get("keep-1")?.status).toBe("cancelled");
    expect(jobs.get("keep-1")?.audit.at(-1)?.detail).toBe("moved-to-fill-tools");
  });

  it("조명 보정은 자리표시 없이 실패하고, 저장돼 있던 미완료 조명 보정은 불러올 때 자동 명암으로 옮겼다는 사유로 취소한다", async () => {
    const storage = createMemoryStorage();
    const store = createStudioAiGenerationQueueStore({ documentId: "relight-moved", storage });
    await store.hydrate();
    store.submitForConfirmation({ id: "relight-1", skill: "relight", prompt: "왼쪽 위 석양 역광", privacy: "local" });
    store.confirm("relight-1", true);
    const ran = await store.executeQueuedJob("relight-1");
    expect(ran.status).toBe("failed");
    expect(ran.error?.message).toContain("자동 명암");
    expect(store.getSnapshot().artifacts["relight-1"]).toBeUndefined();

    store.submitForConfirmation({ id: "relight-2", skill: "relight", prompt: "림라이트 추가", privacy: "local" });
    store.submitForConfirmation({ id: "fill-2", skill: "image-fill", prompt: "하늘", privacy: "local" });
    const reopened = createStudioAiGenerationQueueStore({ documentId: "relight-moved", storage });
    expect(await reopened.hydrate()).toBe(true);
    const jobs = new Map(reopened.getSnapshot().jobs.map((job) => [job.id, job]));
    expect(jobs.get("relight-2")?.status).toBe("cancelled");
    expect(jobs.get("relight-2")?.audit.at(-1)?.detail).toBe("moved-to-shading");
    // REA 8로 옮긴 작업은 그대로 그쪽 사유다.
    expect(jobs.get("fill-2")?.audit.at(-1)?.detail).toBe("moved-to-layer-edit");
    expect(jobs.get("relight-1")?.status).toBe("failed");
  });

  it("기본 실행기는 열네 종류 모두 자리표시 없이 실패하고 산출물을 남기지 않는다", async () => {
    const storage = createMemoryStorage();
    const store = createStudioAiGenerationQueueStore({ documentId: "all-fail", storage });
    await store.hydrate();
    const messages = new Map<StudioAiSkillId, string>();
    for (const skill of STUDIO_AI_SKILLS) {
      const id = `job-${skill}`;
      store.submitForConfirmation({ id, skill, prompt: "요청", privacy: "local" });
      store.confirm(id, true);
      const ran = await store.executeQueuedJob(id);
      expect(ran.status, skill).toBe("failed");
      expect(ran.preview, skill).toBeUndefined();
      expect(store.getSnapshot().artifacts[id], skill).toBeUndefined();
      messages.set(skill, ran.error?.message ?? "");
    }
    expect(storage.getItem("toonstudio.ai-generation-queue.v1:all-fail")).not.toContain("data:image/svg+xml");
    expect(messages.get("line-cleanup")).toContain("채우기·선화");
    expect(messages.get("flat-color")).toContain("채우기·선화");
    for (const skill of ["character-consistency", "storyboard", "dialogue-rewrite"] as const) {
      expect(messages.get(skill), skill).toContain("AI 도구 위쪽의 실제 도구");
    }
    for (const skill of ["story-outline", "localization", "voice", "animatic", "promotion-design", "publishing-copy"] as const) {
      expect(messages.get(skill), skill).toContain("실제 생성 경로가 없어");
    }
  });

  it("저장된 미완료 기록은 종류마다 사유를 달아 취소하고 산출물을 버리며, 적용 완료 기록은 그대로 둔다", async () => {
    const storage = createMemoryStorage();
    const store1 = createStudioAiGenerationQueueStore({ documentId: "episode-7", storage });
    await store1.hydrate();
    // 예전 큐가 만들던 상태(미리보기 준비·승인·실행 중)를 주입 실행기로 재현한다.
    const prepare = async (id: string, skill: StudioAiSkillId) => {
      store1.submitForConfirmation({ id, skill, prompt: "예전 요청", privacy: "local" });
      store1.confirm(id, true);
      await store1.executeQueuedJob(id, { runner: injectedImageRunner });
    };
    await prepare("line-approved", "line-cleanup");
    store1.approve("line-approved");
    await prepare("flat-preview", "flat-color");
    await prepare("story-preview", "storyboard");
    await prepare("outline-preview", "story-outline");
    await prepare("char-applied", "character-consistency");
    store1.approve("char-applied");
    const applied = await store1.apply("char-applied", "copy", () => ({ mode: "copy", targetDocumentId: "episode-7", createdObjectIds: ["layer-1"] }));
    expect(applied.ok).toBe(true);
    store1.submitForConfirmation({ id: "dialogue-running", skill: "dialogue-rewrite", prompt: "대사", privacy: "cloud-provider" });
    store1.confirm("dialogue-running", true);
    store1.start("dialogue-running");

    const store2 = createStudioAiGenerationQueueStore({ documentId: "episode-7", storage });
    expect(await store2.hydrate()).toBe(true);
    const snapshot = store2.getSnapshot();
    const jobs = new Map(snapshot.jobs.map((job) => [job.id, job]));
    const expectCancelled = (id: string, reason: string) => {
      expect(jobs.get(id)?.status, id).toBe("cancelled");
      expect(jobs.get(id)?.audit.at(-1)?.detail, id).toBe(reason);
      expect(snapshot.artifacts[id], id).toBeUndefined();
    };
    expectCancelled("line-approved", "moved-to-fill-tools");
    expectCancelled("flat-preview", "moved-to-fill-tools");
    expectCancelled("story-preview", "moved-to-assist-tool");
    expectCancelled("dialogue-running", "moved-to-assist-tool");
    expectCancelled("outline-preview", "no-real-route");
    expect(jobs.get("char-applied")?.status).toBe("applied");
    expect(snapshot.artifacts["char-applied"]?.kind).toBe("image");
  });
});

describe("생산자 미리보기·정산 연결", () => {
  it("실행기 정산과 실패 환불 금액을 작업에 채운다", async () => {
    const store = createStudioAiGenerationQueueStore({ documentId: "producer", storage: createMemoryStorage() });
    await store.hydrate();
    store.submitForConfirmation({ id: "ok-1", skill: "flat-color", prompt: "채색", privacy: "local" });
    store.confirm("ok-1", true);
    const ran = await store.executeQueuedJob("ok-1", {
      runner: async ({ job }) => ({
        preview: { previewId: `prev-${job.id}`, outputRefs: [`out-${job.id}`], estimatedCreditsUsed: 8, warnings: [] },
        artifact: { previewId: `prev-${job.id}`, kind: "image" as const, title: "결과", dataUrl: "data:image/png;base64,BBBB" },
        settlement: { chargedCredits: 8, refundedCredits: 0 },
      }),
    });
    expect(ran.preview?.outputPreviewUrls).toEqual(["data:image/png;base64,BBBB"]);
    expect(ran.settlement).toEqual({ chargedCredits: 8, refundedCredits: 0 });

    store.submitForConfirmation({ id: "fail-1", skill: "flat-color", prompt: "채색", privacy: "local" });
    store.confirm("fail-1", true);
    const failed = await store.executeQueuedJob("fail-1", {
      runner: async () => {
        throw Object.assign(new Error("생성 실패"), {
          billing: { version: 1, maxCredits: 8, reservedCredits: 8, chargedCredits: 0, status: "released" },
        });
      },
    });
    expect(failed.status).toBe("failed");
    expect(failed.settlement).toEqual({ chargedCredits: 0, refundedCredits: 8 });
  });
});
