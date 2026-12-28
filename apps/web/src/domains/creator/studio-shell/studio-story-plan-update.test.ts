import { describe, expect, it } from "vitest";
import type { StudioStoryBeat } from "../planning/storyboard-planner";
import { chapterPanelPosition } from "../planning/story-panel-source";
import { insertStudioPanels, replanStudioChapter, updateStudioStoryPlan } from "./studio-story-plan-update";

const beat = (id: string, sceneId: string, order: number): StudioStoryBeat => ({
  id, sceneId, order, kind: "dialogue", summary: id, dialogue: "안녕.",
  characterIds: ["student"], locationId: "bookstore",
});

describe("대본 재분석 결과 적용", () => {
  it("추가한 장면의 식별자가 기존 계획과 충돌하지 않고 같은 장면의 묶음을 유지한다", () => {
    const original = [beat("source-1", "scene-1", 0)];
    const incoming = [beat("source-1", "scene-1", 9), beat("source-2", "scene-1", 10), beat("source-3", "scene-2", 11)];
    const originalBefore = structuredClone(original);
    const incomingBefore = structuredClone(incoming);
    const result = updateStudioStoryPlan(original, incoming, "append", "session-1");
    expect(result[0]).toEqual(original[0]);
    expect(new Set(result.map((item) => item.id)).size).toBe(4);
    expect(result[1]?.sceneId).not.toBe(original[0]?.sceneId);
    expect(result[1]?.sceneId).toBe(result[2]?.sceneId);
    expect(result[3]?.sceneId).not.toBe(result[2]?.sceneId);
    expect(result.map((item) => item.order)).toEqual([0, 1, 2, 3]);
    expect(original).toEqual(originalBefore);
    expect(incoming).toEqual(incomingBefore);
  });
  it("대본을 다시 나눌 때 해당 회차가 있던 자리만 바꾸고 앞뒤 원고의 순서와 ID를 지킨다", () => {
    const chapter = (id: string, sourceChapterId: string, order: number) => ({
      ...beat(id, "shared-scene", order), sourceChapterId, episodeId: `episode-${sourceChapterId}`,
    });
    const original = [chapter("a", "첫 화", 0), chapter("b", "두 번째", 1), chapter("c", "다음 화", 2)];
    const input = [chapter("a", "두 번째", 0), chapter("b", "두 번째", 1)];
    const updated = replanStudioChapter(original, "두 번째", input, "rewrite");
    expect(updated?.map(item => item.summary)).toEqual(["a", "a", "b", "c"]);
    expect(updated?.map(item => item.order)).toEqual([0, 1, 2, 3]);
    expect(updated?.[0]).toEqual(original[0]);
    expect(updated?.at(-1)).toEqual({ ...original[2], order: 3 });
    expect(new Set(updated?.map(item => item.id)).size).toBe(4);
    expect(updated?.[1]?.sceneId).not.toBe("shared-scene");
    expect(updated?.[1]?.sceneId).toBe(updated?.[2]?.sceneId);
    expect(updated?.[2]?.episodeId).toBe("episode-두 번째");
    expect(original.map(item => item.id)).toEqual(["a", "b", "c"]);
    const smaller = replanStudioChapter(updated!, "두 번째", input.slice(0, 1), "shorter");
    expect(smaller?.map(item => item.summary)).toEqual(["a", "a", "c"]);
    expect(smaller?.at(-1)).toEqual(original[2]);
    expect(replanStudioChapter(original, "첫 화", input, "wrong")).toBeNull();
    expect(replanStudioChapter(original, "두 번째", [], "empty")).toBeNull();
    expect(replanStudioChapter(original.slice(0, 1), "두 번째", input, "missing")).toBeNull();
  });

  it("빈 회차는 뒤 회차 앞에서 시작하고 남은 회차가 없으면 작품 끝에서 시작한다", () => {
    const chapters = ["하나", "둘", "셋", "넷"].map(id => ({ id }));
    const later = { ...beat("later", "마지막", 1), sourceChapterId: "셋" };
    const original = [beat("free", "공통", 0), later];
    expect(chapterPanelPosition(original, chapters, "하나")).toBe(1);
    expect(chapterPanelPosition(original, chapters, "넷")).toBe(2);
    const middle = { ...beat("middle", "중간", 0), sourceChapterId: "둘" };
    const next = insertStudioPanels(original, [middle], chapterPanelPosition(original, chapters, "둘"));
    expect(next.map(item => [item.id, item.order])).toEqual([["free", 0], ["middle", 1], ["later", 2]]);
    expect(chapterPanelPosition(next, chapters, "둘")).toBe(2);
    expect(chapterPanelPosition(next, chapters, "셋")).toBe(3);
    expect(original[1]?.order).toBe(1);
  });

  it("명시적으로 교체할 때만 이전 계획을 제거하고 새 계획의 원문을 보존한다", () => {
    const original = [beat("old", "old-scene", 0)];
    const incoming = [beat("new", "new-scene", 7)];
    const result = updateStudioStoryPlan(original, incoming, "replace", "session-2");
    expect(result).toEqual([{ ...incoming[0], order: 0 }]);
    expect(original[0]?.id).toBe("old");
    expect(incoming[0]?.order).toBe(7);
  });
});
