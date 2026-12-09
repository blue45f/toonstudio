// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { deviceCompareAndSet, deviceRead, scenarioTestDatabase } from "./__tests__/scenario-device-database";
import { scenarioDeviceKey } from "./scenario-device-store";
import { DEFAULT_SCENARIO_RUNTIME_CONFIG, type ScenarioRuntimeConfig } from "./scenario-runtime-endpoint-client";
import { useScenarioRuntimeConfig } from "./use-scenario-runtime-config";

const namespace = "studio-scenario-runtime-config";
const initialAuth = (() => {
  const { userId, authGeneration, sessionToken } = useApp.getState();
  return { userId, authGeneration, sessionToken };
})();
const configured = (llmModel: string): ScenarioRuntimeConfig => ({ ...DEFAULT_SCENARIO_RUNTIME_CONFIG, llmModel });
const readStored = (actor = "actor-a") => scenarioTestDatabase().kvGet(namespace, scenarioDeviceKey(actor));
const seed = (config: ScenarioRuntimeConfig, actor = "actor-a") => scenarioTestDatabase().kvSet(namespace, scenarioDeviceKey(actor), JSON.stringify(config));

function deferred<T>() {
  let complete: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { complete = resolve; });
  return { promise, resolve(value: T) { if (!complete) throw new Error("대기 객체가 아직 준비되지 않았어요."); complete(value); } };
}
function authenticate(userId: string, generation: number): void {
  useApp.setState({ userId, authGeneration: generation, sessionToken: `synthetic-${userId}-${generation}` });
}
async function readyHook(actor = "actor-a") {
  const hook = renderHook(({ actorId }) => useScenarioRuntimeConfig(actorId), { initialProps: { actorId: actor } });
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  return hook;
}

beforeEach(() => { localStorage.clear(); authenticate("actor-a", initialAuth.authGeneration + 1); });
afterEach(() => { cleanup(); useApp.setState(initialAuth); vi.restoreAllMocks(); localStorage.clear(); });

