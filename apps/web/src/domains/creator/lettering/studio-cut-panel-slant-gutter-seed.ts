/**
 * 컷 구도·카메라 샷·감정 비트 기반 사선 폴리곤 프레임(`FrameEl.points` 4점 로컬 쿼드) &
 * 세로 스크롤 호흡 여백(`gutterAfterPx`) 추천 · 예각 클리핑 안전 내측 보정 · 스토리 에디터 일괄 연출 엔진.
 *
 * Konva `StudioFramePanel` 및 `studioFrameClip` 계약:
 *  - `FrameEl.points`는 프레임 로컬 좌표 `[x0, y0, x1, y1, x2, y2, x3, y3]` (짝수 길이 >= 6, `0..width` / `0..height`)
 *  - 정방 직사각형(`"rect"`)일 때는 `points: undefined`를 유지해 불필요한 폴리곤 클리핑 비용을 줄인다.
 *  - 사선/사다리꼴 프레임 내부의 말풍선(`bubble`)·내레이션/효과음(`text`) 박스는 4변 선형 경계로부터
 *    최소 안전 여백(`minPaddingPx`) 안쪽으로 보정하고, 이동된 말풍선 꼬리는 화자 앵커로 재스냅한다.
 */
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import {
  computeKonvaViewportBubbleTailSnap,
  type ViewportSafeRect,
} from "./studio-bubble-viewport-tail-snap";
import { gutterTransitionPlacement, matchGutterTransitions } from "./studio-cut-gutter-transition-seed";
import {
  collectSpatialFrames,
  inferredFrameRank,
  type DialogueElementLike,
  type DialoguePageLike,
  type DialogueReplaceScope,
} from "./studio-dialogue-batch";
import type { ParsedScriptCut, ScriptDialogueKind } from "./studio-script-to-panels-seed";
import { isEffectivelyLocked } from "../layer/layers";

export type CutPanelSlantPresetId =
  | "rect"
  | "dutch-right"
  | "dutch-left"
  | "taper-up"
  | "taper-down"
  | "action-slash";

export type CutScrollPacingBeat = "tight" | "standard" | "dramatic";

export interface CutPanelSlantPresetOption {
  readonly id: CutPanelSlantPresetId;
  readonly labelKo: string;
  readonly shortBadgeKo: string;
}

export const CUT_PANEL_SLANT_PRESET_OPTIONS: readonly CutPanelSlantPresetOption[] = [
  { id: "rect", labelKo: "정방 직사각", shortBadgeKo: "정방" },
  { id: "dutch-right", labelKo: "우상향 더치", shortBadgeKo: "우상향 사선" },
  { id: "dutch-left", labelKo: "좌상향 역더치", shortBadgeKo: "좌상향 사선" },
  { id: "taper-up", labelKo: "로우앵글 확장", shortBadgeKo: "로우앵글 사다리꼴" },
  { id: "taper-down", labelKo: "하이앵글 부감", shortBadgeKo: "부감 사다리꼴" },
  { id: "action-slash", labelKo: "액션 사선", shortBadgeKo: "액션 대각" },
] as const;

const VALID_SLANT_PRESET_IDS = new Set<string>(
  CUT_PANEL_SLANT_PRESET_OPTIONS.map((item) => item.id),
);

export const GUTTER_PX_BY_PACING_BEAT: Readonly<Record<CutScrollPacingBeat, number>> = {
  tight: 140,
  standard: 220,
  dramatic: 340,
};

export const PACING_BEAT_LABEL_KO: Readonly<Record<CutScrollPacingBeat, string>> = {
  tight: "빠른 호흡",
  standard: "표준 호흡",
  dramatic: "여운 호흡",
};

export interface CutSlantGutterRecommendationInput {
  readonly cutNumber?: number;
  readonly totalCuts?: number;
  readonly cameraShotCode?: string;
  readonly compositionKo?: string;
  readonly beatRoleKo?: string;
  readonly directionNote?: string;
  readonly actionDirectionKo?: string;
  readonly dialogueKind?: ScriptDialogueKind | string;
  readonly dialogueText?: string;
}

