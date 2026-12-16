/**
 * 구조 템플릿 → 장면 카드 골격 (기획·콘티 1단계 상세).
 *
 * 기존 자산과의 경계:
 * - 템플릿 정의(3막·영웅 여정 등)와 회차 열 배분 규칙은
 *   studio-plotline-timeline.ts가 정본이다. 여기는 같은 템플릿을
 *   "장면 카드" 단위로 펼치는 층만 더한다 — 플롯라인 카드(회차 단위)와
 *   장면 카드(씬 단위)는 축이 다르다.
 * - 장면 카드는 목표·갈등·전환 세 칸을 빈 슬롯으로 들고 시작한다.
 *   안내 문장(guide)은 슬롯을 대신 채우지 않는다. 채움 판정은 작가가
 *   실제로 쓴 글자만 센다.
 * - 작가실 변환(toWriterRoomScenes)은 계약 타입 모양만 맞춘다.
 *   저장·승인은 호출자 몫이다.
 */
import type { StudioWriterRoomScene } from "@toonstudio/contracts/studio-writer-room";
import {
  structureTemplateById,
  type StructureTemplate,
} from "./studio-plotline-timeline";

export type SceneCardPhase = "opening" | "development" | "turn" | "ending";

export const SCENE_CARD_PHASE_LABELS: Readonly<Record<SceneCardPhase, string>> =
  Object.freeze({
    opening: "도입",
    development: "전개",
    turn: "전환",
    ending: "결말",
  });

/** 템플릿 비트 위치(0~1)를 네 구간으로 나눈다. 경계는 위치 기준 고정값이다. */
export function sceneCardPhase(position: number): SceneCardPhase {
  const clamped = Math.min(1, Math.max(0, position));
  if (clamped < 0.25) return "opening";
  if (clamped < 0.6) return "development";
  if (clamped < 0.85) return "turn";
  return "ending";
}

export interface StructureSceneCard {
  readonly id: string;
  /** 템플릿에서 온 카드면 템플릿 id, 수기 카드면 null. */
  readonly templateId: string | null;
  /** 템플릿 비트 key. 수기 카드면 null. */
  readonly beatKey: string | null;
  /** 전체 순서. 0부터 연속. */
  readonly order: number;
  /** 표시용 장면 번호. 1부터 연속 (order + 1과 항상 같다). */
  readonly sceneNumber: number;
  readonly title: string;
  /** 템플릿 안내 문장. 작가가 쓴 내용이 아니다. */
  readonly guide: string;
  /** 이 장면에서 인물이 얻으려는 것. 빈 문자열이면 미작성. */
  readonly goal: string;
  /** 목표를 막는 것. 빈 문자열이면 미작성. */
  readonly conflict: string;
  /** 장면 끝에서 달라지는 것. 빈 문자열이면 미작성. */
  readonly turn: string;
  readonly characterIds: readonly string[];
  readonly locationId: string | null;
  /** 배분된 회차. 회차 목록 없이 만들면 null. */
  readonly episodeId: string | null;
  /** 시즌 전체에서의 상대 위치 0~1. 수기 카드는 순서로 추정하지 않고 null. */
  readonly position: number | null;
}

export interface BuildSceneCardsInput {
  readonly templateId: string;
  /** 열 순서대로 정렬된 회차 id. 주면 비트 위치 비례로 배분한다. */
  readonly episodeIds?: readonly string[];
  readonly characterIds?: readonly string[];
}

/**
 * 템플릿 적용 → 장면 카드 골격. 비트마다 카드 한 장, 결정적 id라
 * 재적용 병합(mergeSceneCards)이 중복을 막는다.
 * 모르는 템플릿이면 빈 배열 — 지어내지 않는다.
 */
