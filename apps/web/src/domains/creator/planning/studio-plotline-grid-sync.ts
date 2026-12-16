/**
 * 플롯라인 격자 동기화 — 행은 플롯라인, 열은 장면 카드.
 *
 * 기존 플롯라인 타임라인(행=플롯라인, 열=회차)과 축이 다르다.
 * 여기는 열이 장면이라 콘티 흐름과 바로 맞물린다:
 * - 장면 카드에서 메인 플롯 카드와 인물 아크 카드를 만든다.
 * - 격자에서 고친 제목·인물·장소는 장면 카드로 되돌아온다.
 * - 잠긴 장면은 격자 편집·이동에서 바뀌지 않고, 막힌 항목을 보고한다.
 * - 구조 지도 장면 노드와 격자 열이 같은 장면 집합인지 점검한다.
 */
import {
  isPlanningLocked,
  moveSceneCardWithLocks,
  type BlockedPlanningChange,
  type PlanningLocks,
} from "./studio-planning-locks";
import {
  MAIN_PLOTLINE_ID,
  type PlotlineCard,
  type PlotlineTrack,
} from "./studio-plotline-timeline";
import {
  renumberSceneCards,
  type StructureSceneCard,
} from "./studio-structure-scene-cards";
import { MAP_SCENE_NODE_PREFIX } from "./studio-planning-flow";
import type { StoryStructureMap } from "./story-structure-map-model";

export const GRID_CARD_PREFIX = "grid:";

export function gridCardId(trackId: string, sceneCardId: string): string {
  return `${GRID_CARD_PREFIX}${trackId}:${sceneCardId}`;
}

function sceneSummary(card: StructureSceneCard): string {
  return (
    [
      ["목표", card.goal],
      ["갈등", card.conflict],
      ["전환", card.turn],
    ] as const
  )
    .filter(([, value]) => value.trim().length > 0)
    .map(([label, value]) => `${label}: ${value.trim()}`)
    .join("\n");
}

/** 장면 카드 → 격자 카드. 메인 행은 전 장면, 인물 아크 행은 등장 장면만. */
export function sceneCardsToPlotlineCards(
  cards: readonly StructureSceneCard[],
  tracks: readonly PlotlineTrack[],
): readonly PlotlineCard[] {
  const ordered = renumberSceneCards(cards);
  const result: PlotlineCard[] = [];
  for (const track of tracks) {
    for (const card of ordered) {
      const onTrack =
        track.kind === "main"
          ? true
          : track.kind === "character-arc"
            ? track.characterId !== null &&
              card.characterIds.includes(track.characterId)
            : false;
      if (!onTrack) continue;
      result.push(
        Object.freeze({
          id: gridCardId(track.id, card.id),
          plotlineId: track.id,
          episodeId: card.episodeId ?? "",
          title: card.title,
          summary: sceneSummary(card),
          characterIds: Object.freeze([...card.characterIds]),
          locationId: card.locationId,
          order: card.order,
          templateBeatKey: card.beatKey,
        }),
      );
    }
  }
  return Object.freeze(result);
}

export interface PlotlineGridCell {
  readonly trackId: string;
  readonly sceneCardId: string;
  readonly sceneNumber: number;
  /** 이 행·열에 놓인 격자 카드. 비어 있으면 null. */
  readonly card: PlotlineCard | null;
  readonly locked: boolean;
}

export interface PlotlineGridRow {
  readonly track: PlotlineTrack;
  readonly cells: readonly PlotlineGridCell[];
  readonly filledCount: number;
}

export interface PlotlineSceneGrid {
  readonly columns: readonly StructureSceneCard[];
  readonly rows: readonly PlotlineGridRow[];
  readonly totalCells: number;
  readonly filledCells: number;
}

