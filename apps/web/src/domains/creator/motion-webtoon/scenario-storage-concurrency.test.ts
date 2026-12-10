// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useApp } from "@/shared/lib/store";
import { deviceCompareAndSet, scenarioTestDatabase } from "./__tests__/scenario-device-database";
import { claimScenarioDraft, defaultScenarioDraft, loadSavedScenarioDraft, saveScenarioDraft } from "./scenario-node-storage";
import { SCENARIO_DRAFT_NAMESPACE, SCENARIO_PROJECT_NAMESPACE, SCENARIO_RECENT_NAMESPACE } from "./scenario-storage-contract";
import { listScenarioRecoveryCandidates, readScenarioRecoveryCandidate, restoreScenarioRecoveryCandidate } from "./scenario-storage-recovery";

const initialAuth = (() => {
  const { userId, authGeneration, sessionToken } = useApp.getState();
  return { userId, authGeneration, sessionToken };
})();
const authenticate = (actor: string, generation: number) => useApp.setState({ userId: actor,
  authGeneration: initialAuth.authGeneration + generation, sessionToken: `synthetic-${actor}-${generation}` });
const manuscript = () => ({ ...defaultScenarioDraft(), writerId: "same-writer", revision: 7 });
const raw = (actor = "a") => scenarioTestDatabase().kvGet(SCENARIO_DRAFT_NAMESPACE, JSON.stringify([actor]));
const loaded = () => loadSavedScenarioDraft("a");
beforeEach(() => { authenticate("a", 1); });
afterEach(() => { useApp.setState(initialAuth); });

describe("시나리오 저장 영수증과 탭 소유권", () => {
  it("같은 writer와 서버 revision이어도 이전 영수증으로 늦게 도착한 저장을 거절한다", async () => {
    const original = manuscript();
    expect(await saveScenarioDraft("a", original)).toBe(true);
    const first = await loaded();
    const latest = { ...original, graph: { ...original.graph, title: "먼저 확정한 최신 편집" } };
    expect(await saveScenarioDraft("a", latest, undefined, first.receipt)).toBe(true);
    const committed = await raw();
    const stale = { ...original, graph: { ...original.graph, title: "뒤늦게 도착한 옛 편집" } };
    expect(await saveScenarioDraft("a", stale, undefined, first.receipt)).toBe(false);
    expect(await saveScenarioDraft("a", stale)).toBe(false);
    expect(await raw()).toBe(committed);
    expect((await loaded()).draft).toEqual(latest);
  });

  it("내용이 A→B→A로 돌아와도 증가한 storageRevision으로 이전 영수증을 거절한다", async () => {
    const original = manuscript();
    await saveScenarioDraft("a", original);
    const first = await loaded();
    const changed = { ...original, graph: { ...original.graph, title: "잠시 다른 내용" } };
    expect(await saveScenarioDraft("a", changed, undefined, first.receipt)).toBe(true);
    expect(await saveScenarioDraft("a", original, undefined, (await loaded()).receipt)).toBe(true);
    const restored = await raw();
    expect(JSON.parse(restored ?? "{}").storageRevision).toBe(3);
    expect(await saveScenarioDraft("a", changed, undefined, first.receipt)).toBe(false);
    expect(await raw()).toBe(restored);
  });

  it("내용이 같아도 다른 탭이 먼저 인수한 writer와 원장을 stale claim이 재인수하지 못한다", async () => {
    const original = manuscript();
    await saveScenarioDraft("a", original);
    const first = await loaded();
    expect(await claimScenarioDraft("a", original, "second-tab", undefined, first.receipt)).toBe(true);
    const owned = await raw();
    expect(await claimScenarioDraft("a", original, "stale-tab", undefined, first.receipt)).toBe(false);
    expect(await claimScenarioDraft("a", original, "stale-tab", undefined, (await loaded()).receipt)).toBe(false);
    expect(await saveScenarioDraft("a", { ...original, dirty: false }, undefined, (await loaded()).receipt)).toBe(false);
    expect(await raw()).toBe(owned);
  });

  it("다른 계정의 영수증과 인증 A→B→A 이전 영수증을 새 저장에 재사용하지 못한다", async () => {
    const original = manuscript();
    await saveScenarioDraft("a", original);
    const first = await loaded();
    const changed = { ...original, graph: { ...original.graph, title: "이전 인증의 편집" } };
    expect(await saveScenarioDraft("b", changed, undefined, first.receipt)).toBe(false);
    expect(await raw("b")).toBeNull();
    authenticate("b", 2); authenticate("a", 3);
    expect(await saveScenarioDraft("a", changed, undefined, first.receipt)).toBe(false);
    expect(await claimScenarioDraft("a", original, "new-tab", undefined, first.receipt)).toBe(false);
    expect((await loaded()).draft).toEqual(original);
  });

  it("commit ACK만 유실된 동일 원고 재시도는 새 쓰기 없이 확인하고 다른 편집은 거절한다", async () => {
    const original = manuscript();
    await saveScenarioDraft("a", original);
    const first = await loaded();
    const changed = { ...original, graph: { ...original.graph, title: "ACK가 유실된 편집" } };
    deviceCompareAndSet.mockImplementationOnce(async (namespace, key, expected, next) => {
      await scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next);
      throw new Error("ack lost");
    });
    expect(await saveScenarioDraft("a", changed, undefined, first.receipt)).toBe(false);
    const committed = await raw(); const writes = deviceCompareAndSet.mock.calls.length;
    expect(await saveScenarioDraft("a", changed, undefined, first.receipt)).toBe(true);
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(writes);
    expect(await raw()).toBe(committed);
    expect(await saveScenarioDraft("a", original, undefined, first.receipt)).toBe(false);
  });

  it("storageRevision 상한에서는 정본을 덮어쓰거나 revision을 순환시키지 않는다", async () => {
    const original = manuscript();
    const stored = JSON.stringify({ schemaVersion: 1, draftRaw: JSON.stringify(original), unreadableRaw: null,
      storageRevision: Number.MAX_SAFE_INTEGER - 1 });
    await scenarioTestDatabase().kvSet(SCENARIO_DRAFT_NAMESPACE, JSON.stringify(["a"]), stored);
    const first = await loaded();
    expect(await saveScenarioDraft("a", { ...original, dirty: false }, undefined, first.receipt)).toBe(false);
    expect(await claimScenarioDraft("a", original, "new-tab", undefined, first.receipt)).toBe(false);
    expect(await raw()).toBe(stored);
  });
});

