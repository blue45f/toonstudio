// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScenarioNodeGraphDocument, ScenarioNodeProjectResponse } from "@toonstudio/contracts/scenario-node-pipeline";

import { useApp } from "@/shared/lib/store";
import type { ScenarioNodeApiClient } from "./scenario-node-api";
import { ScenarioNodeApiError } from "./scenario-node-api";
import { defaultScenarioGraph, loadSavedScenarioDraft, saveScenarioDraft } from "./scenario-node-storage";
import { deviceCompareAndSet, deviceRead, scenarioTestDatabase } from "./__tests__/scenario-device-database";
import { useScenarioProject } from "./use-scenario-project";
import { listScenarioRecoveryCandidates, readScenarioRecoveryCandidate } from "./scenario-storage-recovery";
import * as scenarioStorageRecovery from "./scenario-storage-recovery";

const initialAuth = (() => {
  const { userId, authGeneration, sessionToken } = useApp.getState();
  return { userId, authGeneration, sessionToken };
})();
function authenticate(actor: string, generation: number): void {
  useApp.setState({ userId: actor, authGeneration: initialAuth.authGeneration + generation, sessionToken: `synthetic-${actor}-${generation}` });
}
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
  await waitFor(() => expect(hook.result.current.hydrating).toBe(false));
  return { hook, api };
}
async function storedTitle(actor: string): Promise<string | undefined> {
  const raw = await scenarioTestDatabase().kvGet("studio-scenario-node-drafts", JSON.stringify([actor]));
  if (raw === null) return undefined;
  return JSON.parse(JSON.parse(raw).draftRaw).graph.title;
}
beforeEach(() => { localStorage.clear(); authenticate("a", 1); });
afterEach(() => { cleanup(); useApp.setState(initialAuth); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear(); });

