/**
 * 기획 흐름 연결 — 구조 템플릿 → 장면 카드 → 단계 파이프라인 → 구조 지도.
 *
 * 네 표면이 따로 놀지 않게 한 흐름으로 잇는다:
 * - 템플릿 적용은 장면 카드를 만들고, 잠긴 카드는 건드리지 않는다.
 * - 장면 카드에서 채운 칸만 모아 트리트먼트·시나리오 초안 "제안"을
 *   만든다. 자동 적용하지 않는다 — 적용은 작가가 누른다.
 * - 장면 카드는 구조 지도 노드로 동기화되고, 지도에서 고친 장면
 *   제목은 카드로 되돌아온다. 잠긴 장면은 양쪽 모두 불변이다.
 * - 흐름 상태는 단계별 완료·현재·막힘을 숫자로 돌려준다.
 */
import {
  isPlanningLocked,
  stageLockId,
  writeStoryStageDraftWithLocks,
  type PlanningLocks,
} from "./studio-planning-locks";
import {
  buildSceneCardsFromTemplate,
  createManualSceneCard,
  mergeSceneCards,
  renumberSceneCards,
  sceneCardCompleteness,
  type StructureSceneCard,
} from "./studio-structure-scene-cards";
import {
  STORY_STAGE_IDS,
  canWriteStoryStage,
  storyStagePipelineProgress,
  type StoryStageId,
  type StoryStagePipeline,
} from "./studio-story-stage-pipeline";
import {
  STORY_MAP_KIND_COLORS,
  makeStoryMapNode,
  storyMapDepthFirst,
  type StoryMapNode,
  type StoryMapRelation,
  type StoryStructureMap,
} from "./story-structure-map-model";

// ---------------------------------------------------------------------------
// 템플릿 → 장면 카드 (잠금 존중)
// ---------------------------------------------------------------------------

export interface ApplyTemplateFlowResult {
  readonly cards: readonly StructureSceneCard[];
  readonly addedIds: readonly string[];
  /** 이미 있어서 다시 넣지 않은 비트 카드 id. 잠긴 카드도 여기 든다. */
  readonly skippedIds: readonly string[];
}

export function applyTemplateToSceneCards(input: {
  readonly templateId: string;
  readonly existingCards: readonly StructureSceneCard[];
  readonly episodeIds?: readonly string[];
  readonly characterIds?: readonly string[];
  readonly locks?: PlanningLocks;
}): ApplyTemplateFlowResult {
  const built = buildSceneCardsFromTemplate({
    templateId: input.templateId,
    episodeIds: input.episodeIds ?? [],
    characterIds: input.characterIds ?? [],
  });
  const beforeIds = new Set(input.existingCards.map((card) => card.id));
  const cards = mergeSceneCards(input.existingCards, built);
  const afterIds = new Set(cards.map((card) => card.id));
  return Object.freeze({
    cards,
    addedIds: Object.freeze(
      built.filter((card) => !beforeIds.has(card.id) && afterIds.has(card.id)).map((c) => c.id),
    ),
    skippedIds: Object.freeze(
      built.filter((card) => beforeIds.has(card.id) || !afterIds.has(card.id)).map((c) => c.id),
    ),
  });
}

// ---------------------------------------------------------------------------
// 장면 카드 → 단계 초안 제안 (자동 적용 금지)
// ---------------------------------------------------------------------------

export interface StageDraftProposal {
  readonly stageId: StoryStageId;
  readonly text: string;
  readonly sourceCardIds: readonly string[];
  /** 목표·갈등·전환이 다 찬 카드 수 / 전체 카드 수. */
  readonly completeCards: number;
  readonly cardCount: number;
  readonly canApply: boolean;
  readonly blockedReason: "locked" | "previous-not-approved" | "empty" | null;
}

/**
 * 카드에서 작가가 쓴 칸만 모아 단계 초안 제안을 만든다.
 * 템플릿 안내 문장은 넣지 않는다.
 */
export function proposeStageDraftFromSceneCards(
  pipeline: StoryStagePipeline,
  cards: readonly StructureSceneCard[],
  stageId: StoryStageId,
  locks: PlanningLocks,
): StageDraftProposal {
  const ordered = renumberSceneCards(cards);
  const lines: string[] = [];
  const sourceCardIds: string[] = [];
  for (const card of ordered) {
    const slots = (
      [
        ["목표", card.goal],
        ["갈등", card.conflict],
        ["전환", card.turn],
      ] as const
    ).filter(([, value]) => value.trim().length > 0);
    if (slots.length === 0) continue;
    sourceCardIds.push(card.id);
    lines.push(
      `S#${card.sceneNumber} ${card.title}`,
      ...slots.map(([label, value]) => `${label}: ${value.trim()}`),
      "",
    );
  }
  const text = lines.join("\n").trim();
  const completeness = sceneCardCompleteness(ordered);
  const blockedReason = !text
    ? "empty"
    : isPlanningLocked(locks, stageLockId(stageId))
      ? "locked"
      : !canWriteStoryStage(pipeline, stageId)
        ? "previous-not-approved"
        : null;
  return Object.freeze({
    stageId,
    text,
    sourceCardIds: Object.freeze(sourceCardIds),
    completeCards: completeness.completeCards,
    cardCount: completeness.cardCount,
    canApply: blockedReason === null,
    blockedReason,
  });
}

