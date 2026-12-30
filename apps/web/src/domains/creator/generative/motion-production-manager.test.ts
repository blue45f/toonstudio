import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppApiError } from "@/platform/api-error";
import { GenerativeAiOffError, generativeAiOffMessage, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { createMotionProductionManager, withMotionSubmissionLock } from "./motion-production-manager";
import { initialMotionFields, buildMotionPayload, motionInputFingerprint, motionJobSchema, motionScope, type MotionJob, type MotionOperation } from "./motion-production-contract";
import { createMotionProductionRepository, type MotionProductionRepository } from "./motion-production-store";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import type { MotionTaskStatus } from "./motion-production-client";

vi.mock("@/platform/api", () => ({ apiPath: (path: string) => "/api" + path, api: {} }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => null }));
vi.mock("@/shared/lib/i18n-core", () => ({ getLang: () => "ko", FALLBACK_CHAIN: [], resolveTranslationForDisplay: () => "" }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ defineStaticSourceText: () => "", resolveUiLocale: () => "ko", translateBilingualPair: (_namespace: string, ko: string) => ko }));
afterEach(() => { vi.unstubAllGlobals(); setGenerativeAiOn(true); });

const payload = () => buildMotionPayload("text-to-video", { ...initialMotionFields("text-to-video"), prompt: "서 있는 인물 앞으로 천천히 이동" });
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function fixture() {
  let current = true;
  let jobs: MotionJob[] = [];
  const original = new Blob([new Uint8Array(32)], { type: "video/mp4" });
  const repository: MotionProductionRepository = {
    listWorkflowReferences: vi.fn(async () => []),
    bindWorkflowReference: vi.fn(async () => undefined),
    list: vi.fn(async () => jobs.map((job) => structuredClone(job))),
    upsert: vi.fn(async (_scope: string, input: MotionJob) => {
      const job = motionJobSchema.parse(input);
      const index = jobs.findIndex((entry) => entry.id === job.id);
      jobs = index < 0 ? [...jobs, job] : jobs.map((entry) => entry.id === job.id ? job : entry);
    }),
    saveArtifact: vi.fn(async () => ({ hash: "sha256:" + "a".repeat(64), bytes: 32, mime: "video/mp4" as const, name: "motion-original.mp4" })),
    loadArtifact: vi.fn(async () => original),
  };
  const submit = vi.fn(async (_operation: MotionOperation, _payload: Record<string, unknown>, _key: string, _signal: AbortSignal) => ({ id: "123456789", kind: "video" as const }));
  const read = vi.fn(async (id: string): Promise<MotionTaskStatus> => ({ id, kind: "video", state: "succeeded" }));
  const download = vi.fn(async () => original);
  const probe = vi.fn(async () => ({ durationSec: 5, width: 1280, height: 720, mimeType: "video/mp4" as const }));
  const scope = motionScope("owner", crypto.randomUUID(), "fixture-not-a-key");
  const manager = createMotionProductionManager({ ownerId: "owner", scope, apiKey: "fixture-not-a-key", repository,
    isCurrent: () => current, currentOwner: () => "owner", submit, read, download, probe,
    lock: async (_name, run) => run() });
  const start = () => manager.start({ operation: "text-to-video", payload: payload(), costConfirmed: true });
  return { manager, repository, submit, read, download, probe, start, scope, jobs: () => jobs, leave: () => { current = false; } };
}

