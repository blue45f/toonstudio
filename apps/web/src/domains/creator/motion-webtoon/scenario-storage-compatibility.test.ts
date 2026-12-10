// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { DEFAULT_TONE_STYLE_PROFILES } from "@toonstudio/contracts/scenario-node-pipeline";
import { requireStudioEnumerableKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { deviceCompareAndSet, scenarioTestDatabase } from "./__tests__/scenario-device-database";
import { scenarioDeviceKey } from "./scenario-device-store";
import { defaultScenarioDraft, loadSavedScenarioDraft, loadSavedToneProfiles, saveCustomToneProfile, saveScenarioDraft } from "./scenario-node-storage";
import {
  SCENARIO_DRAFT_NAMESPACE, SCENARIO_PROJECT_NAMESPACE, SCENARIO_RECENT_NAMESPACE, SCENARIO_RECOVERY_NAMESPACE,
  SCENARIO_TONE_NAMESPACE, SCENARIO_PROJECT_TONE_NAMESPACE, type SavedScenarioDraft,
} from "./scenario-storage-contract";
import { listScenarioRecoveryCandidates, readScenarioRecoveryCandidate, restoreScenarioRecoveryCandidate, type ScenarioRecoveryCandidate } from "./scenario-storage-recovery";

const draft = (title: string): SavedScenarioDraft => ({ ...defaultScenarioDraft(), revision: 7, writerId: "writer", graph: { ...defaultScenarioDraft().graph, title } });
const canonical = (actorId = "a") => scenarioTestDatabase().kvGet(SCENARIO_DRAFT_NAMESPACE, scenarioDeviceKey(actorId));
const receipt = async () => (await loadSavedScenarioDraft("a")).receipt;
async function putProject(actorId: string, manuscript: SavedScenarioDraft, recent = true, storageRevision = 3) {
  const raw = JSON.stringify({ version: 1, storageRevision, draft: manuscript });
  await scenarioTestDatabase().kvSet(SCENARIO_PROJECT_NAMESPACE, JSON.stringify([actorId, manuscript.graph.projectId]), raw);
  if (recent) await scenarioTestDatabase().kvSet(SCENARIO_RECENT_NAMESPACE, actorId, manuscript.graph.projectId);
  return raw;
}
async function candidates(actorId = "a"): Promise<ScenarioRecoveryCandidate[]> {
  const result: ScenarioRecoveryCandidate[] = [];
  let cursor: string | null = null;
  do {
    const page = await listScenarioRecoveryCandidates(actorId, undefined, cursor);
    result.push(...page.items); cursor = page.nextCursor;
  } while (cursor !== null);
  return result;
}
async function previewFor(projectId: string, source: ScenarioRecoveryCandidate["source"] = "project") {
  const item = (await candidates()).find((candidate) => candidate.projectId === projectId && candidate.source === source);
  if (!item) throw new Error("복구 후보가 필요해요.");
  return readScenarioRecoveryCandidate("a", item.id);
}
const tone = (id: string) => {
  const first = DEFAULT_TONE_STYLE_PROFILES[0];
  if (!first) throw new Error("문체 fixture가 필요해요.");
  return { ...first, id };
};

describe("서로 다른 시나리오 저장본의 비파괴 통합", () => {
  it("프로젝트별 원고를 처음 연결할 때 원문·revision을 남기고 재실행은 같은 원고를 유지한다", async () => {
    const source = draft("프로젝트 저장본");
    const raw = await putProject("a", source);
    const loaded = await loadSavedScenarioDraft("a");
    expect(loaded).toEqual({ draft: source, warning: null,
      receipt: { actorId: "a", raw: await canonical(), current: expect.any(Function) } });
    const first = await canonical();
    expect(await loadSavedScenarioDraft("a")).toEqual({ draft: source, warning: null,
      receipt: { actorId: "a", raw: first, current: expect.any(Function) } });
    expect(await canonical()).toBe(first);
    expect(await scenarioTestDatabase().kvGet(SCENARIO_PROJECT_NAMESPACE, JSON.stringify(["a", source.graph.projectId]))).toBe(raw);
    expect((await candidates()).filter((item) => item.source === "recovery")).toHaveLength(1);
  });

  it("양쪽 원고가 다르면 현재 원고를 표시하고 자동 저장을 중단한다", async () => {
    const current = draft("현재 원고");
    const alternate = draft("별도 원고");
    await saveScenarioDraft("a", current);
    const before = await canonical();
    const raw = await putProject("a", alternate);
    expect(await loadSavedScenarioDraft("a")).toMatchObject({ draft: current, blocked: true });
    expect(await saveScenarioDraft("a", { ...current, graph: { ...current.graph, title: "덮어쓰기" } }, undefined, await receipt())).toBe(false);
    expect(await canonical()).toBe(before);
    expect(await scenarioTestDatabase().kvGet(SCENARIO_PROJECT_NAMESPACE, JSON.stringify(["a", alternate.graph.projectId]))).toBe(raw);
  });

  it("양쪽 내용이 같아도 영수증 추가 전 canonical 원문을 불변 복구본으로 보존한다", async () => {
    const current = draft("같은 내용의 두 저장본");
    await saveScenarioDraft("a", current);
    const originalRaw = await canonical();
    await putProject("a", current);
    expect((await loadSavedScenarioDraft("a")).warning).toBeNull();
    expect(await canonical()).not.toBe(originalRaw);
    const copies = await requireStudioEnumerableKeyValueDatabase(scenarioTestDatabase()).kvList(SCENARIO_RECOVERY_NAMESPACE);
    expect(copies.map((copy) => JSON.parse(copy.value))).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceNamespace: SCENARIO_DRAFT_NAMESPACE, sourceRaw: originalRaw }),
    ]));
  });

  it("명시적으로 고른 원고만 CAS로 복구하고 교체 전 원고도 다시 열 수 있다", async () => {
    const current = draft("교체 전 원고");
    const alternate = draft("복구할 원고");
    await saveScenarioDraft("a", current);
    await putProject("a", alternate);
    const preview = await previewFor(alternate.graph.projectId);
    expect((await restoreScenarioRecoveryCandidate("a", preview, "restorer")).graph).toEqual(alternate.graph);
    expect(await loadSavedScenarioDraft("a")).toMatchObject({ draft: { graph: alternate.graph, writerId: "restorer" }, warning: null });
    const earlier = await previewFor(current.graph.projectId, "recovery");
    expect(earlier.draft).toEqual(current);
    expect((await restoreScenarioRecoveryCandidate("a", earlier, "restorer")).graph).toEqual(current.graph);
  });

  it("현재 원고를 선택해도 확인한 별도 원고를 보존하여 구형 writer의 후속 덮어쓰기에서 복구한다", async () => {
    const current = draft("선택할 현재 원고"); const alternate = draft("선택하지 않은 원본");
    await saveScenarioDraft("a", current); await putProject("a", alternate);
    await restoreScenarioRecoveryCandidate("a", await previewFor(current.graph.projectId, "current"), "restorer");
    await putProject("a", { ...alternate, graph: { ...alternate.graph, title: "구형 탭이 교체한 내용" } }, true, 4);
    expect((await loadSavedScenarioDraft("a")).blocked).toBe(true);
    const preserved = (await candidates()).find((item) => item.source === "recovery" && item.title === alternate.graph.title);
    if (!preserved) throw new Error("선택하지 않은 원본의 복구본이 필요해요.");
    expect((await readScenarioRecoveryCandidate("a", preserved.id)).draft).toEqual(alternate);
  });

  it("구형 writer가 새 원장을 unreadableRaw에 감싸도 새 원고를 별도로 찾아 복구한다", async () => {
    const first = draft("구형 화면의 원고");
    await putProject("a", first); await loadSavedScenarioDraft("a");
    const edited = { ...first, graph: { ...first.graph, title: "보존해야 하는 최신 원고" } };
    expect(await saveScenarioDraft("a", edited, undefined, await receipt())).toBe(true);
    const newLedgerRaw = await canonical();
    if (!newLedgerRaw) throw new Error("새 원장이 필요해요.");
    // 구형 saveScenarioDraft의 strict ledger 실패 후 보존/저장을 그대로 재현한다.
    const wrapper = JSON.stringify({ schemaVersion: 1, draftRaw: JSON.stringify(first), unreadableRaw: newLedgerRaw });
    await scenarioTestDatabase().kvSet(SCENARIO_DRAFT_NAMESPACE, scenarioDeviceKey("a"), wrapper);
    expect((await loadSavedScenarioDraft("a")).blocked).toBe(true);
    expect(await saveScenarioDraft("a", first, undefined, await receipt())).toBe(false);
    const nested = (await candidates()).find((item) => item.title === edited.graph.title);
    if (!nested) throw new Error("새 원고가 중첩 복구 후보에 있어야 해요.");
    const preview = await readScenarioRecoveryCandidate("a", nested.id);
    expect(preview.raw).toBe(newLedgerRaw); expect(preview.draft).toEqual(edited);
    await restoreScenarioRecoveryCandidate("a", preview, "restorer");
    expect((await loadSavedScenarioDraft("a")).draft.graph).toEqual(edited.graph);
    expect((await loadSavedScenarioDraft("a")).warning).toBeNull();
    const archives = await requireStudioEnumerableKeyValueDatabase(scenarioTestDatabase()).kvList(SCENARIO_RECOVERY_NAMESPACE);
    expect(archives.map((row) => JSON.parse(row.value).sourceRaw)).toContain(wrapper);
  });

  it("복구 확인 뒤 현재 원고가 바뀌면 최신 편집을 교체하지 않는다", async () => {
    const source = draft("원본");
    await putProject("a", source);
    await loadSavedScenarioDraft("a");
    const preview = await previewFor(source.graph.projectId);
    const edited = { ...source, graph: { ...source.graph, title: "확인 중 편집" } };
    expect(await saveScenarioDraft("a", edited, undefined, await receipt())).toBe(true);
    await expect(restoreScenarioRecoveryCandidate("a", preview, "restorer")).rejects.toThrow(/현재 원고/u);
    expect((await loadSavedScenarioDraft("a")).draft).toEqual(edited);
  });

  it("연결한 다른 저장본이 갱신되면 영수증의 원문 지문으로 감지한다", async () => {
    const source = draft("첫 원본");
    await putProject("a", source); await loadSavedScenarioDraft("a");
    const changed = { ...source, graph: { ...source.graph, title: "다른 탭 새 원본" } };
    await putProject("a", changed, true, 4);
    const before = await canonical();
    expect(await loadSavedScenarioDraft("a")).toMatchObject({ draft: source, blocked: true });
    expect(await saveScenarioDraft("a", source, undefined, await receipt())).toBe(false);
    expect(await canonical()).toBe(before);
  });

  it("최근 포인터가 없어도 모든 기기 작품을 찾고 선택한 작품만 복구한다", async () => {
    const first = draft("목록에만 있는 작품 1");
    const second = draft("목록에만 있는 작품 2");
    const firstRaw = await putProject("a", first, false);
    const secondRaw = await putProject("a", second, false);
    expect((await loadSavedScenarioDraft("a")).blocked).toBe(true);
    expect(await canonical()).toBeNull();
    expect((await candidates()).map((item) => item.projectId)).toEqual(expect.arrayContaining([first.graph.projectId, second.graph.projectId]));
    await restoreScenarioRecoveryCandidate("a", await previewFor(second.graph.projectId), "restorer");
    expect((await loadSavedScenarioDraft("a")).draft.graph).toEqual(second.graph);
    expect(await scenarioTestDatabase().kvGet(SCENARIO_PROJECT_NAMESPACE, JSON.stringify(["a", first.graph.projectId]))).toBe(firstRaw);
    expect(await scenarioTestDatabase().kvGet(SCENARIO_PROJECT_NAMESPACE, JSON.stringify(["a", second.graph.projectId]))).toBe(secondRaw);
  });

  it("최근 포인터의 본문이 없어도 다른 작품의 명시 복구는 가능하고 포인터는 보존한다", async () => {
    const source = draft("남아 있는 작품");
    await putProject("a", source, false);
    await scenarioTestDatabase().kvSet(SCENARIO_RECENT_NAMESPACE, "a", "missing-project");
    expect((await loadSavedScenarioDraft("a")).blocked).toBe(true);
    expect(await saveScenarioDraft("a", draft("빈 새 원고"))).toBe(false);
    await restoreScenarioRecoveryCandidate("a", await previewFor(source.graph.projectId), "restorer");
    expect((await loadSavedScenarioDraft("a")).warning).toBeNull();
    expect(await scenarioTestDatabase().kvGet(SCENARIO_RECENT_NAMESPACE, "a")).toBe("missing-project");
  });

  it("다중 페이지 조회가 최근 포인터 밖의 모든 원고를 포함하고 다른 계정을 섞지 않는다", async () => {
    for (let index = 0; index < 53; index += 1) await putProject("a", draft(`작품 ${index}`), false);
    await putProject('a","extra', draft("다른 계정"), false);
    const rows = await candidates();
    expect(rows).toHaveLength(53);
    expect(new Set(rows.map((row) => row.projectId)).size).toBe(53);
    expect(rows.some((row) => row.title === "다른 계정")).toBe(false);
  });

  it("다른 계정의 후보 토큰으로는 원문이나 복구를 읽지 못한다", async () => {
    await putProject("b", draft("계정 B"), false);
    const [candidate] = await candidates("b");
    if (!candidate) throw new Error("후보가 필요해요.");
    await expect(readScenarioRecoveryCandidate("a", candidate.id)).rejects.toThrow(/계정/u);
  });

  it("손상된 envelope는 빈 원고로 저장하지 않고 원문 다운로드 후보로 남긴다", async () => {
    const projectId = "broken-project";
    const raw = "{unreadable-envelope";
    await scenarioTestDatabase().kvSet(SCENARIO_PROJECT_NAMESPACE, JSON.stringify(["a", projectId]), raw);
    await scenarioTestDatabase().kvSet(SCENARIO_RECENT_NAMESPACE, "a", projectId);
    expect((await loadSavedScenarioDraft("a")).blocked).toBe(true);
    expect(await saveScenarioDraft("a", draft("새 원고"))).toBe(false);
    const [item] = await candidates();
    if (!item) throw new Error("손상 원문 후보가 필요해요.");
    const preview = await readScenarioRecoveryCandidate("a", item.id);
    expect(preview).toMatchObject({ raw, draft: null });
    await expect(restoreScenarioRecoveryCandidate("a", preview, "writer")).rejects.toThrow(/해석/u);
    expect(await canonical()).toBeNull();
  });

  it("복구 사본 쓰기 실패에서는 활성 원고를 생성하거나 교체하지 않는다", async () => {
    const source = draft("안전한 원본"); await putProject("a", source);
    deviceCompareAndSet.mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
    expect((await loadSavedScenarioDraft("a")).blocked).toBe(true);
    expect(await canonical()).toBeNull();
    expect((await readScenarioRecoveryCandidate("a", (await previewFor(source.graph.projectId)).candidate.id)).draft).toEqual(source);
  });

  it("복구 도중 원본이 갱신되면 활성 원고를 그대로 둔다", async () => {
    const current = draft("유지할 원고"); const source = draft("복구 후보");
    await saveScenarioDraft("a", current); await putProject("a", source);
    const preview = await previewFor(source.graph.projectId); const before = await canonical();
    deviceCompareAndSet.mockImplementationOnce(async (namespace, key, expected, next) => {
      await putProject("a", { ...source, graph: { ...source.graph, title: "새 원본" } }, true, 4);
      return scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next);
    });
    await expect(restoreScenarioRecoveryCandidate("a", preview, "restorer")).rejects.toThrow(/바뀌/u);
    expect(await canonical()).toBe(before);
  });

  it("채택 CAS의 경쟁 패자가 다른 탭의 새 canonical 원고를 덮지 않는다", async () => {
    const source = draft("연결할 원본"); const winner = draft("다른 탭의 원고");
    await putProject("a", source);
    const winnerRaw = JSON.stringify({ schemaVersion: 1, draftRaw: JSON.stringify(winner), unreadableRaw: null });
    deviceCompareAndSet.mockImplementation(async (namespace, key, expected, next) => {
      if (namespace === SCENARIO_DRAFT_NAMESPACE) {
        await scenarioTestDatabase().kvSet(namespace, key, winnerRaw);
        return false;
      }
      return scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next);
    });
    expect((await loadSavedScenarioDraft("a")).blocked).toBe(true);
    expect(await canonical()).toBe(winnerRaw);
    expect((await previewFor(source.graph.projectId)).draft).toEqual(source);
  });

  it("복구 commit 응답만 유실돼도 이전 canonical과 선택한 원본은 복구 가능하다", async () => {
    const first = draft("응답 유실 전 원고"); const next = draft("선택한 원고");
    await saveScenarioDraft("a", first); await putProject("a", next);
    const preview = await previewFor(next.graph.projectId);
    deviceCompareAndSet.mockImplementation(async (namespace, key, expected, value) => {
      const saved = await scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, value);
      if (namespace === SCENARIO_DRAFT_NAMESPACE) throw new Error("commit acknowledgement lost");
      return saved;
    });
    await expect(restoreScenarioRecoveryCandidate("a", preview, "restorer")).rejects.toThrow("commit acknowledgement lost");
    expect((await previewFor(first.graph.projectId, "recovery")).draft).toEqual(first);
    expect((await previewFor(next.graph.projectId)).draft).toEqual(next);
    expect((await loadSavedScenarioDraft("a")).draft.graph).toEqual(next.graph);
  });

  it("작품 전환 저장은 이전 작품의 복구본을 내구성 있게 남긴다", async () => {
    const first = draft("이전 작품"); const second = draft("다음 작품");
    await saveScenarioDraft("a", first); await saveScenarioDraft("a", second, undefined, await receipt());
    expect((await previewFor(first.graph.projectId, "recovery")).draft).toEqual(first);
    expect((await loadSavedScenarioDraft("a")).draft).toEqual(second);
  });
});

