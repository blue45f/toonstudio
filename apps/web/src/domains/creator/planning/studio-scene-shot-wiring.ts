/**
 * 장면 카드 ↔ 샷 문법·연속성 연결 (기획·콘티 1단계 → 3D·소재 2단계).
 *
 * - 장면마다 자동 배치 제안을 만든다. 구간(도입·전개·전환·결말)과
 *   등장 인물 수로 샷 크기와 구도를 정하고, 이유를 한 줄로 붙인다.
 * - 작가가 샷 설명을 직접 적으면 그 설명을 우선한다. 설명에
 *   "반대편"이 있으면 카메라를 가상선 반대쪽으로 옮긴 것으로 읽고
 *   180도 규칙 경고를 장면 단위로 표시한다.
 * - 연속성은 기존 체커(scene-3d)를 그대로 쓴다. 호출자가 장면별
 *   추적 속성(소품·의상 등)을 주면 인접 장면끼리 비교해 경고를
 *   장면 단위로 묶는다. 장소·인물 구성 변화는 오류가 아니라
 *   장면 전환 정보로 따로 표시한다.
 */
import {
  Studio3DContinuityChecker,
  type ContinuityIssue,
  type ContinuityProperty,
} from "../scene-3d/studio-3d-continuity-checker";
import {
  buildOverheadFloorplan,
  evaluateLineOfAction180Guard,
  parseShotGrammar,
  type CompiledShotGrammarIR,
  type LineOfActionGuardResult,
  type OverheadFloorplan2D,
  type ShotFramingStyle,
  type ShotSizeCode,
} from "../scene-3d/studio-3d-shot-grammar-floorplan";
import {
  renumberSceneCards,
  sceneCardPhase,
  type SceneCardPhase,
  type StructureSceneCard,
} from "./studio-structure-scene-cards";

export const SHOT_SIZE_LABELS: Readonly<Record<ShotSizeCode, string>> = Object.freeze({
  ECU: "익스트림 클로즈업",
  CU: "클로즈업",
  MCU: "미디엄 클로즈업",
  MS: "미디엄",
  MLS: "니샷",
  WS: "와이드",
  EWS: "익스트림 와이드",
});

export const SHOT_FRAMING_LABELS: Readonly<Record<ShotFramingStyle, string>> =
  Object.freeze({
    single: "1인",
    "two-shot": "2인",
    ots: "어깨 너머",
    group: "단체",
  });

export interface SceneShotSuggestion {
  readonly shotSize: ShotSizeCode;
  readonly framingStyle: ShotFramingStyle;
  /** 샷 문법 파서가 읽는 설명 문장. */
  readonly prompt: string;
  readonly reason: string;
}

const PHASE_SHOT: Readonly<
  Record<SceneCardPhase, { readonly size: ShotSizeCode; readonly reason: string }>
> = Object.freeze({
  opening: { size: "WS", reason: "도입은 장소와 인물을 함께 보여줘요" },
  development: { size: "MS", reason: "전개는 대화와 동작이 같이 읽히는 거리예요" },
  turn: { size: "CU", reason: "전환은 표정 변화가 먼저 읽혀야 해요" },
  ending: { size: "WS", reason: "결말은 여운이 남는 넓은 화면이에요" },
});

const SIZE_PROMPT: Readonly<Record<ShotSizeCode, string>> = Object.freeze({
  ECU: "익스트림 클로즈업",
  CU: "클로즈업",
  MCU: "미디엄 클로즈업",
  MS: "미디엄",
  MLS: "니샷",
  WS: "와이드",
  EWS: "익스트림 와이드",
});

/** 구간과 인물 수로 자동 배치 제안을 만든다. */
export function suggestSceneShot(card: StructureSceneCard): SceneShotSuggestion {
  const phase: SceneCardPhase =
    card.position === null ? "development" : sceneCardPhase(card.position);
  const base = PHASE_SHOT[phase];
  const people = card.characterIds.length;
  const framingStyle: ShotFramingStyle =
    people >= 3 ? "group" : people === 2 ? (phase === "development" ? "ots" : "two-shot") : "single";
  const framingPrompt =
    framingStyle === "group"
      ? "단체"
      : framingStyle === "ots"
        ? "오버 더 숄더 두 사람 마주"
        : framingStyle === "two-shot"
          ? "투샷 두 사람 마주"
          : "1인 단독";
  return Object.freeze({
    shotSize: base.size,
    framingStyle,
    prompt: `${SIZE_PROMPT[base.size]} ${framingPrompt}`,
    reason: base.reason,
  });
}