describe("시나리오 연결 설정의 실제 기기 저장과 UI 수명", () => {
  it("게스트 입력은 현재 화면에서만 반영하며 기기 저장 성공을 반환하거나 SQLite에 쓰지 않는다", async () => {
    const hook = renderHook(() => useScenarioRuntimeConfig(null));
    await act(async () => { expect(await hook.result.current.updateConfig({ llmModel: "guest-current-input" })).toBe(false); });
    expect(hook.result.current.config.llmModel).toBe("guest-current-input");
    expect(hook.result.current.error).toContain("기기 저장은 완료되지 않았어요");
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
  });

  it("늦은 첫 복원 동안 편집·쓰기를 거절하고 복원한 값을 그대로 표시한다", async () => {
    const loaded = configured("saved-model");
    const pending = deferred<string | null>();
    deviceRead.mockImplementationOnce(() => pending.promise);
    const hook = renderHook(() => useScenarioRuntimeConfig("actor-a"));
    await waitFor(() => expect(deviceRead).toHaveBeenCalled());
    expect(hook.result.current.ready).toBe(false);
    await act(async () => { expect(await hook.result.current.updateConfig({ llmModel: "premature-edit" })).toBe(false); });
    expect(hook.result.current.config).toEqual(DEFAULT_SCENARIO_RUNTIME_CONFIG);
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
    await act(async () => { pending.resolve(JSON.stringify(loaded)); });
    expect(hook.result.current.ready).toBe(true);
    expect(hook.result.current.config).toEqual(loaded);
  });

  it("읽기 실패를 빈 저장 성공으로 바꾸지 않고 재시도 뒤 실제 저장본을 복원한다", async () => {
    const previous = configured("preserved-model");
    await seed(previous);
    deviceRead.mockRejectedValueOnce(new Error("unavailable"));
    const hook = renderHook(() => useScenarioRuntimeConfig("actor-a"));
    await waitFor(() => expect(hook.result.current.error).toContain("읽지 못했"));
    expect(hook.result.current.ready).toBe(false);
    await act(async () => { expect(await hook.result.current.updateConfig({ llmModel: "must-not-write" })).toBe(false); });
    expect(await readStored()).toBe(JSON.stringify(previous));
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
    act(() => { hook.result.current.retry(); });
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    expect(hook.result.current.config).toEqual(previous);
    expect(hook.result.current.error).toBe("");
  });

  it("실제 CAS 실패는 성공으로 알리지 않고 현재 입력과 이전 정본을 함께 보존한다", async () => {
    const previous = configured("previous-model");
    await seed(previous);
    const hook = await readyHook();
    deviceCompareAndSet.mockRejectedValueOnce(new Error("write failed"));
    await act(async () => { expect(await hook.result.current.updateConfig({ llmModel: "typed-model" })).toBe(false); });
    expect(hook.result.current.config.llmModel).toBe("typed-model");
    expect(hook.result.current.error).toContain("저장하지 못했");
    expect(await readStored()).toBe(JSON.stringify(previous));
  });

  it("앞선 저장 응답을 기다리는 동안 새 입력을 보존하고 순서대로 최신 설정을 저장한다", async () => {
    const hook = await readyHook();
    const ack = deferred<void>();
    deviceCompareAndSet.mockImplementationOnce(async (ns, key, expected, next) => {
      const saved = await scenarioTestDatabase().kvCompareAndSet(ns, key, expected, next);
      await ack.promise;
      return saved;
    });
    let first = Promise.resolve(false);
    let second = Promise.resolve(false);
    act(() => { first = hook.result.current.updateConfig({ llmModel: "first-model" }); });
    await waitFor(() => expect(deviceCompareAndSet).toHaveBeenCalledTimes(1));
    act(() => { second = hook.result.current.updateConfig({ comfyCheckpoint: "latest-checkpoint" }); });
    expect(hook.result.current.config).toMatchObject({ llmModel: "first-model", comfyCheckpoint: "latest-checkpoint" });
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(1);
    await act(async () => { ack.resolve(); expect(await first).toBe(true); expect(await second).toBe(true); });
    expect(JSON.parse(await readStored() ?? "{}")).toMatchObject({ llmModel: "first-model", comfyCheckpoint: "latest-checkpoint" });
    expect(hook.result.current.error).toBe("");
  });

  it("인증 A→B→A 뒤 첫 A의 늦은 복원과 이전 콜백을 현재 편집에 적용하지 않는다", async () => {
    await seed(configured("current-A"));
    await seed(configured("current-B"), "actor-b");
    const pending = deferred<string | null>();
    deviceRead.mockImplementationOnce(() => pending.promise);
    const hook = renderHook(({ actorId }) => useScenarioRuntimeConfig(actorId), { initialProps: { actorId: "actor-a" } });
    await waitFor(() => expect(deviceRead).toHaveBeenCalled());
    const obsoleteUpdate = hook.result.current.updateConfig;
    act(() => { authenticate("actor-b", initialAuth.authGeneration + 2); hook.rerender({ actorId: "actor-b" }); });
    await waitFor(() => expect(hook.result.current.config.llmModel).toBe("current-B"));
    act(() => { authenticate("actor-a", initialAuth.authGeneration + 3); hook.rerender({ actorId: "actor-a" }); });
    await waitFor(() => expect(hook.result.current.config.llmModel).toBe("current-A"));
    await act(async () => { expect(await hook.result.current.updateConfig({ llmModel: "new-A-edit" })).toBe(true); });
    const writes = deviceCompareAndSet.mock.calls.length;
    await act(async () => { pending.resolve(JSON.stringify(configured("stale-A"))); expect(await obsoleteUpdate({ llmModel: "old-callback" })).toBe(false); });
    expect(hook.result.current.config.llmModel).toBe("new-A-edit");
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(writes);
    expect(JSON.parse(await readStored() ?? "{}").llmModel).toBe("new-A-edit");
    expect(JSON.parse(await readStored("actor-b") ?? "{}").llmModel).toBe("current-B");
  });

  it("unmount 뒤 온 저장 응답을 새 화면의 성공이나 입력으로 반영하지 않는다", async () => {
    const first = await readyHook();
    const ack = deferred<void>();
    deviceCompareAndSet.mockImplementationOnce(async (ns, key, expected, next) => {
      const saved = await scenarioTestDatabase().kvCompareAndSet(ns, key, expected, next);
      await ack.promise;
      return saved;
    });
    let oldSave = Promise.resolve(false);
    act(() => { oldSave = first.result.current.updateConfig({ llmModel: "previous-screen" }); });
    await waitFor(() => expect(deviceCompareAndSet).toHaveBeenCalledTimes(1));
    first.unmount();
    const second = await readyHook();
    await act(async () => { expect(await second.result.current.updateConfig({ llmModel: "current-screen" })).toBe(true); });
    await act(async () => { ack.resolve(); expect(await oldSave).toBe(false); });
    expect(second.result.current.config.llmModel).toBe("current-screen");
    expect(second.result.current.error).toBe("");
    expect(JSON.parse(await readStored() ?? "{}").llmModel).toBe("current-screen");
  });

  it("이전 설정은 명시 가져오기에서만 복사하고 원본은 수정하거나 지우지 않는다", async () => {
    const legacy = configured("legacy-model");
    localStorage.setItem("ts_scenario_runtime_urls:actor-a", JSON.stringify(legacy));
    const read = vi.spyOn(Storage.prototype, "getItem");
    const write = vi.spyOn(Storage.prototype, "setItem");
    const remove = vi.spyOn(Storage.prototype, "removeItem");
    const hook = await readyHook();
    expect(hook.result.current.config).toEqual(DEFAULT_SCENARIO_RUNTIME_CONFIG);
    expect(read).not.toHaveBeenCalled();
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
    await act(async () => { await hook.result.current.importLegacy(); });
    expect(hook.result.current.config).toEqual(legacy);
    expect(await readStored()).toBe(JSON.stringify(legacy));
    expect(localStorage.getItem("ts_scenario_runtime_urls:actor-a")).toBe(JSON.stringify(legacy));
    expect(write).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  });

  it("기존 정본이나 현재 수정한 설정을 이전 데이터로 덮어쓰지 않는다", async () => {
    const previous = configured("canonical-model");
    await seed(previous);
    localStorage.setItem("ts_scenario_runtime_urls:actor-a", JSON.stringify(configured("legacy-model")));
    const read = vi.spyOn(Storage.prototype, "getItem");
    const hook = await readyHook();
    await act(async () => { await hook.result.current.importLegacy(); });
    expect(hook.result.current.config).toEqual(previous);
    expect(hook.result.current.error).toContain("이미 기기에 저장된");
    expect(read).not.toHaveBeenCalled();
    await act(async () => { expect(await hook.result.current.updateConfig({ llmModel: "manual-edit" })).toBe(true); });
    await act(async () => { await hook.result.current.importLegacy(); });
    expect(hook.result.current.config.llmModel).toBe("manual-edit");
    expect(hook.result.current.error).toContain("현재 수정한");
    expect(JSON.parse(await readStored() ?? "{}").llmModel).toBe("manual-edit");
  });

  it("가져오기 후 읽기 실패를 기본값 저장 허용으로 바꾸지 않고 재시도로 복원한다", async () => {
    const legacy = configured("preserved-import");
    localStorage.setItem("ts_scenario_runtime_urls:actor-a", JSON.stringify(legacy));
    const hook = await readyHook();
    deviceRead.mockImplementationOnce((ns, key) => scenarioTestDatabase().kvGet(ns, key)).mockRejectedValueOnce(new Error("readback failed"));
    await act(async () => { await hook.result.current.importLegacy(); });
    expect(hook.result.current.ready).toBe(false);
    expect(hook.result.current.error).toContain("readback failed");
    await act(async () => { expect(await hook.result.current.updateConfig({ llmModel: "must-not-overwrite" })).toBe(false); });
    expect(await readStored()).toBe(JSON.stringify(legacy));
    expect(localStorage.getItem("ts_scenario_runtime_urls:actor-a")).toBe(JSON.stringify(legacy));
    act(() => { hook.result.current.retry(); });
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    expect(hook.result.current.config).toEqual(legacy);
  });
});
