import { afterEach, describe, expect, it, vi } from "vitest";
import { GenerativeAiOffError, generativeAiOffMessage, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import type { LayeredStageGenerationResponse } from "@toonstudio/contracts/layered-stage-pipeline";
import type { LayeredStageApiClient } from "../../generative/layered-stage-api";
import { createStoryColorManager } from "./story-color-manager";
import type { StoryColorJob, StoryColorScope, StoryColorSnapshot } from "./story-color-model";
import type { runStoryColorTask } from "./story-color-worker-client";
import { discardStoryColorRecovery, readStoryColorRecovery } from "./story-color-recovery";
import { colorTestArtifact, colorTestDeferred, colorTestInput, colorTestJob, colorTestLineart, colorTestPrepared, colorTestResponse, colorTestResult, colorTestSnapshot, colorTestStorage, COLOR_TEST_STATUS } from "./story-color-test-fixtures";
import { storyColorScopeKey } from "./story-color-storage";

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => null, getAuthSessionRevision: () => 0 }));
vi.mock("../../generative/layered-stage-api", () => ({ createLayeredStageApiClient: () => { throw new Error("명시적 공급자 대역 없는 네트워크 호출 금지"); } }));

const managers: ReturnType<typeof createStoryColorManager>[] = [];
const scopes: StoryColorScope[] = [];
afterEach(() => {
  for (const manager of managers.splice(0)) manager.dispose();
  for (const scope of scopes.splice(0)) for (const job of readStoryColorRecovery(scope)) discardStoryColorRecovery(scope, job.snapshot.id, true);
  vi.restoreAllMocks(); setGenerativeAiOn(true);
});
function harness(shared = colorTestStorage(), scope: StoryColorScope = { ownerId: "color-owner", projectId: crypto.randomUUID() }) {
  const session = { actor: scope.ownerId, revision: 1 }; scopes.push(scope);
  const snapshots = new Map<string, StoryColorSnapshot>();
  const find = (id: string) => { const value = snapshots.get(id); if (!value) throw new Error("요청 snapshot fixture 누락"); return value; };
  const prepare = vi.fn(async (snapshot: StoryColorSnapshot) => { snapshots.set(snapshot.id, snapshot); return colorTestPrepared(snapshot); });
  const api = {
    status: vi.fn<LayeredStageApiClient["status"]>(async () => COLOR_TEST_STATUS),
    region: vi.fn<LayeredStageApiClient["region"]>(async body => colorTestResponse(find(body.requestId))),
    job: vi.fn<LayeredStageApiClient["job"]>(async () => { throw new Error("조회 fixture가 없어요."); }),
    character: vi.fn<LayeredStageApiClient["character"]>(async () => { throw new Error("채색에서 캐릭터 새 생성 금지"); }),
  };
  const artifact = vi.fn(async (_response: LayeredStageGenerationResponse, prepared: ReturnType<typeof colorTestPrepared>) => colorTestArtifact(find(prepared.body.requestId)));
  // CPU 픽셀 엔진은 별도 실제 RGBA 테스트가 검증한다. 이 대역은 비동기 수명·저장 경계만 격리한다.
  const worker = vi.fn<typeof runStoryColorTask>(async task => {
    if (task.type !== "local" && task.type !== "ai-result") throw new Error("예상하지 않은 Worker 작업");
    return { id: crypto.randomUUID(), type: "result", result: colorTestResult(task.snapshot, task.type === "ai-result" ? task.artifact.sha256 : undefined) };
  });
  const create = () => {
    const manager = createStoryColorManager(scope, { storage: shared.storage, api, prepare, artifact, worker, actor: () => session.actor, authRevision: () => session.revision, pause: async () => {} }); managers.push(manager); return manager;
  };
  return { ...shared, scope, session, snapshots, api, prepare, artifact, worker, create, manager: create() };
}
async function ready(h: ReturnType<typeof harness>) { await h.manager.load(); await h.manager.refreshStatus(); }
function first(h: ReturnType<typeof harness>): StoryColorJob { const job = h.manager.snapshot().jobs[0]; if (!job) throw new Error("채색 작업 누락"); return job; }