export interface SceneShotPlan {
  readonly cardId: string;
  readonly sceneNumber: number;
  readonly title: string;
  readonly suggestion: SceneShotSuggestion;
  /** 실제로 쓴 설명. 작가가 적었으면 그 문장, 아니면 제안 문장이다. */
  readonly prompt: string;
  readonly promptSource: "author" | "suggestion";
  readonly shotSize: ShotSizeCode;
  readonly framingStyle: ShotFramingStyle;
  readonly focalLengthMm: number;
  readonly actorCount: number;
  readonly floorplan: OverheadFloorplan2D;
  readonly axisGuard: LineOfActionGuardResult;
  readonly axisWarning: boolean;
}

export interface SceneShotWiringInput {
  readonly cards: readonly StructureSceneCard[];
  /** 장면 id → 작가가 적은 샷 설명. "반대편"을 넣으면 가상선 반대쪽 배치로 읽는다. */
  readonly promptsByCardId?: Readonly<Record<string, string>>;
  /** 의도한 가상선 넘김으로 승인한 장면 id. 경고 대신 승인 기록으로 표시한다. */
  readonly intentionalAxisCrossCardIds?: readonly string[];
}

function compileSceneShot(prompt: string): {
  readonly ir: CompiledShotGrammarIR;
  readonly floorplan: OverheadFloorplan2D;
} {
  const ir = parseShotGrammar(prompt);
  const opposite = /반대편|가상선\s*넘|역방향\s*카메라/u.test(prompt);
  const placed: CompiledShotGrammarIR = opposite
    ? Object.freeze({
        ...ir,
        cameraPositionXZ: Object.freeze([
          ir.cameraPositionXZ[0],
          -ir.cameraPositionXZ[1],
        ] as const),
      })
    : ir;
  return { ir: placed, floorplan: buildOverheadFloorplan(placed) };
}

/**
 * 장면 순서대로 샷 계획을 만든다. 180도 비교는 같은 회차·같은 장소
 * 안에서 이어지는 장면끼리만 한다. 회차나 장소가 바뀌면 비교를
 * 새로 시작한다(장면 전환에서는 좌우가 다시 잡힌다).
 */
export function planSceneShots(
  input: SceneShotWiringInput,
): readonly SceneShotPlan[] {
  const cards = renumberSceneCards(input.cards);
  const approved = new Set(input.intentionalAxisCrossCardIds ?? []);
  const plans: SceneShotPlan[] = [];
  let previous: {
    readonly floorplan: OverheadFloorplan2D;
    readonly episodeId: string | null;
    readonly locationId: string | null;
  } | null = null;

  for (const card of cards) {
    const suggestion = suggestSceneShot(card);
    const authorPrompt = input.promptsByCardId?.[card.id]?.trim() ?? "";
    const prompt = authorPrompt || suggestion.prompt;
    const { ir, floorplan } = compileSceneShot(prompt);
    const previousFloorplan =
      previous !== null &&
      previous.episodeId === card.episodeId &&
      previous.locationId === card.locationId
        ? previous.floorplan
        : null;
    const axisGuard = evaluateLineOfAction180Guard(
      previousFloorplan,
      floorplan,
      { intentionalAxisCrossApproved: approved.has(card.id) },
    );
    plans.push(
      Object.freeze({
        cardId: card.id,
        sceneNumber: card.sceneNumber,
        title: card.title,
        suggestion,
        prompt,
        promptSource: authorPrompt ? ("author" as const) : ("suggestion" as const),
        shotSize: ir.shotSize,
        framingStyle: ir.framingStyle,
        focalLengthMm: ir.focalLengthMm,
        actorCount: ir.actors.length,
        floorplan,
        axisGuard,
        axisWarning: axisGuard.status === "axis-cross-warning",
      }),
    );
    previous = { floorplan, episodeId: card.episodeId, locationId: card.locationId };
  }
  return Object.freeze(plans);
}