export type ApplyStageProposalResult =
  | { readonly ok: true; readonly pipeline: StoryStagePipeline }
  | {
      readonly ok: false;
      readonly reason: "locked" | "previous-not-approved" | "empty" | "not-draft";
    };

/** 제안 적용 — 작가가 눌렀을 때만 초안으로 넣는다. 승인은 별도 단계다. */
export function applyStageDraftProposal(
  pipeline: StoryStagePipeline,
  proposal: StageDraftProposal,
  locks: PlanningLocks,
  now: number = Date.now(),
): ApplyStageProposalResult {
  if (!proposal.canApply) {
    return { ok: false, reason: proposal.blockedReason ?? "empty" };
  }
  const result = writeStoryStageDraftWithLocks(
    pipeline,
    proposal.stageId,
    proposal.text,
    locks,
    now,
  );
  if (result.ok) return { ok: true, pipeline: result.pipeline };
  if (result.reason === "locked") return { ok: false, reason: "locked" };
  if (result.reason === "previous_not_approved") {
    return { ok: false, reason: "previous-not-approved" };
  }
  if (result.reason === "empty_text") return { ok: false, reason: "empty" };
  return { ok: false, reason: "not-draft" };
}

// ---------------------------------------------------------------------------
// 장면 카드 ↔ 구조 지도 동기화
// ---------------------------------------------------------------------------

export const MAP_WORK_NODE_ID = "map-work";
export const MAP_SCENE_NODE_PREFIX = "map-scene:";
export const MAP_EPISODE_NODE_PREFIX = "map-episode:";
export const MAP_CHARACTER_NODE_PREFIX = "map-character:";
export const MAP_PLACE_NODE_PREFIX = "map-place:";

export function mapSceneNodeId(cardId: string): string {
  return `${MAP_SCENE_NODE_PREFIX}${cardId}`;
}

function sceneNodeStatus(card: StructureSceneCard): StoryMapNode["status"] {
  const filled = [card.goal, card.conflict, card.turn].filter(
    (value) => value.trim().length > 0,
  ).length;
  if (filled === 3) return "fixed";
  if (filled > 0) return "draft";
  return "idea";
}

