import { describe, expect, it } from "vitest";
import { syncStructureMapFromSceneCards } from "./studio-planning-flow";
import { lockPlanningItem } from "./studio-planning-locks";
import {
  applyPlotlineCardsToSceneCards,
  buildPlotlineSceneGrid,
  gridCardId,
  gridSyncReport,
  moveSceneInGrid,
  sceneCardsToPlotlineCards,
} from "./studio-plotline-grid-sync";
import { MAIN_PLOTLINE_ID, type PlotlineTrack } from "./studio-plotline-timeline";
import {
  buildSceneCardsFromTemplate,
  type StructureSceneCard,
} from "./studio-structure-scene-cards";

const tracks: readonly PlotlineTrack[] = [
  { id: MAIN_PLOTLINE_ID, label: "메인 플롯", kind: "main", characterId: null },
  {
    id: "plotline-char:minseo",
    label: "민서 아크",
    kind: "character-arc",
    characterId: "minseo",
  },
  {
    id: "plotline-char:junho",
    label: "준호 아크",
    kind: "character-arc",
    characterId: "junho",
  },
];

function sceneCards(): readonly StructureSceneCard[] {
  return buildSceneCardsFromTemplate({
    templateId: "episode-hook",
    episodeIds: ["ep-1"],
    characterIds: ["minseo"],
  }).map((card, index) =>
    index === 0
      ? Object.freeze({
          ...card,
          goal: "단서를 찾는다",
          characterIds: Object.freeze(["minseo", "junho"]),
          locationId: "classroom",
        })
      : card,
  );
}

describe("플롯라인 격자 동기화", () => {
  it("행 × 장면 열 격자를 만들고 아크 행은 등장 장면만 채운다", () => {
    const cards = sceneCards();
    const grid = buildPlotlineSceneGrid({ tracks, sceneCards: cards });
    expect(grid.columns.length).toBe(6);
    expect(grid.rows[0]?.filledCount).toBe(6);
    expect(grid.rows[1]?.filledCount).toBe(6);
    expect(grid.rows[2]?.filledCount).toBe(1);
    expect(grid.totalCells).toBe(18);
    expect(grid.filledCells).toBe(13);
  });

  it("격자 편집이 장면 카드로 되돌아오고 잠긴 장면은 막힌다", () => {
    const cards = sceneCards();
    const plotlineCards = sceneCardsToPlotlineCards(cards, tracks).map((card) =>
      card.id === gridCardId(MAIN_PLOTLINE_ID, (cards[0] as StructureSceneCard).id)
        ? Object.freeze({
            ...card,
            title: "격자에서 고친 제목",
            summary: "목표: 새 목표\n갈등: 새 갈등",
          })
        : card,
    );
    const applied = applyPlotlineCardsToSceneCards(plotlineCards, cards, {});
    expect(applied.changedIds).toEqual([(cards[0] as StructureSceneCard).id]);
    expect(applied.cards[0]?.title).toBe("격자에서 고친 제목");
    expect(applied.cards[0]?.goal).toBe("새 목표");
    expect(applied.cards[0]?.conflict).toBe("새 갈등");

    const locks = lockPlanningItem({}, {
      itemId: (cards[0] as StructureSceneCard).id,
      kind: "scene",
      label: (cards[0] as StructureSceneCard).title,
    });
    const blocked = applyPlotlineCardsToSceneCards(plotlineCards, cards, locks);
    expect(blocked.changedIds).toEqual([]);
    expect(blocked.blocked.length).toBe(1);
    expect(blocked.cards[0]?.title).toBe((cards[0] as StructureSceneCard).title);
  });

  it("격자 열 이동은 잠긴 장면 자리를 지킨다", () => {
    const cards = sceneCards();
    const locks = lockPlanningItem({}, {
      itemId: (cards[1] as StructureSceneCard).id,
      kind: "scene",
      label: (cards[1] as StructureSceneCard).title,
    });
    const moved = moveSceneInGrid(
      cards,
      (cards[0] as StructureSceneCard).id,
      4,
      locks,
    );
    expect(moved.ok).toBe(false);
  });

  it("격자·카드·지도가 어긋나면 항목별로 보고한다", () => {
    const cards = sceneCards();
    const plotlineCards = sceneCardsToPlotlineCards(cards, tracks);
    const synced = syncStructureMapFromSceneCards(null, cards, {
      workTitle: "작품",
    });
    const ok = gridSyncReport({
      sceneCards: cards,
      plotlineCards,
      map: synced.map,
    });
    expect(ok.inSync).toBe(true);

    const drifted = gridSyncReport({
      sceneCards: cards.slice(1),
      plotlineCards,
      map: synced.map,
    });
    expect(drifted.inSync).toBe(false);
    expect(drifted.orphanGridCardIds.length).toBeGreaterThan(0);
    expect(drifted.orphanMapSceneNodeIds.length).toBe(1);
  });
});
