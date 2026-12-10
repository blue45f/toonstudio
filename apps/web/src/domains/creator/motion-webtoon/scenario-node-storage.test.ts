// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TONE_STYLE_PROFILES } from "@toonstudio/contracts/scenario-node-pipeline";

import { deviceCompareAndSet, deviceRead, scenarioTestDatabase } from "./__tests__/scenario-device-database";
import { scenarioDeviceKey } from "./scenario-device-store";
import { claimScenarioDraft, defaultScenarioGraph, importLegacyScenarioDraft, importLegacyScenarioToneProfiles,
  loadSavedScenarioDraft, loadSavedToneProfiles, saveCustomToneProfile, saveScenarioDraft, type SavedScenarioDraft } from "./scenario-node-storage";

const namespace = "studio-scenario-node-drafts";
const key = (actor: string) => `ts_scenario_node_graph_doc:${encodeURIComponent(actor)}`;
const draft = (title = "보존 원고"): SavedScenarioDraft => ({ version: 1, graph: { ...defaultScenarioGraph(), title }, revision: 3, dirty: true });
const rawDraft = (actor: string) => scenarioTestDatabase().kvGet(namespace, scenarioDeviceKey(actor));
const receipt = async (actor = "a") => (await loadSavedScenarioDraft(actor)).receipt;
const tone = () => {
  const first = DEFAULT_TONE_STYLE_PROFILES[0];
  if (!first) throw new Error("기본 문체 프로필이 필요해요.");
  return { ...first, id: "custom-tone-a" };
};
beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe("Scenario 계정별 SQLite 원고 복구본", () => {
  it("원고와 revision을 계정별로 보존하고 비구분 저장본을 다른 계정으로 옮기지 않는다", async () => {
    const source = draft();
    localStorage.setItem("ts_scenario_node_graph_doc", JSON.stringify(source));
    expect(await saveScenarioDraft("actor:a", source)).toBe(true);
    expect(await loadSavedScenarioDraft("actor:a")).toEqual({ draft: source, warning: null,
      receipt: { actorId: "actor:a", raw: await rawDraft("actor:a"), current: expect.any(Function) } });
    expect((await loadSavedScenarioDraft("actor:b")).draft.graph.projectId).not.toBe(source.graph.projectId);
    expect(localStorage.getItem("ts_scenario_node_graph_doc")).toBe(JSON.stringify(source));
    expect(await saveScenarioDraft(null, source)).toBe(false);
  });

  it("첫 로드에서 이전 저장소를 읽거나 이관하지 않고 명시 가져오기만 원본을 복사한다", async () => {
    const source = draft("이전 기기 원고");
    localStorage.setItem(key("a"), JSON.stringify(source));
    const read = vi.spyOn(Storage.prototype, "getItem");
    const write = vi.spyOn(Storage.prototype, "setItem");
    const remove = vi.spyOn(Storage.prototype, "removeItem");
    expect((await loadSavedScenarioDraft("a")).draft.graph.title).not.toBe(source.graph.title);
    expect(read).not.toHaveBeenCalled();
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
    expect(await importLegacyScenarioDraft("a")).toBe(true);
    expect((await loadSavedScenarioDraft("a")).draft).toEqual(source);
    expect(await saveScenarioDraft("a", { ...source, graph: { ...source.graph, title: "새 원고" } }, undefined, await receipt())).toBe(true);
    expect(await importLegacyScenarioDraft("a")).toBe(false);
    expect(write).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
    expect(localStorage.getItem(key("a"))).toBe(JSON.stringify(source));
  });

  it("손상 원본과 새 원고를 한 CAS로 보존하고 이전 저장소는 변경하지 않는다", async () => {
    const corrupt = "{original-unreadable";
    localStorage.setItem(key("a"), corrupt);
    await importLegacyScenarioDraft("a");
    expect((await loadSavedScenarioDraft("a")).warning).toContain("보존");
    const replacement = draft("새 편집본");
    expect(await saveScenarioDraft("a", replacement, undefined, await receipt())).toBe(true);
    const raw = await rawDraft("a");
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw ?? "{}")).toMatchObject({ unreadableRaw: corrupt, draftRaw: JSON.stringify(replacement) });
    expect(localStorage.getItem(key("a"))).toBe(corrupt);
    expect(localStorage.getItem(key("a") + ":unreadable")).toBeNull();
    expect((await loadSavedScenarioDraft("a")).draft).toEqual(replacement);
  });

  it("이미 다른 손상 복구본이 있으면 두 번째 손상 원본도 덮어쓰지 않는다", async () => {
    localStorage.setItem(key("a") + ":unreadable", "first-unreadable-original");
    localStorage.setItem(key("a"), "second-unreadable-original");
    await importLegacyScenarioDraft("a");
    const before = await rawDraft("a");
    expect(await saveScenarioDraft("a", draft("현재 편집본"), undefined, await receipt())).toBe(false);
    expect(await rawDraft("a")).toBe(before);
    expect(localStorage.getItem(key("a"))).toBe("second-unreadable-original");
  });

  it("복구 사본 포함 원장 쓰기가 실패하면 손상 원본을 먼저 덮어쓰지 않는다", async () => {
    localStorage.setItem(key("a"), "unreadable-original");
    await importLegacyScenarioDraft("a");
    const before = await rawDraft("a");
    deviceCompareAndSet.mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
    expect(await saveScenarioDraft("a", draft(), undefined, await receipt())).toBe(false);
    expect(await rawDraft("a")).toBe(before);
  });

  it("정상 원고 저장 실패에서도 이전 정상 버전을 보존한다", async () => {
    const original = draft("이전 원고");
    expect(await saveScenarioDraft("a", original)).toBe(true);
    deviceCompareAndSet.mockRejectedValueOnce(new Error("write failed"));
    expect(await saveScenarioDraft("a", draft("새 원고"), undefined, await receipt())).toBe(false);
    expect((await loadSavedScenarioDraft("a")).draft).toEqual(original);
  });

  it("읽기 실패와 과대 이전 원문을 비어 있는 저장 성공으로 바꾸지 않는다", async () => {
    const oversized = "x".repeat(2_200_001);
    localStorage.setItem(key("a"), oversized);
    await expect(importLegacyScenarioDraft("a")).rejects.toThrow(/크기/u);
    expect(localStorage.getItem(key("a"))).toBe(oversized);
    deviceRead.mockRejectedValueOnce(new Error("read blocked"));
    await expect(loadSavedScenarioDraft("a")).rejects.toThrow("read blocked");
    deviceRead.mockRejectedValueOnce(new Error("read blocked"));
    expect(await saveScenarioDraft("a", draft())).toBe(false);
    expect(await rawDraft("a")).toBeNull();
  });

  it("같은 작품의 이전 서버 revision이 최신 복구본을 덮지 않는다", async () => {
    const newer = { ...draft("최근 편집"), revision: 4, writerId: "first-tab" };
    expect(await saveScenarioDraft("a", newer)).toBe(true);
    const stale = { ...newer, revision: 3, graph: { ...newer.graph, title: "오래된 탭 편집" } };
    expect(await saveScenarioDraft("a", stale, undefined, await receipt())).toBe(false);
    expect((await loadSavedScenarioDraft("a")).draft).toEqual(newer);
  });

  it("다른 writer는 clean 원고도 자동으로 덮지 않고 명시 인수 후에만 저장한다", async () => {
    const first = { ...draft("첫 탭 미저장 편집"), writerId: "first-tab" };
    const second = { ...first, writerId: "second-tab", graph: { ...first.graph, title: "둘째 탭 편집" } };
    expect(await saveScenarioDraft("a", first)).toBe(true);
    expect(await saveScenarioDraft("a", second, undefined, await receipt())).toBe(false);
    expect((await loadSavedScenarioDraft("a")).draft).toEqual(first);
    expect(await saveScenarioDraft("a", { ...first, dirty: false }, undefined, await receipt())).toBe(true);
    expect(await saveScenarioDraft("a", second, undefined, await receipt())).toBe(false);
    const clean = await loadSavedScenarioDraft("a");
    expect(await claimScenarioDraft("a", clean.draft, "second-tab", undefined, clean.receipt)).toBe(true);
    expect(await saveScenarioDraft("a", second, undefined, await receipt())).toBe(true);
  });

  it("읽었던 내용이 같은 탭만 복구본 소유를 인수한다", async () => {
    const original = { ...draft(), writerId: "previous-tab" };
    expect(await saveScenarioDraft("a", original)).toBe(true);
    expect(await claimScenarioDraft("a", original, "reopened-tab", undefined, await receipt())).toBe(true);
    expect((await loadSavedScenarioDraft("a")).draft).toEqual({ ...original, writerId: "reopened-tab" });
    const edited = { ...original, writerId: "reopened-tab", graph: { ...original.graph, title: "새 편집" } };
    await saveScenarioDraft("a", edited, undefined, await receipt());
    expect(await claimScenarioDraft("a", original, "stale-tab", undefined, await receipt())).toBe(false);
    expect((await loadSavedScenarioDraft("a")).draft).toEqual(edited);
  });

  it("복구본 인수의 저장 실패와 손상 원장을 그대로 보존한다", async () => {
    const original = { ...draft(), writerId: "previous-tab" };
    await saveScenarioDraft("a", original);
    deviceCompareAndSet.mockRejectedValueOnce(new Error("write failed"));
    expect(await claimScenarioDraft("a", original, "reopened-tab", undefined, await receipt())).toBe(false);
    expect((await loadSavedScenarioDraft("a")).draft).toEqual(original);
    await scenarioTestDatabase().kvSet(namespace, scenarioDeviceKey("a"), "{unreadable-ledger");
    expect(await claimScenarioDraft("a", original, "reopened-tab", undefined, await receipt())).toBe(false);
    expect(await rawDraft("a")).toBe("{unreadable-ledger");
  });

  it("잘못된 revision과 경쟁하는 두 쓰기에서 기존 원고와 단일 승자를 보존한다", async () => {
    const original = { ...draft(), writerId: "same-writer" };
    await saveScenarioDraft("a", original);
    await expect(saveScenarioDraft("a", { ...original, revision: NaN })).rejects.toThrow();
    const expected = await receipt();
    const outcomes = await Promise.all(["첫 편집", "둘째 편집"].map((title) =>
      saveScenarioDraft("a", { ...original, graph: { ...original.graph, title } }, undefined, expected)));
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect((await loadSavedScenarioDraft("a")).draft.graph.title).toBe(outcomes[0] ? "첫 편집" : "둘째 편집");
  });
});

