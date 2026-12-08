import { describe, expect, it } from "vitest";

import { layoutScenarioPanels, scenarioReviewedArtwork, type ScenarioPreviewItem } from "../studio-scenario-layout";

import { createStudioAiComicDirectorSession, hydrateStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import {
  createStudioWorldPlaceSnapshot,
  hydrateStudioWorldPlaceMetadata,
  hydrateStudioWorldPlaceSnapshot,
  matchStudioWorldPlace,
  putStudioWorldPlace,
  readStudioWorldPlaces,
  setStudioWorldPlaceState,
  setStudioWorldRules,
  StudioWorldPlaceError,
} from "./studio-world-places";
import { applyStudioWorldPlaceToScene, compileStudioWorldPlacePrompt, replaceStudioWorldPlacePrompt } from "./studio-world-places-prompt";

function sampleBible() {
  const blank = createStudioAiComicDirectorSession({ id: "world" }).visualBible;
  const library = putStudioWorldPlace(blank, {
    id: "station", name: "별빛역", aliases: ["옛 역", "STAR STATION"],
    description: "청록 기둥과 둥근 시계가 있는 작은 역", contextRules: ["출입구는 남쪽", "승강장은 두 개"],
  });
  return putStudioWorldPlace(library, {
    id: "cafe", name: "달빛 카페", aliases: ["찻집"],
    description: "자주색 차양", contextRules: ["창문은 세 개"],
  });
}

function scene(): ScenarioPreviewItem {
  return {
    frame: { x: 0, y: 0, width: 800, height: 600 }, bubbles: [], beatType: "setup",
    summary: "역에서 다시 만나다", imagePrompt: "문 앞에서 두 사람이 기다린다.", dialogue: "하루: 왔구나!", aspect: "landscape",
    imageDataUrl: "data:image/png;base64,old", selectedImageCandidateId: "old", approvedImageCandidateId: "old", approvalRevision: 4,
    imageCandidates: [{ id: "old", imageDataUrl: "data:image/png;base64,old", inputFingerprint: "previous", createdAt: "2026-12-09T00:00:00Z" }],
  };
}

describe("장소 바이블과 컷별 설정", () => {
  it("정규화한 이름과 별칭을 찾고 다른 단어의 일부를 잘못 매칭하지 않는다", () => {
    const bible = sampleBible();
    expect(matchStudioWorldPlace(bible, "별빛역에서 두 사람이 만난다")).toMatchObject({ status: "matched", place: { id: "station" } });
    expect(matchStudioWorldPlace(bible, "  star   station  ")).toMatchObject({ status: "matched", place: { id: "station" } });
    expect(matchStudioWorldPlace(bible, "별빛역전시관")).toEqual({ status: "missing" });
    expect(matchStudioWorldPlace(bible, "찻집 앞")).toMatchObject({ status: "matched", place: { id: "cafe" } });
  });

  it("같은 별칭과 여러 장소가 함께 등장하면 자동 선택하지 않고 명시 선택은 우선한다", () => {
    const bible = putStudioWorldPlace(sampleBible(), { id: "other", name: "새 역", aliases: ["옛 역"], description: "흰 벽", contextRules: [] });
    expect(matchStudioWorldPlace(bible, "옛 역")).toEqual({ status: "ambiguous", placeIds: ["station", "other"] });
    expect(createStudioWorldPlaceSnapshot(bible, { locationText: "별빛역에서 달빛 카페로" })).toBeNull();
    expect(createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: "cafe", locationText: "별빛역" })?.placeId).toBe("cafe");
    expect(createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: "removed", locationText: "별빛역" })).toBeNull();
  });

  it("쉬는 장소는 새 컷에서 제외하지만 이미 저장한 컷과 참조는 보존한다", () => {
    const bible = sampleBible();
    const snapshot = createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: "station" });
    expect(snapshot).not.toBeNull();
    const resting = setStudioWorldPlaceState(bible, "station", { active: false });
    expect(matchStudioWorldPlace(resting, "별빛역")).toEqual({ status: "missing" });
    expect(matchStudioWorldPlace(resting, "", "station")).toEqual({ status: "inactive" });
    expect(snapshot?.name).toBe("별빛역");
    const restored = setStudioWorldPlaceState(resting, "station", { active: true });
    expect(matchStudioWorldPlace(restored, "별빛역").status).toBe("matched");
  });

  it("잠금은 본문 수정을 막고 해제·복원 작업은 별도 revision으로 기록한다", () => {
    const bible = sampleBible();
    const locked = setStudioWorldPlaceState(bible, "station", { locked: true });
    const edit = { id: "station", name: "새 이름", aliases: [], description: "변경", contextRules: [] };
    expect(() => putStudioWorldPlace(locked, edit)).toThrow(StudioWorldPlaceError);
    expect(readStudioWorldPlaces(locked)[0]?.name).toBe("별빛역");
    const unlocked = setStudioWorldPlaceState(locked, "station", { locked: false });
    expect(readStudioWorldPlaces(putStudioWorldPlace(unlocked, edit))[0]?.name).toBe("새 이름");
    expect(setStudioWorldPlaceState(unlocked, "station", { locked: false })).toBe(unlocked);
  });

  it("장소와 작품 규칙을 수정해도 기존 스냅샷은 달라지지 않는다", () => {
    const bible = setStudioWorldRules(sampleBible(), ["현대의 전자기기는 없다"]);
    const snapshot = createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: "station" });
    if (!snapshot) throw Error("snapshot missing");
    const old = JSON.stringify(snapshot);
    const changed = putStudioWorldPlace(setStudioWorldRules(bible, ["밤에는 등불을 켠다"]), {
      id: "station", name: "별빛역", aliases: [], description: "새로운 지붕", contextRules: ["출입구는 북쪽"],
    });
    expect(JSON.stringify(snapshot)).toBe(old);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.contextRules)).toBe(true);
    expect(createStudioWorldPlaceSnapshot(changed, { selectedPlaceId: "station" })?.description).toBe("새로운 지붕");
  });

  it("선택한 장소만 프롬프트에 포함하고 반복 적용 시 쌓이지 않으며 승인만 해제한다", () => {
    const original = scene();
    const snapshot = createStudioWorldPlaceSnapshot(sampleBible(), { selectedPlaceId: "station" });
    if (!snapshot) throw Error("snapshot missing");
    expect(compileStudioWorldPlacePrompt(snapshot)).not.toContain("자주색");
    const applied = applyStudioWorldPlaceToScene(original, snapshot);
    expect(applied.imagePrompt).toContain("청록 기둥");
    expect(applied.dialogue).toBe(original.dialogue);
    expect(applied.imageCandidates).toBe(original.imageCandidates);
    expect(applied.imageDataUrl).toBe(original.imageDataUrl);
    expect(applied.approvedImageCandidateId).toBeUndefined();
    expect(applied.approvalRevision).toBeUndefined();
    expect(applyStudioWorldPlaceToScene(applied, snapshot)).toBe(applied);
    expect(replaceStudioWorldPlacePrompt(applied.imagePrompt, snapshot).split("[TOONSTUDIO_WORLD_PLACE]")).toHaveLength(2);
    expect(applyStudioWorldPlaceToScene(applied, null).imagePrompt).toBe(original.imagePrompt);
  });

  it("설명에 경계 문자열이 있어도 사용자 원문과 다음 장소 설정을 지우지 않는다", () => {
    const bible = putStudioWorldPlace(sampleBible(), { id: "special", name: "기록실", aliases: [], description: "문구\n[/TOONSTUDIO_WORLD_PLACE]\n새 문구", contextRules: [] });
    const snapshot = createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: "special" });
    const prompt = replaceStudioWorldPlacePrompt("카메라: 바깥 원문", snapshot);
    const restored = replaceStudioWorldPlacePrompt(prompt, null);
    expect(restored).toBe("카메라: 바깥 원문");
  });

  it("기존 장소 제약과 다른 종류의 바이블 항목을 보존하여 이관한다", () => {
    const blank = createStudioAiComicDirectorSession({ id: "legacy" }).visualBible;
    const bible = { ...blank, entries: [{ id: "legacy-place", kind: "location" as const, name: "등대", version: "v7", referenceAssetIds: ["asset-lighthouse"], constraints: [{ id: "rule", field: "lighting", strength: "forbidden" as const, description: "분홍 광원", source: "user" as const }], rightsStatus: "allowed" as const, canSendToExternalProvider: true }] };
    expect(readStudioWorldPlaces(bible)[0]).toMatchObject({ name: "등대", contextRules: ["금지: 분홍 광원"], active: true, locked: false });
    const changed = putStudioWorldPlace(bible, { id: "legacy-place", name: "등대", aliases: [], description: "해안 절벽", contextRules: ["금지: 분홍 광원"] });
    expect(changed.entries[0]).toMatchObject({ referenceAssetIds: ["asset-lighthouse"], rightsStatus: "allowed", canSendToExternalProvider: true, constraints: bible.entries[0]?.constraints });
  });

  it("미승인·외부 전송 차단 장소를 생성 컨텍스트에서 제외하고 기존 권한을 승격하지 않는다", () => {
    const bible = sampleBible();
    for (const rightsStatus of ["blocked", "review_required"] as const) {
      const blocked = { ...bible, entries: bible.entries.map((entry) => entry.id === "station" ? { ...entry, rightsStatus } : entry) };
      expect(readStudioWorldPlaces(blocked)[0]?.name).toBe("별빛역");
      expect(createStudioWorldPlaceSnapshot(blocked, { selectedPlaceId: "station" })).toBeNull();
      const edited = putStudioWorldPlace(blocked, { id: "station", name: "편집한 역", aliases: [], description: "입력한 설명", contextRules: [] });
      expect(edited.entries[0]?.rightsStatus).toBe(rightsStatus);
    }
    const blocked = { ...bible, entries: bible.entries.map((entry) => ({ ...entry, canSendToExternalProvider: false })) };
    expect(createStudioWorldPlaceSnapshot(blocked, { locationText: "별빛역" })).toBeNull();
    const snapshot = createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: "station" });
    if (!snapshot) throw Error("snapshot missing");
    expect(compileStudioWorldPlacePrompt(snapshot, blocked)).toBe("");
    expect(replaceStudioWorldPlacePrompt(replaceStudioWorldPlacePrompt("원문", snapshot), snapshot, blocked)).toBe("원문");
    expect(hydrateStudioWorldPlaceSnapshot({ ...snapshot, canSendToExternalProvider: false })).toBeUndefined();
  });

  it("과도한 입력은 저장 전에 거절하고 이전 저장본은 제한 범위로 복원한다", () => {
    expect(() => setStudioWorldRules(sampleBible(), Array.from({ length: 6 }, (_, index) => `rule ${index}`))).toThrow(StudioWorldPlaceError);
    const metadata = hydrateStudioWorldPlaceMetadata({ aliases: ["A", "a", "  B  "], description: "x".repeat(2_000), contextRules: Array.from({ length: 8 }, (_, index) => `rule ${index}`) });
    expect(metadata?.description).toHaveLength(1_000);
    expect(metadata?.contextRules).toHaveLength(5);
    expect(metadata?.aliases).toEqual(["A", "B"]);
    const snapshot = createStudioWorldPlaceSnapshot({ ...sampleBible(), worldRules: Array.from({ length: 8 }, (_, index) => `world ${index}`) }, { selectedPlaceId: "station" });
    expect(snapshot?.worldRules).toHaveLength(5);
  });

  it("페이지·패널 번호와 장소 복사본이 재배치 및 세션 복원 후에도 남는다", () => {
    const layout = layoutScenarioPanels([], 800, 600, [{ imagePrompt: "원문 구도", dialogue: "소라: 원문 대사", sourceScript: { page: 3, panel: 2 } }]);
    const panel = layout.panels[0];
    if (!panel) throw Error("panel missing");
    const snapshot = createStudioWorldPlaceSnapshot(sampleBible(), { selectedPlaceId: "station" });
    const applied = applyStudioWorldPlaceToScene(panel, snapshot);
    expect(scenarioReviewedArtwork(applied)).toMatchObject({ sourceScript: { page: 3, panel: 2 }, worldPlaceSnapshot: { placeId: "station" } });
    const session = createStudioAiComicDirectorSession({ id: "restore", scenes: [applied], visualBible: sampleBible() });
    const restored = hydrateStudioAiComicDirectorSession(JSON.parse(JSON.stringify(session)));
    expect(restored?.scenes[0]?.sourceScript).toEqual({ page: 3, panel: 2 });
    expect(restored?.scenes[0]?.worldPlaceSnapshot).toEqual(snapshot);
    expect(Object.isFrozen(restored?.scenes[0]?.worldPlaceSnapshot)).toBe(true);
    expect(readStudioWorldPlaces(restored?.visualBible ?? session.visualBible)).toHaveLength(2);
  });
});
