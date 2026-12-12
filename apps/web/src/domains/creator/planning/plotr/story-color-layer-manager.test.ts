import { afterEach, describe, expect, it, vi } from "vitest";
import ko from "../../../../../public/i18n/studio/imageAdjustments/ko.json";
import type { LayeredStageApiClient } from "../../generative/layered-stage-api";
import { createStoryColorManager } from "./story-color-manager";
import type { StoryColorJob, StoryColorScope, StoryColorSnapshot } from "./story-color-model";
import type { processStoryColorAiDepth } from "./story-color-depth";
import type { runStoryColorTask } from "./story-color-worker-client";
import { discardStoryColorRecovery, readStoryColorRecovery } from "./story-color-recovery";
import { storyColorLayerViews } from "./story-color-output";
import { colorTestArtifact, colorTestDeferred, colorTestInput, colorTestLineart, colorTestPng, colorTestPrepared, colorTestResponse, colorTestResult, colorTestStorage, COLOR_TEST_STATUS } from "./story-color-test-fixtures";

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => null, getAuthSessionRevision: () => 0 }));
vi.mock("@/shared/lib/i18n", async importOriginal => ({ ...await importOriginal<typeof import("@/shared/lib/i18n")>(), translateNow: (key: string) => (ko as Readonly<Record<string, string>>)[key] ?? key }));
vi.mock("../../generative/layered-stage-api", () => ({ createLayeredStageApiClient: () => { throw new Error("공급자 실호출 금지"); } }));
const managers: ReturnType<typeof createStoryColorManager>[] = [], scopes: StoryColorScope[] = [];
afterEach(() => { for (const manager of managers.splice(0)) manager.dispose(); for (const scope of scopes.splice(0)) for (const job of readStoryColorRecovery(scope)) discardStoryColorRecovery(scope, job.snapshot.id, true); vi.restoreAllMocks(); });
function harness() {
  const db = colorTestStorage(), scope = { ownerId: "layer-fixture-owner", projectId: crypto.randomUUID() }; scopes.push(scope);
  const session = { actor: scope.ownerId as string | null, auth: 1, input: 0, memory: 8 }, snapshots = new Map<string, StoryColorSnapshot>();
  const find = (id: string) => { const value = snapshots.get(id); if (!value) throw new Error("요청 snapshot 누락"); return value; };
  const api = {
    status: vi.fn<LayeredStageApiClient["status"]>(async () => COLOR_TEST_STATUS),
    region: vi.fn<LayeredStageApiClient["region"]>(async body => colorTestResponse(find(body.requestId))),
    job: vi.fn<LayeredStageApiClient["job"]>(async () => { throw new Error("depth 재시도에서 원격 조회 금지"); }),
    character: vi.fn<LayeredStageApiClient["character"]>(async () => { throw new Error("새 캐릭터 생성 금지"); }),
  };
  const worker = vi.fn<typeof runStoryColorTask>(async task => {
    if (task.type === "view") { const pixels = colorTestLineart(task.result.width, task.result.height); pixels.data.set([180, 20, 40, 255], 0); return { id: "view", type: "file", blob: colorTestPng(pixels) }; }
    if (task.type !== "local" && task.type !== "ai-result") throw new Error("명시 worker 대역 범위 밖");
    return { id: "fixture", type: "result", result: colorTestResult(task.snapshot, task.type === "ai-result" ? task.artifact.sha256 : undefined) };
  });
  // 깊이 추론 자체는 실제 WASM 브라우저 검증이 맡는다. 여기서는 durable 저장·취소 경계를 격리한다.
  const processDepth = vi.fn<typeof processStoryColorAiDepth>(async (task, signal, run) => {
    const stored = (await db.storage.load(scope)).find(job => job.snapshot.id === task.snapshot.id);
    expect(stored?.persisted).toBe(true); expect(stored?.artifact?.sha256).toBe(task.artifact.sha256);
    return run(task, signal);
  });
  const create = () => {
    const manager = createStoryColorManager(scope, { storage: db.storage, api, worker, processDepth, actor: () => session.actor, authRevision: () => session.auth, inputRevision: () => session.input, deviceMemoryGiB: () => session.memory, depthSupport: () => {},
      prepare: async snapshot => { snapshots.set(snapshot.id, snapshot); return colorTestPrepared(snapshot); }, artifact: async (_response, prepared) => colorTestArtifact(find(prepared.body.requestId)),
    }); managers.push(manager); return manager;
  };
  return { ...db, scope, session, snapshots, api, worker, processDepth, create, manager: create() };
}
async function ready(h: ReturnType<typeof harness>) { await h.manager.load(); await h.manager.refreshStatus(); }
function first(h: ReturnType<typeof harness>): StoryColorJob { const job = h.manager.snapshot().jobs[0]; if (!job) throw new Error("작업 누락"); return job; }
async function layeredInput(width = 160) { const input = await colorTestInput("ai", colorTestLineart(width, 80)); return { ...input, marks: [], settings: { ...input.settings, aiOutput: "base-shadow-highlight" as const, instruction: "빨간 셔츠와 파란 하늘" } }; }