function sceneNodeMemo(card: StructureSceneCard): string {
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

export interface SceneMapSyncOptions {
  readonly workTitle: string;
  readonly episodeTitles?: Readonly<Record<string, string>>;
  readonly characterNames?: Readonly<Record<string, string>>;
  readonly locationNames?: Readonly<Record<string, string>>;
  readonly locks?: PlanningLocks;
  /** 카드가 사라진 생성 장면 노드를 지울지. 잠긴 노드는 어느 쪽이든 남는다. */
  readonly pruneRemovedScenes?: boolean;
}

export interface SceneMapSyncResult {
  readonly map: StoryStructureMap;
  readonly addedNodeIds: readonly string[];
  readonly updatedNodeIds: readonly string[];
  readonly prunedNodeIds: readonly string[];
  /** 잠겨서 동기화에서 건드리지 않은 장면 노드 id. */
  readonly keptLockedNodeIds: readonly string[];
}

/**
 * 장면 카드를 구조 지도에 반영한다. 작가가 지도에서 직접 만든
 * 노드(메모·수기 장면 등)는 건드리지 않는다.
 */
export function syncStructureMapFromSceneCards(
  map: StoryStructureMap | null,
  cards: readonly StructureSceneCard[],
  options: SceneMapSyncOptions,
): SceneMapSyncResult {
  const locks = options.locks ?? {};
  const ordered = renumberSceneCards(cards);
  const nodes = new Map<string, StoryMapNode>(
    (map?.nodes ?? []).map((node) => [node.id, node]),
  );
  const relations = new Map<string, StoryMapRelation>(
    (map?.relations ?? []).map((relation) => [relation.id, relation]),
  );
  const added: string[] = [];
  const updated: string[] = [];
  const keptLocked: string[] = [];

  const upsert = (node: StoryMapNode, lockItemId: string | null): void => {
    const existing = nodes.get(node.id);
    if (!existing) {
      nodes.set(node.id, node);
      added.push(node.id);
      return;
    }
    if (lockItemId && isPlanningLocked(locks, lockItemId)) {
      keptLocked.push(node.id);
      return;
    }
    if (
      existing.title !== node.title ||
      existing.memo !== node.memo ||
      existing.parentId !== node.parentId ||
      existing.status !== node.status
    ) {
      // 좌표·접힘·색은 지도에서 정한 값을 지킨다.
      nodes.set(node.id, {
        ...existing,
        title: node.title,
        memo: node.memo,
        parentId: node.parentId,
        status: node.status,
      });
      updated.push(node.id);
    }
  };

  upsert(
    {
      ...makeStoryMapNode({
        id: MAP_WORK_NODE_ID,
        parentId: null,
        kind: "work",
        title: options.workTitle.trim() || "새 작품",
      }),
      status: "draft",
    },
    null,
  );

  const episodeIds = [
    ...new Set(
      ordered
        .map((card) => card.episodeId)
        .filter((id): id is string => id !== null),
    ),
  ];
  for (const episodeId of episodeIds) {
    upsert(
      {
        ...makeStoryMapNode({
          id: `${MAP_EPISODE_NODE_PREFIX}${episodeId}`,
          parentId: MAP_WORK_NODE_ID,
          kind: "episode",
          title: options.episodeTitles?.[episodeId] ?? episodeId,
        }),
        status: "draft",
      },
      null,
    );
  }

  const characterIds = [...new Set(ordered.flatMap((card) => card.characterIds))];
  for (const characterId of characterIds) {
    upsert(
      makeStoryMapNode({
        id: `${MAP_CHARACTER_NODE_PREFIX}${characterId}`,
        parentId: MAP_WORK_NODE_ID,
        kind: "character",
        title: options.characterNames?.[characterId] ?? characterId,
      }),
      characterId,
    );
  }
  const locationIds = [
    ...new Set(
      ordered
        .map((card) => card.locationId)
        .filter((id): id is string => id !== null),
    ),
  ];
  for (const locationId of locationIds) {
    upsert(
      makeStoryMapNode({
        id: `${MAP_PLACE_NODE_PREFIX}${locationId}`,
        parentId: MAP_WORK_NODE_ID,
        kind: "place",
        title: options.locationNames?.[locationId] ?? locationId,
      }),
      locationId,
    );
  }

  for (const card of ordered) {
    const nodeId = mapSceneNodeId(card.id);
    upsert(
      {
        ...makeStoryMapNode({
          id: nodeId,
          parentId: card.episodeId
            ? `${MAP_EPISODE_NODE_PREFIX}${card.episodeId}`
            : MAP_WORK_NODE_ID,
          kind: "scene",
          title: `S#${card.sceneNumber} ${card.title}`.trim(),
          memo: sceneNodeMemo(card),
        }),
        status: sceneNodeStatus(card),
        color: STORY_MAP_KIND_COLORS.scene,
      },
      card.id,
    );
    for (const characterId of card.characterIds) {
      const relationId = `rel:${nodeId}:character:${characterId}`;
      if (!relations.has(relationId)) {
        relations.set(relationId, {
          id: relationId,
          fromId: nodeId,
          toId: `${MAP_CHARACTER_NODE_PREFIX}${characterId}`,
          label: "등장",
        });
      }
    }
    if (card.locationId) {
      const relationId = `rel:${nodeId}:place:${card.locationId}`;
      if (!relations.has(relationId)) {
        relations.set(relationId, {
          id: relationId,
          fromId: nodeId,
          toId: `${MAP_PLACE_NODE_PREFIX}${card.locationId}`,
          label: "장소",
        });
      }
    }
  }

  const pruned: string[] = [];
  if (options.pruneRemovedScenes) {
    const liveSceneNodeIds = new Set(ordered.map((card) => mapSceneNodeId(card.id)));
    for (const node of nodes.values()) {
      if (!node.id.startsWith(MAP_SCENE_NODE_PREFIX)) continue;
      if (liveSceneNodeIds.has(node.id)) continue;
      const cardId = node.id.slice(MAP_SCENE_NODE_PREFIX.length);
      if (isPlanningLocked(locks, cardId)) {
        keptLocked.push(node.id);
        continue;
      }
      nodes.delete(node.id);
      pruned.push(node.id);
      for (const relation of relations.values()) {
        if (relation.fromId === node.id || relation.toId === node.id) {
          relations.delete(relation.id);
        }
      }
    }
  }

  return Object.freeze({
    map: Object.freeze({
      version: 1 as const,
      nodes: Object.freeze([...nodes.values()]),
      relations: Object.freeze([...relations.values()]),
    }),
    addedNodeIds: Object.freeze(added),
    updatedNodeIds: Object.freeze(updated),
    prunedNodeIds: Object.freeze(pruned),
    keptLockedNodeIds: Object.freeze([...new Set(keptLocked)]),
  });
}

export interface SceneCardsFromMapResult {
  readonly cards: readonly StructureSceneCard[];
  readonly addedIds: readonly string[];
  readonly retitledIds: readonly string[];
  readonly keptLockedIds: readonly string[];
}

/**
 * 지도에서 장면 카드로 되돌린다. 생성 노드(map-scene:)는 기존 카드와
 * 짝을 맞추고, 지도에서 새로 만든 장면 노드는 수기 카드가 된다.
 * 순서는 지도의 깊이 우선 순서를 따른다.
 */
export function sceneCardsFromStructureMap(
  map: StoryStructureMap,
  existingCards: readonly StructureSceneCard[],
  locks: PlanningLocks,
): SceneCardsFromMapResult {
  const existingById = new Map(existingCards.map((card) => [card.id, card]));
  const addedIds: string[] = [];
  const retitledIds: string[] = [];
  const keptLockedIds: string[] = [];
  const next: StructureSceneCard[] = [];
  const seenCardIds = new Set<string>();

  for (const { node } of storyMapDepthFirst(map)) {
    if (node.kind !== "scene") continue;
    const cardId = node.id.startsWith(MAP_SCENE_NODE_PREFIX)
      ? node.id.slice(MAP_SCENE_NODE_PREFIX.length)
      : `scene-map-${node.id}`;
    if (seenCardIds.has(cardId)) continue;
    seenCardIds.add(cardId);
    const title = node.title.replace(/^S#\d+\s*/u, "").trim() || node.title;
    const existing = existingById.get(cardId);
    if (!existing) {
      addedIds.push(cardId);
      next.push(createManualSceneCard({ id: cardId, title }));
      continue;
    }
    if (isPlanningLocked(locks, cardId)) {
      keptLockedIds.push(cardId);
      next.push(existing);
      continue;
    }
    if (existing.title !== title) {
      retitledIds.push(cardId);
      next.push(Object.freeze({ ...existing, title }));
    } else {
      next.push(existing);
    }
  }
  // 지도에 없는 기존 카드는 지우지 않고 뒤에 남긴다.
  for (const card of existingCards) {
    if (!seenCardIds.has(card.id)) next.push(card);
  }
  return Object.freeze({
    cards: renumberSceneCards(next),
    addedIds: Object.freeze(addedIds),
    retitledIds: Object.freeze(retitledIds),
    keptLockedIds: Object.freeze(keptLockedIds),
  });
}

// ---------------------------------------------------------------------------
// 흐름 상태
// ---------------------------------------------------------------------------

export type PlanningFlowStepId = "template" | "scene-cards" | "stages" | "map";
export type PlanningFlowStepState = "done" | "current" | "blocked" | "empty";

export interface PlanningFlowStep {
  readonly id: PlanningFlowStepId;
  readonly label: string;
  readonly state: PlanningFlowStepState;
  readonly count: number;
  readonly total: number;
}

export function planningFlowStatus(input: {
  readonly cards: readonly StructureSceneCard[];
  readonly pipeline: StoryStagePipeline | null;
  readonly map: StoryStructureMap | null;
}): readonly PlanningFlowStep[] {
  const completeness = sceneCardCompleteness(input.cards);
  const templateCards = input.cards.filter((card) => card.templateId !== null);
  const progress = input.pipeline
    ? storyStagePipelineProgress(input.pipeline)
    : null;
  const mapSceneCount = (input.map?.nodes ?? []).filter(
    (node) => node.kind === "scene",
  ).length;
  const stagesApproved = progress?.approvedCount ?? 0;

  const steps: PlanningFlowStep[] = [
    {
      id: "template",
      label: "구조 템플릿",
      state: templateCards.length > 0 ? "done" : "current",
      count: templateCards.length,
      total: input.cards.length,
    },
    {
      id: "scene-cards",
      label: "장면 카드",
      state:
        input.cards.length === 0
          ? "blocked"
          : completeness.completeCards === completeness.cardCount
            ? "done"
            : "current",
      count: completeness.completeCards,
      total: completeness.cardCount,
    },
    {
      id: "stages",
      label: "단계 생성",
      state:
        input.cards.length === 0
          ? "blocked"
          : stagesApproved === STORY_STAGE_IDS.length
            ? "done"
            : "current",
      count: stagesApproved,
      total: STORY_STAGE_IDS.length,
    },
    {
      id: "map",
      label: "구조 지도",
      state:
        input.cards.length === 0
          ? "blocked"
          : mapSceneCount >= input.cards.length && mapSceneCount > 0
            ? "done"
            : "current",
      count: mapSceneCount,
      total: input.cards.length,
    },
  ];
  return Object.freeze(steps.map((step) => Object.freeze(step)));
}
