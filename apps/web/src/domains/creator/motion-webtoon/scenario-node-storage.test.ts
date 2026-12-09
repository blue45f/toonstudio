// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TONE_STYLE_PROFILES } from "@toonstudio/contracts/scenario-node-pipeline";

import {
  createScenarioNodeStorage, defaultScenarioGraph, ScenarioDraftConflictError,
  type SavedScenarioDraft,
} from "./scenario-node-storage";
import { readLegacyScenarioDraftForImport, readLegacyScenarioTonesForImport } from "./scenario-node-legacy-import";
import { createScenarioStorageFixture, scenarioDocumentKey, scenarioRowKey } from "./__fixtures__/scenario-node-storage-fixture";

const draft = (title = "보존 원고"): SavedScenarioDraft => ({
  version: 1, graph: { ...defaultScenarioGraph(), title }, revision: 3, dirty: true, writerId: "first-tab",
});
const tone = () => {
  const first = DEFAULT_TONE_STYLE_PROFILES[0];
  if (!first) throw new Error("기본 문체 프로필이 필요해요.");
  return { ...first, id: "custom-tone-a" };
};
const draftRow = (actor: string, id: string) => scenarioRowKey("studio-scenario-documents", scenarioDocumentKey(actor, id));
beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe("Scenario SQLite 원고 권위", () => {
  it("계정·작품을 분리하고 정상 읽기와 저장은 이전 browser KV를 찾거나 쓰지 않는다", async () => {
    const { storage } = createScenarioStorageFixture();
    const source = draft();
    const legacy = JSON.stringify(source);
    localStorage.setItem("ts_scenario_node_graph_doc", legacy);
    localStorage.setItem("ts_scenario_node_graph_doc:actor%3Aa", legacy);
    const read = vi.spyOn(Storage.prototype, "getItem");
    const write = vi.spyOn(Storage.prototype, "setItem");
    const receipt = await storage.saveDraft("actor:a", source, 0);
    expect(receipt.storageRevision).toBe(1);
    expect((await storage.loadDraft("actor:a")).draft).toEqual(source);
    expect((await storage.loadDraft("actor:b")).storageRevision).toBe(0);
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    read.mockRestore();
    expect(localStorage.getItem("ts_scenario_node_graph_doc")).toBe(legacy);
    expect((await storage.loadDraft(null)).storageRevision).toBe(0);
    await expect(storage.saveDraft("", source, 0)).rejects.toThrow();
  });

  it("같은 계정의 다른 작품을 보존하며 최신 포인터만 갱신한다", async () => {
    const { storage } = createScenarioStorageFixture();
    const first = draft("첫 작품"), second = draft("둘째 작품");
    await Promise.all([storage.saveDraft("a", first, 0), storage.saveDraft("a", second, 0)]);
    expect((await storage.loadDraft("a", first.graph.projectId)).draft).toEqual(first);
    expect((await storage.loadDraft("a", second.graph.projectId)).draft).toEqual(second);
    expect((await storage.loadDraft("a")).draft.graph.projectId).toBe(second.graph.projectId);
  });

  it("손상된 SQLite 원본은 읽기·claim·저장 모두 실패하며 덮어쓰지 않는다", async () => {
    const { storage, rows } = createScenarioStorageFixture();
    const source = draft(), key = draftRow("a", source.graph.projectId);
    rows.set(key, "{unreadable-original");
    await expect(storage.loadDraft("a", source.graph.projectId)).rejects.toThrow();
    await expect(storage.claimDraft("a", { draft: source, storageRevision: 0, warning: null }, "new-tab")).rejects.toThrow();
    await expect(storage.saveDraft("a", source, 0)).rejects.toThrow();
    expect(rows.get(key)).toBe("{unreadable-original");
  });

  it("과대 원본과 읽기 실패는 기본 샘플로 조용히 덮지 않는다", async () => {
    const { storage, rows, database } = createScenarioStorageFixture();
    const source = draft(), key = draftRow("a", source.graph.projectId);
    rows.set(key, "x".repeat(2_201_001));
    await expect(storage.loadDraft("a", source.graph.projectId)).rejects.toThrow();
    await expect(storage.saveDraft("a", source, 0)).rejects.toThrow();
    expect(rows.get(key)?.length).toBe(2_201_001);
    database.kvGet.mockRejectedValue(new Error("read failed"));
    await expect(storage.saveDraft("a", source, 0)).rejects.toThrow("read failed");
    expect(database.kvSet).not.toHaveBeenCalled();
  });

  it("저장 공간 실패에서는 이전 정상 원고를 유지한다", async () => {
    const { storage, database } = createScenarioStorageFixture();
    const original = draft();
    await storage.saveDraft("a", original, 0);
    database.kvSet.mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    await expect(storage.saveDraft("a", { ...original, graph: { ...original.graph, title: "새 편집" } }, 1)).rejects.toThrow();
    expect((await storage.loadDraft("a")).draft).toEqual(original);
  });

  it("commit 뒤 응답만 실패한 경우 실제 후보가 확인돼야 영수증을 반환한다", async () => {
    const { storage, database, rows } = createScenarioStorageFixture();
    const source = draft();
    database.kvSet.mockImplementationOnce(async (namespace, key, value) => {
      rows.set(scenarioRowKey(namespace, key), value);
      throw new Error("reply lost after commit");
    });
    expect((await storage.saveDraft("a", source, 0)).storageRevision).toBe(1);
    expect((await storage.loadDraft("a")).draft).toEqual(source);
  });

  it("쓰기 후 확인 읽기도 실패하면 저장 성공을 반환하지 않는다", async () => {
    const { storage, database, rows } = createScenarioStorageFixture();
    const source = draft();
    database.kvSet.mockImplementationOnce(async (namespace, key, value) => {
      rows.set(scenarioRowKey(namespace, key), value);
      database.kvGet.mockRejectedValueOnce(new Error("confirmation unavailable"));
      throw new Error("reply lost");
    });
    await expect(storage.saveDraft("a", source, 0)).rejects.toThrow("confirmation unavailable");
    expect(rows.has(draftRow("a", source.graph.projectId))).toBe(true);
  });

  it("recent 갱신 실패는 문서 영수증의 경고로 남기고 이전 작품을 지우지 않는다", async () => {
    const { storage, database, rows } = createScenarioStorageFixture();
    const first = draft("첫 작품");
    await storage.saveDraft("a", first, 0);
    const second = draft("둘째 작품");
    database.kvSet.mockImplementation(async (namespace, key, value) => {
      if (namespace === "studio-scenario-recent") throw new Error("recent unavailable");
      rows.set(scenarioRowKey(namespace, key), value);
    });
    const receipt = await storage.saveDraft("a", second, 0);
    expect(receipt.warning).toContain("최근");
    expect((await storage.loadDraft("a", second.graph.projectId)).draft).toEqual(second);
    expect((await storage.loadDraft("a")).draft).toEqual(first);
  });

  it("같은 서버 revision이어도 오래된 기기 generation의 편집을 거절한다", async () => {
    const { storage } = createScenarioStorageFixture();
    const source = draft();
    await storage.saveDraft("a", source, 0);
    const newer = { ...source, graph: { ...source.graph, title: "새 편집" } };
    await storage.saveDraft("a", newer, 1);
    await expect(storage.saveDraft("a", source, 1)).rejects.toBeInstanceOf(ScenarioDraftConflictError);
    expect((await storage.loadDraft("a")).draft).toEqual(newer);
  });

  it("더 낮은 서버 revision은 최신 기기 generation을 알아도 덮지 못한다", async () => {
    const { storage } = createScenarioStorageFixture();
    const source = draft();
    await storage.saveDraft("a", source, 0);
    await expect(storage.saveDraft("a", { ...source, revision: 2 }, 1)).rejects.toBeInstanceOf(ScenarioDraftConflictError);
    expect((await storage.loadDraft("a")).draft).toEqual(source);
  });

  it.each([true, false])("다른 writer는 dirty=%s 또는 동일 graph라도 소유권을 자동 인수하지 않는다", async (dirty) => {
    const { storage } = createScenarioStorageFixture();
    const source = { ...draft(), dirty };
    await storage.saveDraft("a", source, 0);
    await expect(storage.saveDraft("a", { ...source, writerId: "other-tab" }, 1)).rejects.toBeInstanceOf(ScenarioDraftConflictError);
    const { writerId: _writer, ...withoutWriter } = source;
    await expect(storage.saveDraft("a", withoutWriter, 1)).rejects.toBeInstanceOf(ScenarioDraftConflictError);
    expect((await storage.loadDraft("a")).draft).toEqual(source);
  });

  it("정확히 읽은 원고를 claim한 뒤에만 새 writer가 저장하고 이전 writer는 재기준화할 수 없다", async () => {
    const { storage } = createScenarioStorageFixture();
    const source = draft();
    await storage.saveDraft("a", source, 0);
    const loaded = await storage.loadDraft("a");
    const claimed = await storage.claimDraft("a", loaded, "reopened-tab");
    expect(claimed.storageRevision).toBe(2);
    await expect(storage.saveDraft("a", source, 2)).rejects.toBeInstanceOf(ScenarioDraftConflictError);
    await expect(storage.claimDraft("a", loaded, "stale-tab")).rejects.toBeInstanceOf(ScenarioDraftConflictError);
    const edited = { ...claimed.draft, graph: { ...claimed.draft.graph, title: "다시 연 편집" } };
    await storage.saveDraft("a", edited, 2);
    expect((await storage.loadDraft("a")).draft).toEqual(edited);
  });

  it("잘못된 revision과 문서 범위는 쓰기 전에 거절한다", async () => {
    const { storage, rows } = createScenarioStorageFixture();
    const source = draft();
    await storage.saveDraft("a", source, 0);
    await expect(storage.saveDraft("a", { ...source, revision: NaN }, 1)).rejects.toThrow();
    const other = draft("다른 작품");
    rows.set(draftRow("a", source.graph.projectId), JSON.stringify({ version: 1, storageRevision: 1, draft: other }));
    await expect(storage.loadDraft("a", source.graph.projectId)).rejects.toThrow(/범위/u);
    await expect(storage.saveDraft("a", source, 1)).rejects.toThrow();
    expect(JSON.parse(rows.get(draftRow("a", source.graph.projectId)) ?? "{}").draft.graph.projectId).toBe(other.graph.projectId);
  });

  it.each(["imageDataUrl", "renderedImages", "videoBytes"])("원고 schema 밖의 media 필드 %s는 SQLite에 넣지 않는다", async (field) => {
    const { storage, rows, database } = createScenarioStorageFixture();
    const source = draft();
    const raw = JSON.stringify({ version: 1, storageRevision: 1, draft: {
      ...source, graph: { ...source.graph, [field]: "data:image/png;base64,AAAA" },
    } });
    const key = draftRow("a", source.graph.projectId);
    rows.set(key, raw);
    await expect(storage.loadDraft("a", source.graph.projectId)).rejects.toThrow();
    await expect(storage.saveDraft("a", source, 1)).rejects.toThrow();
    expect(database.kvSet).not.toHaveBeenCalled();
    expect(rows.get(key)).toBe(raw);
  });

  it("필수 actor 잠금이 없으면 읽기·쓰기를 시작하지 않는다", async () => {
    const fixture = createScenarioStorageFixture();
    const storage = createScenarioNodeStorage({ ...fixture.ports, runExclusive: async () => { throw new Error("locks unavailable"); } });
    await expect(storage.loadDraft("a")).rejects.toThrow("locks unavailable");
    await expect(storage.saveDraft("a", draft(), 0)).rejects.toThrow("locks unavailable");
    expect(fixture.database.kvGet).not.toHaveBeenCalled();
    expect(fixture.database.kvSet).not.toHaveBeenCalled();
  });
});