export function buildSceneCardsFromTemplate(
  input: BuildSceneCardsInput,
): readonly StructureSceneCard[] {
  const template = structureTemplateById(input.templateId);
  if (!template) return Object.freeze([]);
  const episodeIds = input.episodeIds ?? [];
  const lastIndex = episodeIds.length - 1;
  const cards = template.beats.map((beat, index) => {
    const episodeId =
      episodeIds.length === 0
        ? null
        : (episodeIds[
            Math.min(lastIndex, Math.max(0, Math.round(beat.position * lastIndex)))
          ] as string);
    return Object.freeze({
      id: `scene-tpl-${template.id}-${beat.key}`,
      templateId: template.id,
      beatKey: beat.key,
      order: index,
      sceneNumber: index + 1,
      title: beat.label,
      guide: beat.guide,
      goal: "",
      conflict: "",
      turn: "",
      characterIds: Object.freeze([...(input.characterIds ?? [])]),
      locationId: null,
      episodeId,
      position: beat.position,
    });
  });
  return Object.freeze(cards);
}

/** 수기 장면 카드 한 장. id는 호출자가 준다 (결정성은 호출자 책임). */
export function createManualSceneCard(input: {
  readonly id: string;
  readonly title: string;
  readonly episodeId?: string | null;
  readonly characterIds?: readonly string[];
}): StructureSceneCard {
  return Object.freeze({
    id: input.id,
    templateId: null,
    beatKey: null,
    order: 0,
    sceneNumber: 1,
    title: input.title.trim(),
    guide: "",
    goal: "",
    conflict: "",
    turn: "",
    characterIds: Object.freeze([...(input.characterIds ?? [])]),
    locationId: null,
    episodeId: input.episodeId ?? null,
    position: null,
  });
}

/** order·sceneNumber를 현재 배열 순서대로 0/1부터 다시 매긴다. 바뀐 카드만 새 객체. */
export function renumberSceneCards(
  cards: readonly StructureSceneCard[],
): readonly StructureSceneCard[] {
  let changed = false;
  const next = cards.map((card, index) => {
    if (card.order === index && card.sceneNumber === index + 1) return card;
    changed = true;
    return Object.freeze({ ...card, order: index, sceneNumber: index + 1 });
  });
  return changed ? Object.freeze(next) : cards;
}

/**
 * 템플릿 카드를 기존 목록에 병합한다. 같은 id 또는 같은
 * (템플릿, 비트) 카드는 다시 넣지 않는다 — 작가가 고쳐 쓴 카드를 지킨다.
 * 새 카드는 위치(position) 순으로 기존 목록 뒤에 붙고 전체를 다시 매긴다.
 */
export function mergeSceneCards(
  existing: readonly StructureSceneCard[],
  additions: readonly StructureSceneCard[],
): readonly StructureSceneCard[] {
  const existingIds = new Set(existing.map((card) => card.id));
  const existingBeats = new Set(
    existing
      .filter((card) => card.templateId !== null && card.beatKey !== null)
      .map((card) => `${card.templateId}:${card.beatKey}`),
  );
  const fresh = additions
    .filter(
      (card) =>
        !existingIds.has(card.id) &&
        !(
          card.templateId !== null &&
          card.beatKey !== null &&
          existingBeats.has(`${card.templateId}:${card.beatKey}`)
        ),
    )
    .sort((a, b) => (a.position ?? 1) - (b.position ?? 1) || a.order - b.order);
  if (fresh.length === 0) return renumberSceneCards(existing);
  return renumberSceneCards([...existing, ...fresh]);
}

/** 카드를 다른 자리로 옮기고 번호를 다시 매긴다. 범위를 벗어나면 끝으로 붙는다. */
export function moveSceneCard(
  cards: readonly StructureSceneCard[],
  cardId: string,
  targetIndex: number,
): readonly StructureSceneCard[] {
  const from = cards.findIndex((card) => card.id === cardId);
  if (from < 0) return cards;
  const rest = cards.filter((card) => card.id !== cardId);
  const insertAt = Math.min(Math.max(0, targetIndex), rest.length);
  const moving = cards[from] as StructureSceneCard;
  return renumberSceneCards([
    ...rest.slice(0, insertAt),
    moving,
    ...rest.slice(insertAt),
  ]);
}

export type SceneCardSlot = "goal" | "conflict" | "turn";

export const SCENE_CARD_SLOT_LABELS: Readonly<Record<SceneCardSlot, string>> =
  Object.freeze({ goal: "목표", conflict: "갈등", turn: "전환" });