describe("채색 요청·완료 원본의 비동기 수명", () => {
  it("원본과 정확한 요청 원장을 먼저 저장한 뒤 POST하고 세 로컬 결과도 모두 보존한다", async () => {
    const h = harness(); await ready(h); const input = await colorTestInput("ai");
    h.api.region.mockImplementation(async body => {
      const stored = await h.storage.load(h.scope); expect(stored).toHaveLength(1); expect(stored[0]?.phase).toBe("uncertain"); expect(stored[0]?.request?.body).toEqual(body);
      expect(stored[0]?.snapshot.source.sha256).toBe(input.source.sha256); return colorTestResponse(h.snapshots.get(body.requestId) ?? first(h).snapshot);
    });
    await h.manager.start([input], true); expect(h.api.region).toHaveBeenCalledTimes(1); expect(first(h)).toMatchObject({ phase: "complete", persisted: true }); expect(first(h).artifact).toBeTruthy();
    const local = harness(); await local.manager.load(); const inputs = await Promise.all(Array.from({ length: 3 }, () => colorTestInput())); await local.manager.start(inputs, false);
    expect(local.manager.snapshot().jobs).toHaveLength(3); expect((await local.storage.load(local.scope)).every(job => job.result && job.persisted)).toBe(true); expect(local.api.region).not.toHaveBeenCalled();
  });
  it("원장 저장 실패면 POST를 보내지 않고 기존 원본은 입력에 남긴다", async () => {
    const h = harness(); await ready(h); const input = await colorTestInput("ai"), original = input.source.blob;
    vi.spyOn(h.storage, "save").mockRejectedValueOnce(new Error("archive quota fixture"));
    await h.manager.start([input], true); expect(h.api.region).not.toHaveBeenCalled(); expect(h.worker).not.toHaveBeenCalled(); expect(h.manager.snapshot().error).toContain("archive quota fixture"); expect(input.source.blob).toBe(original);
  });
  it("접수 응답을 잃으면 자동 POST하지 않고 명시 재시도에서 같은 payload와 UUID만 쓴다", async () => {
    const h = harness(); await ready(h); h.api.region.mockRejectedValueOnce(new Error("gateway timeout fixture")); await h.manager.start([await colorTestInput("ai")], true);
    const failed = first(h), originalBody = h.api.region.mock.calls[0]?.[0]; expect(failed.phase).toBe("uncertain"); expect(failed.persisted).toBe(true); expect(h.api.region).toHaveBeenCalledTimes(1);
    await h.manager.start([failed.snapshot], true); expect(h.api.region).toHaveBeenCalledTimes(1); expect(h.manager.snapshot().error).toMatch(/미확인/u);
    await h.manager.retry(failed.snapshot.id, true); expect(h.api.region).toHaveBeenCalledTimes(2); expect(h.api.region.mock.calls[1]?.[0]).toEqual(originalBody); expect(first(h).snapshot.id).toBe(failed.snapshot.id); expect(first(h).phase).toBe("complete");
  });
  it("기기 복원된 접수 영수증은 GET만 실행하며 새 유료 POST를 보내지 않는다", async () => {
    const h = harness(), snapshot = colorTestSnapshot(await colorTestInput("ai"), h.scope), artifact = await colorTestArtifact(snapshot);
    await h.storage.save(h.scope, { ...colorTestJob(snapshot), request: colorTestPrepared(snapshot), remoteJobId: artifact.receipt.jobId, phase: "paused" }, null);
    h.snapshots.set(snapshot.id, snapshot); h.api.job.mockResolvedValue(await colorTestResponse(snapshot)); await ready(h); await h.manager.retry(snapshot.id, true);
    expect(h.api.region).not.toHaveBeenCalled(); expect(h.api.job).toHaveBeenCalledTimes(1); expect(h.api.job.mock.calls[0]?.[0]).toBe(artifact.receipt.jobId); expect(first(h).phase).toBe("complete");
  });
  it("다른 request/job ID 응답은 채택하지 않고 기존 요청을 복구 가능하게 남긴다", async () => {
    const h = harness(); await ready(h);
    h.api.region.mockImplementation(async body => ({ ...await colorTestResponse(h.snapshots.get(body.requestId) ?? first(h).snapshot), requestId: crypto.randomUUID() }));
    await h.manager.start([await colorTestInput("ai")], true); expect(first(h).phase).toBe("uncertain"); expect(first(h).result).toBeNull(); expect(h.worker).not.toHaveBeenCalled(); expect(first(h).request?.body.requestId).toBe(first(h).snapshot.id);
  });
  it("진행 중 취소 뒤 도착한 공급자 응답을 적용하지 않고 같은 요청을 보존한다", async () => {
    const h = harness(); await ready(h); const gate = colorTestDeferred<LayeredStageGenerationResponse>(); h.api.region.mockImplementation(() => gate.promise);
    const running = h.manager.start([await colorTestInput("ai")], true); await vi.waitFor(() => expect(h.api.region).toHaveBeenCalledTimes(1)); const snapshot = first(h).snapshot; const sentSignal = h.api.region.mock.calls[0]?.[1];
    h.manager.cancel(); expect(sentSignal?.aborted).toBe(true); gate.resolve(await colorTestResponse(snapshot)); await running;
    expect(first(h).result).toBeNull(); expect(h.worker).not.toHaveBeenCalled(); expect(first(h).phase).toBe("uncertain"); expect((await h.storage.load(h.scope))[0]?.request?.body.requestId).toBe(snapshot.id);
  });
  it("A→B→A 재로그인은 같은 actor라도 이전 세대 응답을 완료·저장에 쓰지 않는다", async () => {
    const h = harness(); await ready(h); const gate = colorTestDeferred<LayeredStageGenerationResponse>(); h.api.region.mockImplementation(() => gate.promise);
    const running = h.manager.start([await colorTestInput("ai")], true); await vi.waitFor(() => expect(h.api.region).toHaveBeenCalledTimes(1)); const snapshot = first(h).snapshot;
    h.session.actor = "other-owner"; h.session.revision++; h.session.actor = h.scope.ownerId; h.session.revision++;
    gate.resolve(await colorTestResponse(snapshot)); await running; expect(h.worker).not.toHaveBeenCalled(); expect(first(h).result).toBeNull();
    await h.manager.retry(snapshot.id, true); expect(h.api.region).toHaveBeenCalledTimes(1);
  });
  it("원장 준비 중 계정 세대가 바뀌면 처음 POST도 시작하지 않는다", async () => {
    const h = harness(); await ready(h); const saved = h.storage.save.bind(h.storage);
    vi.spyOn(h.storage, "save").mockImplementationOnce(async (...args) => { const result = await saved(...args); h.session.revision += 2; return result; });
    await h.manager.start([await colorTestInput("ai")], true); expect(h.api.region).not.toHaveBeenCalled(); expect(h.worker).not.toHaveBeenCalled();
  });
  it("완료 저장 실패는 실제 결과 Blob을 보관하고 새 세션에서 POST 없이 저장만 재시도한다", async () => {
    const h = harness(); await ready(h); const saved = h.storage.save.bind(h.storage);
    const save = vi.spyOn(h.storage, "save").mockImplementation(async (...args) => { if (args[1].result) throw new Error("complete quota fixture"); return saved(...args); });
    await h.manager.start([await colorTestInput("ai")], true); const failed = first(h); expect(failed.result).toBeTruthy(); expect(failed.persisted).toBe(false); expect(failed.error).toContain("complete quota fixture"); expect(readStoryColorRecovery(h.scope)[0]?.result?.composite).toBe(failed.result?.composite);
    h.manager.dispose(); save.mockRestore(); const reopened = h.create(); await reopened.load(); expect(reopened.snapshot().jobs[0]?.result?.composite).toBe(failed.result?.composite);
    await reopened.retry(failed.snapshot.id, false); expect(reopened.snapshot().jobs[0]?.persisted).toBe(true); expect(h.api.region).toHaveBeenCalledTimes(1); expect(h.worker).toHaveBeenCalledTimes(1); expect(readStoryColorRecovery(h.scope)).toEqual([]);
  });
  it("완료 write 후 취소되면 실제 readback 해시로 복구 예약을 정리하고 다시 채색하지 않는다", async () => {
    const h = harness(); await ready(h); const saved = h.storage.save.bind(h.storage);
    vi.spyOn(h.storage, "save").mockImplementation(async (...args) => { const result = await saved(...args); if (args[1].result) { h.manager.cancel(); throw new DOMException("late abort fixture", "AbortError"); } return result; });
    await h.manager.start([await colorTestInput()], false); expect(readStoryColorRecovery(h.scope)).toHaveLength(1);
    h.manager.dispose(); const reopened = h.create(); await reopened.load(); expect(reopened.snapshot().jobs[0]?.phase).toBe("complete"); expect(reopened.snapshot().jobs[0]?.persisted).toBe(true); expect(readStoryColorRecovery(h.scope)).toEqual([]); expect(h.worker).toHaveBeenCalledTimes(1);
  });
  it("같은 작업을 다른 화면이 처리 중이면 원장을 변경하거나 추가 POST하지 않는다", async () => {
    const h = harness(); await ready(h); const gate = colorTestDeferred<LayeredStageGenerationResponse>(); h.api.region.mockImplementation(() => gate.promise);
    const running = h.manager.start([await colorTestInput("ai")], true); await vi.waitFor(() => expect(h.api.region).toHaveBeenCalledTimes(1)); const job = first(h), key = storyColorScopeKey(h.scope), before = h.values.get(key);
    const second = h.create(); await second.load(); await second.retry(job.snapshot.id, true); expect(h.api.region).toHaveBeenCalledTimes(1); expect(h.values.get(key)).toBe(before); expect(second.snapshot().error).toMatch(/다른 화면/u);
    gate.resolve(await colorTestResponse(job.snapshot)); await running; expect(first(h).persisted).toBe(true);
  });
  it("실제 생성 원본을 보관한 뒤 Worker가 실패해도 제공자 원본 다운로드·재시도를 유지한다", async () => {
    const h = harness(); await ready(h); h.worker.mockRejectedValueOnce(new Error("output aspect fixture")); await h.manager.start([await colorTestInput("ai")], true);
    const failed = first(h); expect(failed.phase).toBe("failed"); expect(failed.artifact?.blob.size).toBeGreaterThan(0); expect(failed.result).toBeNull(); expect(failed.persisted).toBe(true);
    await h.manager.retry(failed.snapshot.id, false); expect(first(h).phase).toBe("complete"); expect(h.api.region).toHaveBeenCalledTimes(1); expect(h.worker).toHaveBeenCalledTimes(2);
  });
  it("원본 출처를 지운 Worker 응답은 완료로 저장하지 않는다", async () => {
    const h = harness(); await h.manager.load(); const input = await colorTestInput(); const source = { ...input.source, provenance: { schemaVersion: 1 as const, origin: "ai-generated" as const, sourceSha256: input.source.sha256 } };
    h.worker.mockImplementation(async task => {
      if (task.type !== "local") throw new Error("로컬 요청 누락");
      const clean = { ...task.snapshot, source: input.source }; return { id: crypto.randomUUID(), type: "result", result: colorTestResult(clean) };
    });
    await h.manager.start([{ ...input, source }], false); expect(first(h).result).toBeNull(); expect(first(h).phase).toBe("failed"); expect(first(h).error).toMatch(/출처/u);
  });
  it("완료 복구 Blob은 다른 계정·프로젝트 목록에 노출하지 않는다", async () => {
    const h = harness(); await h.manager.load(); const saved = h.storage.save.bind(h.storage);
    vi.spyOn(h.storage, "save").mockImplementation(async (...args) => { if (args[1].result) throw new Error("quota fixture"); return saved(...args); }); await h.manager.start([await colorTestInput()], false);
    expect(readStoryColorRecovery(h.scope)).toHaveLength(1); const other = harness(colorTestStorage(), { ownerId: "other-owner", projectId: h.scope.projectId }); await other.manager.load(); expect(other.manager.snapshot().jobs).toEqual([]); expect(readStoryColorRecovery(other.scope)).toEqual([]);
  });
});

