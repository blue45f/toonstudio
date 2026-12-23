import { describe, expect, it } from "vitest";
import { createStudioAiComicDirectorSession, hydrateStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { createStudioComicCoverSession, createStudioNextEpisodeSession } from "./studio-comic-derived-session";
import { compileStudioPreviousEpisodeContext } from "./studio-comic-session-context";
import { createStudioToonProductionHandoff } from "./studio-toon-production-board";
import { planStudioScenarioProductionImport } from "../cuttoon-edit/studio-host-ai-assist-helpers";
import { computeStudioScenarioDraftRelayout } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { buildStudioComicCoverTextElements } from "./studio-comic-cover-text";
import { validateStudioComicProjectCover } from "./studio-comic-cover-export";

const source = createStudioAiComicDirectorSession({ id: "chapter-one", title: "첫 회차", workId: "work-a", storyText: "이미 끝난 사건", characterDescription: "푸른 외투" });
const allowed = { id: "hero", name: "주인공", kind: "character" as const, version: "v1", referenceAssetIds: ["portrait"], constraints: [], rightsStatus: "allowed" as const, canSendToExternalProvider: true };
const input = { title: "두 번째 회차", recap: "문을 열었다.", endingState: "밤, 푸른 외투가 젖었다.", opening: "누군가 이름을 부른다.", storyText: "새로운 목소리를 따라간다." };

describe("별도 표지와 다음 회차 초안", () => {
  it("이전 회차 실행 상태를 복제하지 않고 새 원고와 참고 문맥을 저장한다", () => {
    const original = { ...source, revision: 9, visualBible: { ...source.visualBible, entries: [allowed] }, approval: { id: "old-approval", sessionRevision: 9, candidateDigest: "digest", status: "active" as const, createdAt: source.updatedAt } };
    const before = structuredClone(original);
    const next = createStudioNextEpisodeSession(original, input, "chapter-two");
    expect(original).toEqual(before);
    expect(next).toMatchObject({ id: "chapter-two", workId: "work-a", revision: 1, storyText: input.storyText, scenes: [], jobs: [], approval: null,
      previousEpisodeContext: { sourceSessionId: source.id, sourceRevision: 9, recap: input.recap, endingState: input.endingState } });
    expect(next.visualBible).not.toBe(original.visualBible);
    expect(next.imageReferences?.references[0]?.asset.assetId).toBe("portrait");
    expect(hydrateStudioAiComicDirectorSession(JSON.parse(JSON.stringify(next)))).toMatchObject({ previousEpisodeContext: next.previousEpisodeContext });
    expect(compileStudioPreviousEpisodeContext(next.previousEpisodeContext)).toContain("새 회차의 컷으로 다시 그리지 않는다");
    expect(next.storyText).not.toContain(input.recap);
  });

  it("본문과 후보를 보존하고 표지 한 컷을 별도 제작·재배치한 뒤 제목을 실제 텍스트로 적용한다", () => {
    const original = { ...source, visualBible: { ...source.visualBible, entries: [allowed] } };
    const cover = createStudioComicCoverSession(original, { title: "봄의 우편", subtitle: "두 번째 문", brief: "꽃이 핀 문 앞의 주인공", bibleEntryIds: [allowed.id] }, "cover-session");
    expect(original.scenes).toHaveLength(0);
    expect(cover.scenes).toHaveLength(1);
    expect(cover.scenes[0]?.dialogue).toBe("");
    expect(cover.scenes[0]?.imagePrompt).not.toContain("봄의 우편");
    const pointer = { id: cover.id, actorId: null, workId: source.workId, remixSourceWorkId: null };
    const handoff = createStudioToonProductionHandoff({ ...cover, comicContext: { deviceSession: pointer, cover: cover.cover } });
    const imported = planStudioScenarioProductionImport({ handoff, target: "new-page", elements: [], canvasW: 720, canvasH: 1_200 });
    const relayout = computeStudioScenarioDraftRelayout({ items: imported.items, target: "new-page", elements: [], canvasWidth: 720, canvasHeight: 1_200 });
    expect(imported.comicContext?.deviceSession).toEqual(pointer);
    const scene = relayout.items[0];
    if (!scene) throw new Error("표지 컷 누락");
    expect(scene.aspect).toBe("portrait");
    expect(scene.coverText).toEqual({ title: "봄의 우편", subtitle: "두 번째 문" });
    expect(buildStudioComicCoverTextElements(scene, () => "text-id").map(element => [element.type, element.text])).toEqual([["text", "봄의 우편"], ["text", "두 번째 문"]]);
  });

  it("권한이 철회된 기준은 새 표지나 참조에 몰래 넣지 않는다", () => {
    const denied = { ...allowed, rightsStatus: "blocked" as const };
    const prior = { ...source, visualBible: { ...source.visualBible, entries: [denied] }, imageReferences: { version: 1 as const, references: [{ id: "ref", role: "character" as const, asset: { assetId: "portrait" } }] } };
    expect(() => createStudioComicCoverSession(prior, { title: "표지", subtitle: "", brief: "문", bibleEntryIds: [denied.id] }, "cover")).toThrow("권한");
    expect(createStudioNextEpisodeSession(prior, input, "next").imageReferences?.references).toEqual([]);
  });

  it("원고와 제목·문맥·표지 크기 초과를 절삭하지 않고 거절한다", () => {
    expect(() => createStudioNextEpisodeSession(source, { ...input, storyText: "가".repeat(12_001) }, "next")).toThrow("12,000");
    expect(() => createStudioNextEpisodeSession(source, { ...input, recap: "가".repeat(4_001) }, "next")).toThrow("4,000");
    expect(() => createStudioComicCoverSession(source, { title: "가".repeat(161), subtitle: "", brief: "표지", bibleEntryIds: [] }, "cover")).toThrow("160");
    expect(() => validateStudioComicProjectCover("data:image/jpeg;base64," + "A".repeat(2_000_000))).toThrow("저장 크기");
    const next = createStudioNextEpisodeSession(source, input, "next");
    expect(hydrateStudioAiComicDirectorSession({ ...next, previousEpisodeContext: { ...next.previousEpisodeContext, recap: "가".repeat(4_001) } })).toBeNull();
  });
});