export interface SceneCardCompleteness {
  readonly filledSlots: number;
  readonly totalSlots: number;
  /** 0~1. 카드가 없으면 0. */
  readonly ratio: number;
  /** 세 칸이 다 찬 카드 수. */
  readonly completeCards: number;
  readonly cardCount: number;
  /** 비어 있는 칸이 있는 카드의 장면 번호 목록. */
  readonly incompleteSceneNumbers: readonly number[];
}

/** 목표·갈등·전환 세 칸의 채움 상태. 안내 문장은 채움으로 세지 않는다. */
export function sceneCardCompleteness(
  cards: readonly StructureSceneCard[],
): SceneCardCompleteness {
  const slots: readonly SceneCardSlot[] = ["goal", "conflict", "turn"];
  let filled = 0;
  let completeCards = 0;
  const incomplete: number[] = [];
  for (const card of cards) {
    const cardFilled = slots.filter((slot) => card[slot].trim().length > 0).length;
    filled += cardFilled;
    if (cardFilled === slots.length) completeCards += 1;
    else incomplete.push(card.sceneNumber);
  }
  const total = cards.length * slots.length;
  return Object.freeze({
    filledSlots: filled,
    totalSlots: total,
    ratio: total === 0 ? 0 : filled / total,
    completeCards,
    cardCount: cards.length,
    incompleteSceneNumbers: Object.freeze(incomplete),
  });
}

export interface SceneCardPhaseGroup {
  readonly phase: SceneCardPhase;
  readonly label: string;
  readonly cards: readonly StructureSceneCard[];
}

/** 구간별 묶음 — 위치가 없는 수기 카드는 순서 비율로 구간을 정하지 않고 전개에 둔다. */
export function groupSceneCardsByPhase(
  cards: readonly StructureSceneCard[],
): readonly SceneCardPhaseGroup[] {
  const phases: readonly SceneCardPhase[] = [
    "opening",
    "development",
    "turn",
    "ending",
  ];
  return Object.freeze(
    phases.map((phase) =>
      Object.freeze({
        phase,
        label: SCENE_CARD_PHASE_LABELS[phase],
        cards: Object.freeze(
          cards.filter(
            (card) =>
              (card.position === null
                ? "development"
                : sceneCardPhase(card.position)) === phase,
          ),
        ),
      }),
    ),
  );
}

/**
 * 작가실 장면 단계 모양으로 변환한다. 제목 앞 장면 번호는 표시용이며,
 * 요약에는 작가가 쓴 칸만 넣는다 (안내 문장은 넣지 않는다).
 */
export function toWriterRoomScenes(
  cards: readonly StructureSceneCard[],
): readonly StudioWriterRoomScene[] {
  return Object.freeze(
    renumberSceneCards(cards).map((card) => {
      const summaryLines = (
        [
          ["목표", card.goal],
          ["갈등", card.conflict],
          ["전환", card.turn],
        ] as const
      )
        .filter(([, value]) => value.trim().length > 0)
        .map(([label, value]) => `${label}: ${value.trim()}`);
      return Object.freeze({
        id: card.id,
        order: card.order,
        beatIds: [],
        heading: `S#${card.sceneNumber} ${card.title}`.trim(),
        summary: summaryLines.join("\n"),
        location: "",
        time: "",
        characterIds: [...card.characterIds],
      });
    }),
  );
}

/** 템플릿 목록 표시용 요약 — 비트 수와 구간별 비트 수를 실측으로 센다. */
export function structureTemplateSummary(template: StructureTemplate): {
  readonly beatCount: number;
  readonly phaseCounts: Readonly<Record<SceneCardPhase, number>>;
} {
  const phaseCounts: Record<SceneCardPhase, number> = {
    opening: 0,
    development: 0,
    turn: 0,
    ending: 0,
  };
  for (const beat of template.beats) phaseCounts[sceneCardPhase(beat.position)] += 1;
  return Object.freeze({
    beatCount: template.beats.length,
    phaseCounts: Object.freeze(phaseCounts),
  });
}
