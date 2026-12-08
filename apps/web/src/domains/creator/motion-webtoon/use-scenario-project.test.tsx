// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScenarioNodeGraphDocument, ScenarioNodeProjectResponse } from "@toonstudio/contracts/scenario-node-pipeline";

import type { ScenarioNodeApiClient } from "./scenario-node-api";
import { ScenarioNodeApiError } from "./scenario-node-api";
import { defaultScenarioGraph, loadSavedScenarioDraft, saveScenarioDraft } from "./scenario-node-storage";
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
async function setup(actor: string | null = "a", api = apiFixture()) {
  const initialProps: { actor: string | null } = { actor };
  const hook = renderHook(({ actor: currentActor }) => useScenarioProject(currentActor, api), { initialProps });
  await act(async () => { await Promise.resolve(); });
  return { hook, api };
}
beforeEach(() => { localStorage.clear(); });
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
    act(() => { loading = hook.result.current.load("other-project"); });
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
    act(() => { hook.result.current.copy(); });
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
    expect(loadSavedScenarioDraft("a").draft.graph.title).toBe("A 계정 원고");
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
    hook.unmount();
    expect(api.save.mock.calls[0]?.[2]?.aborted).toBe(true);
    expect(loadSavedScenarioDraft("a").draft.graph.title).toBe("닫기 직전 편집");
    await act(async () => { pending.resolve(response(oldGraph, 9)); expect(await saving).toBe(false); });
    expect(loadSavedScenarioDraft("a").draft.revision).toBe(0);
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

  it("pagehide는 지연 저장 타이머 전에 최신 편집을 보관한다", async () => {
    vi.useFakeTimers();
    const { hook } = await setup();
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "페이지 종료 편집" }); });
    expect(localStorage.getItem("ts_scenario_node_graph_doc:a")).toBeNull();
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    expect(loadSavedScenarioDraft("a").draft.graph.title).toBe("페이지 종료 편집");
  });

  it("이전 탭에서 복원한 미저장 원고는 다시 열어 계속 편집할 수 있다", async () => {
    vi.useFakeTimers();
    const original = { version: 1 as const, graph: defaultScenarioGraph(), revision: 2, dirty: true, writerId: "11111111-1111-4111-8111-111111111111" };
    expect(saveScenarioDraft("a", original)).toBe(true);
    const { hook } = await setup();
    expect(hook.result.current.graph).toEqual(original.graph);
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "복구 후 이어 쓴 원고" }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });
    expect(loadSavedScenarioDraft("a").draft.graph.title).toBe("복구 후 이어 쓴 원고");
    expect(hook.result.current.localWarning).toBeNull();
  });

  it("자동 복구본 저장 실패는 현재 원고를 유지하고 보관 방법을 안내한다", async () => {
    vi.useFakeTimers();
    const original = { version: 1 as const, graph: defaultScenarioGraph(), revision: 2, dirty: false };
    saveScenarioDraft("a", original);
    const { hook } = await setup();
    const beforeQuotaFailure = loadSavedScenarioDraft("a").draft;
    expect(beforeQuotaFailure).toMatchObject(original);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "저장 공간 부족 편집" }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });
    expect(hook.result.current.graph.title).toBe("저장 공간 부족 편집");
    expect(hook.result.current.localWarning).toMatch(/저장.*못했/u);
    expect(hook.result.current.localWarning).toContain("JSON");
    expect(loadSavedScenarioDraft("a").draft).toEqual(beforeQuotaFailure);
  });
});