describe("AI 기본색 보관 뒤 독립 레이어 후처리", () => {
  it("실패한 depth는 보관 artifact에서 새 화면으로 복원해 POST·GET 없이 재시도한다", async () => {
    const h = harness(); await ready(h); h.processDepth.mockRejectedValueOnce(new Error("명시 depth 모델 다운로드 실패"));
    await h.manager.start([await layeredInput()], true); const job = first(h);
    expect(job).toMatchObject({ phase: "failed", persisted: true, result: null }); expect(job.artifact?.blob.size).toBeGreaterThan(0); expect(h.api.region).toHaveBeenCalledTimes(1);
    h.manager.dispose(); const reopened = h.create(); await reopened.load(); await reopened.retry(job.snapshot.id, false);
    expect(reopened.snapshot().jobs[0]).toMatchObject({ phase: "complete", persisted: true, result: { aiOutput: "base-shadow-highlight", depth: { artifactSha256: job.artifact?.sha256 } } });
    expect(h.api.region).toHaveBeenCalledTimes(1); expect(h.api.job).not.toHaveBeenCalled(); expect(h.processDepth).toHaveBeenCalledTimes(2);
  });
  it("provider artifact 저장이 실패하면 depth를 시작하지 않고 재시도도 저장 확인을 먼저 통과한다", async () => {
    const h = harness(); await ready(h); const original = h.storage.save.bind(h.storage);
    const spy = vi.spyOn(h.storage, "save").mockImplementation(async (...args) => { if (args[1].artifact) throw new Error("artifact quota fixture"); return original(...args); });
    await h.manager.start([await layeredInput()], true); const job = first(h); expect(job.artifact).toBeTruthy(); expect(job.persisted).toBe(false); expect(h.processDepth).not.toHaveBeenCalled();
    await h.manager.retry(job.snapshot.id, false); expect(h.processDepth).not.toHaveBeenCalled(); expect(h.api.region).toHaveBeenCalledTimes(1);
    spy.mockRestore(); await h.manager.retry(job.snapshot.id, false); expect(first(h).phase).toBe("complete"); expect(h.processDepth).toHaveBeenCalledTimes(1); expect(h.api.region).toHaveBeenCalledTimes(1);
  });
  it("메모리·뒤쪽 입력·중복 원고를 첫 persist와 POST보다 먼저 거절한다", async () => {
    const h = harness(); await ready(h); const save = vi.spyOn(h.storage, "save"), input = await layeredInput();
    h.session.memory = 2; await h.manager.start([input], true); expect(h.manager.snapshot().error).toBe(ko["studio.imageAdjustments.storyColor.error.memoryAdmission"]);
    h.session.memory = 8; await h.manager.start([input, { ...await layeredInput(161), settings: { ...input.settings, instruction: "" } }], true);
    await h.manager.start([input, input], true); expect(h.manager.snapshot().error).toBe(ko["studio.imageAdjustments.storyColor.error.batchDuplicate"]);
    expect(save).not.toHaveBeenCalled(); expect(h.api.region).not.toHaveBeenCalled(); expect(h.processDepth).not.toHaveBeenCalled();
  });
  it.each(["cancel", "input-aba", "owner-aba"] as const)("%s 뒤 늦은 depth 완료는 새 결과로 저장하지 않는다", async mode => {
    const h = harness(); await ready(h); const gate = colorTestDeferred<Awaited<ReturnType<typeof processStoryColorAiDepth>>>(); h.processDepth.mockImplementationOnce(() => gate.promise);
    const running = h.manager.start([await layeredInput()], true); await vi.waitFor(() => expect(h.processDepth).toHaveBeenCalledTimes(1)); const job = first(h);
    await h.manager.start([await layeredInput(161)], true); expect(h.api.region).toHaveBeenCalledTimes(1);
    if (mode === "cancel") h.manager.cancel();
    else if (mode === "input-aba") h.session.input += 2;
    else { h.session.actor = "other"; h.session.auth++; h.session.actor = h.scope.ownerId; h.session.auth++; }
    gate.resolve({ id: "late", type: "result", result: colorTestResult(job.snapshot) }); await running;
    expect(first(h).result).toBeNull(); expect((await h.storage.load(h.scope))[0]?.result).toBeNull(); expect(h.api.region).toHaveBeenCalledTimes(1);
  });
  it("표시 조절 저장 실패는 새 view PNG를 복구하고 원래 composite·provider 원본을 바꾸지 않는다", async () => {
    const h = harness(); await ready(h); await h.manager.start([await layeredInput()], true); const original = first(h); if (!original.result) throw new Error("완료 결과 누락");
    const save = h.storage.save.bind(h.storage), spy = vi.spyOn(h.storage, "save").mockImplementation(async (...args) => { if (args[1].result?.view) throw new Error("view quota fixture"); return save(...args); });
    await h.manager.setLayerView(original.snapshot.id, storyColorLayerViews(original.result).map(layer => ({ ...layer, opacity: .5, visible: layer.role !== "highlight" })));
    const changed = first(h); expect(changed.persisted).toBe(false); expect(changed.result?.composite).toBe(original.result.composite); expect(changed.artifact).toBe(original.artifact);
    expect(changed.result?.view?.composite).not.toBe(original.result.composite); expect(readStoryColorRecovery(h.scope)[0]?.result?.view?.composite).toBe(changed.result?.view?.composite);
    h.manager.dispose(); spy.mockRestore(); const reopened = h.create(); await reopened.load(); expect(reopened.snapshot().jobs[0]?.result?.view?.composite).toBe(changed.result?.view?.composite);
    await reopened.retry(original.snapshot.id, false); expect(reopened.snapshot().jobs[0]?.persisted).toBe(true); expect(readStoryColorRecovery(h.scope)).toEqual([]); expect(h.api.region).toHaveBeenCalledTimes(1); expect(h.processDepth).toHaveBeenCalledTimes(1);
    expect((await h.storage.load(h.scope))[0]?.result?.view?.layers.every(layer => layer.opacity === 128 / 255)).toBe(true);
  });
});
