/**
 * 기획 항목 잠금 — 잠긴 항목은 재생성·단계 생성·이동·삭제에서 바뀌지 않는다.
 *
 * 원칙:
 * - 잠금은 항목 단위다. 인물·장소·비트·장면·단계·그림체·형식을 같은
 *   규칙으로 다룬다. 잠기지 않은 항목은 자유 항목이다.
 * - 잠긴 항목을 바꾸려는 시도는 조용히 버리지 않는다. 무엇이 막혔는지
 *   목록으로 돌려줘서 화면이 그대로 보여줄 수 있게 한다.
 * - 이 모델은 저장하지 않는다. 잠금 목록의 보관·동기화는 호출자 몫이다.
 */
import {
  renumberSceneCards,
  type StructureSceneCard,
} from "./studio-structure-scene-cards";
import {
  writeStoryStageDraft,
  type StoryStageId,
  type StoryStagePipeline,
  type StoryStageResult,
} from "./studio-story-stage-pipeline";

export type PlanningItemKind =
  | "character"
  | "location"
  | "beat"
  | "scene"
  | "stage"
  | "style"
  | "format";

export const PLANNING_ITEM_KIND_LABELS: Readonly<
  Record<PlanningItemKind, string>
> = Object.freeze({
  character: "인물",
  location: "장소",
  beat: "비트",
  scene: "장면",
  stage: "단계",
  style: "그림체",
  format: "형식",
});

export interface PlanningLock {
  readonly itemId: string;
  readonly kind: PlanningItemKind;
  readonly label: string;
  readonly lockedBy: string;
  readonly lockedAt: number;
  readonly reason: string;
}

/** itemId → 잠금. 없는 항목은 자유 항목이다. */
export type PlanningLocks = Readonly<Record<string, PlanningLock>>;

export const EMPTY_PLANNING_LOCKS: PlanningLocks = Object.freeze({});

/** 단계 잠금의 itemId 규칙. 단계 id와 겹치지 않게 접두사를 붙인다. */
export function stageLockId(stageId: StoryStageId): string {
  return `stage:${stageId}`;
}

export function isPlanningLocked(
  locks: PlanningLocks,
  itemId: string,
): boolean {
  return locks[itemId] !== undefined;
}

export function lockedPlanningIds(
  locks: PlanningLocks,
): readonly string[] {
  return Object.freeze(Object.keys(locks).sort());
}

export function lockPlanningItem(
  locks: PlanningLocks,
  input: {
    readonly itemId: string;
    readonly kind: PlanningItemKind;
    readonly label: string;
    readonly lockedBy?: string;
    readonly reason?: string;
    readonly now?: number;
  },
): PlanningLocks {
  const itemId = input.itemId.trim();
  if (!itemId || locks[itemId]) return locks;
  return Object.freeze({
    ...locks,
    [itemId]: Object.freeze({
      itemId,
      kind: input.kind,
      label: input.label.trim() || itemId,
      lockedBy: (input.lockedBy ?? "").trim(),
      lockedAt: input.now ?? Date.now(),
      reason: (input.reason ?? "").trim(),
    }),
  });
}

export function unlockPlanningItem(
  locks: PlanningLocks,
  itemId: string,
): PlanningLocks {
  if (!locks[itemId]) return locks;
  const next = { ...locks };
  delete next[itemId];
  return Object.freeze(next);
}

export function togglePlanningLock(
  locks: PlanningLocks,
  input: Parameters<typeof lockPlanningItem>[1],
): PlanningLocks {
  return isPlanningLocked(locks, input.itemId)
    ? unlockPlanningItem(locks, input.itemId)
    : lockPlanningItem(locks, input);
}

export interface BlockedPlanningChange {
  readonly itemId: string;
  readonly kind: PlanningItemKind;
  readonly label: string;
  readonly action: "regenerate" | "move" | "delete" | "write-stage";
}

export interface PlanningLockImpact {
  readonly lockedCount: number;
  readonly freeCount: number;
  /** 재생성 대상이 되는 자유 항목 수. 잠긴 항목은 세지 않는다. */
  readonly regenerationTargetCount: number;
  readonly lockedLabels: readonly string[];
}

/** 변경 전에 보여줄 영향 범위 — 잠긴 수와 실제 재생성 대상 수. */
export function planningLockImpact(
  locks: PlanningLocks,
  itemIds: readonly string[],
): PlanningLockImpact {
  const unique = [...new Set(itemIds)];
  const locked = unique.filter((id) => isPlanningLocked(locks, id));
  return Object.freeze({
    lockedCount: locked.length,
    freeCount: unique.length - locked.length,
    regenerationTargetCount: unique.length - locked.length,
    lockedLabels: Object.freeze(
      locked.map((id) => locks[id]?.label ?? id),
    ),
  });
}

export interface SceneCardRegenerationResult {
  readonly cards: readonly StructureSceneCard[];
  /** 잠겨서 기존 카드를 그대로 지킨 장면 id. */
  readonly keptLockedIds: readonly string[];
  /** 자유 항목이라 새 카드로 바뀐 장면 id. */
  readonly replacedIds: readonly string[];
  readonly addedIds: readonly string[];
  /** 삭제 제안에서 잠겨 살아남은 장면 id. */
  readonly keptFromDeletionIds: readonly string[];
}

/**
 * 장면 카드 재생성 병합. 같은 id의 새 카드가 와도 잠긴 카드는 기존
 * 객체 그대로 남는다(참조 동일). 새 목록에 없는 카드는 삭제 제안으로
 * 보되, 잠긴 카드는 지우지 않는다.
 */
