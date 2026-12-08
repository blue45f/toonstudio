// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TONE_STYLE_PROFILES } from "@toonstudio/contracts/scenario-node-pipeline";

import { claimScenarioDraft, defaultScenarioGraph, loadSavedScenarioDraft, loadSavedToneProfiles, saveCustomToneProfile,
  saveScenarioDraft, type SavedScenarioDraft } from "./scenario-node-storage";

const key = (actor: string) => `ts_scenario_node_graph_doc:${encodeURIComponent(actor)}`;
const draft = (title = "보존 원고"): SavedScenarioDraft => ({ version: 1, graph: { ...defaultScenarioGraph(), title }, revision: 3, dirty: true });
const tone = () => {
  const first = DEFAULT_TONE_STYLE_PROFILES[0];
  if (!first) throw new Error("기본 문체 프로필이 필요해요.");
  return { ...first, id: "custom-tone-a" };
};
beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe("Scenario 계정별 로컬 원고 복구본", () => {
  it("원고와 revision을 계정별로 보존하고 과거 비구분 저장본은 다른 계정에 옮기지 않는다", () => {
    const source = draft();
    localStorage.setItem("ts_scenario_node_graph_doc", JSON.stringify(source));
    expect(saveScenarioDraft("actor:a", source)).toBe(true);
    expect(loadSavedScenarioDraft("actor:a")).toEqual({ draft: source, warning: null });
    expect(loadSavedScenarioDraft("actor:b").draft.graph.projectId).not.toBe(source.graph.projectId);
    expect(localStorage.getItem("ts_scenario_node_graph_doc")).toBe(JSON.stringify(source));
    expect(saveScenarioDraft(null, source)).toBe(false);
  });

  it("손상된 원본을 읽을 때 변경하지 않고 편집본 저장 전에 복구 사본을 만든다", () => {
    const corrupt = "{original-unreadable";
    localStorage.setItem(key("a"), corrupt);
    expect(loadSavedScenarioDraft("a").warning).toContain("보존");
    expect(localStorage.getItem(key("a"))).toBe(corrupt);
    const replacement = draft("새 편집본");
    expect(saveScenarioDraft("a", replacement)).toBe(true);
    expect(localStorage.getItem(key("a") + ":unreadable")).toBe(corrupt);
    expect(loadSavedScenarioDraft("a").draft).toEqual(replacement);
  });

  it("이미 다른 손상 복구본이 있으면 두 번째 손상 원본도 덮어쓰지 않는다", () => {
    localStorage.setItem(key("a") + ":unreadable", "first-unreadable-original");
    localStorage.setItem(key("a"), "second-unreadable-original");
    expect(saveScenarioDraft("a", draft("현재 편집본"))).toBe(false);
    expect(localStorage.getItem(key("a"))).toBe("second-unreadable-original");
    expect(localStorage.getItem(key("a") + ":unreadable")).toBe("first-unreadable-original");
  });

  it("백업 공간이 부족하면 손상 원본을 먼저 덮어쓰지 않는다", () => {
    localStorage.setItem(key("a"), "unreadable-original");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    expect(saveScenarioDraft("a", draft())).toBe(false);
    expect(localStorage.getItem(key("a"))).toBe("unreadable-original");
  });

  it("정상 원고 저장의 quota 실패에서도 이전 정상 버전을 보존한다", () => {
    const original = draft("이전 원고");
    expect(saveScenarioDraft("a", original)).toBe(true);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    expect(saveScenarioDraft("a", draft("새 원고"))).toBe(false);
    expect(loadSavedScenarioDraft("a").draft).toEqual(original);
  });

  it("저장소 읽기 실패와 과대 원본을 기본값으로 조용히 덮지 않는다", () => {
    const oversized = "x".repeat(2_200_001);
    localStorage.setItem(key("a"), oversized);
    expect(loadSavedScenarioDraft("a").warning).toBeTruthy();
    expect(localStorage.getItem(key("a"))).toBe(oversized);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("blocked", "SecurityError"); });
    expect(loadSavedScenarioDraft("a").warning).toBeTruthy();
    expect(saveScenarioDraft("a", draft())).toBe(false);
  });

  it("같은 작품의 이전 서버 revision이 더 최신 로컬 복구본을 덮지 않는다", () => {
    const newer = { ...draft("최근 편집"), revision: 4, writerId: "11111111-1111-4111-8111-111111111111" };
    expect(saveScenarioDraft("a", newer)).toBe(true);
    const stale = { ...newer, revision: 3, graph: { ...newer.graph, title: "오래된 탭 편집" } };
    expect(saveScenarioDraft("a", stale)).toBe(false);
    expect(loadSavedScenarioDraft("a").draft).toEqual(newer);
  });

  it("다른 writer는 저장되지 않은 복구본을 덮지 않고 clean 원고만 이어 저장한다", () => {
    const first = { ...draft("첫 탭 미저장 편집"), writerId: "11111111-1111-4111-8111-111111111111" };
    const second = { ...first, writerId: "22222222-2222-4222-8222-222222222222", graph: { ...first.graph, title: "둘째 탭 편집" } };
    expect(saveScenarioDraft("a", first)).toBe(true);
    expect(saveScenarioDraft("a", second)).toBe(false);
    expect(loadSavedScenarioDraft("a").draft).toEqual(first);
    expect(saveScenarioDraft("a", { ...first, dirty: false })).toBe(true);
    expect(saveScenarioDraft("a", second)).toBe(true);
    expect(loadSavedScenarioDraft("a").draft).toEqual(second);
  });

  it("다시 여는 탭은 읽었던 내용이 같을 때만 복구본 소유를 인수한다", () => {
    const original = { ...draft(), writerId: "previous-tab" };
    expect(saveScenarioDraft("a", original)).toBe(true);
    expect(claimScenarioDraft("a", original, "reopened-tab")).toBe(true);
    expect(loadSavedScenarioDraft("a").draft).toEqual({ ...original, writerId: "reopened-tab" });
    const edited = { ...original, writerId: "reopened-tab", graph: { ...original.graph, title: "먼저 저장된 새 편집" } };
    expect(saveScenarioDraft("a", edited)).toBe(true);
    expect(claimScenarioDraft("a", original, "stale-tab")).toBe(false);
    expect(loadSavedScenarioDraft("a").draft).toEqual(edited);
  });

  it("복구본 인수 중 저장소 실패와 손상 원본은 그대로 보존한다", () => {
    const original = { ...draft(), writerId: "previous-tab" };
    expect(saveScenarioDraft("a", original)).toBe(true);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    expect(claimScenarioDraft("a", original, "reopened-tab")).toBe(false);
    expect(loadSavedScenarioDraft("a").draft).toEqual(original);
    vi.restoreAllMocks();
    localStorage.setItem(key("a"), "{unreadable-draft");
    expect(claimScenarioDraft("a", original, "reopened-tab")).toBe(false);
    expect(localStorage.getItem(key("a"))).toBe("{unreadable-draft");
  });

  it("잘못된 revision은 저장하지 않아 기존 원고를 유지한다", () => {
    const original = draft();
    saveScenarioDraft("a", original);
    expect(() => saveScenarioDraft("a", { ...original, revision: NaN })).toThrow();
    expect(loadSavedScenarioDraft("a").draft).toEqual(original);
  });
});

describe("Scenario 개인 문체 저장", () => {
  it("문체 프로필은 해당 계정에서만 복원하고 기본 프리셋을 보존한다", () => {
    const custom = tone();
    const next = saveCustomToneProfile(custom, "a");
    expect(next.some((item) => item.id === custom.id)).toBe(true);
    expect(loadSavedToneProfiles("a").some((item) => item.id === custom.id)).toBe(true);
    expect(loadSavedToneProfiles("b")).toEqual(DEFAULT_TONE_STYLE_PROFILES);
    expect(loadSavedToneProfiles(null)).toEqual(DEFAULT_TONE_STYLE_PROFILES);
  });

  it("문체 quota 실패는 성공으로 표시하지 않고 이전 프로필을 보존한다", () => {
    const custom = tone();
    saveCustomToneProfile(custom, "a");
    const before = localStorage.getItem("ts_scenario_custom_tone_profiles:a");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    expect(() => saveCustomToneProfile({ ...custom, id: "another-tone" }, "a")).toThrow(/저장/u);
    expect(localStorage.getItem("ts_scenario_custom_tone_profiles:a")).toBe(before);
  });
});