describe("Scenario 개인 문체 저장", () => {
  it("개인 문체를 해당 계정에서만 복원하고 기본 프리셋을 보존한다", async () => {
    const custom = tone();
    const next = await saveCustomToneProfile(custom, "a");
    expect(next.some((item) => item.id === custom.id)).toBe(true);
    expect((await loadSavedToneProfiles("a")).some((item) => item.id === custom.id)).toBe(true);
    expect(await loadSavedToneProfiles("b")).toEqual(DEFAULT_TONE_STYLE_PROFILES);
    expect(await loadSavedToneProfiles(null)).toEqual(DEFAULT_TONE_STYLE_PROFILES);
  });

  it("이전 문체는 명시 가져오기만 읽고 SQLite 쓰기 실패는 성공으로 표시하지 않는다", async () => {
    const custom = tone();
    localStorage.setItem("ts_scenario_custom_tone_profiles:a", JSON.stringify([custom]));
    expect(await loadSavedToneProfiles("a")).toEqual(DEFAULT_TONE_STYLE_PROFILES);
    expect(await importLegacyScenarioToneProfiles("a")).toBe(true);
    const before = await loadSavedToneProfiles("a");
    deviceCompareAndSet.mockRejectedValueOnce(new Error("write failed"));
    await expect(saveCustomToneProfile({ ...custom, id: "another-tone" }, "a")).rejects.toThrow();
    expect(await loadSavedToneProfiles("a")).toEqual(before);
    expect(localStorage.getItem("ts_scenario_custom_tone_profiles:a")).toBe(JSON.stringify([custom]));
  });
});