describe("다른 저장 형식과 복구 미리보기의 세대", () => {
  it("원본 본문이 같아도 프로젝트 envelope의 storageRevision만 바뀌면 저장을 멈춘다", async () => {
    const original = manuscript();
    const key = JSON.stringify(["a", original.graph.projectId]);
    const source = JSON.stringify({ version: 1, storageRevision: 31, draft: original });
    await scenarioTestDatabase().kvSet(SCENARIO_PROJECT_NAMESPACE, key, source);
    await scenarioTestDatabase().kvSet(SCENARIO_RECENT_NAMESPACE, "a", original.graph.projectId);
    const first = await loaded(); const canonical = await raw();
    const revised = JSON.stringify({ version: 1, storageRevision: 32, draft: original });
    await scenarioTestDatabase().kvSet(SCENARIO_PROJECT_NAMESPACE, key, revised);
    expect(await saveScenarioDraft("a", { ...original, dirty: false }, undefined, first.receipt)).toBe(false);
    expect((await loaded()).blocked).toBe(true);
    expect(await raw()).toBe(canonical);
    expect(await scenarioTestDatabase().kvGet(SCENARIO_PROJECT_NAMESPACE, key)).toBe(revised);
  });

  it("인증 A→B→A 이후에는 이전 미리보기로 직접 복구 API를 호출해도 거절한다", async () => {
    const original = manuscript();
    await saveScenarioDraft("a", original);
    const [candidate] = (await listScenarioRecoveryCandidates("a")).items;
    if (!candidate) throw new Error("현재 원고의 복구 후보가 필요해요.");
    const preview = await readScenarioRecoveryCandidate("a", candidate.id); const before = await raw();
    authenticate("b", 2); authenticate("a", 3);
    await expect(restoreScenarioRecoveryCandidate("a", preview, "restorer")).rejects.toThrow(/계정/u);
    expect(await raw()).toBe(before);
  });

  it("현재 원고가 A→B→A로 돌아온 뒤에도 이전 복구 미리보기는 정본을 교체하지 않는다", async () => {
    const original = manuscript();
    await saveScenarioDraft("a", original);
    const [candidate] = (await listScenarioRecoveryCandidates("a")).items;
    if (!candidate) throw new Error("복구 후보가 필요해요.");
    const preview = await readScenarioRecoveryCandidate("a", candidate.id);
    expect(await saveScenarioDraft("a", { ...original, dirty: false }, undefined, (await loaded()).receipt)).toBe(true);
    expect(await saveScenarioDraft("a", original, undefined, (await loaded()).receipt)).toBe(true);
    const before = await raw();
    await expect(restoreScenarioRecoveryCandidate("a", preview, "restorer")).rejects.toThrow(/현재 원고/u);
    expect(await raw()).toBe(before);
  });
});