describe("명시적 이전 자료 가져오기", () => {
  it("계정별 원고는 사용자 읽기에서만 복원하며 원본·손상 백업·비구분 자료를 변경하지 않는다", () => {
    const source = draft();
    const raw = JSON.stringify(source);
    localStorage.setItem("ts_scenario_node_graph_doc:a", raw);
    localStorage.setItem("ts_scenario_node_graph_doc:a:unreadable", "{older-corrupt");
    localStorage.setItem("ts_scenario_node_graph_doc", "unscoped");
    const write = vi.spyOn(Storage.prototype, "setItem"), remove = vi.spyOn(Storage.prototype, "removeItem");
    expect(readLegacyScenarioDraftForImport("a")).toEqual(source);
    expect(readLegacyScenarioDraftForImport("b")).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(localStorage.getItem("ts_scenario_node_graph_doc:a")).toBe(raw);
    expect(localStorage.getItem("ts_scenario_node_graph_doc:a:unreadable")).toBe("{older-corrupt");
  });

  it("손상 또는 과대 legacy 원고는 쓰기 없이 거절한다", () => {
    for (const raw of ["{corrupt", "x".repeat(2_200_001)]) {
      localStorage.setItem("ts_scenario_node_graph_doc:a", raw);
      expect(() => readLegacyScenarioDraftForImport("a")).toThrow();
      expect(localStorage.getItem("ts_scenario_node_graph_doc:a")).toBe(raw);
    }
  });
});

