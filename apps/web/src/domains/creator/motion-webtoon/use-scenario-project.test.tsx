// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScenarioNodeGraphDocument, ScenarioNodeProjectResponse } from "@toonstudio/contracts/scenario-node-pipeline";

import type { ScenarioNodeApiClient } from "./scenario-node-api";
import { ScenarioNodeApiError } from "./scenario-node-api";
import { defaultScenarioGraph, type ScenarioDraftSnapshot, type ScenarioNodeStorage } from "./scenario-node-storage";
import { createScenarioStorageFixture } from "./__fixtures__/scenario-node-storage-fixture";
import { useScenarioToneProfiles } from "./use-scenario-tone-profiles";
import { DEFAULT_TONE_STYLE_PROFILES } from "@toonstudio/contracts/scenario-node-pipeline";
import { useScenarioProject } from "./use-scenario-project";

vi.mock("@/shared/lib/store", () => ({ useApp: { getState: () => ({ sessionToken: null }) } }));
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("Promise 준비 전이에요."); };
  let reject: (reason: unknown) => void = () => { throw new Error("Promise 준비 전이에요."); };
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve: (value: T) => resolve(value), reject: (reason: unknown) => reject(reason) };
}
const response = (graph: ScenarioNodeGraphDocument, revision: number): ScenarioNodeProjectResponse => ({ graph, revision, updatedAtIso: "2026-12-08T09:00:00.000Z" });
function apiFixture() {
  const source = defaultScenarioGraph();
  return {
    list: vi.fn<ScenarioNodeApiClient["list"]>().mockResolvedValue({ projects: [] }),
    load: vi.fn<ScenarioNodeApiClient["load"]>().mockImplementation(async (id) => response({ ...source, projectId: id }, 1)),
    save: vi.fn<ScenarioNodeApiClient["save"]>().mockImplementation(async (graph, revision) => response(graph, revision + 1)),
  };
}
let fixture = createScenarioStorageFixture();
async function setup(actor: string | null = "a", api = apiFixture(), storage: ScenarioNodeStorage = fixture.storage) {
  const initialProps: { actor: string | null } = { actor };
  const hook = renderHook(({ actor: currentActor }) => useScenarioProject(currentActor, api, storage), { initialProps });
  await act(async () => { await Promise.resolve(); });
  return { hook, api };
}
beforeEach(() => { localStorage.clear(); fixture = createScenarioStorageFixture(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear(); });

describe("Scenario 원고의 비동기 보존 경계", () => {
  it("게스트는 로컬 편집을 유지하고 서버 목록·저장을 호출하지 않는다", async () => {
    const { hook, api } = await setup(null);
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "게스트 편집" }); });
    expect(hook.result.current.graph.title).toBe("게스트 편집");
    await act(async () => { expect(await hook.result.current.save()).toBe(false); });
    expect(api.list).not.toHaveBeenCalled(); expect(api.save).not.toHaveBeenCalled();
  });

  it("저장 중 중복 클릭은 요청을 추가하지 않고 완료 revision을 반영한다", async () => {
    const { hook, api } = await setup();
    const pending = deferred<ScenarioNodeProjectResponse>(); api.save.mockReturnValueOnce(pending.promise);
    const submitted = hook.result.current.graph;
    let first = Promise.resolve(false); let duplicate = Promise.resolve(false);
    act(() => { first = hook.result.current.save(); duplicate = hook.result.current.save(); });
    expect(hook.result.current.busy).toBe(true); expect(api.save).toHaveBeenCalledOnce();
    expect(await duplicate).toBe(false);
    await act(async () => { pending.resolve(response(submitted, 1)); expect(await first).toBe(true); });
    expect(hook.result.current.revision).toBe(1); expect(hook.result.current.dirty).toBe(false);
    expect(hook.result.current.busy).toBe(false);
  });

  it("저장 도중 새 편집은 보존하고 새 revision으로 다시 저장할 수 있다", async () => {
    const { hook, api } = await setup();
    const pending = deferred<ScenarioNodeProjectResponse>(); api.save.mockReturnValueOnce(pending.promise);
    const submitted = hook.result.current.graph; let saving = Promise.resolve(false);
    act(() => { saving = hook.result.current.save(); });
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "저장 중 새 편집" }); });
    await act(async () => { pending.resolve(response(submitted, 1)); await saving; });
    expect(hook.result.current.graph.title).toBe("저장 중 새 편집");
    expect(hook.result.current.revision).toBe(1); expect(hook.result.current.dirty).toBe(true);
    await act(async () => { expect(await hook.result.current.save()).toBe(true); });
    expect(api.save.mock.calls[1]?.[0].title).toBe("저장 중 새 편집");
    expect(api.save.mock.calls[1]?.[1]).toBe(1);
    expect(hook.result.current.dirty).toBe(false);
  });

  it("409 충돌은 현재 원고와 revision을 보존한다", async () => {
    const { hook, api } = await setup();
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "내 수정본" }); });
    const before = hook.result.current.graph;
    api.save.mockRejectedValueOnce(new ScenarioNodeApiError("충돌: 현재 원고 보존", 409));
    await act(async () => { expect(await hook.result.current.save()).toBe(false); });
    expect(hook.result.current.graph).toEqual(before); expect(hook.result.current.revision).toBe(0);
    expect(hook.result.current.dirty).toBe(true); expect(hook.result.current.error).toContain("충돌");
  });

  it("불러오는 동안 편집한 원고를 늦은 서버 응답이 덮어쓰지 않는다", async () => {
    const { hook, api } = await setup();
    const pending = deferred<ScenarioNodeProjectResponse>(); api.load.mockReturnValueOnce(pending.promise);
    let loading: Promise<ScenarioNodeGraphDocument | null> = Promise.resolve(null);
    await act(async () => { loading = hook.result.current.load("other-project"); await Promise.resolve(); });
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "불러오기 중 편집" }); });
    await act(async () => { pending.resolve(response({ ...defaultScenarioGraph(), projectId: "other-project" }, 8)); expect(await loading).toBeNull(); });
    expect(hook.result.current.graph.title).toBe("불러오기 중 편집");
    expect(hook.result.current.error).toContain("유지");
  });

  it("정상 불러오기는 실제 저장 revision과 원고를 복원한다", async () => {
    const { hook, api } = await setup();
    const graph = { ...defaultScenarioGraph(), projectId: "loaded-project", title: "서버 원고" };
    api.load.mockResolvedValueOnce(response(graph, 7));
    await act(async () => { expect(await hook.result.current.load(graph.projectId)).toEqual(graph); });
    expect(hook.result.current.graph).toEqual(graph); expect(hook.result.current.revision).toBe(7);
    expect(hook.result.current.dirty).toBe(false);
  });

  it("새 사본 생성 후 이전 작품의 저장 응답을 사본 revision에 섞지 않는다", async () => {
    const { hook, api } = await setup();
    const pending = deferred<ScenarioNodeProjectResponse>(); api.save.mockReturnValueOnce(pending.promise);
    const oldGraph = hook.result.current.graph; let saving = Promise.resolve(false);
    act(() => { saving = hook.result.current.save(); });
    await act(async () => { await hook.result.current.copy(); });
    const copyId = hook.result.current.graph.projectId;
    expect(copyId).not.toBe(oldGraph.projectId);
    await act(async () => { pending.resolve(response(oldGraph, 2)); expect(await saving).toBe(false); });
    expect(hook.result.current.graph.projectId).toBe(copyId); expect(hook.result.current.revision).toBe(0);
  });

  it("계정 전환은 이전 요청을 중단하고 이전 계정 편집본을 별도 보관한다", async () => {
    const { hook, api } = await setup();
    const pending = deferred<ScenarioNodeProjectResponse>(); api.save.mockReturnValueOnce(pending.promise);
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "A 계정 원고" }); });
    const oldGraph = hook.result.current.graph; let saving = Promise.resolve(false);
    act(() => { saving = hook.result.current.save(); });
    const oldSignal = api.save.mock.calls[0]?.[2];
    await act(async () => { hook.rerender({ actor: "b" }); });
    expect(oldSignal?.aborted).toBe(true);
    expect((await fixture.storage.loadDraft("a")).draft.graph.title).toBe("A 계정 원고");
    const newId = hook.result.current.graph.projectId;
    await act(async () => { pending.resolve(response(oldGraph, 5)); expect(await saving).toBe(false); });
    expect(hook.result.current.graph.projectId).toBe(newId); expect(hook.result.current.revision).toBe(0);
  });

  it("unmount는 최근 편집을 먼저 보관하고 늦은 저장 결과를 적용하지 않는다", async () => {
    const { hook, api } = await setup();
    const pending = deferred<ScenarioNodeProjectResponse>(); api.save.mockReturnValueOnce(pending.promise);
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "닫기 직전 편집" }); });
    const oldGraph = hook.result.current.graph; let saving = Promise.resolve(false);
    act(() => { saving = hook.result.current.save(); });
    await act(async () => { hook.unmount(); });
    expect(api.save.mock.calls[0]?.[2]?.aborted).toBe(true);
    expect((await fixture.storage.loadDraft("a")).draft.graph.title).toBe("닫기 직전 편집");
    await act(async () => { pending.resolve(response(oldGraph, 9)); expect(await saving).toBe(false); });
    expect((await fixture.storage.loadDraft("a")).draft.revision).toBe(0);
  });

  it("취소 직후 새 저장을 시작해도 이전 응답이 새 요청을 종료하지 않는다", async () => {
    const { hook, api } = await setup();
    const old = deferred<ScenarioNodeProjectResponse>(); const next = deferred<ScenarioNodeProjectResponse>();
    api.save.mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise);
    const graph = hook.result.current.graph; let first = Promise.resolve(false); let second = Promise.resolve(false);
    act(() => { first = hook.result.current.save(); });
    act(() => { hook.result.current.cancel(); });
    expect(hook.result.current.busy).toBe(false); expect(api.save.mock.calls[0]?.[2]?.aborted).toBe(true);
    act(() => { second = hook.result.current.save(); });
    await act(async () => { old.resolve(response(graph, 8)); expect(await first).toBe(false); });
    expect(hook.result.current.busy).toBe(true); expect(hook.result.current.revision).toBe(0);
    await act(async () => { next.resolve(response(graph, 1)); expect(await second).toBe(true); });
    expect(hook.result.current.busy).toBe(false); expect(hook.result.current.revision).toBe(1);
  });

  it("pagehide는 비동기 기기 저장을 시작하고 완료 후에만 최신 편집을 보관한다", async () => {
    vi.useFakeTimers();
    const { hook } = await setup();
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "페이지 종료 편집" }); });
    expect(localStorage.getItem("ts_scenario_node_graph_doc:a")).toBeNull();
    await act(async () => { window.dispatchEvent(new Event("pagehide")); });
    expect((await fixture.storage.loadDraft("a")).draft.graph.title).toBe("페이지 종료 편집");
  });

  it("이전 탭에서 복원한 미저장 원고는 다시 열어 계속 편집할 수 있다", async () => {
    vi.useFakeTimers();
    const original = { version: 1 as const, graph: defaultScenarioGraph(), revision: 2, dirty: true, writerId: "11111111-1111-4111-8111-111111111111" };
    expect((await fixture.storage.saveDraft("a", original, 0)).storageRevision).toBe(1);
    const { hook } = await setup();
    expect(hook.result.current.graph).toEqual(original.graph);
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "복구 후 이어 쓴 원고" }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });
    expect((await fixture.storage.loadDraft("a")).draft.graph.title).toBe("복구 후 이어 쓴 원고");
    expect(hook.result.current.localWarning).toBeNull();
  });

  it("자동 복구본 저장 실패는 현재 원고를 유지하고 보관 방법을 안내한다", async () => {
    vi.useFakeTimers();
    const original = { version: 1 as const, graph: defaultScenarioGraph(), revision: 2, dirty: false, writerId: "seed-tab" };
    await fixture.storage.saveDraft("a", original, 0);
    const { hook } = await setup();
    const beforeQuotaFailure = (await fixture.storage.loadDraft("a")).draft;
    expect(beforeQuotaFailure).toMatchObject({ graph: original.graph, revision: original.revision, dirty: original.dirty });
    fixture.database.kvSet.mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "저장 공간 부족 편집" }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });
    expect(hook.result.current.graph.title).toBe("저장 공간 부족 편집");
    expect(hook.result.current.localWarning).toMatch(/저장.*못했/u);
    expect(hook.result.current.localWarning).toContain("JSON");
    expect((await fixture.storage.loadDraft("a")).draft).toEqual(beforeQuotaFailure);
  });

  it("최초 읽기 실패의 재시도는 임시 샘플을 쓰지 않고 원래 최근 원고를 다시 읽는다", async () => {
    const original = { version: 1 as const, graph: { ...defaultScenarioGraph(), title: "원래 기기 원고" }, revision: 2, dirty: true, writerId: "previous-tab" };
    await fixture.storage.saveDraft("a", original, 0);
    vi.spyOn(fixture.storage, "loadDraft").mockRejectedValueOnce(new Error("temporary open failure"));
    const { hook } = await setup();
    expect(hook.result.current.localWarning).toContain("기기 원고");
    expect(hook.result.current.localWarning).not.toContain("temporary");
    const sampleId = hook.result.current.graph.projectId;
    await act(async () => { await hook.result.current.retryLocalStorage(); });
    expect(hook.result.current.graph).toEqual(original.graph);
    expect(hook.result.current.graph.projectId).not.toBe(sampleId);
    expect((await fixture.storage.loadDraft("a")).draft.graph).toEqual(original.graph);
    expect(fixture.rows.size).toBe(2);
  });

  it("초기 읽기 실패 뒤 편집한 원고는 기존 최근 원고와 자동 교체하지 않는다", async () => {
    const original = { version: 1 as const, graph: defaultScenarioGraph(), revision: 2, dirty: true, writerId: "previous-tab" };
    await fixture.storage.saveDraft("a", original, 0);
    vi.spyOn(fixture.storage, "loadDraft").mockRejectedValueOnce(new Error("temporary open failure"));
    const { hook } = await setup();
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "실패 중 메모리 편집" }); });
    await act(async () => { await hook.result.current.retryLocalStorage(); });
    expect(hook.result.current.graph.title).toBe("실패 중 메모리 편집");
    expect(hook.result.current.localWarning).toContain("다른 최근 원고");
    expect((await fixture.storage.loadDraft("a")).draft.graph).toEqual(original.graph);
  });

  it("이전 원고 저장 실패 중 새 사본·서버 원고로 전환하지 않는다", async () => {
    const { hook, api } = await setup();
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "잃으면 안 되는 현재 편집" }); });
    const before = hook.result.current.graph;
    fixture.database.kvSet.mockRejectedValue(new Error("quota failure"));
    await act(async () => { expect(await hook.result.current.copy()).toBeNull(); });
    await act(async () => { expect(await hook.result.current.load("another-project")).toBeNull(); });
    expect(api.load).not.toHaveBeenCalled();
    expect(hook.result.current.graph).toEqual(before);
    expect(hook.result.current.localWarning).toContain("JSON");
    expect(hook.result.current.localWarning).not.toContain("quota failure");
    expect(hook.result.current.error).toContain("전환하지");
  });

  it("느린 hydration 중 공개 편집·저장·불러오기·사본을 차단하고 늦은 이전 actor 결과를 버린다", async () => {
    const delayed = deferred<ScenarioDraftSnapshot>();
    const storage: ScenarioNodeStorage = {
      ...fixture.storage,
      loadDraft: vi.fn(async (actorId, projectId) => actorId === "a" ? delayed.promise : fixture.storage.loadDraft(actorId, projectId)),
    };
    const api = apiFixture();
    const hook = renderHook(({ actor }) => useScenarioProject(actor, api, storage), { initialProps: { actor: "a" } });
    await act(async () => {
      expect(hook.result.current.edit({ ...hook.result.current.graph, title: "아직 읽기 중" })).toBe(false);
      expect(await hook.result.current.save()).toBe(false);
      expect(await hook.result.current.load("server-project")).toBeNull();
      expect(await hook.result.current.copy()).toBeNull();
    });
    expect(api.save).not.toHaveBeenCalled();
    expect(api.load).not.toHaveBeenCalled();
    await act(async () => { hook.rerender({ actor: "b" }); });
    const bId = hook.result.current.graph.projectId;
    await act(async () => { delayed.resolve({ draft: { version: 1, graph: defaultScenarioGraph(), revision: 9, dirty: false }, storageRevision: 1, warning: null }); });
    expect(hook.result.current.graph.projectId).toBe(bId);
    expect(hook.result.current.revision).toBe(0);
    expect(hook.result.current.importingLegacy).toBe(false);
  });

  it("이전 browser 원고는 명시적으로 가져올 때만 새 사본이 되고 원본은 그대로 남는다", async () => {
    const old = { version: 1 as const, graph: { ...defaultScenarioGraph(), title: "이전 기기 자료" }, revision: 7, dirty: true, writerId: "legacy-tab" };
    const raw = JSON.stringify(old);
    localStorage.setItem("ts_scenario_node_graph_doc:a", raw);
    const reads = vi.spyOn(Storage.prototype, "getItem");
    const { hook } = await setup();
    expect(reads).not.toHaveBeenCalled();
    await act(async () => { expect(await hook.result.current.importLegacyDraft()).not.toBeNull(); });
    expect(hook.result.current.graph.projectId).not.toBe(old.graph.projectId);
    expect(hook.result.current.graph.sourceText).toBe(old.graph.sourceText);
    expect(hook.result.current.revision).toBe(0);
    expect(hook.result.current.dirty).toBe(true);
    expect(hook.result.current.localSaved).toBe(true);
    expect(localStorage.getItem("ts_scenario_node_graph_doc:a")).toBe(raw);
    expect((await fixture.storage.loadDraft("a")).draft.graph).toEqual(hook.result.current.graph);
  });

  it("다른 탭이 claim한 뒤 재시도해도 이전 writer가 저장권을 되찾지 않는다", async () => {
    const { hook } = await setup();
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "첫 탭" }); });
    await act(async () => { await hook.result.current.retryLocalStorage(); });
    const loaded = await fixture.storage.loadDraft("a");
    const other = await fixture.storage.claimDraft("a", loaded, "other-tab");
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "오래된 탭의 추가 편집" }); });
    await act(async () => { await hook.result.current.retryLocalStorage(); });
    expect(hook.result.current.localWarning).toContain("다른 탭");
    expect((await fixture.storage.loadDraft("a")).draft).toEqual(other.draft);
  });

  it("새 세션에서 A→B→A를 명시적으로 열면 각 작품을 fresh claim해 이어 저장한다", async () => {
    const a = { version: 1 as const, graph: { ...defaultScenarioGraph(), title: "A 작품" }, revision: 2, dirty: false, writerId: "old-a-tab" };
    const b = { version: 1 as const, graph: { ...defaultScenarioGraph(), title: "B 작품" }, revision: 3, dirty: false, writerId: "old-b-tab" };
    await fixture.storage.saveDraft("a", b, 0);
    await fixture.storage.saveDraft("a", a, 0);
    const api = apiFixture();
    api.load.mockImplementation(async (id) => id === a.graph.projectId ? response(a.graph, 2) : response(b.graph, 3));
    const { hook } = await setup("a", api);
    expect(hook.result.current.graph).toEqual(a.graph);
    await act(async () => { expect(await hook.result.current.load(b.graph.projectId)).toEqual(b.graph); });
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "B 이어 쓰기" }); });
    await act(async () => { await hook.result.current.retryLocalStorage(); });
    expect((await fixture.storage.loadDraft("a", b.graph.projectId)).draft.graph.title).toBe("B 이어 쓰기");
    await act(async () => { expect(await hook.result.current.load(a.graph.projectId)).toEqual(a.graph); });
    await act(async () => { await hook.result.current.retryLocalStorage(); });
    expect(hook.result.current.localSaved).toBe(true);
    expect(hook.result.current.localWarning).toBeNull();
    expect((await fixture.storage.loadDraft("a", b.graph.projectId)).draft.graph.title).toBe("B 이어 쓰기");
  });

  it("서버 B가 기기의 미전송 B보다 오래됐으면 기기 원고를 열고 서버 응답으로 덮지 않는다", async () => {
    const serverB = { ...defaultScenarioGraph(), title: "서버 B" };
    const localB = { version: 1 as const, graph: { ...serverB, title: "기기의 미전송 B" }, revision: 5, dirty: true, writerId: "old-b-tab" };
    const a = { version: 1 as const, graph: defaultScenarioGraph(), revision: 2, dirty: false, writerId: "old-a-tab" };
    await fixture.storage.saveDraft("a", localB, 0);
    await fixture.storage.saveDraft("a", a, 0);
    const api = apiFixture(); api.load.mockResolvedValueOnce(response(serverB, 4));
    const { hook } = await setup("a", api);
    await act(async () => { expect(await hook.result.current.load(serverB.projectId)).toEqual(localB.graph); });
    expect(hook.result.current.revision).toBe(5);
    expect(hook.result.current.dirty).toBe(true);
    expect(hook.result.current.localSaved).toBe(true);
    expect(hook.result.current.localWarning).toContain("아직 전송하지 않은");
    expect((await fixture.storage.loadDraft("a", serverB.projectId)).draft.graph).toEqual(localB.graph);
  });

  it("실제 Worker 소유권 오류는 세션·다운로드 안내로 바꾸고 기술 원문을 노출하지 않는다", async () => {
    vi.spyOn(fixture.storage, "loadDraft").mockRejectedValueOnce(new Error("SqliteUnavailableError: DedicatedWorker ownership lock failed"));
    const { hook } = await setup();
    expect(hook.result.current.localWarning).toContain("다른 Studio 탭");
    expect(hook.result.current.localWarning).toContain("JSON");
    expect(hook.result.current.localWarning).not.toMatch(/Worker|SqliteUnavailableError|OPFS/u);
    expect(hook.result.current.localSaved).toBe(false);
  });

  it("다른 actor로 이동하면 진행 중 가져오기 표시를 초기화하고 이전 완료를 적용하지 않는다", async () => {
    const paused = deferred<void>();
    const originalSave = fixture.storage.saveDraft;
    const storage: ScenarioNodeStorage = {
      ...fixture.storage,
      saveDraft: async (actorId, draft, revision) => {
        const receipt = await originalSave(actorId, draft, revision);
        if (actorId === "a") await paused.promise;
        return receipt;
      },
    };
    const { hook } = await setup("a", apiFixture(), storage);
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "A 편집" }); });
    let importing: Promise<ScenarioNodeGraphDocument | null> = Promise.resolve(null);
    act(() => { importing = hook.result.current.importLegacyDraft(); });
    expect(hook.result.current.importingLegacy).toBe(true);
    await act(async () => { hook.rerender({ actor: "b" }); });
    expect(hook.result.current.importingLegacy).toBe(false);
    const bId = hook.result.current.graph.projectId;
    await act(async () => { paused.resolve(); expect(await importing).toBeNull(); });
    expect(hook.result.current.graph.projectId).toBe(bId);
  });
});

