import { describe, expect, it } from "vitest";
import { STRUCTURE_TEMPLATES, structureTemplateById } from "./studio-plotline-timeline";
import {
  buildSceneCardsFromTemplate,
  createManualSceneCard,
  groupSceneCardsByPhase,
  mergeSceneCards,
  moveSceneCard,
  sceneCardCompleteness,
  sceneCardPhase,
  structureTemplateSummary,
  toWriterRoomScenes,
} from "./studio-structure-scene-cards";

describe("구조 템플릿 장면 카드", () => {
  it("템플릿 목록에 기승전결·회차 훅형이 있고 비트 위치가 오름차순이다", () => {
    const ids = STRUCTURE_TEMPLATES.map((t) => t.id);
    expect(ids).toContain("four-part");
    expect(ids).toContain("episode-hook");
    for (const template of STRUCTURE_TEMPLATES) {
      const positions = template.beats.map((b) => b.position);
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
      expect(positions.every((p) => p >= 0 && p <= 1)).toBe(true);
    }
  });

  it("3막 템플릿이 비트 수만큼 장면 카드 골격을 만든다", () => {
    const template = structureTemplateById("three-act");
    const cards = buildSceneCardsFromTemplate({ templateId: "three-act" });
    expect(cards).toHaveLength(template?.beats.length ?? 0);
    expect(cards[0]?.sceneNumber).toBe(1);
    expect(cards.at(-1)?.sceneNumber).toBe(cards.length);
    expect(cards.every((c) => c.goal === "" && c.episodeId === null)).toBe(true);
  });

  it("회차 목록을 주면 위치 비례로 배분하고 모르는 템플릿은 비운다", () => {
    const cards = buildSceneCardsFromTemplate({
      templateId: "hero-journey",
      episodeIds: ["ep-1", "ep-2", "ep-3"],
    });
    expect(cards[0]?.episodeId).toBe("ep-1");
    expect(cards.at(-1)?.episodeId).toBe("ep-3");
    expect(buildSceneCardsFromTemplate({ templateId: "없는것" })).toEqual([]);
  });

  it("재적용 병합은 작가가 고친 카드를 지키고 중복을 만들지 않는다", () => {
    const first = buildSceneCardsFromTemplate({ templateId: "four-part" });
    const edited = first.map((c, i) => (i === 0 ? { ...c, goal: "떠나기로 한다" } : c));
    const merged = mergeSceneCards(edited, buildSceneCardsFromTemplate({ templateId: "four-part" }));
    expect(merged).toHaveLength(first.length);
    expect(merged[0]?.goal).toBe("떠나기로 한다");
  });

  it("이동하면 장면 번호가 다시 매겨진다", () => {
    const cards = buildSceneCardsFromTemplate({ templateId: "episode-hook" });
    const moved = moveSceneCard(cards, cards[0]?.id ?? "", 2);
    expect(moved[2]?.id).toBe(cards[0]?.id);
    expect(moved.map((c) => c.sceneNumber)).toEqual(moved.map((_, i) => i + 1));
    expect(moveSceneCard(cards, "없는-id", 0)).toBe(cards);
  });

  it("채움 판정은 안내 문장을 세지 않는다", () => {
    const cards = buildSceneCardsFromTemplate({ templateId: "three-act" });
    const empty = sceneCardCompleteness(cards);
    expect(empty.filledSlots).toBe(0);
    expect(empty.ratio).toBe(0);
    const filled = cards.map((c, i) =>
      i === 0 ? { ...c, goal: "g", conflict: "c", turn: "t" } : c,
    );
    const result = sceneCardCompleteness(filled);
    expect(result.completeCards).toBe(1);
    expect(result.incompleteSceneNumbers).not.toContain(1);
  });

  it("구간 묶음과 템플릿 요약이 실측 비트 수와 맞는다", () => {
    expect(sceneCardPhase(0)).toBe("opening");
    expect(sceneCardPhase(1)).toBe("ending");
    const cards = [
      ...buildSceneCardsFromTemplate({ templateId: "three-act" }),
      createManualSceneCard({ id: "manual-1", title: "수기 장면" }),
    ];
    const groups = groupSceneCardsByPhase(cards);
    expect(groups.reduce((sum, g) => sum + g.cards.length, 0)).toBe(cards.length);
    const template = structureTemplateById("hero-journey");
    if (!template) throw new Error("템플릿 없음");
    const summary = structureTemplateSummary(template);
    expect(summary.beatCount).toBe(template.beats.length);
    expect(Object.values(summary.phaseCounts).reduce((a, b) => a + b, 0)).toBe(template.beats.length);
  });

  it("작가실 장면 모양으로 바꾸면 쓴 칸만 요약에 들어간다", () => {
    const cards = buildSceneCardsFromTemplate({ templateId: "episode-hook" }).map(
      (c, i) => (i === 0 ? { ...c, goal: "질문을 던진다" } : c),
    );
    const scenes = toWriterRoomScenes(cards);
    expect(scenes[0]?.heading).toContain("S#1");
    expect(scenes[0]?.summary).toBe("목표: 질문을 던진다");
    expect(scenes[1]?.summary).toBe("");
    expect(scenes.map((s) => s.order)).toEqual(scenes.map((_, i) => i));
  });
});
