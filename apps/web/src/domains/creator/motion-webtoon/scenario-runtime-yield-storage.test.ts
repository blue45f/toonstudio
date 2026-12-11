// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { deviceCompareAndSet, deviceRead, scenarioTestDatabase } from "./__tests__/scenario-device-database";
import { scenarioDeviceKey } from "./scenario-device-store";
import {
  clearScenarioRuntimeYieldEvents, computeScenarioRuntimeYieldSummary, loadScenarioRuntimeYieldEvents,
  recordScenarioRuntimeYieldEvent, type RecordScenarioRuntimeYieldInput, type ScenarioRuntimeYieldEvent,
} from "./scenario-runtime-yield-telemetry";

const namespace = "studio-scenario-runtime-yield";
const key = scenarioDeviceKey("author-a", "project-a");
const read = () => scenarioTestDatabase().kvGet(namespace, key);
const load = () => loadScenarioRuntimeYieldEvents("author-a", "project-a");

function input(overrides: Partial<RecordScenarioRuntimeYieldInput> = {}): RecordScenarioRuntimeYieldInput {
  return {
    actorId: "author-a", projectId: "project-a", kind: "comfy-conti", sceneNumber: 1,
    targetId: "cut-a", durationMs: 1200, adopted: true, failed: false,
    templateId: "controlnet-lineart", recordedAtIso: "2026-12-09T01:00:00.000Z",
    ...overrides,
  };
}

const valid: ScenarioRuntimeYieldEvent = {
  id: "stored", recordedAtIso: "2026-12-09T01:00:00.000Z", kind: "comfy-conti", sceneNumber: 1,
  targetId: "saved-cut", durationMs: 900, adopted: true, failed: false,
};

describe("제작 기록의 SQLite 저장과 원문 보존", () => {
  it("계정과 작품별로 격리하고 지정한 기록만 초기화한다", async () => {
    const first = await recordScenarioRuntimeYieldEvent(input());
    const other = await recordScenarioRuntimeYieldEvent(input({ actorId: "author-b" }));
    const project = await recordScenarioRuntimeYieldEvent(input({ projectId: "project-b" }));
    const guest = await recordScenarioRuntimeYieldEvent(input({ actorId: null }));
    expect(await read()).toBe(JSON.stringify([first]));
    expect(await load()).toEqual([first]);
    await clearScenarioRuntimeYieldEvents("author-a", "project-a");
    expect(await load()).toEqual([]);
    expect(await loadScenarioRuntimeYieldEvents("author-b", "project-a")).toEqual([other]);
    expect(await loadScenarioRuntimeYieldEvents("author-a", "project-b")).toEqual([project]);
    expect(await loadScenarioRuntimeYieldEvents(null, "project-a")).toEqual([guest]);
    expect(await loadScenarioRuntimeYieldEvents("guest", "project-a")).toEqual([]);
  });

  it("241번째 이벤트에서 최근 240건만 보관하고 같은 내용으로 집계한다", async () => {
    const entries = Array.from({ length: 240 }, (_, index) => ({ ...valid, id: String(index) }));
    expect(await scenarioTestDatabase().kvCompareAndSet(namespace, key, null, JSON.stringify(entries))).toBe(true);
    const latest = await recordScenarioRuntimeYieldEvent(input({ targetId: "latest" }));
    const expected = [...entries.slice(1), latest];
    expect(await read()).toBe(JSON.stringify(expected));
    const events = await load();
    expect(events).toEqual(expected);
    expect(computeScenarioRuntimeYieldSummary(events).totalEvents).toBe(240);
  });

  it.each(["quota", "conflict", "read"] as const)("%s 실패가 기존 기록을 덮지 않는다", async (reason) => {
    const first = await recordScenarioRuntimeYieldEvent(input());
    const raw = await read();
    const writes = deviceCompareAndSet.mock.calls.length;
    if (reason === "read") deviceRead.mockRejectedValueOnce(new Error("read blocked"));
    else if (reason === "quota") deviceCompareAndSet.mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
    else deviceCompareAndSet.mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValueOnce(false);
    await expect(recordScenarioRuntimeYieldEvent(input({ targetId: "unsaved" }))).rejects.toThrow();
    if (reason === "read") expect(deviceCompareAndSet).toHaveBeenCalledTimes(writes);
    expect(await read()).toBe(raw);
    expect(await load()).toEqual([first]);
  });

  it.each(['[{"id":', '{"events":[]}', '[{"id":"bad"}]', JSON.stringify([valid, { id: "bad" }])])(
    "깨진 원문 %s을 빈 목록으로 처리하지 않는다", async (raw) => {
      expect(await scenarioTestDatabase().kvCompareAndSet(namespace, key, null, raw)).toBe(true);
      await expect(load()).rejects.toThrow();
      await expect(recordScenarioRuntimeYieldEvent(input())).rejects.toThrow();
      expect(await read()).toBe(raw);
    },
  );
});
