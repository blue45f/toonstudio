import { afterEach, describe, expect, it, vi } from "vitest";
import type { LayeredStageApiClient } from "../../generative/layered-stage-api";
import type { LayeredStageGenerationResponse } from "@toonstudio/contracts/layered-stage-pipeline";
import { createStoryColorManager } from "./story-color-manager";
import { readStoryColorRecovery, discardStoryColorRecovery } from "./story-color-recovery";
import type { StoryColorScope, StoryColorSnapshot } from "./story-color-model";
import { colorTestArtifact, colorTestInput, colorTestLineart, colorTestPrepared, colorTestResponse, colorTestResult, colorTestStorage, COLOR_TEST_STATUS } from "./story-color-test-fixtures";
import { storyColorBlobBase64 } from "./story-color-source";
import type { runStoryColorTask } from "./story-color-worker-client";

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => null, getAuthSessionRevision: () => 0 }));
vi.mock("../../generative/layered-stage-api", () => ({ createLayeredStageApiClient: () => { throw new Error("명시적 공급자 대역 없는 네트워크 금지"); } }));
const managers: ReturnType<typeof createStoryColorManager>[] = [], scopes: StoryColorScope[] = [];
afterEach(() => {
  for (const manager of managers.splice(0)) manager.dispose();
  for (const scope of scopes.splice(0)) for (const job of readStoryColorRecovery(scope)) discardStoryColorRecovery(scope, job.snapshot.id, true);
  vi.restoreAllMocks();
});
async function input(seed: number) {
  const image = colorTestLineart(); image.data[0] = seed;
  const value = await colorTestInput("ai", image); return { ...value, settings: { ...value.settings, carryFirstAi: true } };
}
function harness() {
  const saved = colorTestStorage(), scope = { ownerId: "first-reference-owner", projectId: crypto.randomUUID() }; scopes.push(scope);
  const session = { revision: 1 }, snapshots = new Map<string, StoryColorSnapshot>();
  const find = (id: string) => { const value = snapshots.get(id); if (!value) throw new Error("요청 fixture 누락"); return value; };
  // JPEG 캔버스 준비만 대역이다. 실제 PNG Blob bytes를 네 번째 참조에 넣고 원장의 exact body를 검사한다.
  const prepare = vi.fn(async (snapshot: StoryColorSnapshot) => {
    snapshots.set(snapshot.id, snapshot); const prepared = colorTestPrepared(snapshot), original = { contentType: "image/png" as const, base64: await storyColorBlobBase64(snapshot.source.blob) };
    const references = [original, original, original]; if (snapshot.firstAiReference) references.push({ contentType: "image/png", base64: await storyColorBlobBase64(snapshot.firstAiReference.blob) });
    return { ...prepared, body: { ...prepared.body, references }, firstAiReferenceSha256: snapshot.firstAiReference?.sha256 };
  });
  const api = { status: vi.fn<LayeredStageApiClient["status"]>(async () => COLOR_TEST_STATUS), region: vi.fn<LayeredStageApiClient["region"]>(async body => colorTestResponse(find(body.requestId))), job: vi.fn<LayeredStageApiClient["job"]>(async () => { throw new Error("GET fixture 없음"); }), character: vi.fn<LayeredStageApiClient["character"]>(async () => { throw new Error("캐릭터 새 생성 금지"); }) };
  const artifact = vi.fn(async (_response: LayeredStageGenerationResponse, prepared: ReturnType<typeof colorTestPrepared>) => colorTestArtifact(find(prepared.body.requestId)));
  const worker = vi.fn<typeof runStoryColorTask>(async task => {
    if (task.type !== "ai-result") throw new Error("AI 완료 픽셀 대역만 허용");
    return { id: crypto.randomUUID(), type: "result", result: colorTestResult(task.snapshot, task.artifact.sha256) };
  });
  const create = () => { const manager = createStoryColorManager(scope, { storage: saved.storage, api, prepare, artifact, worker, actor: () => scope.ownerId, authRevision: () => session.revision }); managers.push(manager); return manager; };
  return { ...saved, scope, session, snapshots, find, api, prepare, artifact, worker, create, manager: create() };
}
async function ready(h: ReturnType<typeof harness>) { await h.manager.load(); await h.manager.refreshStatus(); }

