import { describe, expect, it } from "vitest";

import { layoutScenarioPanels } from "../studio-scenario-layout";
import { createStudioAiComicDirectorSession, hydrateStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { applyStudioComicCreationContextToScene, compileStudioComicStoryContext, readStudioComicCreationPreferences, replaceStudioComicArtDirection, STUDIO_COMIC_ART_STYLES, updateStudioComicCreationPreferences } from "./studio-comic-creation-context";
import { createStudioToonProductionHandoff } from "./studio-toon-production-board";
import { putStudioWorldPlace, setStudioWorldRules } from "./studio-world-places";
import { applyStudioWorldPlaceToScene } from "./studio-world-places-prompt";

const session = () => createStudioAiComicDirectorSession({ id: "comic-context", storyText: "원문 대사" });
function placeBible() {
  return putStudioWorldPlace(session().visualBible, { id: "station", name: "별빛역", aliases: ["오래된 역"], description: "청록 기둥은 왼쪽", contextRules: ["둥근 천장"] });
}

describe("comic creation context", () => {
  it("사용자 화풍·언어 선택이 기존 바이블 저장 형식으로 복원된다", () => {
    const before = session();
    const visualBible = updateStudioComicCreationPreferences(before.visualBible, { styleId: STUDIO_COMIC_ART_STYLES[0]!.id, dialogueLanguage: "ja" });
    const restored = hydrateStudioAiComicDirectorSession(JSON.parse(JSON.stringify({ ...before, visualBible })));
    expect(restored).not.toBeNull();
    expect(readStudioComicCreationPreferences(restored!.visualBible)).toEqual({ styleId: STUDIO_COMIC_ART_STYLES[0]!.id, dialogueLanguage: "ja" });
    expect(visualBible.revision).toBe(before.visualBible.revision + 1);
  });

  it("차단되거나 외부전송이 허용되지 않은 장소 원문을 텍스트 요청에서 제외한다", () => {
    const bible = placeBible();
    const blocked = { ...bible, entries: bible.entries.map(entry => ({ ...entry, rightsStatus: "blocked" as const })) };
    expect(compileStudioComicStoryContext({ visualBible: blocked })).not.toContain("청록 기둥");
    expect(compileStudioComicStoryContext({ visualBible: { ...bible, entries: bible.entries.map(entry => ({ ...entry, canSendToExternalProvider: false })) } })).not.toContain("별빛역");
    expect(compileStudioComicStoryContext({ visualBible: bible })).toContain("청록 기둥");
  });

  it("화풍 재선택은 연출 블록 하나만 교체하고 원래 컷 프롬프트를 남긴다", () => {
    const first = replaceStudioComicArtDirection("인물의 손과 낡은 책", STUDIO_COMIC_ART_STYLES[0]!.id);
    const second = replaceStudioComicArtDirection(first, STUDIO_COMIC_ART_STYLES[1]!.id);
    expect(second.match(/\[ToonStudio art direction\]/gu)).toHaveLength(1);
    expect(second).toContain(STUDIO_COMIC_ART_STYLES[1]!.prompt);
    expect(replaceStudioComicArtDirection(second, null)).toBe("인물의 손과 낡은 책");
  });

  it("장소를 고르지 않은 원문 컷에도 세계 규칙을 넣고 장소 적용·해제 때 중복하지 않는다", () => {
    const bible = setStudioWorldRules(placeBible(), ["하늘에 두 개의 달"]);
    const source = layoutScenarioPanels([], 720, 1080, [{ beatType: "setup", summary: "거리", imagePrompt: "밤의 거리", dialogue: "원문 그대로" }]).panels[0]!;
    const contextual = applyStudioComicCreationContextToScene(source, { visualBible: bible });
    expect(contextual.imagePrompt).toContain("하늘에 두 개의 달");
    expect(contextual.dialogue).toBe(source.dialogue);
    const linked = applyStudioComicCreationContextToScene({ ...contextual, summary: "별빛역" }, { visualBible: bible });
    expect(linked.worldPlaceSnapshot?.name).toBe("별빛역");
    expect(linked.imagePrompt.match(/하늘에 두 개의 달/gu)).toHaveLength(1);
    const cleared = applyStudioWorldPlaceToScene(linked, null, bible);
    expect(cleared.worldPlaceSnapshot).toBeUndefined();
    expect(cleared.imagePrompt).toContain("하늘에 두 개의 달");
    expect(cleared.imagePrompt).not.toContain("청록 기둥");
  });

  it("장소·화풍 연결 후 원문·후보·페이지/컷 번호가 편집기 인계까지 유지된다", () => {
    const bible = updateStudioComicCreationPreferences(placeBible(), { styleId: STUDIO_COMIC_ART_STYLES[0]!.id, dialogueLanguage: "auto" });
    const source = layoutScenarioPanels([], 720, 1080, [{ beatType: "setup", summary: "오래된 역", imagePrompt: "오래된 역의 입구", dialogue: "@하루:  난 여기 있을게!", sourceScript: { page: 3, panel: 2 } }]).panels[0]!;
    const existing = { ...source, imageDataUrl: "data:image/png;base64,YQ==", imageCandidates: [{ id: "original", inputFingerprint: "source", imageDataUrl: "data:image/png;base64,YQ==", createdAt: "2026-01-01T00:00:00Z" }], approvedImageCandidateId: "original" };
    const enriched = applyStudioComicCreationContextToScene(existing, { visualBible: bible });
    expect(enriched.dialogue).toBe(existing.dialogue);
    expect(enriched.imageCandidates).toBe(existing.imageCandidates);
    expect(enriched.approvedImageCandidateId).toBeUndefined();
    expect(enriched.worldPlaceSnapshot?.description).toBe("청록 기둥은 왼쪽");
    const handoff = createStudioToonProductionHandoff({ title: "제목", storyText: "원고", characterDescription: "하루", scenes: [enriched] });
    expect(handoff.scenes[0]).toMatchObject({ sourceScript: { page: 3, panel: 2 }, dialogue: existing.dialogue, worldPlaceSnapshot: enriched.worldPlaceSnapshot, imageCandidates: existing.imageCandidates });
  });
});