describe("Scenario SQLite 문체 보관함", () => {
  it("계정을 분리하고 기본 preset과 동시 추가된 서로 다른 문체를 보존한다", async () => {
    const { storage } = createScenarioStorageFixture();
    const custom = tone(), another = { ...custom, id: "custom-tone-b" };
    await Promise.all([storage.saveTones("a", [custom]), storage.saveTones("a", [another])]);
    const loaded = await storage.loadTones("a");
    expect(loaded).toEqual([...DEFAULT_TONE_STYLE_PROFILES, custom, another]);
    expect(await storage.loadTones("b")).toEqual(DEFAULT_TONE_STYLE_PROFILES);
    expect(await storage.loadTones(null)).toEqual(DEFAULT_TONE_STYLE_PROFILES);
  });

  it("저장 실패나 손상된 보관함은 이전 정상값을 덮거나 성공으로 표시하지 않는다", async () => {
    const { storage, database, rows } = createScenarioStorageFixture();
    const custom = tone();
    await storage.saveTones("a", [custom]);
    const key = scenarioRowKey("studio-scenario-tones", "a"), before = rows.get(key);
    database.kvSet.mockRejectedValue(new Error("storage full"));
    await expect(storage.saveTones("a", [{ ...custom, id: "another" }])).rejects.toThrow();
    expect(rows.get(key)).toBe(before);
    rows.set(key, "{corrupt-tones");
    await expect(storage.loadTones("a")).rejects.toThrow();
    await expect(storage.saveTones("a", [custom])).rejects.toThrow();
    expect(rows.get(key)).toBe("{corrupt-tones");
  });

  it("escape 뒤 읽기 상한을 넘는 문체 묶음은 기존 자료를 보존하고 거절한다", async () => {
    const { storage, rows } = createScenarioStorageFixture();
    const custom = tone();
    await storage.saveTones("a", [custom]);
    const key = scenarioRowKey("studio-scenario-tones", "a"), before = rows.get(key);
    const oversized = Array.from({ length: 31 }, (_, index) => ({
      ...custom, id: String(index).padEnd(100, "\u0001"),
      fileName: "\u0001".repeat(116) + ".ton", labelKo: "\u0001".repeat(80),
      signatureDirectivesKo: "\u0001".repeat(600),
    }));
    expect(JSON.stringify([...oversized, custom]).length).toBeGreaterThan(128_000);
    await expect(storage.saveTones("a", oversized)).rejects.toThrow();
    expect(rows.get(key)).toBe(before);
  });

  it("이전 문체는 자동 탐색하지 않고 명시적 읽기와 SQLite 저장 후에도 원본을 보존한다", async () => {
    const { storage } = createScenarioStorageFixture();
    const custom = tone(), raw = JSON.stringify([custom]);
    localStorage.setItem("ts_scenario_custom_tone_profiles:a", raw);
    expect(await storage.loadTones("a")).toEqual(DEFAULT_TONE_STYLE_PROFILES);
    const legacy = readLegacyScenarioTonesForImport("a");
    expect(await storage.saveTones("a", legacy)).toContainEqual(custom);
    expect(localStorage.getItem("ts_scenario_custom_tone_profiles:a")).toBe(raw);
    expect(readLegacyScenarioTonesForImport("b")).toEqual([]);
  });
});