export function applySceneCardRegeneration(
  existing: readonly StructureSceneCard[],
  regenerated: readonly StructureSceneCard[],
  locks: PlanningLocks,
): SceneCardRegenerationResult {
  const regeneratedById = new Map(regenerated.map((card) => [card.id, card]));
  const existingIds = new Set(existing.map((card) => card.id));
  const keptLockedIds: string[] = [];
  const replacedIds: string[] = [];
  const keptFromDeletionIds: string[] = [];
  const next: StructureSceneCard[] = [];

  for (const card of existing) {
    const replacement = regeneratedById.get(card.id);
    if (!replacement) {
      if (isPlanningLocked(locks, card.id)) {
        keptFromDeletionIds.push(card.id);
        next.push(card);
      }
      continue;
    }
    if (isPlanningLocked(locks, card.id)) {
      keptLockedIds.push(card.id);
      next.push(card);
    } else {
      replacedIds.push(card.id);
      next.push(replacement);
    }
  }
  const addedIds: string[] = [];
  for (const card of regenerated) {
    if (existingIds.has(card.id)) continue;
    addedIds.push(card.id);
    next.push(card);
  }
  return Object.freeze({
    cards: renumberSceneCards(next),
    keptLockedIds: Object.freeze(keptLockedIds),
    replacedIds: Object.freeze(replacedIds),
    addedIds: Object.freeze(addedIds),
    keptFromDeletionIds: Object.freeze(keptFromDeletionIds),
  });
}

export type MoveSceneCardResult =
  | { readonly ok: true; readonly cards: readonly StructureSceneCard[] }
  | {
      readonly ok: false;
      readonly reason: "locked" | "would-shift-locked" | "not-found";
      readonly blocked: readonly BlockedPlanningChange[];
    };

/**
 * 장면 이동. 옮기는 카드가 잠겼거나, 이동으로 잠긴 카드의 자리가
 * 바뀌면 막는다. 잠긴 카드의 순서까지 불변으로 지킨다.
 */
export function moveSceneCardWithLocks(
  cards: readonly StructureSceneCard[],
  cardId: string,
  targetIndex: number,
  locks: PlanningLocks,
): MoveSceneCardResult {
  const from = cards.findIndex((card) => card.id === cardId);
  if (from < 0) return { ok: false, reason: "not-found", blocked: [] };
  const moving = cards[from] as StructureSceneCard;
  if (isPlanningLocked(locks, cardId)) {
    return {
      ok: false,
      reason: "locked",
      blocked: [
        {
          itemId: cardId,
          kind: "scene",
          label: locks[cardId]?.label ?? moving.title,
          action: "move",
        },
      ],
    };
  }
  const rest = cards.filter((card) => card.id !== cardId);
  const insertAt = Math.min(Math.max(0, targetIndex), rest.length);
  const next = renumberSceneCards([
    ...rest.slice(0, insertAt),
    moving,
    ...rest.slice(insertAt),
  ]);
  const shiftedLocked = cards.filter(
    (card, index) =>
      isPlanningLocked(locks, card.id) &&
      next.findIndex((entry) => entry.id === card.id) !== index,
  );
  if (shiftedLocked.length > 0) {
    return {
      ok: false,
      reason: "would-shift-locked",
      blocked: shiftedLocked.map((card) => ({
        itemId: card.id,
        kind: "scene" as const,
        label: locks[card.id]?.label ?? card.title,
        action: "move" as const,
      })),
    };
  }
  return { ok: true, cards: next };
}

export type LockedStageWriteResult =
  | StoryStageResult
  | {
      readonly ok: false;
      readonly reason: "locked";
      readonly stageId: StoryStageId;
      readonly blocked: readonly BlockedPlanningChange[];
    };

/** 잠긴 단계는 초안을 다시 쓰지 않는다. 잠기지 않았으면 기존 규칙 그대로. */
export function writeStoryStageDraftWithLocks(
  pipeline: StoryStagePipeline,
  stageId: StoryStageId,
  text: string,
  locks: PlanningLocks,
  now: number = Date.now(),
): LockedStageWriteResult {
  const lockId = stageLockId(stageId);
  if (isPlanningLocked(locks, lockId)) {
    return {
      ok: false,
      reason: "locked",
      stageId,
      blocked: [
        {
          itemId: lockId,
          kind: "stage",
          label: locks[lockId]?.label ?? stageId,
          action: "write-stage",
        },
      ],
    };
  }
  return writeStoryStageDraft(pipeline, stageId, text, now);
}

/** 외부에서 들어온 잠금 목록을 안전한 모양으로 다듬는다. */
export function normalizePlanningLocks(value: unknown): PlanningLocks {
  if (typeof value !== "object" || value === null) return EMPTY_PLANNING_LOCKS;
  const kinds = Object.keys(PLANNING_ITEM_KIND_LABELS) as PlanningItemKind[];
  const next: Record<string, PlanningLock> = {};
  for (const [itemId, raw] of Object.entries(
    value as Record<string, unknown>,
  )) {
    if (!itemId.trim() || typeof raw !== "object" || raw === null) continue;
    const entry = raw as Record<string, unknown>;
    const kind = kinds.includes(entry.kind as PlanningItemKind)
      ? (entry.kind as PlanningItemKind)
      : "scene";
    next[itemId] = Object.freeze({
      itemId,
      kind,
      label:
        typeof entry.label === "string" && entry.label.trim()
          ? entry.label.slice(0, 120)
          : itemId,
      lockedBy: typeof entry.lockedBy === "string" ? entry.lockedBy.slice(0, 80) : "",
      lockedAt:
        typeof entry.lockedAt === "number" && Number.isFinite(entry.lockedAt)
          ? entry.lockedAt
          : 0,
      reason: typeof entry.reason === "string" ? entry.reason.slice(0, 200) : "",
    });
  }
  return Object.freeze(next);
}