describe("첫 AI 완료 이미지의 실제 후속 참조와 요청 원장", () => {
  it("첫 완료 원본이 기기에 저장된 뒤 그 bytes를 네 번째 참조와 원장에 먼저 기록한다", async () => {
    const h = harness(); await ready(h); const originals = [await input(1), await input(2)];
    h.api.region.mockImplementation(async body => {
      const stored = await h.storage.load(h.scope), job = stored.find(value => value.snapshot.id === body.requestId); expect(job?.phase).toBe("uncertain"); expect(job?.request?.body).toEqual(body);
      if (body.references?.length === 4) {
        const first = stored.find(value => value.snapshot.id === job?.snapshot.firstAiJobId);
        expect(first).toMatchObject({ phase: "complete", persisted: true }); if (!first?.artifact) throw new Error("첫 실제 완료 원본 누락");
        expect(job?.snapshot.firstAiReference?.sha256).toBe(first.artifact.sha256);
        expect(body.references[3]?.base64).toBe(await storyColorBlobBase64(first.artifact.blob));
      }
      return colorTestResponse(h.find(body.requestId));
    });
    await h.manager.start(originals, true); expect(h.api.region.mock.calls.map(call => call[0].references?.length)).toEqual([3, 4]);
    const jobs = await h.storage.load(h.scope); expect(jobs.every(job => job.result && job.persisted)).toBe(true); expect(jobs.map(job => job.snapshot.source.sha256)).toEqual(originals.map(value => value.source.sha256));
  });
  it("첫 요청이 미확인이면 후속을 보내지 않으며 명시 복구 후 같은 후속 ID를 준비한다", async () => {
    const h = harness(); await ready(h); h.api.region.mockRejectedValueOnce(new Error("첫 응답 유실 fixture")); await h.manager.start([await input(1), await input(2)], true);
    const jobs = await h.storage.load(h.scope), first = jobs[0], second = jobs[1]; if (!first || !second) throw new Error("두 원본 누락");
    expect(h.api.region).toHaveBeenCalledTimes(1); expect(second.request).toBeNull(); expect(second.snapshot.firstAiReference).toBeUndefined(); expect(second.snapshot.firstAiJobId).toBe(first.snapshot.id);
    await h.manager.retry(first.snapshot.id, true); expect(h.api.region).toHaveBeenCalledTimes(2);
    await h.manager.retry(second.snapshot.id, true); expect(h.api.region).toHaveBeenCalledTimes(3); expect(h.api.region.mock.calls[2]?.[0].requestId).toBe(second.snapshot.id); expect(h.api.region.mock.calls[2]?.[0].references).toHaveLength(4);
  });
  it("첫 AI가 완료돼도 결과 저장 실패 중에는 후속 원본 전송을 막는다", async () => {
    const h = harness(); await ready(h); const save = h.storage.save.bind(h.storage);
    const spy = vi.spyOn(h.storage, "save").mockImplementation(async (...args) => { if (args[1].result) throw new Error("완료 저장 quota fixture"); return save(...args); });
    await h.manager.start([await input(1), await input(2)], true); expect(h.api.region).toHaveBeenCalledTimes(1);
    const jobs = h.manager.snapshot().jobs; expect(jobs[0]).toMatchObject({ phase: "complete", persisted: false }); expect(jobs[1]?.request).toBeNull();
    const first = jobs[0], second = jobs[1]; if (!first || !second) throw new Error("원본 누락"); spy.mockRestore();
    await h.manager.retry(first.snapshot.id, false); await h.manager.retry(second.snapshot.id, true); expect(h.api.region).toHaveBeenCalledTimes(2);
  });
  it("후속 응답 유실과 재접속에서도 새 POST를 자동으로 하지 않고 동일 네 참조를 재시도한다", async () => {
    const h = harness(); await ready(h); h.api.region.mockImplementation(async body => { if (body.references?.length === 4) throw new Error("후속 응답 유실 fixture"); return colorTestResponse(h.find(body.requestId)); });
    await h.manager.start([await input(1), await input(2)], true); const sent = h.api.region.mock.calls[1]?.[0]; if (!sent) throw new Error("후속 요청 누락");
    h.manager.dispose(); const reopened = h.create(); await reopened.load(); expect(h.api.region).toHaveBeenCalledTimes(2);
    h.api.region.mockImplementation(async body => colorTestResponse(h.find(body.requestId)));
    await reopened.retry(sent.requestId, true); expect(h.api.region.mock.calls[2]?.[0]).toEqual(sent); expect((await h.storage.load(h.scope))[1]?.result).toBeTruthy();
  });
  it("네 참조 원장 쓰기 실패와 계정 세대 변경은 후속 POST 전에 멈춘다", async () => {
    for (const kind of ["save", "session"] as const) {
      const h = harness(); await ready(h); const save = h.storage.save.bind(h.storage);
      vi.spyOn(h.storage, "save").mockImplementation(async (...args) => {
        if (args[1].snapshot.firstAiReference) { if (kind === "save") throw new Error("네 참조 저장 실패 fixture"); h.session.revision += 2; }
        return save(...args);
      });
      await h.manager.start([await input(1), await input(2)], true); expect(h.api.region).toHaveBeenCalledTimes(1);
      expect((await h.storage.load(h.scope))[1]?.request).toBeNull();
    }
  });
  it("참조 네 장 미지원이면 첫 유료 가능 요청도 시작하지 않는다", async () => {
    const h = harness(); h.api.status.mockResolvedValue({ ...COLOR_TEST_STATUS, references: { ...COLOR_TEST_STATUS.references, maxReferences: 3 } }); await ready(h);
    await h.manager.start([await input(1), await input(2)], true); expect(h.api.region).not.toHaveBeenCalled(); expect(h.manager.snapshot().error).toMatch(/참조 묶음/u);
  });
});