/** 행 × 장면 열 격자를 만든다. 격자 카드가 없으면 장면에서 만들어 채운다. */
export function buildPlotlineSceneGrid(input: {
  readonly tracks: readonly PlotlineTrack[];
  readonly sceneCards: readonly StructureSceneCard[];
  readonly plotlineCards?: readonly PlotlineCard[];
  readonly locks?: PlanningLocks;
}): PlotlineSceneGrid {
  const columns = renumberSceneCards(input.sceneCards);
  const locks = input.locks ?? {};
  const plotlineCards =
    input.plotlineCards ?? sceneCardsToPlotlineCards(columns, input.tracks);
  const byCell = new Map(
    plotlineCards.map((card) => [`${card.plotlineId}\n${card.id}`, card]),
  );
  const rows = input.tracks.map((track) => {
    const cells = columns.map((scene) => {
      const card =
        byCell.get(`${track.id}\n${gridCardId(track.id, scene.id)}`) ?? null;
      return Object.freeze({
        trackId: track.id,
        sceneCardId: scene.id,
        sceneNumber: scene.sceneNumber,
        card,
        locked: isPlanningLocked(locks, scene.id),
      });
    });
    return Object.freeze({
      track,
      cells: Object.freeze(cells),
      filledCount: cells.filter((cell) => cell.card !== null).length,
    });
  });
  return Object.freeze({
    columns,
    rows: Object.freeze(rows),
    totalCells: rows.length * columns.length,
    filledCells: rows.reduce((sum, row) => sum + row.filledCount, 0),
  });
}

export interface ApplyGridCardsResult {
  readonly cards: readonly StructureSceneCard[];
  readonly changedIds: readonly string[];
  readonly blocked: readonly BlockedPlanningChange[];
}

function parseSummarySlots(summary: string): {
  readonly goal?: string;
  readonly conflict?: string;
  readonly turn?: string;
} {
  const slots: { goal?: string; conflict?: string; turn?: string } = {};
  for (const line of summary.split("\n")) {
    const match = /^(목표|갈등|전환):\s*(.*)$/u.exec(line.trim());
    if (!match) continue;
    const value = (match[2] ?? "").trim();
    if (match[1] === "목표") slots.goal = value;
    if (match[1] === "갈등") slots.conflict = value;
    if (match[1] === "전환") slots.turn = value;
  }
  return slots;
}

/**
 * 격자 카드 편집을 장면 카드로 되돌린다. 메인 행 카드만 장면의
 * 정본으로 삼고, 잠긴 장면은 바꾸지 않고 막힌 목록에 넣는다.
 */
export function applyPlotlineCardsToSceneCards(
  plotlineCards: readonly PlotlineCard[],
  sceneCards: readonly StructureSceneCard[],
  locks: PlanningLocks,
): ApplyGridCardsResult {
  const mainBySceneId = new Map<string, PlotlineCard>();
  for (const card of plotlineCards) {
    if (card.plotlineId !== MAIN_PLOTLINE_ID) continue;
    if (!card.id.startsWith(`${GRID_CARD_PREFIX}${MAIN_PLOTLINE_ID}:`)) continue;
    mainBySceneId.set(
      card.id.slice(`${GRID_CARD_PREFIX}${MAIN_PLOTLINE_ID}:`.length),
      card,
    );
  }
  const changedIds: string[] = [];
  const blocked: BlockedPlanningChange[] = [];
  const next = sceneCards.map((scene) => {
    const gridCard = mainBySceneId.get(scene.id);
    if (!gridCard) return scene;
    const slots = parseSummarySlots(gridCard.summary);
    const candidate: StructureSceneCard = Object.freeze({
      ...scene,
      title: gridCard.title.trim() || scene.title,
      goal: slots.goal ?? scene.goal,
      conflict: slots.conflict ?? scene.conflict,
      turn: slots.turn ?? scene.turn,
      characterIds: Object.freeze([...gridCard.characterIds]),
      locationId: gridCard.locationId,
      episodeId: gridCard.episodeId || scene.episodeId,
    });
    const changed =
      candidate.title !== scene.title ||
      candidate.goal !== scene.goal ||
      candidate.conflict !== scene.conflict ||
      candidate.turn !== scene.turn ||
      candidate.locationId !== scene.locationId ||
      candidate.episodeId !== scene.episodeId ||
      candidate.characterIds.join("\n") !== scene.characterIds.join("\n");
    if (!changed) return scene;
    if (isPlanningLocked(locks, scene.id)) {
      blocked.push({
        itemId: scene.id,
        kind: "scene",
        label: locks[scene.id]?.label ?? scene.title,
        action: "regenerate",
      });
      return scene;
    }
    changedIds.push(scene.id);
    return candidate;
  });
  return Object.freeze({
    cards: renumberSceneCards(next),
    changedIds: Object.freeze(changedIds),
    blocked: Object.freeze(blocked),
  });
}

