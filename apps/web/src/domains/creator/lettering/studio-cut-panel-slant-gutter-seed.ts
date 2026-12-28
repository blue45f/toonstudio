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
import { cutRowElementAim, cutRowElementBottom } from "./cut-row-element";
import { planCutRowMoves, type CutSheet, type CutSheetInkOf } from "./cut-row-moves";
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

interface SlantQuadVertices {
  readonly tl: { readonly x: number; readonly y: number };
  readonly tr: { readonly x: number; readonly y: number };
  readonly br: { readonly x: number; readonly y: number };
  readonly bl: { readonly x: number; readonly y: number };
}

function projectBoxCandidateInSlantQuad(
  vertices: SlantQuadVertices,
  startLx: number,
  startLy: number,
  bw: number,
  bh: number,
  minPaddingPx: number,
): { readonly lx: number; readonly ly: number; readonly bounded: boolean } {
  const { tl, tr, br, bl } = vertices;
  let lx = startLx;
  let ly = startLy;
  let bounded = false;

  for (let pass = 0; pass < 4; pass += 1) {
    const leftBound = Math.max(
      interpolateEdgeXAtY(tl.x, tl.y, bl.x, bl.y, ly),
      interpolateEdgeXAtY(tl.x, tl.y, bl.x, bl.y, ly + bh),
    ) + minPaddingPx;
    const rightBound = Math.min(
      interpolateEdgeXAtY(tr.x, tr.y, br.x, br.y, ly),
      interpolateEdgeXAtY(tr.x, tr.y, br.x, br.y, ly + bh),
    ) - minPaddingPx - bw;
    const xFits = leftBound <= rightBound;
    lx = xFits ? Math.min(rightBound, Math.max(leftBound, lx)) : (leftBound + rightBound) * 0.5;

    const topBound = Math.max(
      interpolateEdgeYAtX(tl.x, tl.y, tr.x, tr.y, lx),
      interpolateEdgeYAtX(tl.x, tl.y, tr.x, tr.y, lx + bw),
    ) + minPaddingPx;
    const botBound = Math.min(
      interpolateEdgeYAtX(bl.x, bl.y, br.x, br.y, lx),
      interpolateEdgeYAtX(bl.x, bl.y, br.x, br.y, lx + bw),
    ) - minPaddingPx - bh;
    const yFits = topBound <= botBound;
    ly = yFits ? Math.min(botBound, Math.max(topBound, ly)) : (topBound + botBound) * 0.5;
    bounded = xFits && yFits;
  }

  return { lx, ly, bounded };
}

function snapVerifiedLocalBox(
  candidate: { readonly lx: number; readonly ly: number; readonly bounded: boolean },
  bw: number,
  bh: number,
  points: readonly number[],
  frame: ViewportSafeRect,
  minPaddingPx: number,
): { readonly lx: number; readonly ly: number } | null {
  if (!candidate.bounded) return null;
  const xs = [...new Set([Math.round(candidate.lx), Math.floor(candidate.lx), Math.ceil(candidate.lx)])];
  const ys = [...new Set([Math.round(candidate.ly), Math.floor(candidate.ly), Math.ceil(candidate.ly)])];
  for (const ly of ys) {
    for (const lx of xs) {
      if (isLocalBoxInsideSlantQuad({ x: lx, y: ly, width: bw, height: bh }, points, frame.width, frame.height, minPaddingPx)) {
        return { lx, ly };
      }
    }
  }
  return null;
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

  const bw = Math.max(0, box.width);
  const bh = Math.max(0, box.height);
  const startLx = box.x - frame.x;
  const startLy = box.y - frame.y;
  const [tl, tr, br, bl] = resolveQuadVertices(points, frame.width, frame.height);
  const vertices: SlantQuadVertices = { tl, tr, br, bl };
  const maxSpanY = Math.max(0, frame.height - bh);
  const seeds: readonly [number, number][] = [
    [startLx, startLy],
    [startLx, maxSpanY * 0.5],
    [startLx, maxSpanY],
    [startLx, 0],
    [(frame.width - bw) * 0.5, maxSpanY * 0.5],
  ];

  for (const [seedX, seedY] of seeds) {
    const projected = projectBoxCandidateInSlantQuad(vertices, seedX, seedY, bw, bh, minPaddingPx);
    const verified = snapVerifiedLocalBox(projected, bw, bh, points, frame, minPaddingPx);
    if (verified) {
      const nextX = Math.round(frame.x + verified.lx);
      const nextY = Math.round(frame.y + verified.ly);
      return {
        x: nextX,
        y: nextY,
        adjusted: nextX !== Math.round(box.x) || nextY !== Math.round(box.y),
      };
    }
  }

  return { x: box.x, y: box.y, adjusted: false };
}

