import { describe, expect, it } from "vitest";
import { buildStudioStoryAdaptationPlan, buildWriterRoomFromStoryAdaptation, createStudioStoryDevelopmentDocument, resizeAdaptationPlan } from "./story-adaptation";
import { joinedPanelNumbers, MAX_STORY_PANELS, minimumPanelCount, panelNumberRanges, previewStoryPanelCount, replaceChapterPanels } from "./story-panel-count";
import { planStudioStoryboard } from "./storyboard-planner";

const source = "장면 1 — 바다\n아침이다. “누구야?”\n“나야.”\n장면 2 — 등대\n등대가 꺼진다. 배의 정체가 드러난다.";
const plan = buildStudioStoryAdaptationPlan(source);
const beats = plan.beats.map((beat, i) => ({ ...beat, episodeId: "water", characterIds: [`actor-${i}`] }));

describe("대본과 현재 컷 계획의 분량 조절", () => {
  it("한 컷뿐인 회차와 연속한 여러 회차를 늘려도 마지막 대사 뒤에 반응 컷을 붙이지 않는다", () => {
    const closing = { ...beats[0]!, id: "closing", order: 0, sourceChapterId: "a", dialogue: "범인은 나야." };
    const other = { ...closing, id: "second", order: 1, sourceChapterId: "b", dialogue: "누구세요?" };
    for (const before of [[closing], [closing, other], [closing, { ...other, sourceChapterId: "a", episodeId: "next" }]]) {
      const preview = previewStoryPanelCount(before, before.length * 3, true);
      if (!preview) throw new Error("회차를 늘릴 수 없습니다.");
      for (const beat of before) {
        const related = preview.beats.filter(item => item.sourceChapterId === beat.sourceChapterId && item.episodeId === beat.episodeId);
        expect(related.at(-1)?.id).toBe(beat.id);
        expect(related.filter(item => item.dialogue).map(item => item.dialogue)).toEqual([beat.dialogue]);
      }
      expect(previewStoryPanelCount(preview.beats, before.length, true)?.beats).toEqual(before);
    }
  });

  it("같은 장면에서만 합치고, 지문·대사·인물·장면 연결과 작가실 말풍선을 보존한다", () => {
    expect(minimumPanelCount(beats)).toBe(2);
    const preview = previewStoryPanelCount(beats, 2, true);
    if (!preview) throw new Error("2컷 계획이 필요합니다.");
    expect(preview.beats.map(beat => beat.summary).join("\n")).toBe(beats.map(beat => beat.summary).join("\n"));
    expect(preview.beats[0]?.characterIds).toEqual(["actor-0", "actor-1", "actor-2"]);
    const adjusted = resizeAdaptationPlan(plan, preview);
    expect(adjusted.estimatedPanels).toBe(2);
    expect(adjusted.scenes.flatMap(scene => scene.beatIds)).toEqual(adjusted.beats.map(beat => beat.id));
    const writer = buildWriterRoomFromStoryAdaptation({ development: createStudioStoryDevelopmentDocument(), plan: adjusted });
    expect(writer.stages["panel-plan"].items).toHaveLength(2);
    expect(writer.stages["dialogue-sfx"].dialogue.map(item => item.text)).toEqual(["누구야?", "나야."]);
    expect(writer.stages["dialogue-sfx"].dialogue.every(item => item.panelId === writer.stages["panel-plan"].items[0]?.id)).toBe(true);
    expect(plan.beats.length).toBe(5);
  });

  it("컷을 늘려도 대사를 복제하지 않고, 원래 마지막 컷은 끝에 둔다", () => {
    const original = structuredClone(beats);
    const expanded = previewStoryPanelCount(beats, 11, true);
    if (!expanded) throw new Error("늘릴 수 없는 계획입니다.");
    expect(expanded.beats.filter(b => b.dialogue)).toHaveLength(2);
    expect(expanded.beats.at(-1)?.id).toBe(beats.at(-1)?.id);
    expect(expanded.origins.filter(item => item.inserted)).toHaveLength(6);
    const more = previewStoryPanelCount(expanded.beats, 16, true);
    expect(new Set(more?.beats.map(beat => beat.id)).size).toBe(16);
    expect(beats).toEqual(original);
  });

  it("마지막 대사 앞에 연속으로 넣은 반응 컷은 서로 다르게 제안한다", () => {
    const scene = buildStudioStoryAdaptationPlan("장면 1 — 방파제\n소연이 손전등을 두 번 깜빡인다.\n“이제 보여?”").beats;
    for (const ko of [true, false]) {
      const preview = previewStoryPanelCount(scene, 4, ko);
      if (!preview) throw new Error("반응 컷이 필요합니다.");
      expect(preview.beats.map(item => item.kind)).toEqual([scene[0]!.kind, "reaction", "reaction", "dialogue"]);
      expect(preview.beats[1]?.summary).not.toBe(preview.beats[2]?.summary);
      const again = previewStoryPanelCount(preview.beats, 12, ko);
      if (!again) throw new Error("한 번 더 늘릴 수 있어야 합니다.");
      for (const [i, beat] of again.beats.entries()) {
        if (again.origins[i]?.inserted) {
          expect(beat.summary).not.toBe(again.beats[i - 1]?.summary);
          expect(beat.summary).not.toBe(again.beats[i + 1]?.summary);
        }
      }
      expect(previewStoryPanelCount(again.beats, 2, ko)?.beats).toEqual(scene);
    }
  });

  it("늘렸다 줄이면 임시 연출부터 걷고 직접 고친 컷과 대사는 남긴다", () => {
    const expanded = previewStoryPanelCount(beats, 12, true);
    if (!expanded) throw new Error("컷을 늘릴 수 없습니다.");
    const restored = previewStoryPanelCount(expanded.beats, beats.length, true);
    expect(restored?.beats).toEqual(beats);
    expect(restored?.removed).toEqual(expanded.beats.flatMap((beat, i) => beat.suggestedReaction ? [i] : []));
    expect(restored?.origins.every(({ first, last }) => first === last)).toBe(true);
    const edit = expanded.beats.find(beat => beat.suggestedReaction);
    const revised = expanded.beats.map(beat => beat === edit ? { ...beat, summary: "배를 기다린다.", dialogue: "왔다!" } : beat);
    const condensed = previewStoryPanelCount(revised, 2, true);
    expect(condensed?.beats.map(beat => beat.dialogue).join(" ")).toContain("왔다!");
    expect(condensed?.removed).toEqual(revised.flatMap((beat, i) => beat.suggestedReaction && !beat.dialogue ? [i] : []));
  });

  it("정리할 반응 컷과 묶을 대사를 원래 컷 번호로 구분한다", () => {
    expect(panelNumberRanges([1, 2, 3, 5, 8, 9])).toBe("2–4, 6, 9–10");
    const expanded = previewStoryPanelCount(beats.slice(0, 3), 7, true);
    if (!expanded) throw new Error("반응 컷이 필요합니다.");
    const reduced = previewStoryPanelCount(expanded.beats, 1, true);
    if (!reduced) throw new Error("한 장면으로 묶을 수 없습니다.");
    const [group] = reduced.origins;
    const authored = expanded.beats.flatMap((beat, i) => beat.suggestedReaction ? [] : [i]);
    expect(joinedPanelNumbers(group!.first, group!.last, reduced.removed)).toBe(panelNumberRanges(authored));
    expect(reduced.beats[0]?.dialogue).toBe(beats.slice(0, 3).map(beat => beat.dialogue).filter(Boolean).join("\n"));
  });

  it("모든 유효한 목표에서 순서와 번호를 유지한다", () => {
    for (let n = minimumPanelCount(beats); n <= MAX_STORY_PANELS; n++) {
      const adjusted = previewStoryPanelCount(beats, n, true);
      if (!adjusted) throw new Error("유효한 목표입니다.");
      expect(adjusted.beats).toHaveLength(n);
      expect(planStudioStoryboard(adjusted.beats).episodeId).toBe("water");
      expect(adjusted.beats.every((beat, index) => beat.order === index)).toBe(true);
    }
  });

  it("현재 회차만 조절하면 다른 화의 반응 컷과 ID가 겹치지 않고 원래 위치를 유지한다", () => {
    const chapter = beats.map(beat => ({ ...beat, sourceChapterId: "current" }));
    const others = [
      { ...beats[0]!, order: -1, sourceChapterId: "start", id: "reaction-panel-1" },
      { ...beats[1]!, order: beats.length, sourceChapterId: "end", id: "reaction-panel-2" },
    ];
    const all = [others[0]!, ...chapter, others[1]!];
    const preview = previewStoryPanelCount(chapter, 13, true);
    if (!preview) throw new Error("회차 조절 실패");
    const after = replaceChapterPanels(all, "current", preview);
    expect(after[0]).toEqual({ ...others[0], order: 0 });
    expect(after.at(-1)).toEqual({ ...others[1], order: 14 });
    expect(new Set(after.map(beat => beat.id)).size).toBe(15);
    expect(after.filter(beat => beat.sourceChapterId === "current")).toHaveLength(13);
    expect(minimumPanelCount([{ ...chapter[0]!, sourceChapterId: "a" }, { ...chapter[0]!, sourceChapterId: "b" }])).toBe(2);
  });

  it("입력 범위를 지키고 다른 회차·장소는 합치지 않는다", () => {
    for (const n of [-10, 0, 1, 2.5, Infinity, NaN, MAX_STORY_PANELS + 1]) {
      expect(previewStoryPanelCount(beats, n, true)).toBeNull();
    }
    const first = beats[0];
    if (!first) throw new Error("첫 컷이 필요합니다.");
    expect(previewStoryPanelCount([first, { ...first, id: "different", episodeId: "land" }], 1, true)).toBeNull();
    expect(previewStoryPanelCount([first, { ...first, id: "different", locationId: "port" }], 1, true)).toBeNull();
    expect(previewStoryPanelCount([], 2, true)).toBeNull();
  });
});