// ---------------------------------------------------------------------------
// 연속성
// ---------------------------------------------------------------------------

export interface SceneContinuityInput {
  readonly cardId: string;
  /** 3D 무대에서 추적하는 속성(손에 든 물건·의상·문 상태 등). */
  readonly properties: readonly ContinuityProperty[];
}

export interface SceneContinuityWarning {
  readonly cardId: string;
  readonly sceneNumber: number;
  readonly issues: readonly ContinuityIssue[];
  readonly errorCount: number;
  readonly warningCount: number;
  /** 장소·인물 구성 변화 같은 장면 전환 정보. 오류가 아니다. */
  readonly transitionNotes: readonly string[];
}

export interface SceneContinuityReport {
  readonly byCard: readonly SceneContinuityWarning[];
  readonly totalErrors: number;
  readonly totalWarnings: number;
  readonly axisWarningCount: number;
}

/**
 * 인접 장면 연속성을 기존 체커로 검사하고 장면 단위로 묶는다.
 * 추적 속성을 주지 않은 장면은 비교에서 빠진다(없는 값을 지어내지 않는다).
 */
export function checkSceneContinuity(
  cards: readonly StructureSceneCard[],
  inputs: readonly SceneContinuityInput[],
  shotPlans: readonly SceneShotPlan[] = [],
): SceneContinuityReport {
  const ordered = renumberSceneCards(cards);
  const inputByCardId = new Map(inputs.map((entry) => [entry.cardId, entry]));
  const checker = new Studio3DContinuityChecker();
  const tracked = ordered.filter((card) => inputByCardId.has(card.id));
  for (const card of tracked) {
    checker.registerSnapshot({
      shotId: card.id,
      shotName: `S#${card.sceneNumber} ${card.title}`,
      properties: [...(inputByCardId.get(card.id)?.properties ?? [])],
    });
  }
  const issuesByCardId = new Map<string, ContinuityIssue[]>();
  for (let index = 0; index + 1 < tracked.length; index += 1) {
    const from = tracked[index] as StructureSceneCard;
    const to = tracked[index + 1] as StructureSceneCard;
    // 장면 순서상 바로 이웃이 아니면 비교하지 않는다.
    if (to.order !== from.order + 1) continue;
    const issues = checker.compareShots(from.id, to.id);
    if (issues.length > 0) issuesByCardId.set(to.id, issues);
  }

  const byCard: SceneContinuityWarning[] = [];
  let totalErrors = 0;
  let totalWarnings = 0;
  ordered.forEach((card, index) => {
    const issues = issuesByCardId.get(card.id) ?? [];
    const errorCount = issues.filter((issue) => issue.severity === "error").length;
    const warningCount = issues.filter((issue) => issue.severity === "warning").length;
    totalErrors += errorCount;
    totalWarnings += warningCount;
    const transitionNotes: string[] = [];
    const previousCard = ordered[index - 1];
    if (previousCard) {
      if (
        previousCard.locationId !== null &&
        card.locationId !== null &&
        previousCard.locationId !== card.locationId
      ) {
        transitionNotes.push("장소가 바뀌는 장면이에요");
      }
      const before = new Set(previousCard.characterIds);
      const entered = card.characterIds.filter((id) => !before.has(id));
      const left = previousCard.characterIds.filter(
        (id) => !card.characterIds.includes(id),
      );
      if (entered.length > 0) transitionNotes.push(`새로 등장 ${entered.length}명`);
      if (left.length > 0) transitionNotes.push(`빠지는 인물 ${left.length}명`);
    }
    if (issues.length > 0 || transitionNotes.length > 0) {
      byCard.push(
        Object.freeze({
          cardId: card.id,
          sceneNumber: card.sceneNumber,
          issues: Object.freeze(issues),
          errorCount,
          warningCount,
          transitionNotes: Object.freeze(transitionNotes),
        }),
      );
    }
  });

  return Object.freeze({
    byCard: Object.freeze(byCard),
    totalErrors,
    totalWarnings,
    axisWarningCount: shotPlans.filter((plan) => plan.axisWarning).length,
  });
}