describe("미디어 제작의 실제 접수와 원본 경계", () => {
  it("사전 원장 쓰기가 실패하면 유료 POST를 보내지 않는다", async () => {
    const f = fixture(); vi.mocked(f.repository.upsert).mockRejectedValueOnce(new Error("storage unavailable"));
    await f.manager.initialize(); await f.start();
    expect(f.submit).not.toHaveBeenCalled(); expect(f.jobs()).toHaveLength(1);
    expect(f.jobs()[0]?.state).toBe("rejected");
    expect(f.manager.getSnapshot().error).not.toBe("");
  });
  it("흐름 확인 실패는 외부 오류를 숨기고 미전송 거절과 고정 안내를 남긴다", async () => {
    const f = fixture();
    const beforeSubmit = vi.fn(async () => { throw new Error("private storage diagnostic"); });
    await f.manager.initialize();
    await f.manager.start({ operation: "text-to-video", payload: payload(), costConfirmed: true, beforeSubmit });
    expect(beforeSubmit).toHaveBeenCalledTimes(1); expect(f.submit).not.toHaveBeenCalled();
    expect(f.jobs()).toHaveLength(1); expect(f.jobs()[0]).toMatchObject({ state: "rejected" });
    expect(f.jobs()[0]?.providerId).toBeUndefined();
    expect(f.manager.getSnapshot().error).toBe("흐름 연결을 확인하지 못해 생성 요청을 보내지 않았어요. 흐름을 저장하고 원본을 확인한 뒤 다시 준비해 주세요.");
  });
  it("뮤직비디오의 음원 확인이 거절되면 유료 접수 불명으로 표시하지 않고 업로드 안내를 제공한다", async () => {
    const f = fixture();
    f.submit.mockRejectedValueOnce(new AppApiError("입력 거절", { kind: "validation", status: 400, code: "MOTION_AUDIO_VERIFICATION_FAILED" }));
    await f.manager.initialize();
    await f.manager.start({ operation: "vibe-mv", costConfirmed: true, payload: buildMotionPayload("vibe-mv", { ...initialMotionFields("vibe-mv"), audio_media_id: "45" }) });
    expect(f.submit).toHaveBeenCalledOnce();
    expect(f.jobs()[0]).toMatchObject({ state: "rejected", kind: "video" });
    expect(f.jobs()[0]?.providerId).toBeUndefined();
    expect(f.manager.getSnapshot().error).toContain("오디오를 확인하지 못해 영상 생성 요청을 보내지 않았어요.");
  });
  it("뮤직비디오의 확인된 접수만 조회한 뒤 영상 원본을 보관한다", async () => {
    const f = fixture();
    const payload = buildMotionPayload("vibe-mv", { ...initialMotionFields("vibe-mv"), audio_media_id: "45", image_references: '[{"img_id":123}]' });
    await f.manager.initialize();
    await f.manager.start({ operation: "vibe-mv", costConfirmed: true, payload });
    const job = f.jobs()[0]; if (!job) throw new Error("저장된 기록이 없어요.");
    expect(job).toMatchObject({ operation: "vibe-mv", kind: "video", state: "queued", payload });
    await f.manager.refresh(job.id); await f.manager.collect(job.id);
    expect(f.jobs()[0]).toMatchObject({ state: "completed", artifact: { mime: "video/mp4" } });
    expect(f.submit).toHaveBeenCalledOnce();
  });
  it("POST 전에 접수 불명 기록을 읽어 확인하고 키는 저장하지 않는다", async () => {
    const f = fixture();
    f.submit.mockImplementationOnce(async () => {
      expect(f.jobs()).toHaveLength(1); expect(f.jobs()[0]?.state).toBe("submission-unknown");
      return { id: "123456789", kind: "video" };
    });
    await f.manager.initialize(); await f.start();
    expect(f.jobs()[0]).toMatchObject({ state: "queued", providerId: "123456789" });
    expect(JSON.stringify(f.jobs())).not.toContain("fixture-not-a-key");
  });
  it("응답 유실 뒤 목록 재로드와 재클릭으로도 같은 요청을 자동 재접수하지 않는다", async () => {
    const f = fixture(); f.submit.mockRejectedValueOnce(new Error("connection reset after acceptance"));
    await f.manager.initialize(); await f.start(); await f.manager.initialize(); await f.start();
    expect(f.submit).toHaveBeenCalledTimes(1); expect(f.jobs()[0]?.state).toBe("submission-unknown");
  });
  it("접수 ID가 있는 미확인 상태도 새 접수 대신 기존 ID 조회로 확인한다", async () => {
    const f = fixture(); await f.manager.initialize(); await f.start();
    const job = f.jobs()[0]; if (!job) throw new Error("missing fixture");
    f.read.mockRejectedValueOnce(new Error("Unrecognized provider state"));
    await f.manager.refresh(job.id); await f.start();
    expect(f.jobs()[0]?.state).toBe("queued"); expect(f.submit).toHaveBeenCalledTimes(1);
    await f.manager.refresh(job.id);
    expect(f.jobs()[0]?.state).toBe("ready"); expect(f.read).toHaveBeenLastCalledWith("123456789", "video", "fixture-not-a-key", expect.any(AbortSignal));
  });
  it.each([
    new AppApiError("공급자 시간 초과", { kind: "server", status: 502 }),
    new AppApiError("접수 불명", { kind: "validation", status: 400, code: "MOTION_SUBMISSION_UNKNOWN" }),
  ])("확인되지 않은 공급자 오류는 HTTP 코드만으로 재접수를 열지 않는다", async (error) => {
    const f = fixture(); f.submit.mockRejectedValueOnce(error);
    await f.manager.initialize(); await f.start(); await f.start();
    expect(f.submit).toHaveBeenCalledTimes(1); expect(f.jobs()[0]?.state).toBe("submission-unknown");
  });
  it("확정 입력 거절은 불명 접수와 구별하고 새 비용 확인이 있는 요청만 받는다", async () => {
    const f = fixture(); f.submit.mockRejectedValueOnce(new AppApiError("입력 오류", { kind: "validation", status: 400 }));
    await f.manager.initialize(); await f.start();
    expect(f.jobs()[0]?.state).toBe("rejected");
    await f.manager.start({ operation: "text-to-video", payload: payload(), costConfirmed: false });
    expect(f.submit).toHaveBeenCalledTimes(1);
    await f.start(); expect(f.submit).toHaveBeenCalledTimes(2);
  });
  it("다른 계정으로 바뀐 뒤 늦은 접수 ID도 원래 원장에 보존한다", async () => {
    const f = fixture(); const response = deferred<{ id: string; kind: "video" }>();
    f.submit.mockReturnValueOnce(response.promise);
    await f.manager.initialize(); const running = f.start();
    await vi.waitFor(() => expect(f.submit).toHaveBeenCalledTimes(1));
    f.leave(); response.resolve({ id: "123456789", kind: "video" }); await running;
    expect(f.jobs()[0]).toMatchObject({ state: "queued", providerId: "123456789" });
  });
  it("접수 ID 저장 실패는 같은 범위에서만 복구하고 새 POST를 보내지 않는다", async () => {
    const f = fixture();
    f.submit.mockImplementationOnce(async () => {
      vi.mocked(f.repository.upsert).mockRejectedValueOnce(new Error("receipt persistence unavailable"));
      return { id: "123456789", kind: "video" };
    });
    await f.manager.initialize(); await f.start();
    expect(f.jobs()[0]?.state).toBe("submission-unknown");
    const other = fixture(); await other.manager.initialize(); expect(other.repository.upsert).not.toHaveBeenCalled();
    await f.manager.initialize();
    expect(f.jobs()[0]).toMatchObject({ state: "queued", providerId: "123456789" });
    await f.start(); expect(f.submit).toHaveBeenCalledTimes(1);
  });
  it("관리자 생성 시 다른 계정 또는 키의 원장을 열지 않는다", () => {
    const scope = motionScope("owner", "project", "fixture");
    expect(() => createMotionProductionManager({ ownerId: "other", scope, apiKey: "fixture", isCurrent: () => true })).toThrow();
    expect(() => createMotionProductionManager({ ownerId: "owner", scope, apiKey: "other-fixture", isCurrent: () => true })).toThrow();
  });
  it("접수 대기 중인 같은 입력을 다시 클릭해도 POST는 하나다", async () => {
    const f = fixture(); const pending = deferred<{ id: string; kind: "video" }>(); f.submit.mockReturnValueOnce(pending.promise);
    await f.manager.initialize(); const start = f.start();
    await vi.waitFor(() => expect(f.submit).toHaveBeenCalledOnce());
    expect(f.manager.getSnapshot().jobs[0]?.state).toBe("submission-unknown");
    await f.start(); expect(f.submit).toHaveBeenCalledOnce();
    pending.resolve({ id: "123456789", kind: "video" }); await start;
  });
  it("공급자 완료는 원본 저장 완료와 구별한다", async () => {
    const f = fixture(); await f.manager.initialize(); await f.start();
    const id = f.jobs()[0]?.id; if (!id) throw new Error("missing fixture");
    await f.manager.refresh(id);
    expect(f.jobs()[0]?.state).toBe("ready"); expect(f.repository.saveArtifact).not.toHaveBeenCalled();
    await f.manager.collect(id);
    expect(f.probe).toHaveBeenCalledOnce(); expect(f.repository.saveArtifact).toHaveBeenCalledOnce();
    expect(f.jobs()[0]).toMatchObject({ state: "completed", artifact: { mime: "video/mp4" } });
  });
  it("해독되지 않는 결과를 저장 완료로 표시하지 않는다", async () => {
    const f = fixture(); f.probe.mockRejectedValueOnce(new Error("bad codec"));
    await f.manager.initialize(); await f.start();
    const id = f.jobs()[0]?.id; if (!id) throw new Error("missing fixture");
    await f.manager.refresh(id); await f.manager.collect(id);
    expect(f.jobs()[0]?.state).toBe("ready"); expect(f.repository.saveArtifact).not.toHaveBeenCalled();
  });
  it("공급자 완료 확인 전에는 원본을 받아 저장하지 않는다", async () => {
    const f = fixture(); await f.manager.initialize(); await f.start();
    const job = f.jobs()[0]; if (!job) throw new Error("missing fixture");
    await f.manager.collect(job.id); expect(f.download).not.toHaveBeenCalled();
  });
  it("저장 실패와 조회 중 계정 전환은 완료 표시를 만들지 않는다", async () => {
    const f = fixture(); await f.manager.initialize(); await f.start();
    const job = f.jobs()[0]; if (!job) throw new Error("missing fixture");
    await f.manager.refresh(job.id);
    vi.mocked(f.repository.saveArtifact).mockRejectedValueOnce(new Error("quota exhausted"));
    await f.manager.collect(job.id); expect(f.jobs()[0]?.state).toBe("ready");
    const status = deferred<MotionTaskStatus>(); f.read.mockReturnValueOnce(status.promise);
    const refresh = f.manager.refresh(job.id); await vi.waitFor(() => expect(f.read).toHaveBeenCalledTimes(2));
    f.leave(); status.resolve({ id: "123456789", kind: "video", state: "failed" }); await refresh;
    expect(f.jobs()[0]?.state).toBe("ready");
  });
  it("수동 ID 복구는 조회만 수행하고 새 유료 작업을 만들지 않는다", async () => {
    const f = fixture(); f.submit.mockRejectedValueOnce(new Error("lost receipt"));
    await f.manager.initialize(); await f.start();
    const id = f.jobs()[0]?.id; if (!id) throw new Error("missing fixture");
    await f.manager.recover(id, "987654321");
    expect(f.submit).toHaveBeenCalledTimes(1);
    expect(f.jobs()[0]).toMatchObject({ state: "ready", providerId: "987654321", recovered: true });
  });
  it("탭 잠금이 없거나 이미 잡혀 있으면 접수하지 않는다", async () => {
    vi.stubGlobal("navigator", {});
    const run = vi.fn(async () => undefined);
    await expect(withMotionSubmissionLock("scope", run)).rejects.toThrow("브라우저");
    vi.stubGlobal("navigator", { locks: { request: (_name: string, _options: unknown, callback: (lock: Lock | null) => Promise<void>) => callback(null) } });
    await expect(withMotionSubmissionLock("scope", run)).rejects.toThrow("다른 탭");
    expect(run).not.toHaveBeenCalled();
  });
});