describe("생성형 AI를 꺼 두었을 때의 채색", () => {
  it("AI 채색은 기록하지도 보내지도 않고, 기기에서 하는 채색은 그대로 된다", async () => {
    const h = harness(); await ready(h); setGenerativeAiOn(false); await h.manager.start([await colorTestInput("ai")], true);
    expect(h.prepare).not.toHaveBeenCalled(); expect(h.api.region).not.toHaveBeenCalled(); expect(await h.storage.load(h.scope)).toEqual([]);
    expect(h.manager.snapshot().error).toBe(generativeAiOffMessage());
    await h.manager.start([await colorTestInput()], false); expect(first(h).phase).toBe("complete"); expect(h.worker).toHaveBeenCalledOnce();
  });
  it("여러 장을 채색하다 끄면 남은 요청은 «미확인»이 아니라 준비 상태로 두고, 다시 켜면 이어서 보낸다", async () => {
    const h = harness(); await ready(h); const inputs = [await colorTestInput("ai"), await colorTestInput("ai", colorTestLineart(176, 80))]; const saved = h.storage.save.bind(h.storage);
    vi.spyOn(h.storage, "save").mockImplementation(async (...args) => { const result = await saved(...args); if (args[1].phase === "complete") setGenerativeAiOn(false); return result; });
    await h.manager.start(inputs, true);
    expect(h.api.region).toHaveBeenCalledOnce(); expect(h.manager.snapshot().jobs.map(job => job.phase)).toEqual(["complete", "prepared"]);
    const waiting = h.manager.snapshot().jobs[1]; if (!waiting) throw new Error("채색 작업 누락");
    await h.manager.retry(waiting.snapshot.id, true); expect(h.api.region).toHaveBeenCalledOnce(); expect(h.manager.snapshot().error).toBe(generativeAiOffMessage());
    setGenerativeAiOn(true); vi.restoreAllMocks(); await h.manager.retry(waiting.snapshot.id, true); expect(h.api.region).toHaveBeenCalledTimes(2);
  });
  it("기록한 뒤 보내는 길에서 막히면 준비 상태로 되돌린다", async () => {
    const h = harness(); await ready(h); h.api.region.mockImplementationOnce(async () => { setGenerativeAiOn(false); throw new GenerativeAiOffError(); });
    await h.manager.start([await colorTestInput("ai")], true);
    expect(first(h)).toMatchObject({ phase: "prepared", remoteJobId: null, persisted: true, error: generativeAiOffMessage() });
    expect((await h.storage.load(h.scope))[0]?.phase).toBe("prepared");
    setGenerativeAiOn(true); await h.manager.retry(first(h).snapshot.id, true); expect(first(h).phase).toBe("complete");
  });
  it("이미 접수한 AI 채색은 꺼도 결과를 받아 마무리한다", async () => {
    const h = harness(), snapshot = colorTestSnapshot(await colorTestInput("ai"), h.scope), artifact = await colorTestArtifact(snapshot);
    await h.storage.save(h.scope, { ...colorTestJob(snapshot), request: colorTestPrepared(snapshot), remoteJobId: artifact.receipt.jobId, phase: "paused" }, null);
    h.snapshots.set(snapshot.id, snapshot); h.api.job.mockResolvedValue(await colorTestResponse(snapshot)); await ready(h); setGenerativeAiOn(false);
    await h.manager.retry(snapshot.id, true); expect(h.api.region).not.toHaveBeenCalled(); expect(first(h).phase).toBe("complete");
  });
});