describe("Scenario 문체의 비동기 계정 경계", () => {
  it("늦은 이전 계정 문체를 새 계정에 표시하지 않는다", async () => {
    const delayed = deferred<readonly (typeof DEFAULT_TONE_STYLE_PROFILES)[number][]>();
    const storage: ScenarioNodeStorage = {
      ...fixture.storage,
      loadTones: async (actorId) => actorId === "a" ? delayed.promise : DEFAULT_TONE_STYLE_PROFILES,
    };
    const hook = renderHook(({ actor }) => useScenarioToneProfiles(actor, storage), { initialProps: { actor: "a" } });
    await act(async () => { hook.rerender({ actor: "b" }); });
    const first = DEFAULT_TONE_STYLE_PROFILES[0];
    if (!first) throw new Error("기본 문체가 없어요.");
    await act(async () => { delayed.resolve([{ ...first, id: "actor-a-custom" }]); });
    expect(hook.result.current.profiles).toEqual(DEFAULT_TONE_STYLE_PROFILES);
    expect(hook.result.current.loading).toBe(false);
  });

  it("legacy 문체 저장 실패는 성공 적용 없이 오류와 원본을 보존한다", async () => {
    const first = DEFAULT_TONE_STYLE_PROFILES[0];
    if (!first) throw new Error("기본 문체가 없어요.");
    const raw = JSON.stringify([{ ...first, id: "legacy-custom" }]);
    localStorage.setItem("ts_scenario_custom_tone_profiles:a", raw);
    const hook = renderHook(() => useScenarioToneProfiles("a", fixture.storage));
    await act(async () => { await Promise.resolve(); });
    fixture.database.kvSet.mockRejectedValue(new Error("tone store unavailable"));
    await act(async () => { expect(await hook.result.current.importLegacy()).toBe(false); });
    expect(hook.result.current.warning).toContain("기기 문체");
    expect(hook.result.current.warning).not.toContain("tone store unavailable");
    expect(hook.result.current.profiles).toEqual(DEFAULT_TONE_STYLE_PROFILES);
    expect(localStorage.getItem("ts_scenario_custom_tone_profiles:a")).toBe(raw);
  });
});