/** 격자 열 이동 — 장면 순서 이동과 같은 규칙(잠긴 장면 자리 불변). */
export function moveSceneInGrid(
  sceneCards: readonly StructureSceneCard[],
  sceneCardId: string,
  targetColumnIndex: number,
  locks: PlanningLocks,
): ReturnType<typeof moveSceneCardWithLocks> {
  return moveSceneCardWithLocks(sceneCards, sceneCardId, targetColumnIndex, locks);
}

export interface GridSyncReport {
  /** 메인 행 카드가 없는 장면 id. */
  readonly scenesMissingMainCard: readonly string[];
  /** 짝 장면이 없는 격자 카드 id. */
  readonly orphanGridCardIds: readonly string[];
  /** 격자와 장면 제목이 어긋난 장면 id. */
  readonly titleDriftSceneIds: readonly string[];
  /** 구조 지도에 장면 노드가 없는 장면 id. */
  readonly scenesMissingMapNode: readonly string[];
  /** 격자에 없는 구조 지도 장면 노드 id. */
  readonly orphanMapSceneNodeIds: readonly string[];
  readonly inSync: boolean;
}

/** 격자·장면 카드·구조 지도가 같은 장면 집합을 보는지 점검한다. */
export function gridSyncReport(input: {
  readonly sceneCards: readonly StructureSceneCard[];
  readonly plotlineCards: readonly PlotlineCard[];
  readonly map: StoryStructureMap | null;
}): GridSyncReport {
  const sceneIds = new Set(input.sceneCards.map((card) => card.id));
  const mainSceneIds = new Set<string>();
  const orphanGridCardIds: string[] = [];
  const titleDriftSceneIds: string[] = [];
  const sceneById = new Map(input.sceneCards.map((card) => [card.id, card]));
  for (const card of input.plotlineCards) {
    if (!card.id.startsWith(GRID_CARD_PREFIX)) continue;
    // 트랙 id에도 콜론이 들어갈 수 있어 장면 id 접미사로 짝을 찾는다.
    const sceneId = [...sceneIds]
      .sort((a, b) => b.length - a.length)
      .find((id) => card.id.endsWith(`:${id}`));
    if (!sceneId) {
      orphanGridCardIds.push(card.id);
      continue;
    }
    const trackId = card.id.slice(
      GRID_CARD_PREFIX.length,
      card.id.length - sceneId.length - 1,
    );
    if (trackId === MAIN_PLOTLINE_ID) {
      mainSceneIds.add(sceneId);
      if (sceneById.get(sceneId)?.title !== card.title) {
        titleDriftSceneIds.push(sceneId);
      }
    }
  }
  const scenesMissingMainCard = input.sceneCards
    .filter((card) => !mainSceneIds.has(card.id))
    .map((card) => card.id);

  const mapSceneCardIds = new Set<string>();
  const orphanMapSceneNodeIds: string[] = [];
  for (const node of input.map?.nodes ?? []) {
    if (node.kind !== "scene" || !node.id.startsWith(MAP_SCENE_NODE_PREFIX)) {
      continue;
    }
    const sceneId = node.id.slice(MAP_SCENE_NODE_PREFIX.length);
    if (sceneIds.has(sceneId)) mapSceneCardIds.add(sceneId);
    else orphanMapSceneNodeIds.push(node.id);
  }
  const scenesMissingMapNode = input.map
    ? input.sceneCards
        .filter((card) => !mapSceneCardIds.has(card.id))
        .map((card) => card.id)
    : [];

  const inSync =
    scenesMissingMainCard.length === 0 &&
    orphanGridCardIds.length === 0 &&
    titleDriftSceneIds.length === 0 &&
    scenesMissingMapNode.length === 0 &&
    orphanMapSceneNodeIds.length === 0;
  return Object.freeze({
    scenesMissingMainCard: Object.freeze(scenesMissingMainCard),
    orphanGridCardIds: Object.freeze(orphanGridCardIds),
    titleDriftSceneIds: Object.freeze(titleDriftSceneIds),
    scenesMissingMapNode: Object.freeze(scenesMissingMapNode),
    orphanMapSceneNodeIds: Object.freeze(orphanMapSceneNodeIds),
    inSync,
  });
}