function repositoryFixture() {
  const records = new Map<string, string>();
  const metadata: StudioAsyncKeyValueStore = { get: async (key) => records.get(key) ?? null,
    set: async (key, value) => { records.set(key, value); }, delete: async (key) => { records.delete(key); } };
  const fs = createStudioOpfsMemoryFileSystem();
  const cas = createStudioOpfsAssetStore({ fs, digest: async (bytes) => Uint8Array.from(createHash("sha256").update(bytes).digest()).buffer });
  const repository = createMotionProductionRepository({ acquireMetadata: async () => metadata, acquireAssets: async () => cas });
  const scope = motionScope("owner", crypto.randomUUID(), "fixture-not-a-key");
  const bytes = new Uint8Array(32); bytes.set(new TextEncoder().encode("ftyp"), 4);
  const blob = new Blob([bytes], { type: "video/mp4" });
  const job: MotionJob = { id: crypto.randomUUID(), scope, operation: "text-to-video", kind: "video", payload: payload(),
    fingerprint: motionInputFingerprint("text-to-video", payload()), state: "ready", providerId: "123456789",
    createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T00:00:00.000Z" };
  return { records, metadata, fs, cas, repository, scope, bytes, blob, job };
}

describe("작품별 원장과 CAS 원본 보관", () => {
  it("계정·작품·키 범위를 분리하고 다른 범위 기록을 섞지 않는다", async () => {
    const f = repositoryFixture(); await f.repository.upsert(f.scope, f.job);
    for (const scope of [motionScope("another", "project", "fixture-not-a-key"), motionScope("owner", "another", "fixture-not-a-key"), motionScope("owner", "project", "another-key")]) {
      await expect(f.repository.list(scope)).resolves.toEqual([]);
      await expect(f.repository.upsert(scope, f.job)).rejects.toThrow("다른 작품");
    }
    expect(JSON.stringify([...f.records])).not.toContain("fixture-not-a-key");
  });
  it("원본을 실제 해시로 읽고 소유자 참조를 보존한 뒤에만 완료한다", async () => {
    const f = repositoryFixture(); await f.repository.upsert(f.scope, f.job);
    const artifact = await f.repository.saveArtifact(f.job, f.blob);
    expect(artifact.hash).toBe("sha256:" + createHash("sha256").update(f.bytes).digest("hex"));
    const completed: MotionJob = { ...f.job, state: "completed", artifact };
    await f.repository.upsert(f.scope, completed);
    const loaded = await f.repository.loadArtifact(completed); expect(new Uint8Array(await loaded.arrayBuffer())).toEqual(f.bytes);
    const owners = await f.cas.owners(); expect(owners).toHaveLength(1); expect(owners[0]).toContain(f.scope);
    if (!owners[0]) throw new Error("missing owner");
    await f.cas.setOwnerRefs(owners[0], []);
    await expect(f.repository.loadArtifact(completed)).rejects.toThrow("이 작품");
  });
  it("CAS가 같은 길이의 잘못된 바이트를 반환해도 원본 해시를 다시 확인한다", async () => {
    const f = repositoryFixture(); await f.repository.upsert(f.scope, f.job);
    const get = vi.spyOn(f.cas, "get"); get.mockResolvedValueOnce(new Uint8Array(32));
    await expect(f.repository.saveArtifact(f.job, f.blob)).rejects.toThrow("보관");
    expect(await f.cas.owners()).toEqual([]);
    get.mockRestore();
    const artifact = await f.repository.saveArtifact(f.job, f.blob); const completed: MotionJob = { ...f.job, state: "completed", artifact };
    await f.repository.upsert(f.scope, completed);
    vi.spyOn(f.cas, "get").mockResolvedValueOnce(new Uint8Array(32));
    await expect(f.repository.loadArtifact(completed)).rejects.toThrow("손상");
  });
  it("소유자 참조 저장을 읽어 확인하지 못하면 원본 완료로 진행하지 않는다", async () => {
    const f = repositoryFixture(); await f.repository.upsert(f.scope, f.job);
    vi.spyOn(f.cas, "ownerRefs").mockResolvedValue([]);
    await expect(f.repository.saveArtifact(f.job, f.blob)).rejects.toThrow("보관");
    expect((await f.repository.list(f.scope))[0]?.state).toBe("ready");
  });
  it("완료 상태를 되돌리거나 같은 공급자 ID를 두 작업에 붙이지 않는다", async () => {
    const f = repositoryFixture(); await f.repository.upsert(f.scope, f.job);
    await expect(f.repository.upsert(f.scope, { ...f.job, id: crypto.randomUUID() })).rejects.toThrow("다른 기록");
    const artifact = await f.repository.saveArtifact(f.job, f.blob);
    await f.repository.upsert(f.scope, { ...f.job, state: "completed", artifact });
    await f.repository.upsert(f.scope, { ...f.job, state: "running" });
    expect((await f.repository.list(f.scope))[0]?.state).toBe("completed");
  });
});

describe("생성형 AI를 꺼 두었을 때의 미디어 제작", () => {
  it("기록하지도 접수하지도 않고 이유를 말하며, 다시 켜면 시작한다", async () => {
    const f = fixture(); await f.manager.initialize(); setGenerativeAiOn(false); await f.start();
    expect(f.submit).not.toHaveBeenCalled(); expect(f.repository.upsert).not.toHaveBeenCalled(); expect(f.jobs()).toEqual([]);
    expect(f.manager.getSnapshot().error).toBe(generativeAiOffMessage());
    setGenerativeAiOn(true); await f.start(); expect(f.jobs()[0]?.state).toBe("queued");
  });
  it("기록한 뒤 보내기 전에 끄면 확인할 접수가 아니라 보내지 않은 기록으로 닫는다", async () => {
    const f = fixture(); await f.manager.initialize();
    const beforeSubmit = vi.fn(async () => { setGenerativeAiOn(false); });
    await f.manager.start({ operation: "text-to-video", payload: payload(), costConfirmed: true, beforeSubmit });
    expect(f.submit).not.toHaveBeenCalled(); expect(f.jobs()[0]?.state).toBe("rejected"); expect(f.manager.getSnapshot().error).toBe(generativeAiOffMessage());
    setGenerativeAiOn(true); await f.start(); expect(f.submit).toHaveBeenCalledOnce();
  });
  it.each([
    ["브라우저에서 막힌 요청", () => new GenerativeAiOffError()],
    ["서버 응답 모양의 거절", () => new AppApiError("꺼 둠", { kind: "forbidden", status: 403, code: "GENERATIVE_AI_OFF" })],
  ])("%s도 접수 미확정으로 남기지 않는다", async (_name, cause) => {
    const f = fixture(); await f.manager.initialize();
    f.submit.mockImplementationOnce(async () => { setGenerativeAiOn(false); throw cause(); });
    await f.start(); expect(f.jobs()[0]?.state).toBe("rejected"); expect(f.manager.getSnapshot().error).toBe(generativeAiOffMessage());
  });
  it("이미 접수한 영상은 꺼도 조회하고 받아 온다", async () => {
    const f = fixture(); await f.manager.initialize(); await f.start(); const job = f.jobs()[0]; if (!job) throw new Error("missing fixture");
    setGenerativeAiOn(false); await f.manager.refresh(job.id); await f.manager.collect(job.id); expect(f.jobs()[0]?.state).toBe("completed");
  });
});