export interface CutSlantGutterRecommendation {
  readonly presetId: CutPanelSlantPresetId;
  readonly presetLabelKo: string;
  readonly pacingBeat: CutScrollPacingBeat;
  readonly pacingLabelKo: string;
  readonly gutterAfterPx: number;
  readonly resolvedShotCode: string;
  readonly reasonKo: string;
}

export function isValidSlantPresetId(value: unknown): value is CutPanelSlantPresetId {
  return typeof value === "string" && VALID_SLANT_PRESET_IDS.has(value);
}

export function getSlantPresetLabelKo(presetId: CutPanelSlantPresetId | string | undefined): string {
  const found = CUT_PANEL_SLANT_PRESET_OPTIONS.find((item) => item.id === presetId);
  return found?.labelKo ?? "정방 직사각";
}

export function classifyGutterPacingBeat(gutterAfterPx: number | undefined): CutScrollPacingBeat {
  if (typeof gutterAfterPx !== "number" || !Number.isFinite(gutterAfterPx)) return "standard";
  if (gutterAfterPx <= 175) return "tight";
  if (gutterAfterPx >= 285) return "dramatic";
  return "standard";
}

function clampRound(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

const ACTION_SLASH_REGEX =
  /(액션|충돌|폭발|질주|격돌|참격|베기|타격|급박|돌파|충격|번개|속도감|slash|impact)/iu;
const DUTCH_LEFT_REGEX = /(역더치|좌상향|왼쪽\s*기울|불안\s*반전|엇갈림)/iu;
const DUTCH_RIGHT_REGEX = /(더치|기울|사선|대각선|불균형|긴장|추격|기습|dutch|diagonal)/iu;
const LOW_ANGLE_REGEX = /(로우\s*앵글|로우앵글|앙각|올려다|우러러|위압|거대|각성|low[\s-]*angle|\blow\b)/iu;
const HIGH_ANGLE_REGEX = /(하이\s*앵글|하이앵글|부감|탑다운|내려다|고립|조감|high[\s-]*angle|\bhigh\b)/iu;

const DRAMATIC_GUTTER_REGEX =
  /(여운|정적|침묵|클리프행어|암전|멈춘|정지|멀어지|전경|독백|회상|비밀|봉인|각인|cliffhanger|reveal)/iu;
const TIGHT_GUTTER_REGEX =
  /(속도|급히|다급|연속|질주|충돌|폭발|기습|외침|소리침|즉시|찰나|추격)/iu;

function inferShotCode(input: CutSlantGutterRecommendationInput, corpus: string): string {
  const rawShot = (input.cameraShotCode ?? "").trim().toUpperCase();
  if (rawShot) return rawShot;
  if (/\bECU\b|익스트림\s*클로즈업/iu.test(corpus)) return "ECU";
  if (/\bEWS\b|익스트림\s*와이드|원경|전경/iu.test(corpus)) return "EWS";
  if (/\bMCU\b|바스트\s*샷/iu.test(corpus)) return "MCU";
  if (/\bCU\b|클로즈업/iu.test(corpus)) return "CU";
  if (/\bOTS\b|오버\s*더\s*숄더/iu.test(corpus)) return "OTS";
  if (LOW_ANGLE_REGEX.test(corpus)) return "LOW";
  if (HIGH_ANGLE_REGEX.test(corpus)) return "HIGH";
  if (/\bWS\b|와이드\s*샷|풀\s*샷/iu.test(corpus)) return "WS";
  return "MS";
}

/**
 * 컷의 구도·카메라 샷·감정 비트를 분석해 사선 폴리곤 프리셋과 하단 스크롤 여백(`px`)을 결정론적으로 추천한다.
 */
export function recommendCutPanelSlantAndGutter(
  input: CutSlantGutterRecommendationInput,
): CutSlantGutterRecommendation {
  const corpus = [
    input.cameraShotCode,
    input.compositionKo,
    input.beatRoleKo,
    input.directionNote,
    input.actionDirectionKo,
    input.dialogueText,
  ]
    .filter(Boolean)
    .join(" ");

  const resolvedShotCode = inferShotCode(input, corpus);
  const kind = input.dialogueKind ?? "speech";
  const isFinalCut =
    typeof input.cutNumber === "number" &&
    typeof input.totalCuts === "number" &&
    input.totalCuts >= 2 &&
    input.cutNumber === input.totalCuts;

  let presetId: CutPanelSlantPresetId = "rect";
  let slantReason = "안정적인 시선 정착용 정방 프레임";

  if (kind === "shout" || ACTION_SLASH_REGEX.test(corpus)) {
    presetId = "action-slash";
    slantReason = "외침·충격 비트에 맞춘 비대칭 액션 사선 프레임";
  } else if (DUTCH_LEFT_REGEX.test(corpus)) {
    presetId = "dutch-left";
    slantReason = "심리 반전·불균형을 강조하는 좌상향 역더치 사선";
  } else if (DUTCH_RIGHT_REGEX.test(corpus) || resolvedShotCode === "ECU") {
    presetId = (input.cutNumber ?? 1) % 2 === 0 ? "dutch-left" : "dutch-right";
    slantReason = "긴장감·시선 가속을 유도하는 더치 사선 프레임";
  } else if (resolvedShotCode === "LOW" || LOW_ANGLE_REGEX.test(corpus)) {
    presetId = "taper-up";
    slantReason = "로우앵글 위압감을 살리는 상단 수렴 사다리꼴";
  } else if (resolvedShotCode === "HIGH" || HIGH_ANGLE_REGEX.test(corpus)) {
    presetId = "taper-down";
    slantReason = "부감 구도의 공간 깊이감을 주는 하단 수렴 사다리꼴";
  }

  let pacingBeat: CutScrollPacingBeat = "standard";
  if (
    isFinalCut ||
    kind === "thought" ||
    kind === "narration" ||
    resolvedShotCode === "EWS" ||
    DRAMATIC_GUTTER_REGEX.test(corpus)
  ) {
    pacingBeat = "dramatic";
  } else if (
    kind === "shout" ||
    presetId === "action-slash" ||
    TIGHT_GUTTER_REGEX.test(corpus)
  ) {
    pacingBeat = "tight";
  }

  const gutterAfterPx = GUTTER_PX_BY_PACING_BEAT[pacingBeat];
  const presetLabelKo = getSlantPresetLabelKo(presetId);
  const pacingLabelKo = PACING_BEAT_LABEL_KO[pacingBeat];

  return {
    presetId,
    presetLabelKo,
    pacingBeat,
    pacingLabelKo,
    gutterAfterPx,
    resolvedShotCode,
    reasonKo: `${slantReason} · ${pacingLabelKo}(${gutterAfterPx}px)`,
  };
}

/**
 * Konva `FrameEl.points` 규격에 맞춰 프레임 로컬 4점 폴리곤 좌표 `[x0,y0, x1,y1, x2,y2, x3,y3]`를 생성한다.
 * `"rect"` 프리셋은 `undefined`를 반환해 기본 직사각형 렌더링 경로를 사용한다.
 */
export function buildSlantQuadPoints(
  width: number,
  height: number,
  presetId: CutPanelSlantPresetId,
): number[] | undefined {
  const w = Math.max(120, Math.round(width));
  const h = Math.max(120, Math.round(height));
  if (presetId === "rect") return undefined;

  if (presetId === "dutch-right") {
    const dy = clampRound(h * 0.065, 20, Math.min(48, Math.floor(h * 0.18)));
    return [0, dy, w, 0, w, h - dy, 0, h];
  }
  if (presetId === "dutch-left") {
    const dy = clampRound(h * 0.065, 20, Math.min(48, Math.floor(h * 0.18)));
    return [0, 0, w, dy, w, h, 0, h - dy];
  }
  if (presetId === "taper-up") {
    const dx = clampRound(w * 0.055, 18, Math.min(42, Math.floor(w * 0.16)));
    return [dx, 0, w - dx, 0, w, h, 0, h];
  }
  if (presetId === "taper-down") {
    const dx = clampRound(w * 0.055, 18, Math.min(42, Math.floor(w * 0.16)));
    return [0, 0, w, 0, w - dx, h, dx, h];
  }
  const dyTop = clampRound(h * 0.078, 24, Math.min(54, Math.floor(h * 0.2)));
  const dyBot = clampRound(h * 0.055, 18, Math.min(40, Math.floor(h * 0.16)));
  return [0, dyTop, w, 0, w, h - dyBot, 0, h];
}

export function formatSvgPolygonPoints(points: readonly number[]): string {
  const pairs: string[] = [];
  for (let idx = 0; idx + 1 < points.length; idx += 2) {
    pairs.push(`${Math.round(points[idx]! * 10) / 10},${Math.round(points[idx + 1]! * 10) / 10}`);
  }
  return pairs.join(" ");
}

function resolveQuadVertices(
  points: readonly number[] | undefined,
  width: number,
  height: number,
): readonly [
  { readonly x: number; readonly y: number },
  { readonly x: number; readonly y: number },
  { readonly x: number; readonly y: number },
  { readonly x: number; readonly y: number },
] {
  if (!points || points.length < 8) {
    return [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ];
  }
  return [
    { x: points[0]!, y: points[1]! },
    { x: points[2]!, y: points[3]! },
    { x: points[4]!, y: points[5]! },
    { x: points[6]!, y: points[7]! },
  ];
}

function interpolateEdgeYAtX(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  x: number,
): number {
  const span = bx - ax;
  if (Math.abs(span) < 1e-6) return Math.max(ay, by);
  const t = Math.min(1, Math.max(0, (x - ax) / span));
  return ay + (by - ay) * t;
}

function interpolateEdgeXAtY(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  y: number,
): number {
  const span = by - ay;
  if (Math.abs(span) < 1e-6) return Math.max(ax, bx);
  const t = Math.min(1, Math.max(0, (y - ay) / span));
  return ax + (bx - ax) * t;
}

/**
 * 로컬 사각형 박스가 4점 볼록 쿼드(`points`)의 모든 변 안쪽(`minPaddingPx` 이상)에 위치하는지 검사한다.
 */
export function isLocalBoxInsideSlantQuad(
  localBox: ViewportSafeRect,
  points: readonly number[] | undefined,
  frameWidth: number,
  frameHeight: number,
  minPaddingPx = 8,
): boolean {
  const [tl, tr, br, bl] = resolveQuadVertices(points, frameWidth, frameHeight);
  const x0 = localBox.x;
  const x1 = localBox.x + localBox.width;
  const y0 = localBox.y;
  const y1 = localBox.y + localBox.height;

  const maxTopY = Math.max(
    interpolateEdgeYAtX(tl.x, tl.y, tr.x, tr.y, x0),
    interpolateEdgeYAtX(tl.x, tl.y, tr.x, tr.y, x1),
  );
  const minBotY = Math.min(
    interpolateEdgeYAtX(bl.x, bl.y, br.x, br.y, x0),
    interpolateEdgeYAtX(bl.x, bl.y, br.x, br.y, x1),
  );
  const maxLeftX = Math.max(
    interpolateEdgeXAtY(tl.x, tl.y, bl.x, bl.y, y0),
    interpolateEdgeXAtY(tl.x, tl.y, bl.x, bl.y, y1),
  );
  const minRightX = Math.min(
    interpolateEdgeXAtY(tr.x, tr.y, br.x, br.y, y0),
    interpolateEdgeXAtY(tr.x, tr.y, br.x, br.y, y1),
  );

  const eps = 0.5;
  return (
    y0 + eps >= maxTopY + minPaddingPx &&
    y1 - eps <= minBotY - minPaddingPx &&
    x0 + eps >= maxLeftX + minPaddingPx &&
    x1 - eps <= minRightX - minPaddingPx
  );
}

/**
 * 사선/사다리꼴 폴리곤의 예각 모서리에 말풍선·효과음이 잘리지 않도록 프레임 내부 안전 좌표로 보정한다.
 */
export function clampBoxIntoSlantQuad(params: {
  readonly box: ViewportSafeRect;
  readonly frame: ViewportSafeRect;
  readonly points: readonly number[] | undefined;
  readonly minPaddingPx?: number;
}): { readonly x: number; readonly y: number; readonly adjusted: boolean } {
  const { box, frame, points, minPaddingPx = 14 } = params;
  if (!points || points.length < 8) {
    return { x: box.x, y: box.y, adjusted: false };
  }

  const [tl, tr, br, bl] = resolveQuadVertices(points, frame.width, frame.height);
  let lx = box.x - frame.x;
  let ly = box.y - frame.y;
  const bw = Math.min(box.width, Math.max(40, frame.width - minPaddingPx * 2));
  const bh = Math.min(box.height, Math.max(32, frame.height - minPaddingPx * 2));

  // 2회 교대 투영으로 상하 경사변과 좌우 경사변 제약을 동시에 수렴시킨다.
  for (let pass = 0; pass < 2; pass += 1) {
    const leftBound = Math.max(
      interpolateEdgeXAtY(tl.x, tl.y, bl.x, bl.y, ly),
      interpolateEdgeXAtY(tl.x, tl.y, bl.x, bl.y, ly + bh),
    ) + minPaddingPx;
    const rightBound = Math.min(
      interpolateEdgeXAtY(tr.x, tr.y, br.x, br.y, ly),
      interpolateEdgeXAtY(tr.x, tr.y, br.x, br.y, ly + bh),
    ) - minPaddingPx - bw;
    if (leftBound <= rightBound) {
      lx = Math.min(rightBound, Math.max(leftBound, lx));
    } else {
      lx = (leftBound + rightBound) * 0.5;
    }

    const topBound = Math.max(
      interpolateEdgeYAtX(tl.x, tl.y, tr.x, tr.y, lx),
      interpolateEdgeYAtX(tl.x, tl.y, tr.x, tr.y, lx + bw),
    ) + minPaddingPx;
    const botBound = Math.min(
      interpolateEdgeYAtX(bl.x, bl.y, br.x, br.y, lx),
      interpolateEdgeYAtX(bl.x, bl.y, br.x, br.y, lx + bw),
    ) - minPaddingPx - bh;
    if (topBound <= botBound) {
      ly = Math.min(botBound, Math.max(topBound, ly));
    } else {
      ly = (topBound + botBound) * 0.5;
    }
  }

  const nextX = Math.round(frame.x + lx);
  const nextY = Math.round(frame.y + ly);
  return {
    x: nextX,
    y: nextY,
    adjusted: nextX !== Math.round(box.x) || nextY !== Math.round(box.y),
  };
}

/**
 * 단일 컷 내 말풍선·텍스트 요소를 사선 쿼드 안전 영역 안쪽으로 밀어 넣고, 이동된 말풍선의 꼬리를 재스냅한다.
 */
export function enforceSlantSafeChildInsets(params: {
  readonly frame: ViewportSafeRect;
  readonly frameElementId: string;
  readonly points: readonly number[] | undefined;
  readonly elements: readonly DialogueElementLike[];
  readonly canvasWidth?: number;
}): {
  readonly elements: DialogueElementLike[];
  readonly adjustedCount: number;
} {
  const { frame, frameElementId, points, elements, canvasWidth = 720 } = params;
  if (!points || points.length < 8) {
    return { elements: [...elements], adjustedCount: 0 };
  }

  let adjustedCount = 0;
  const nextElements = elements.map((el) => {
    if (el.frameId !== frameElementId) return el;
    if (el.type !== "bubble" && el.type !== "text") return el;
    if (el.locked) return el;
    const x = typeof el.x === "number" ? el.x : frame.x + 28;
    const y = typeof el.y === "number" ? el.y : frame.y + 32;
    const width = typeof el.width === "number" && el.width > 0 ? el.width : 280;
    const height = typeof el.height === "number" && el.height > 0 ? el.height : 96;

    const clamped = clampBoxIntoSlantQuad({
      box: { x, y, width, height },
      frame,
      points,
    });
    if (!clamped.adjusted) return el;
    adjustedCount += 1;

    if (el.type === "bubble" && el.tailAnchorPoint) {
      const resnapped = computeKonvaViewportBubbleTailSnap({
        bubble: {
          x: clamped.x,
          y: clamped.y,
          width,
          height,
          rotation: el.rotation ?? 0,
          tail: el.tail ?? "left",
        },
        targetPoint: el.tailAnchorPoint,
        panel: frame,
        canvasWidth,
      });
      if (resnapped) {
        return {
          ...el,
          x: clamped.x,
          y: clamped.y,
          tail: resnapped.tail,
          tailDirection: resnapped.tailDirection,
          tailXRatio: resnapped.tailXRatio,
          tailHeight: resnapped.tailHeight,
        };
      }
    }

    return {
      ...el,
      x: clamped.x,
      y: clamped.y,
    };
  });

  return { elements: nextElements, adjustedCount };
}

/**
 * `seedPanelsFromScript` 루프에서 각 컷 하단 세로 여백(`px`)을 결정한다.
 * `autoPanelSlantGutter`가 꺼져 있거나 명시 `gutterPx`가 주어졌으면 기존 `baseGutterPx`를 그대로 유지한다.
 */
export function resolveSeedCutGutterPx(
  cut: ParsedScriptCut,
  totalCuts: number,
  options: {
    readonly gutterPx?: number;
    readonly autoPanelSlantGutter?: boolean;
    readonly slantPresetByCut?: Readonly<Record<number, CutPanelSlantPresetId>>;
  },
  baseGutterPx: number,
): number {
  if (options.gutterPx !== undefined) return baseGutterPx;
  const explicitSlant = options.slantPresetByCut?.[cut.cutNumber];
  if (!options.autoPanelSlantGutter && explicitSlant === undefined) {
    return baseGutterPx;
  }
  const primaryDialogue = cut.dialogues.find((d) => d.kind !== "sfx");
  const rec = recommendCutPanelSlantAndGutter({
    cutNumber: cut.cutNumber,
    totalCuts,
    directionNote: cut.directionNote,
    actionDirectionKo: cut.actionLines.join(" "),
    dialogueKind: primaryDialogue?.kind,
    dialogueText: cut.dialogues.map((d) => d.text).join(" "),
  });
  if (!options.autoPanelSlantGutter && explicitSlant !== undefined) {
    return explicitSlant === "action-slash" ? GUTTER_PX_BY_PACING_BEAT.tight : baseGutterPx;
  }
  return rec.gutterAfterPx;
}

function shiftChildElementByDeltaY(
  el: DialogueElementLike,
  deltaY: number,
): DialogueElementLike {
  if (deltaY === 0) return el;
  const shiftedY = typeof el.y === "number" ? el.y + deltaY : el.y;
  const shiftedPoints =
    el.type === "draw" && el.kind === "rect" && el.points && el.points.length >= 4
      ? el.points.map((val, idx) => (idx % 2 === 1 ? val + deltaY : val))
      : el.points;
  const shiftedAnchor = el.tailAnchorPoint
    ? { x: el.tailAnchorPoint.x, y: el.tailAnchorPoint.y + deltaY }
    : undefined;
  const shiftedExtraAnchors = el.extraTailAnchorPoints
    ? el.extraTailAnchorPoints.map((pt) => ({ x: pt.x, y: pt.y + deltaY }))
    : undefined;

  return {
    ...el,
    ...(shiftedY !== undefined ? { y: shiftedY } : {}),
    ...(shiftedPoints !== el.points ? { points: shiftedPoints } : {}),
    ...(shiftedAnchor ? { tailAnchorPoint: shiftedAnchor } : {}),
    ...(shiftedExtraAnchors ? { extraTailAnchorPoints: shiftedExtraAnchors } : {}),
  };
}

export interface AutoApplyPanelSlantAndGutterOptions {
  readonly scope?: DialogueReplaceScope;
  readonly currentPageId?: string;
  readonly canvasWidth?: number;
}

export interface AutoApplyPanelSlantAndGutterResult {
  readonly pages: readonly DialoguePageLike[];
  readonly slantedFrameCount: number;
  readonly gutterAdjustedCount: number;
  readonly insetClampedCount: number;
  readonly lockedSkipped: number;
}

/**
 * 스토리 에디터 1-클릭 연출: 대상 페이지의 잠기지 않은 컷 프레임에 구도·감정 기반 4점 사선 폴리곤(`points`)과
 * 비트 맞춤 세로 스크롤 여백(`gutterAfterPx`)을 일괄 적용하고, 자식 말풍선·효과음의 예각 클리핑을 방지한다.
 */
export function autoApplyPanelSlantAndGutterInPages(
  pages: readonly DialoguePageLike[],
  options: AutoApplyPanelSlantAndGutterOptions = {},
): AutoApplyPanelSlantAndGutterResult {
  const scope = options.scope ?? "all";
  let slantedFrameCount = 0;
  let gutterAdjustedCount = 0;
  let insetClampedCount = 0;
  let lockedSkipped = 0;
  let anyPageChanged = false;

  const nextPages = pages.map((page) => {
    if (scope === "current" && page.id !== options.currentPageId) return page;
    const canvasWidth = options.canvasWidth ?? studioPageCanvasWidth(page);
    const groups = page.groups ?? [];
    const spatialFrames = collectSpatialFrames(page.elements);
    if (spatialFrames.length === 0) return page;
    const transitionByFrameId = matchGutterTransitions(page.elements, spatialFrames);

    const frameRankByElId = new Map<string, number>();
    for (const el of page.elements) {
      if (el.type === "frame") continue;
      const rank = inferredFrameRank(el, spatialFrames);
      if (rank >= 0 && rank < spatialFrames.length) {
        frameRankByElId.set(el.id, rank);
      }
    }

    let workingElements = [...page.elements];
    let pageChanged = false;
    let cursorY: number | null = null;
    let canReflowVertical = true;
    const transitionsToPlace: { readonly rank: number; readonly transition: DialogueElementLike; readonly gutterPx: number }[] = [];

    spatialFrames.forEach((sf, rank) => {
      const frameIdx = workingElements.findIndex((el) => el.id === sf.id);
      if (frameIdx < 0) return;
      const frameEl = workingElements[frameIdx]!;
      if (isEffectivelyLocked(frameEl, groups)) {
        lockedSkipped += 1;
        canReflowVertical = false;
        cursorY = sf.y + sf.height + 220;
        return;
      }

      const childDialogues = workingElements.filter(
        (el) =>
          frameRankByElId.get(el.id) === rank &&
          (el.type === "bubble" || el.type === "text"),
      );
      const hasLockedChild = workingElements.some(
        (el) => frameRankByElId.get(el.id) === rank && isEffectivelyLocked(el, groups),
      );
      if (hasLockedChild) {
        canReflowVertical = false;
      }

      const primaryBubble = childDialogues.find((d) => d.type === "bubble") ?? childDialogues[0];
      const dialogueKind =
        primaryBubble?.variant === "shout" || primaryBubble?.variant === "explosive"
          ? "shout"
          : primaryBubble?.variant === "thought" || primaryBubble?.variant === "cloud-soft"
            ? "thought"
            : primaryBubble?.type === "text" && !primaryBubble.sfxPresetId
              ? "narration"
              : "speech";

      const rec = recommendCutPanelSlantAndGutter({
        cutNumber: rank + 1,
        totalCuts: spatialFrames.length,
        directionNote: frameEl.name ?? "",
        dialogueKind,
        dialogueText: childDialogues.map((d) => d.text ?? "").join(" "),
      });

      const targetY =
        canReflowVertical && cursorY !== null ? Math.round(cursorY) : sf.y;
      const deltaY = targetY - sf.y;
      if (deltaY !== 0) {
        gutterAdjustedCount += 1;
        pageChanged = true;
      }

      const nextPoints = buildSlantQuadPoints(sf.width, sf.height, rec.presetId);
      const prevPointsKey = (frameEl.points ?? []).join(",");
      const nextPointsKey = (nextPoints ?? []).join(",");
      const metaChanged =
        prevPointsKey !== nextPointsKey ||
        frameEl.slantPresetId !== rec.presetId ||
        frameEl.gutterAfterPx !== rec.gutterAfterPx;

      if (metaChanged) {
        if (rec.presetId !== "rect" || prevPointsKey !== "") {
          slantedFrameCount += 1;
        } else {
          gutterAdjustedCount += 1;
        }
        pageChanged = true;
      }

      const updatedFrame: DialogueElementLike = {
        ...frameEl,
        y: targetY,
        slantPresetId: rec.presetId,
        gutterAfterPx: rec.gutterAfterPx,
        points: nextPoints,
      };
      if (nextPoints === undefined) {
        delete (updatedFrame as { points?: number[] }).points;
      }
      workingElements[frameIdx] = updatedFrame;

      if (deltaY !== 0) {
        workingElements = workingElements.map((el) => {
          if (el.id === sf.id) return el;
          if (frameRankByElId.get(el.id) !== rank) return el;
          return shiftChildElementByDeltaY(el, deltaY);
        });
      }

      const frameRect: ViewportSafeRect = {
        x: sf.x,
        y: targetY,
        width: sf.width,
        height: sf.height,
      };
      const insetResult = enforceSlantSafeChildInsets({
        frame: frameRect,
        frameElementId: sf.id,
        points: nextPoints,
        elements: workingElements.map((el) =>
          frameRankByElId.get(el.id) === rank && !el.frameId
            ? { ...el, frameId: sf.id }
            : el,
        ),
        canvasWidth,
      });
      if (insetResult.adjustedCount > 0) {
        insetClampedCount += insetResult.adjustedCount;
        workingElements = insetResult.elements;
        pageChanged = true;
      }

      cursorY = targetY + sf.height + rec.gutterAfterPx;
      const transition = transitionByFrameId.get(sf.id);
      if (transition && !isEffectivelyLocked(transition, groups)) transitionsToPlace.push({ rank, transition, gutterPx: rec.gutterAfterPx });
    });

    // 컷이 모두 자리를 잡은 뒤에 맞춘다. 잠겨서 옮기지 못한 다음 컷까지의 실제 거리는 권하는 여백과 다를 수 있다.
    const settledFrames = collectSpatialFrames(workingElements);
    for (const { rank, transition, gutterPx } of transitionsToPlace) {
      const frame = settledFrames.find(({ id }) => id === spatialFrames[rank]!.id);
      const next = settledFrames.find(({ id }) => id === spatialFrames[rank + 1]?.id);
      if (!frame) continue;
      const place = gutterTransitionPlacement(frame, next ? next.y - (frame.y + frame.height) : gutterPx, canvasWidth);
      if (transition.points?.length === 4 && place.points.every((value, index) => value === transition.points![index])) continue;
      pageChanged = true;
      workingElements = workingElements.map((el) => (el.id === transition.id ? { ...el, ...place } : el));
    }

    if (!pageChanged) return page;
    anyPageChanged = true;

    const existingCanvasH = (page as DialoguePageLike & { readonly canvasH?: number }).canvasH;
    const maxBottom = workingElements.reduce((acc, el) => {
      const ey = typeof el.y === "number" ? el.y : 0;
      const eh = typeof el.height === "number" ? el.height : 120;
      return Math.max(acc, ey + eh);
    }, 0);

    return {
      ...page,
      ...(typeof existingCanvasH === "number"
        ? { canvasH: Math.max(existingCanvasH, maxBottom + 180) }
        : {}),
      elements: workingElements,
    };
  });

  return {
    pages: anyPageChanged ? nextPages : pages,
    slantedFrameCount,
    gutterAdjustedCount,
    insetClampedCount,
    lockedSkipped,
  };
}