describe("문체 저장 구조 통합", () => {
  it("서로 다른 ID는 합치고 원본 배열과 저장 전 배열을 복구 행에 남긴다", async () => {
    const oldTone = tone("old-tone"); const newTone = tone("new-tone");
    await scenarioTestDatabase().kvSet(SCENARIO_PROJECT_TONE_NAMESPACE, "a", JSON.stringify([oldTone]));
    await scenarioTestDatabase().kvSet(SCENARIO_TONE_NAMESPACE, scenarioDeviceKey("a"), JSON.stringify([newTone]));
    expect(await loadSavedToneProfiles("a")).toEqual(expect.arrayContaining([oldTone, newTone]));
    await saveCustomToneProfile(tone("third-tone"), "a");
    expect(await loadSavedToneProfiles("a")).toEqual(expect.arrayContaining([oldTone, newTone, tone("third-tone")]));
    expect(await scenarioTestDatabase().kvGet(SCENARIO_PROJECT_TONE_NAMESPACE, "a")).toBe(JSON.stringify([oldTone]));
    const backups = await requireStudioEnumerableKeyValueDatabase(scenarioTestDatabase()).kvList(SCENARIO_RECOVERY_NAMESPACE);
    expect(backups).toHaveLength(2);
  });

  it("같은 ID의 서로 다른 문체는 자동으로 선택하거나 덮어쓰지 않는다", async () => {
    const left = tone("same-tone"); const right = { ...left, labelKo: "다른 이름" };
    const leftRaw = JSON.stringify([left]); const rightRaw = JSON.stringify([right]);
    await scenarioTestDatabase().kvSet(SCENARIO_TONE_NAMESPACE, scenarioDeviceKey("a"), leftRaw);
    await scenarioTestDatabase().kvSet(SCENARIO_PROJECT_TONE_NAMESPACE, "a", rightRaw);
    await expect(loadSavedToneProfiles("a")).rejects.toThrow(/두 원본/u);
    await expect(saveCustomToneProfile(tone("another"), "a")).rejects.toThrow(/두 원본/u);
    expect(await scenarioTestDatabase().kvGet(SCENARIO_TONE_NAMESPACE, scenarioDeviceKey("a"))).toBe(leftRaw);
    expect(await scenarioTestDatabase().kvGet(SCENARIO_PROJECT_TONE_NAMESPACE, "a")).toBe(rightRaw);
    const originals = await candidates();
    expect(originals.filter((item) => item.title === "문체 원본")).toHaveLength(2);
  });
});