describe("Scenario 원고의 비동기 보존 경계", () => {
  it("둘째 탭이 인수한 뒤 첫 탭의 늦은 편집은 로컬에 유지하고 정본을 덮지 않는다", async () => {
    const original = { version: 1 as const, graph: defaultScenarioGraph(), revision: 3, dirty: false, writerId: "previous-tab" };
    await saveScenarioDraft("a", original);
    const first = await setup();
    const second = await setup();
    expect(first.hook.result.current.ready).toBe(true);
    expect(second.hook.result.current.ready).toBe(true);
    act(() => { first.hook.result.current.edit({ ...first.hook.result.current.graph, title: "첫 탭에 남을 미확정 편집" }); });
    await waitFor(() => expect(first.hook.result.current.localWarning).toMatch(/저장.*못했/u));
    expect(await storedTitle("a")).toBe(original.graph.title);
    act(() => { second.hook.result.current.edit({ ...second.hook.result.current.graph, title: "둘째 탭의 확정 편집" }); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("둘째 탭의 확정 편집"));
    expect(first.hook.result.current.graph.title).toBe("첫 탭에 남을 미확정 편집");
    expect(second.hook.result.current.localWarning).toBeNull();
  });

  it("시즌 전환은 선행 편집의 ACK를 기다리고 이전 원고와 마지막 회차를 각각 복구 사본으로 남긴다", async () => {
    const { hook } = await setup();
    const ack = deferred<void>();
    deviceCompareAndSet.mockImplementationOnce(async (namespace, key, expected, next) => {
      const saved = await scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next);
      await ack.promise;
      return saved;
    });
    const original = { ...hook.result.current.graph, title: "번들 직전 편집본" };
    const episode = { ...original, projectId: "season-episode-3", title: "장면이 달라진 3화" };
    act(() => { expect(hook.result.current.edit(original)).toBe(true); });
    await waitFor(async () => expect(await storedTitle("a")).toBe(original.title));
    let switching: Promise<boolean> | undefined;
    act(() => { switching = hook.result.current.applySeasonEpisode(episode); });
    expect(hook.result.current.switchingSeason).toBe(true);
    expect(hook.result.current.graph.title).toBe(original.title);
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(1);
    await act(async () => {
      expect(await hook.result.current.applySeasonEpisode(episode)).toBe(false);
      ack.resolve();
      expect(await switching).toBe(true);
    });
    expect(await storedTitle("a")).toBe(episode.title);
    await act(async () => { expect(await hook.result.current.applySeasonEpisode(original, { revision: 0, dirty: true })).toBe(true); });
    const first = await listScenarioRecoveryCandidates("a");
    const recovery = await listScenarioRecoveryCandidates("a", undefined, first.nextCursor);
    expect(recovery.items.map(item => item.title)).toEqual(expect.arrayContaining([original.title, episode.title]));
    hook.unmount();
    const reopened = await setup();
    expect(reopened.hook.result.current.graph).toEqual(original);
    expect(reopened.hook.result.current.dirty).toBe(true);
  });

  it("선행 저장 실패나 다른 탭의 인수 뒤에는 시즌 전환으로 현재 편집과 기기 원고를 덮지 않는다", async () => {
    const { hook } = await setup();
    const original = { ...hook.result.current.graph, title: "확인 전 원고" };
    const episode = { ...original, projectId: "season-episode-1", title: "1화" };
    deviceCompareAndSet.mockResolvedValueOnce(false);
    act(() => { expect(hook.result.current.edit(original)).toBe(true); });
    await act(async () => { expect(await hook.result.current.applySeasonEpisode(episode)).toBe(false); });
    expect(hook.result.current.graph).toEqual(original);
    expect(await storedTitle("a")).toBeUndefined();
    act(() => hook.result.current.retryLocal());
    await waitFor(async () => expect(await storedTitle("a")).toBe(original.title));
    const other = await setup();
    act(() => { other.hook.result.current.edit({ ...original, title: "다른 탭의 원고" }); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("다른 탭의 원고"));
    await act(async () => { expect(await hook.result.current.applySeasonEpisode(episode)).toBe(false); });
    expect(hook.result.current.graph).toEqual(original);
    expect(await storedTitle("a")).toBe("다른 탭의 원고");
  });

  it("계정 변경 도중 확인된 회차 전환은 새 계정에 적용하지 않는다", async () => {
    const { hook } = await setup();
    const read = deferred<void>();
    deviceRead.mockImplementationOnce(async (namespace, key) => {
      await read.promise;
      return scenarioTestDatabase().kvGet(namespace, key);
    });
    let switching: Promise<boolean> | undefined;
    act(() => { switching = hook.result.current.applySeasonEpisode({
      ...hook.result.current.graph, projectId: "season-episode-1", title: "A의 1화",
    }); });
    await waitFor(() => expect(hook.result.current.switchingSeason).toBe(true));
    hook.rerender({ actor: "b" });
    await act(async () => { read.resolve(); expect(await switching).toBe(false); });
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    expect(hook.result.current.switchingSeason).toBe(false);
    expect(hook.result.current.graph.title).not.toBe("A의 1화");
    expect(await storedTitle("b")).toBeUndefined();
  });

  it("게스트도 시즌 전환과 복원을 할 수 있으며 계정의 기기 원고·서버는 사용하지 않는다", async () => {
    const { hook, api } = await setup(null);
    const original = hook.result.current.graph;
    const episode = { ...original, projectId: "season-episode-3", title: "게스트 3화" };
    await act(async () => { expect(await hook.result.current.applySeasonEpisode(episode)).toBe(true); });
    await act(async () => { expect(await hook.result.current.applySeasonEpisode(original)).toBe(true); });
    expect(hook.result.current.graph).toEqual(original);
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
  });

  it("연속 편집은 같은 서버 revision에서 앞선 ACK의 영수증을 이어 받아 차례로 저장한다", async () => {
    const { hook } = await setup();
    const ack = deferred<void>();
    deviceCompareAndSet.mockImplementationOnce(async (namespace, key, expected, next) => {
      const saved = await scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next);
      await ack.promise; return saved;
    });
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "첫 큐 편집" }); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("첫 큐 편집"));
    act(() => {
      hook.result.current.edit({ ...hook.result.current.graph, title: "두 번째 큐 편집" });
      hook.result.current.edit({ ...hook.result.current.graph, title: "세 번째 큐 편집" });
    });
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(1);
    await act(async () => { ack.resolve(); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("세 번째 큐 편집"));
    await waitFor(() => expect(hook.result.current.localWarning).toBeNull());
    const raw = await scenarioTestDatabase().kvGet("studio-scenario-node-drafts", JSON.stringify(["a"]));
    expect(JSON.parse(raw ?? "{}").storageRevision).toBe(3);
    expect(hook.result.current.revision).toBe(0);
    const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("앞선 commit ACK만 유실돼도 제출했던 원고를 확인하여 뒤의 큐 편집을 저장한다", async () => {
    const { hook } = await setup();
    const ack = deferred<void>();
    deviceCompareAndSet.mockImplementationOnce(async (namespace, key, expected, next) => {
      await scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next);
      await ack.promise; throw new Error("commit acknowledgement lost");
    });
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "ACK가 유실될 첫 편집" }); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("ACK가 유실될 첫 편집"));
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "뒤에 대기한 최신 편집" }); });
    await act(async () => { ack.resolve(); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("뒤에 대기한 최신 편집"));
    expect(hook.result.current.localWarning).toBeNull();
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(2);
  });

  it("ACK 유실 뒤 확인 읽기도 실패하면 미확정 제출을 보관하고 다음 재시도에서 최신 큐 편집을 저장한다", async () => {
    const { hook } = await setup();
    const ack = deferred<void>();
    let readsAllowed = true;
    deviceRead.mockImplementation((namespace, key) => readsAllowed
      ? scenarioTestDatabase().kvGet(namespace, key) : Promise.reject(new Error("temporary read failure")));
    deviceCompareAndSet.mockImplementationOnce(async (namespace, key, expected, next) => {
      await scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next);
      await ack.promise; throw new Error("commit acknowledgement lost");
    });
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "확인이 필요한 첫 편집" }); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("확인이 필요한 첫 편집"));
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "메모리에 남은 최신 편집" }); });
    readsAllowed = false;
    await act(async () => { ack.resolve(); });
    await waitFor(() => expect(hook.result.current.localWarning).toMatch(/저장.*못했/u));
    expect(hook.result.current.graph.title).toBe("메모리에 남은 최신 편집");
    expect(await storedTitle("a")).toBe("확인이 필요한 첫 편집");
    readsAllowed = true;
    act(() => { hook.result.current.retryLocal(); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("메모리에 남은 최신 편집"));
    await waitFor(() => expect(hook.result.current.localWarning).toBeNull());
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(2);
    const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("저장 구조 충돌에서는 현재 원고를 보여 주되 편집을 멈추고 명시 복구 ACK 뒤 재개한다", async () => {
    const first = { version: 1 as const, graph: { ...defaultScenarioGraph(), title: "현재 보존 원고" }, revision: 4, dirty: true, writerId: "first" };
    const alternate = { ...first, graph: { ...defaultScenarioGraph(), title: "다른 저장 경로 원고" } };
    await saveScenarioDraft("a", first);
    await scenarioTestDatabase().kvSet("studio-scenario-documents", JSON.stringify(["a", alternate.graph.projectId]),
      JSON.stringify({ version: 1, storageRevision: 1, draft: alternate }));
    await scenarioTestDatabase().kvSet("studio-scenario-recent", "a", alternate.graph.projectId);
    const { hook, api } = await setup();
    expect(hook.result.current.graph).toEqual(first.graph);
    expect(hook.result.current.ready).toBe(false);
    act(() => { expect(hook.result.current.edit({ ...first.graph, title: "막혀야 하는 변경" })).toBe(false); });
    expect(hook.result.current.graph).toEqual(first.graph);
    await act(async () => { expect(await hook.result.current.save()).toBe(false); });
    expect(api.save).not.toHaveBeenCalled();
    const page = await listScenarioRecoveryCandidates("a");
    const candidate = page.items.find((item) => item.projectId === alternate.graph.projectId);
    if (!candidate) throw new Error("복구 후보가 필요해요.");
    const preview = await readScenarioRecoveryCandidate("a", candidate.id);
    await act(async () => { expect(await hook.result.current.restoreDevice(preview)).toEqual(alternate.graph); });
    expect(hook.result.current.ready).toBe(true);
    act(() => { expect(hook.result.current.edit({ ...alternate.graph, title: "복구 후 편집" })).toBe(true); });
    expect(hook.result.current.graph.title).toBe("복구 후 편집");
  });

  it("편집 가능한 원고에서 복구가 거절되면 다시 편집할 수 있다", async () => {
    const current = { version: 1 as const, graph: { ...defaultScenarioGraph(), title: "편집 중인 원고" }, revision: 2, dirty: true, writerId: "first" };
    await saveScenarioDraft("a", current);
    const { hook } = await setup();
    expect(hook.result.current.ready).toBe(true);
    expect(hook.result.current.graph.title).toBe("편집 중인 원고");
    const restore = vi.spyOn(scenarioStorageRecovery, "restoreScenarioRecoveryCandidate")
      .mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
    const preview = {
      candidate: { id: "quota", projectId: hook.result.current.graph.projectId, title: "복구 후보", readable: true, source: "recovery" as const },
      raw: "",
      draft: null,
      expectedActiveRaw: null,
      current: () => true,
    };
    await act(async () => { expect(await hook.result.current.restoreDevice(preview)).toBeNull(); });
    expect(restore).toHaveBeenCalledOnce();
    expect(hook.result.current.ready).toBe(true);
    act(() => { expect(hook.result.current.edit({ ...hook.result.current.graph, title: "복구 실패 뒤 편집" })).toBe(true); });
    expect(hook.result.current.graph.title).toBe("복구 실패 뒤 편집");
  });

  it("늦은 기기 복원 중 편집·저장을 받지 않고 A→B→A의 첫 응답을 거절한다", async () => {
    const pending = deferred<string | null>();
    deviceRead.mockImplementationOnce(() => pending.promise);
    const api = apiFixture();
    const hook = renderHook(({ actor }) => useScenarioProject(actor, api), { initialProps: { actor: "a" } });
    await waitFor(() => expect(deviceRead).toHaveBeenCalled());
    const before = hook.result.current.graph;
    act(() => { expect(hook.result.current.edit({ ...before, title: "복원 중 입력" })).toBe(false); });
    expect(hook.result.current.graph).toBe(before);
    await act(async () => { expect(await hook.result.current.save()).toBe(false); });
    expect(api.save).not.toHaveBeenCalled();
    await act(async () => { hook.rerender({ actor: "b" }); });
    await waitFor(() => expect(hook.result.current.hydrating).toBe(false));
    await act(async () => { hook.rerender({ actor: "a" }); });
    await waitFor(() => expect(hook.result.current.hydrating).toBe(false));
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "현재 A 편집" }); });
    const old = { version: 1, graph: { ...defaultScenarioGraph(), title: "이전 A 복원" }, revision: 1, dirty: false };
    await act(async () => { pending.resolve(JSON.stringify({ schemaVersion: 1, draftRaw: JSON.stringify(old), unreadableRaw: null })); });
    expect(hook.result.current.graph.title).toBe("현재 A 편집");
  });

  it("기기 ACK 전에는 창 닫기를 보호하고 실제 저장 실패에서도 본문을 보존한다", async () => {
    const { hook } = await setup();
    const pending = deferred<boolean>();
    deviceCompareAndSet.mockImplementationOnce(() => pending.promise);
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "아직 저장 중인 본문" }); });
    await waitFor(() => expect(deviceCompareAndSet).toHaveBeenCalled());
    const before = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(before);
    expect(before.defaultPrevented).toBe(true);
    await act(async () => { pending.resolve(false); });
    expect(hook.result.current.graph.title).toBe("아직 저장 중인 본문");
    expect(hook.result.current.localWarning).toMatch(/저장.*못했/u);
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(true);
  });

  it("A의 posted 저장만 A에 남기고 queued 편집은 다른 계정에 노출하지 않으며 A 복귀 때 복구한다", async () => {
    const { hook } = await setup();
    const ack = deferred<void>();
    deviceCompareAndSet.mockImplementationOnce(async (namespace, key, expected, next) => {
      const saved = await scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next);
      await ack.promise;
      return saved;
    });
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "A의 이미 전달한 편집" }); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("A의 이미 전달한 편집"));
    const staleEdit = hook.result.current.edit;
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "A만 볼 수 있는 미확정 본문" }); });
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(1);
    act(() => { authenticate("b", 2); hook.rerender({ actor: "b" }); });
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    expect(hook.result.current.graph.title).not.toContain("A만 볼 수");
    expect(hook.result.current.localWarning).toContain("다른 계정");
    expect(hook.result.current.localWarning).not.toContain("A만 볼 수");
    await act(async () => { ack.resolve(); });
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(1);
    expect(await storedTitle("a")).toBe("A의 이미 전달한 편집");
    expect(await storedTitle("b")).toBeUndefined();

    deviceCompareAndSet.mockRejectedValueOnce(new Error("일시적 쓰기 실패"));
    act(() => { authenticate("a", 3); hook.rerender({ actor: "a" }); });
    await waitFor(() => expect(hook.result.current.localWarning).toContain("저장을 완료하지 못했"));
    expect(hook.result.current.graph.title).toBe("A만 볼 수 있는 미확정 본문");
    expect(await storedTitle("a")).toBe("A의 이미 전달한 편집");
    const currentError = hook.result.current.error;
    act(() => { expect(staleEdit({ ...hook.result.current.graph, title: "이전 화면 콜백" })).toBe(false); });
    expect(hook.result.current.error).toBe(currentError);
    act(() => { hook.result.current.retryLocal(); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("A만 볼 수 있는 미확정 본문"));
    await waitFor(() => expect(hook.result.current.localWarning).toBeNull());
    expect((await loadSavedScenarioDraft("a")).draft.graph.title).toBe("A만 볼 수 있는 미확정 본문");
    const beforeUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(false);
  });

  it("같은 계정의 새 인증 세대에서도 미확정 본문을 보존하고 이전 세대 쓰기를 실행하지 않는다", async () => {
    const { hook } = await setup();
    const oldRead = deferred<string | null>();
    const readOldSnapshot = vi.fn(() => oldRead.promise);
    deviceRead.mockImplementationOnce(readOldSnapshot);
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "인증 갱신 중 편집본" }); });
    await waitFor(() => expect(readOldSnapshot).toHaveBeenCalledOnce());
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
    deviceCompareAndSet.mockRejectedValueOnce(new Error("기기 저장 불가"));
    act(() => { authenticate("a", 2); });
    await waitFor(() => expect(hook.result.current.localWarning).toContain("저장을 완료하지 못했"));
    expect(hook.result.current.graph.title).toBe("인증 갱신 중 편집본");
    await act(async () => { oldRead.resolve(null); });
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(1);
    expect(await storedTitle("a")).toBeUndefined();
    act(() => { hook.result.current.retryLocal(); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("인증 갱신 중 편집본"));
    expect((await loadSavedScenarioDraft("a")).draft.graph.title).toBe("인증 갱신 중 편집본");
  });

  it("기기 읽기 오류에서는 편집과 덮어쓰기를 막고 재시도로 실제 원고를 복원한다", async () => {
    const original = { version: 1 as const, graph: { ...defaultScenarioGraph(), title: "기기 정본 원고" }, revision: 2, dirty: true };
    expect(await saveScenarioDraft("a", original)).toBe(true);
    const writes = deviceCompareAndSet.mock.calls.length;
    deviceRead.mockRejectedValueOnce(new Error("읽기 연결 실패"));
    const { hook } = await setup();
    expect(hook.result.current.ready).toBe(false);
    expect(hook.result.current.localWarning).toContain("읽지 못해");
    act(() => { expect(hook.result.current.edit({ ...hook.result.current.graph, title: "덮어쓰기 금지" })).toBe(false); });
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(writes);
    expect(await storedTitle("a")).toBe("기기 정본 원고");
    act(() => { hook.result.current.retryLocal(); });
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    expect(hook.result.current.graph.title).toBe("기기 정본 원고");
    expect(hook.result.current.localWarning).toBeNull();
  });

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
    await waitFor(async () => expect(await storedTitle("a")).toBe("A 계정 원고"));
    const oldGraph = hook.result.current.graph; let saving = Promise.resolve(false);
    act(() => { saving = hook.result.current.save(); });
    const oldSignal = api.save.mock.calls[0]?.[2];
    await act(async () => { hook.rerender({ actor: "b" }); });
    expect(oldSignal?.aborted).toBe(true);
    expect((await loadSavedScenarioDraft("a")).draft.graph.title).toBe("A 계정 원고");
    const newId = hook.result.current.graph.projectId;
    await act(async () => { pending.resolve(response(oldGraph, 5)); expect(await saving).toBe(false); });
    expect(hook.result.current.graph.projectId).toBe(newId); expect(hook.result.current.revision).toBe(0);
  });

  it("unmount는 이미 저장 확인된 편집본을 보존하고 늦은 서버 결과를 적용하지 않는다", async () => {
    const { hook, api } = await setup();
    const pending = deferred<ScenarioNodeProjectResponse>(); api.save.mockReturnValueOnce(pending.promise);
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "닫기 직전 편집" }); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("닫기 직전 편집"));
    const oldGraph = hook.result.current.graph; let saving = Promise.resolve(false);
    act(() => { saving = hook.result.current.save(); });
    hook.unmount();
    expect(api.save.mock.calls[0]?.[2]?.aborted).toBe(true);
    expect((await loadSavedScenarioDraft("a")).draft.graph.title).toBe("닫기 직전 편집");
    await act(async () => { pending.resolve(response(oldGraph, 9)); expect(await saving).toBe(false); });
    expect((await loadSavedScenarioDraft("a")).draft.revision).toBe(0);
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

  it("pagehide도 같은 저장 큐를 요청하고 실제 ACK 뒤에 최신 편집을 읽는다", async () => {
    const { hook } = await setup();
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "페이지 종료 편집" }); });
    expect(localStorage.getItem("ts_scenario_node_graph_doc:a")).toBeNull();
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    await waitFor(async () => expect(await storedTitle("a")).toBe("페이지 종료 편집"));
  });

  it("이전 탭에서 복원한 미저장 원고는 다시 열어 계속 편집할 수 있다", async () => {
    const original = { version: 1 as const, graph: defaultScenarioGraph(), revision: 2, dirty: true, writerId: "11111111-1111-4111-8111-111111111111" };
    expect(await saveScenarioDraft("a", original)).toBe(true);
    const { hook } = await setup();
    expect(hook.result.current.graph).toEqual(original.graph);
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "복구 후 이어 쓴 원고" }); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect((await loadSavedScenarioDraft("a")).draft.graph.title).toBe("복구 후 이어 쓴 원고");
    expect(hook.result.current.localWarning).toBeNull();
  });

  it("자동 복구본 저장 실패는 현재 원고를 유지하고 보관 방법을 안내한다", async () => {
    const original = { version: 1 as const, graph: defaultScenarioGraph(), revision: 2, dirty: false };
    await saveScenarioDraft("a", original);
    const { hook } = await setup();
    const beforeQuotaFailure = (await loadSavedScenarioDraft("a")).draft;
    expect(beforeQuotaFailure).toMatchObject(original);
    deviceCompareAndSet.mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "저장 공간 부족 편집" }); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(hook.result.current.graph.title).toBe("저장 공간 부족 편집");
    expect(hook.result.current.localWarning).toMatch(/저장.*못했/u);
    expect(hook.result.current.localWarning).toContain("JSON");
    expect((await loadSavedScenarioDraft("a")).draft).toEqual(beforeQuotaFailure);
  });

  it("기기 저장 중에는 저장 중 상태를, 확인 뒤에는 저장됨 상태를 노출한다", async () => {
    const { hook } = await setup();
    expect(hook.result.current.localSaving).toBe(false);
    expect(hook.result.current.localSaved).toBe(false);
    const ack = deferred<void>();
    deviceCompareAndSet.mockImplementationOnce(async (namespace, key, expected, next) => {
      const saved = await scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next);
      await ack.promise;
      return saved;
    });
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "저장 중 본문" }); });
    await waitFor(() => expect(hook.result.current.localSaving).toBe(true));
    expect(hook.result.current.localSaved).toBe(false);
    await act(async () => { ack.resolve(); });
    await waitFor(() => expect(hook.result.current.localSaved).toBe(true));
    expect(hook.result.current.localSaving).toBe(false);
    expect(hook.result.current.localWarning).toBeNull();
    expect(await storedTitle("a")).toBe("저장 중 본문");
  });

  it("기기 저장이 실패하면 저장됨이 거짓이 되고 저장 중 표시가 꺼진다", async () => {
    const { hook } = await setup();
    deviceCompareAndSet.mockResolvedValueOnce(false);
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "저장 실패 본문" }); });
    await waitFor(() => expect(hook.result.current.localWarning).toMatch(/저장.*못했/u));
    expect(hook.result.current.localSaved).toBe(false);
    expect(hook.result.current.localSaving).toBe(false);
  });

  it("이미 기기에 저장된 원고를 열면 저장됨 상태를 노출한다", async () => {
    const original = { version: 1 as const, graph: defaultScenarioGraph(), revision: 2, dirty: false, writerId: "11111111-1111-4111-8111-111111111111" };
    expect(await saveScenarioDraft("a", original)).toBe(true);
    const { hook } = await setup();
    expect(hook.result.current.graph).toEqual(original.graph);
    expect(hook.result.current.localSaved).toBe(true);
    expect(hook.result.current.localSaving).toBe(false);
  });

  it("다른 탭이 저장소를 쓰는 중이면 내부 오류 대신 다른 탭 안내를 보여준다", async () => {
    const { hook } = await setup();
    deviceCompareAndSet.mockRejectedValueOnce(
      new Error("SqliteUnavailableError: DedicatedWorker ownership lock failed"));
    act(() => { hook.result.current.edit({ ...hook.result.current.graph, title: "경합 중 편집" }); });
    await waitFor(() => expect(hook.result.current.localWarning).toContain("다른 Studio 탭"));
    expect(hook.result.current.localWarning).not.toMatch(/Worker|SqliteUnavailableError|OPFS/u);
    expect(hook.result.current.localSaved).toBe(false);
    expect(hook.result.current.graph.title).toBe("경합 중 편집");
  });
});