/** 꼬리를 `target`에 다시 겨눈다. 꼬리를 그리지 않는 말풍선은 그대로 둔다. */
function aimBubbleTail(
  el: DialogueElementLike,
  target: { readonly x: number; readonly y: number },
  panel: ViewportSafeRect | null,
  canvasWidth: number,
): DialogueElementLike {
  const snapped = computeKonvaViewportBubbleTailSnap({
    bubble: {
      x: el.x ?? 0,
      y: el.y ?? 0,
      width: el.width && el.width > 0 ? el.width : 280,
      height: el.height && el.height > 0 ? el.height : 96,
      rotation: el.rotation ?? 0,
      tail: el.tail ?? "left",
    },
    targetPoint: target,
    panel,
    canvasWidth,
  });
  if (!snapped) return el;
  const { tail, tailDirection, tailXRatio, tailHeight } = snapped;
  return { ...el, tail, tailDirection, tailXRatio, tailHeight };
}

function slantChildBox(el: DialogueElementLike, frame: ViewportSafeRect): ViewportSafeRect {
  return {
    x: typeof el.x === "number" ? el.x : frame.x + 28,
    y: typeof el.y === "number" ? el.y : frame.y + 32,
    width: typeof el.width === "number" && el.width > 0 ? el.width : 280,
    height: typeof el.height === "number" && el.height > 0 ? el.height : 96,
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
  readonly isLocked?: (el: DialogueElementLike) => boolean;
}): {
  readonly elements: DialogueElementLike[];
  readonly adjustedCount: number;
} {
  const { frame, frameElementId, points, elements, canvasWidth = 720, isLocked = (el: DialogueElementLike) => el.locked === true } = params;
  if (!points || points.length < 8) {
    return { elements: [...elements], adjustedCount: 0 };
  }

  let adjustedCount = 0;
  const nextElements = elements.map((el) => {
    if (el.frameId !== frameElementId) return el;
    if (el.type !== "bubble" && el.type !== "text") return el;
    if (isLocked(el)) return el;
    const clamped = clampBoxIntoSlantQuad({
      box: slantChildBox(el, frame),
      frame,
      points,
    });
    if (!clamped.adjusted) return el;
    adjustedCount += 1;

    const nudged = { ...el, x: clamped.x, y: clamped.y };
    return el.type === "bubble" && el.tailAnchorPoint ? aimBubbleTail(nudged, el.tailAnchorPoint, frame, canvasWidth) : nudged;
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

export interface AutoApplyPanelSlantAndGutterOptions {
  readonly scope?: DialogueReplaceScope;
  readonly currentPageId?: string;
  readonly canvasWidth?: number;
  /** 페이지만 한 그림에서 색이 있는 자리. 없으면 여러 컷에 걸친 그림이 있는 페이지는 컷을 옮기지 않는다. */
  readonly inkOf?: CutSheetInkOf;
}

export interface AutoApplyPanelSlantAndGutterResult {
  readonly pages: readonly DialoguePageLike[];
  readonly slantedFrameCount: number;
  readonly gutterAdjustedCount: number;
  readonly insetClampedCount: number;
  readonly lockedSkipped: number;
  /** 살펴본 컷의 수. */
  readonly cutCount: number;
  /** 여러 컷에 걸친 그림이 있어 컷을 옮기지 않은 페이지의 수. */
  readonly heldPageCount: number;
  /** 색이 있는 자리를 재면 컷을 옮길 수 있을지도 모르는 그림. */
  readonly unreadSheets: readonly CutSheet[];
}

/** 컷 하나의 대사와 이름으로 정한 사선과 아래 여백. */
function recommendForCut(
  frame: DialogueElementLike,
  rank: number,
  totalCuts: number,
  dialogues: readonly DialogueElementLike[],
): CutSlantGutterRecommendation {
  const primary = dialogues.find((el) => el.type === "bubble") ?? dialogues[0];
  const isShout = primary?.variant === "shout" || primary?.variant === "explosive";
  const isThought = primary?.variant === "thought" || primary?.variant === "cloud-soft";
  const isNarration = primary?.type === "text" && !primary.sfxPresetId;
  return recommendCutPanelSlantAndGutter({
    cutNumber: rank + 1,
    totalCuts,
    directionNote: frame.name ?? "",
    dialogueKind: isShout ? "shout" : isThought ? "thought" : isNarration ? "narration" : "speech",
    dialogueText: dialogues.map((el) => el.text ?? "").join(" "),
  });
}

/**
 * 스토리 에디터 1-클릭 연출: 대상 페이지의 잠기지 않은 컷 프레임에 구도·감정 기반 4점 사선 폴리곤(`points`)과
 * 비트 맞춤 세로 스크롤 여백(`gutterAfterPx`)을 일괄 적용하고, 자식 말풍선·효과음의 예각 클리핑을 방지한다.
 * 컷을 옮길 때는 그 컷의 그림, 획, 대사와 꼬리를 고정한 점이 함께 간다(`cut-row-moves.ts`).
 */
export function autoApplyPanelSlantAndGutterInPages(
  pages: readonly DialoguePageLike[],
  options: AutoApplyPanelSlantAndGutterOptions = {},
): AutoApplyPanelSlantAndGutterResult {
  const scope = options.scope ?? "all";
  const unreadSheets: CutSheet[] = [];
  let slantedFrameCount = 0;
  let gutterAdjustedCount = 0;
  let insetClampedCount = 0;
  let lockedSkipped = 0;
  let cutCount = 0;
  let heldPageCount = 0;
  let anyPageChanged = false;

  const nextPages = pages.map((page) => {
    if (scope === "current" && page.id !== options.currentPageId) return page;
    const canvasWidth = options.canvasWidth ?? studioPageCanvasWidth(page);
    const groups = page.groups ?? [];
    const spatialFrames = collectSpatialFrames(page.elements);
    if (spatialFrames.length === 0) return page;
    cutCount += spatialFrames.length;
    const isLocked = (el: DialogueElementLike): boolean => isEffectivelyLocked(el, groups);
    const transitionByFrameId = matchGutterTransitions(page.elements, spatialFrames);
    const frameById = new Map(page.elements.filter((el) => el.type === "frame").map((el) => [el.id, el]));
    const rankById = new Map(page.elements.filter((el) => el.type !== "frame").map((el) => [el.id, inferredFrameRank(el, spatialFrames)]));

    const advice = new Map<string, CutSlantGutterRecommendation>();
    spatialFrames.forEach((sf, rank) => {
      const frame = frameById.get(sf.id)!;
      if (isLocked(frame)) {
        lockedSkipped += 1;
        return;
      }
      const dialogues = page.elements.filter((el) => rankById.get(el.id) === rank && (el.type === "bubble" || el.type === "text"));
      advice.set(sf.id, recommendForCut(frame, rank, spatialFrames.length, dialogues));
    });

    const existingCanvasH = (page as DialoguePageLike & { readonly canvasH?: number }).canvasH;
    const moves = planCutRowMoves({
      elements: page.elements,
      groups,
      cuts: spatialFrames,
      gapAfter: ({ id }) => advice.get(id)?.gutterAfterPx ?? null,
      skipped: new Set([...transitionByFrameId.values()].map(({ id }) => id)),
      canvasW: canvasWidth,
      ...(existingCanvasH === undefined ? {} : { canvasH: existingCanvasH }),
      ...(options.inkOf ? { inkOf: options.inkOf } : {}),
    });
    if (moves.isHeld) heldPageCount += 1;
    unreadSheets.push(...moves.unread);
    /** 말풍선과 꼬리가 가리키던 그림이 서로 다른 만큼 옮겨 갔으면 꼬리를 다시 겨눈다. */
    const moveWithTail = (el: DialogueElementLike): DialogueElementLike => {
      const next = moves.move(el);
      const aimed = page.elements.find(({ id }) => id === el.tailAnchorId);
      const target = aimed ? cutRowElementAim(moves.move(aimed)) : next.tailAnchorPoint;
      const targetShift = aimed ? moves.shiftOf(aimed.id) : (next.tailAnchorPoint?.y ?? 0) - (el.tailAnchorPoint?.y ?? 0);
      if (el.type !== "bubble" || !target || targetShift === moves.shiftOf(el.id)) return next;
      const cut = spatialFrames[rankById.get(el.id) ?? -1];
      return aimBubbleTail(next, target, cut ? { ...cut, y: cut.y + moves.shiftOf(cut.id) } : null, canvasWidth);
    };
    let workingElements = page.elements.map(moveWithTail);
    let pageChanged = moves.hasMoved;

    spatialFrames.forEach((sf, rank) => {
      const rec = advice.get(sf.id);
      const frameEl = frameById.get(sf.id)!;
      const targetY = sf.y + moves.shiftOf(sf.id);
      if (targetY !== sf.y) gutterAdjustedCount += 1;
      if (!rec) return;

      const nextPoints = buildSlantQuadPoints(sf.width, sf.height, rec.presetId);
      const frame = { x: sf.x, y: targetY, width: sf.width, height: sf.height };
      const insetResult = enforceSlantSafeChildInsets({
        frame,
        frameElementId: sf.id,
        points: nextPoints,
        elements: workingElements.map((el) =>
          rankById.get(el.id) === rank && !el.frameId && moves.shiftOf(el.id) === moves.shiftOf(sf.id) ? { ...el, frameId: sf.id } : el,
        ),
        canvasWidth,
        isLocked,
      });
      // 보정 후에도 실제 자식 크기가 들어가지 않으면 새 사선과 자식 이동을 함께 보류한다.
      // 잠긴 자식도 새 모양으로 잘려서는 안 되며 권장 여백은 독립적으로 적용한다.
      if (nextPoints && insetResult.elements.some((el) => {
        if (el.frameId !== sf.id || (el.type !== "bubble" && el.type !== "text")) return false;
        const box = slantChildBox(el, frame);
        return !isLocalBoxInsideSlantQuad({ ...box, x: box.x - frame.x, y: box.y - frame.y }, nextPoints, frame.width, frame.height, 0);
      })) {
        if (frameEl.gutterAfterPx !== rec.gutterAfterPx) {
          workingElements = workingElements.map((el) => el.id === sf.id ? { ...el, gutterAfterPx: rec.gutterAfterPx } : el);
          pageChanged = true;
        }
        return;
      }

      if ((frameEl.points ?? []).join(",") !== (nextPoints ?? []).join(",")) {
        slantedFrameCount += 1;
        pageChanged = true;
      }
      // 대본에서 만든 컷에는 고른 사선과 여백도 적어 둔다. 캔버스의 컷은 모양과 자리만 지닌다.
      if (frameEl.slantPresetId !== rec.presetId || frameEl.gutterAfterPx !== rec.gutterAfterPx) pageChanged = true;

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
      if (insetResult.adjustedCount > 0) {
        insetClampedCount += insetResult.adjustedCount;
        workingElements = insetResult.elements;
        pageChanged = true;
      }
      workingElements = workingElements.map((el) => (el.id === sf.id ? updatedFrame : el));
    });

    // 컷이 모두 자리를 잡은 뒤에 맞춘다. 잠겨서 옮기지 못한 다음 컷까지의 실제 거리는 권하는 여백과 다를 수 있다.
    const settledFrames = collectSpatialFrames(workingElements);
    spatialFrames.forEach((sf, rank) => {
      const rec = advice.get(sf.id);
      const transition = transitionByFrameId.get(sf.id);
      if (!rec || !transition || isLocked(transition)) return;
      const frame = settledFrames.find(({ id }) => id === sf.id);
      const next = settledFrames.find(({ id }) => id === spatialFrames[rank + 1]?.id);
      if (!frame) return;
      const place = gutterTransitionPlacement(frame, next ? next.y - (frame.y + frame.height) : rec.gutterAfterPx, canvasWidth);
      if (transition.points?.length === 4 && place.points.every((value, index) => value === transition.points![index])) return;
      pageChanged = true;
      workingElements = workingElements.map((el) => (el.id === transition.id ? { ...el, ...place } : el));
    });

    if (!pageChanged) return page;
    anyPageChanged = true;

    // 채우기로 칠한 색은 한 컷에만 칠해도 페이지만 한 그림이다. 함께 내려가면 빈 아래쪽이 페이지를 넘을 뿐이라 세지 않는다. 그 컷은 따로 센다.
    const pageEnd = existingCanvasH ?? Infinity;
    const sheets = new Set(page.elements.filter((el) => el.type === "image" && (el.height ?? 0) * 2 > pageEnd && cutRowElementBottom(el) >= pageEnd - 2).map(({ id }) => id));
    const maxBottom = Math.ceil(workingElements.reduce((most, el) => (sheets.has(el.id) ? most : Math.max(most, cutRowElementBottom(el))), 0));
    return {
      ...page,
      ...(typeof existingCanvasH === "number"
        ? { canvasH: maxBottom > existingCanvasH ? maxBottom + 180 : existingCanvasH }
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
    cutCount,
    heldPageCount,
    unreadSheets,
  };
}
