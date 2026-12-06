import type { BalloonStyle, EmotionTone, Point2D, ProtectedZone, RectBox, TailDirection } from "./balloon-sfx-placement-engine";

/**
 * 자석식 말풍선 꼬리 앵커링 및 화자 입·턱 기준점 계산 모듈.
 *
 * - 캐릭터의 입·턱 랜드마크 또는 얼굴·눈 보호 영역에서 화자 기준점을 결정론적으로 산출한다.
 * - 말풍선 본체가 얼굴·눈 영역과 컷 안전 여백을 침범하지 않도록 최소 이동 보정을 수행한다.
 * - normal / thought / shout / whisper / narration 5종 말풍선 기하에 맞춘 꼬리·도트·SVG 경로를 생성한다.
 */

export const SMART_BALLOON_KINDS = ["normal", "thought", "shout", "whisper", "narration"] as const;
export type SmartBalloonKind = (typeof SMART_BALLOON_KINDS)[number];
export type SmartTailStyle = "pointed" | "jagged" | "thought-dots" | "soft" | "none";
export type SpeakerFacing = "front" | "left" | "right";
export type MouthAnchorSource = "mouth-landmark" | "jaw-landmark" | "face-box-estimate" | "protected-zone-match" | "fallback-reference";

export const DEFAULT_PANEL_WIDTH = 800;
export const DEFAULT_PANEL_HEIGHT = 1200;
export const DEFAULT_ANCHOR_SAFE_MARGIN = 36;
export const DEFAULT_FACE_CLEARANCE_PX = 16;
export const DEFAULT_MOUTH_GAP_PX = 26;
export const DEFAULT_MIN_TAIL_LENGTH_PX = 24;
export const DEFAULT_MAX_TAIL_LENGTH_PX = 160;
export const DEFAULT_MAGNETIC_SNAP_RADIUS_PX = 280;

export interface SmartBalloonGeometryMeta {
  readonly kind: SmartBalloonKind; readonly labelKo: string; readonly labelEn: string;
  readonly tailStyle: SmartTailStyle; readonly hasTail: boolean; readonly baseHalfWidthPx: number;
  readonly perimeterRatioX: number; readonly perimeterRatioY: number; readonly mouthGapOffsetPx: number;
}

export const SMART_BALLOON_GEOMETRY_META: Readonly<Record<SmartBalloonKind, SmartBalloonGeometryMeta>> = {
  normal: { kind: "normal", labelKo: "일반 대사", labelEn: "Normal Speech", tailStyle: "pointed", hasTail: true, baseHalfWidthPx: 13, perimeterRatioX: 0.45, perimeterRatioY: 0.45, mouthGapOffsetPx: 0 },
  thought: { kind: "thought", labelKo: "속마음", labelEn: "Thought Cloud", tailStyle: "thought-dots", hasTail: true, baseHalfWidthPx: 10, perimeterRatioX: 0.46, perimeterRatioY: 0.46, mouthGapOffsetPx: 6 },
  shout: { kind: "shout", labelKo: "외침", labelEn: "Shout Burst", tailStyle: "jagged", hasTail: true, baseHalfWidthPx: 16, perimeterRatioX: 0.43, perimeterRatioY: 0.43, mouthGapOffsetPx: -4 },
  whisper: { kind: "whisper", labelKo: "속삭임", labelEn: "Whisper", tailStyle: "soft", hasTail: true, baseHalfWidthPx: 8, perimeterRatioX: 0.45, perimeterRatioY: 0.45, mouthGapOffsetPx: 8 },
  narration: { kind: "narration", labelKo: "내레이션", labelEn: "Narration Box", tailStyle: "none", hasTail: false, baseHalfWidthPx: 0, perimeterRatioX: 0.5, perimeterRatioY: 0.5, mouthGapOffsetPx: 0 },
};

export interface ResolveSpeakerMouthAnchorInput {
  readonly mouthLandmark?: Point2D; readonly jawLandmark?: Point2D; readonly faceBox?: RectBox;
  readonly eyesBox?: RectBox; readonly facing?: SpeakerFacing; readonly protectedZones?: readonly ProtectedZone[];
  readonly speakerZoneId?: string; readonly referencePoint?: Point2D;
  readonly canvasWidth?: number; readonly canvasHeight?: number;
}

export interface SpeakerMouthAnchor {
  readonly mouth: Point2D; readonly jaw: Point2D; readonly faceBox: RectBox | null; readonly eyesBox: RectBox | null;
  readonly facing: SpeakerFacing; readonly source: MouthAnchorSource; readonly confidence: number; readonly matchedZoneId: string | null;
}

export interface ThoughtDot { readonly x: number; readonly y: number; readonly radius: number }

export interface MagneticTailAnchorInput {
  readonly balloonBox: RectBox; readonly bubbleKind?: SmartBalloonKind; readonly speakerAnchor?: SpeakerMouthAnchor;
  readonly mouthTarget?: Point2D; readonly jawTarget?: Point2D; readonly faceBox?: RectBox; readonly eyesBox?: RectBox;
  readonly facing?: SpeakerFacing; readonly protectedZones?: readonly ProtectedZone[]; readonly speakerZoneId?: string;
  readonly panelBounds?: RectBox; readonly safeMargin?: number; readonly faceClearancePx?: number;
  readonly mouthGapPx?: number; readonly minTailLengthPx?: number; readonly maxTailLengthPx?: number;
  readonly magneticSnapRadiusPx?: number; readonly allowBodyReposition?: boolean;
}

export interface MagneticTailAnchorResult {
  readonly bubbleKind: SmartBalloonKind; readonly tailStyle: SmartTailStyle; readonly hasTail: boolean;
  readonly balloonBox: RectBox; readonly originalBalloonBox: RectBox;
  readonly bodyRepositioned: boolean; readonly bodyDisplacementPx: number;
  readonly faceClearanceSatisfied: boolean; readonly marginClearanceSatisfied: boolean; readonly avoidsEyes: boolean;
  readonly isMagneticallySnapped: boolean; readonly snapStrength: number;
  readonly speakerAnchor: SpeakerMouthAnchor; readonly aimPoint: Point2D; readonly aimAlignmentDeg: number;
  readonly tailDirection: TailDirection; readonly tailLengthPx: number;
  readonly mouthDistancePx: number; readonly tipToMouthDistancePx: number;
  readonly tailOriginX: number; readonly tailOriginY: number; readonly tailTipX: number; readonly tailTipY: number;
  readonly tailBaseLeftX: number; readonly tailBaseLeftY: number; readonly tailBaseRightX: number; readonly tailBaseRightY: number;
  readonly tailCurveControl: Point2D | null; readonly tailPolygonPoints: readonly Point2D[];
  readonly thoughtDots: readonly ThoughtDot[]; readonly svgTailPath: string;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const round1 = (value: number): number => Math.round(value * 10) / 10;
const round2 = (value: number): number => Math.round(value * 100) / 100;
const boxCenter = (box: RectBox): Point2D => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
const expandBox = (box: RectBox, pad: number): RectBox => ({ x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 });
const pointInsideBox = (pt: Point2D, box: RectBox): boolean => pt.x >= box.x && pt.x <= box.x + box.width && pt.y >= box.y && pt.y <= box.y + box.height;

function assertFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || Math.abs(value) > 100_000) throw new RangeError(`${label} 값이 유한 범위를 벗어났어요.`);
}

function assertPoint(pt: Point2D, label: string): void {
  assertFinite(pt.x, `${label}.x`);
  assertFinite(pt.y, `${label}.y`);
}

function assertBox(box: RectBox, label: string): void {
  assertFinite(box.x, `${label}.x`);
  assertFinite(box.y, `${label}.y`);
  assertFinite(box.width, `${label}.width`);
  assertFinite(box.height, `${label}.height`);
  if (box.width <= 0 || box.height <= 0) throw new RangeError(`${label}의 너비와 높이는 양수여야 해요.`);
}

function intersectionArea(a: RectBox, b: RectBox): number {
  return Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
}

/** Liang-Barsky 선분-직사각형 교차 검사: 교차 시 진입 파라미터 t(0..1), 미교차 시 null 반환. */
function segmentRectIntersectionT(start: Point2D, end: Point2D, box: RectBox): number | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  let t0 = 0;
  let t1 = 1;
  const edges: readonly [number, number][] = [
    [-dx, start.x - box.x],
    [dx, box.x + box.width - start.x],
    [-dy, start.y - box.y],
    [dy, box.y + box.height - start.y],
  ];
  for (const [p, q] of edges) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return null;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return null;
      if (r < t1) t1 = r;
    }
  }
  return t0 <= t1 ? t0 : null;
}

function classifyTailDirection(dx: number, dy: number): TailDirection {
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg >= -22.5 && deg < 22.5) return "right";
  if (deg >= 22.5 && deg < 67.5) return "bottom-right";
  if (deg >= 67.5 && deg < 112.5) return "bottom";
  if (deg >= 112.5 && deg < 157.5) return "bottom-left";
  if (deg >= 157.5 || deg < -157.5) return "left";
  if (deg >= -157.5 && deg < -112.5) return "top-left";
  if (deg >= -112.5 && deg < -67.5) return "top";
  return "top-right";
}

function estimateMouthFromFace(faceBox: RectBox, eyesBox: RectBox | null, facing: SpeakerFacing): { readonly mouth: Point2D; readonly jaw: Point2D } {
  const horizontalRatio = facing === "left" ? 0.36 : facing === "right" ? 0.64 : 0.5;
  const mouthX = Math.round(faceBox.x + faceBox.width * horizontalRatio);
  const faceBottom = faceBox.y + faceBox.height;
  let mouthY: number;
  if (eyesBox && intersectionArea(faceBox, expandBox(eyesBox, 12)) > 0) {
    const eyeBottom = eyesBox.y + eyesBox.height;
    const lowerFaceHeight = Math.max(12, faceBottom - eyeBottom);
    mouthY = clamp(eyeBottom + lowerFaceHeight * 0.56, faceBox.y + faceBox.height * 0.66, faceBox.y + faceBox.height * 0.86);
  } else {
    mouthY = faceBox.y + faceBox.height * 0.76;
  }
  const jawOffsetX = facing === "left" ? -faceBox.width * 0.04 : facing === "right" ? faceBox.width * 0.04 : 0;
  return {
    mouth: { x: mouthX, y: Math.round(mouthY) },
    jaw: { x: Math.round(mouthX + jawOffsetX), y: Math.round(clamp(faceBox.y + faceBox.height * 0.94, mouthY + 10, faceBottom)) },
  };
}

function findMatchingEyesZone(faceBox: RectBox | null, zones: readonly ProtectedZone[]): RectBox | null {
  if (!faceBox) return null;
  let best: RectBox | null = null;
  let bestArea = 0;
  for (const zone of zones) {
    if (zone.kind !== "eyes") continue;
    const area = intersectionArea(faceBox, expandBox(zone.box, 12));
    if (area > bestArea) { bestArea = area; best = zone.box; }
  }
  return best;
}

function findMatchingFaceZone(zones: readonly ProtectedZone[], speakerZoneId?: string, targetPoint?: Point2D): ProtectedZone | null {
  const faceZones = zones.filter((zone) => zone.kind === "face");
  if (faceZones.length === 0) return null;
  if (speakerZoneId) {
    const exact = faceZones.find((zone) => zone.id === speakerZoneId);
    if (exact) return exact;
  }
  if (!targetPoint) return faceZones[0] ?? null;
  const containing = faceZones.find((zone) => pointInsideBox(targetPoint, expandBox(zone.box, 16)));
  if (containing) return containing;
  let nearest = faceZones[0] ?? null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const zone of faceZones) {
    const c = boxCenter(zone.box);
    const dist = Math.hypot(c.x - targetPoint.x, c.y - targetPoint.y);
    if (dist < bestDist) { bestDist = dist; nearest = zone; }
  }
  return nearest;
}

/** 기존 감정 톤(EmotionTone)을 5종 스마트 말풍선 기하 유형으로 변환한다. */
export function mapEmotionToneToSmartKind(emotion: EmotionTone): SmartBalloonKind {
  if (emotion === "shout") return "shout";
  if (emotion === "thought") return "thought";
  if (emotion === "whisper") return "whisper";
  return "normal";
}

/** 기존 말풍선 스타일(BalloonStyle)을 5종 스마트 말풍선 기하 유형으로 변환한다. */
export function mapBalloonStyleToSmartKind(style: BalloonStyle): SmartBalloonKind {
  if (style === "shout-burst") return "shout";
  if (style === "thought-cloud") return "thought";
  if (style === "whisper-dashed") return "whisper";
  return "normal";
}

/** 캐릭터의 입·턱 랜드마크, 얼굴 박스, 또는 보호 영역에서 말풍선 꼬리가 조준할 화자 기준점을 산출한다. */
export function resolveSpeakerMouthAnchor(input: ResolveSpeakerMouthAnchorInput): SpeakerMouthAnchor {
  if (input.mouthLandmark) assertPoint(input.mouthLandmark, "mouthLandmark");
  if (input.jawLandmark) assertPoint(input.jawLandmark, "jawLandmark");
  if (input.faceBox) assertBox(input.faceBox, "faceBox");
  if (input.eyesBox) assertBox(input.eyesBox, "eyesBox");
  if (input.referencePoint) assertPoint(input.referencePoint, "referencePoint");
  if (input.canvasWidth !== undefined) assertFinite(input.canvasWidth, "canvasWidth");
  if (input.canvasHeight !== undefined) assertFinite(input.canvasHeight, "canvasHeight");

  const zones = input.protectedZones ?? [];
  for (const zone of zones) assertBox(zone.box, `protectedZone(${zone.id})`);

  const facing: SpeakerFacing = input.facing ?? "front";
  const matchedZone = input.faceBox
    ? null
    : findMatchingFaceZone(zones, input.speakerZoneId, input.mouthLandmark ?? input.jawLandmark ?? input.referencePoint);
  const faceBox: RectBox | null = input.faceBox ?? matchedZone?.box ?? null;
  const eyesBox: RectBox | null = input.eyesBox ?? findMatchingEyesZone(faceBox, zones);

  if (input.mouthLandmark) {
    const defaultJawY = faceBox
      ? Math.round(clamp(faceBox.y + faceBox.height * 0.94, input.mouthLandmark.y + 10, faceBox.y + faceBox.height))
      : Math.round(input.mouthLandmark.y + 24);
    const jaw: Point2D = input.jawLandmark
      ? { x: Math.round(input.jawLandmark.x), y: Math.round(input.jawLandmark.y) }
      : { x: Math.round(input.mouthLandmark.x), y: defaultJawY };
    return { mouth: { x: Math.round(input.mouthLandmark.x), y: Math.round(input.mouthLandmark.y) }, jaw, faceBox, eyesBox, facing, source: "mouth-landmark", confidence: 1, matchedZoneId: matchedZone?.id ?? null };
  }

  if (input.jawLandmark) {
    const jawToMouthDy = faceBox ? Math.max(12, Math.round(faceBox.height * 0.16)) : 22;
    const jawToMouthDx = facing === "left" ? -4 : facing === "right" ? 4 : 0;
    return {
      mouth: { x: Math.round(input.jawLandmark.x + jawToMouthDx), y: Math.round(input.jawLandmark.y - jawToMouthDy) },
      jaw: { x: Math.round(input.jawLandmark.x), y: Math.round(input.jawLandmark.y) },
      faceBox, eyesBox, facing, source: "jaw-landmark", confidence: 0.9, matchedZoneId: matchedZone?.id ?? null,
    };
  }

  if (faceBox) {
    const estimated = estimateMouthFromFace(faceBox, eyesBox, facing);
    return { mouth: estimated.mouth, jaw: estimated.jaw, faceBox, eyesBox, facing, source: input.faceBox ? "face-box-estimate" : "protected-zone-match", confidence: eyesBox ? 0.86 : 0.78, matchedZoneId: matchedZone?.id ?? null };
  }

  const canvasW = Math.max(120, Math.round(input.canvasWidth ?? DEFAULT_PANEL_WIDTH));
  const canvasH = Math.max(120, Math.round(input.canvasHeight ?? DEFAULT_PANEL_HEIGHT));
  const fallbackMouth: Point2D = input.referencePoint
    ? { x: Math.round(input.referencePoint.x), y: Math.round(input.referencePoint.y) }
    : { x: Math.round(canvasW * 0.5), y: Math.round(canvasH * 0.55) };
  return { mouth: fallbackMouth, jaw: { x: fallbackMouth.x, y: fallbackMouth.y + 24 }, faceBox: null, eyesBox: null, facing, source: "fallback-reference", confidence: input.referencePoint ? 0.4 : 0.25, matchedZoneId: null };
}

function clampBoxToInnerPanel(box: RectBox, inner: RectBox): RectBox {
  const width = Math.max(1, Math.round(Math.min(box.width, inner.width)));
  const height = Math.max(1, Math.round(Math.min(box.height, inner.height)));
  return {
    x: Math.round(clamp(box.x, inner.x, Math.max(inner.x, inner.x + inner.width - width))),
    y: Math.round(clamp(box.y, inner.y, Math.max(inner.y, inner.y + inner.height - height))),
    width,
    height,
  };
}

function totalOverlapArea(box: RectBox, obstacles: readonly RectBox[], pad = 0): number {
  let sum = 0;
  for (const obstacle of obstacles) sum += intersectionArea(box, pad > 0 ? expandBox(obstacle, pad) : obstacle);
  return sum;
}

function resolveBodyClearance(
  originalBox: RectBox, innerPanel: RectBox, faceObstacles: readonly RectBox[],
  clearancePx: number, mouth: Point2D, allowReposition: boolean,
): RectBox {
  const clamped = clampBoxToInnerPanel(originalBox, innerPanel);
  if (!allowReposition || faceObstacles.length === 0 || totalOverlapArea(clamped, faceObstacles, clearancePx) === 0) return clamped;

  const candidates: RectBox[] = [clamped];
  const push = (x: number, y: number): void => {
    candidates.push(clampBoxToInnerPanel({ x, y, width: clamped.width, height: clamped.height }, innerPanel));
  };

  for (const obs of faceObstacles) {
    const above = obs.y - clearancePx - clamped.height;
    const below = obs.y + obs.height + clearancePx;
    const left = obs.x - clearancePx - clamped.width;
    const right = obs.x + obs.width + clearancePx;
    push(clamped.x, above); push(clamped.x, below); push(left, clamped.y); push(right, clamped.y);
    push(left, above); push(right, above); push(left, below); push(right, below);
  }

  const maxX = Math.max(innerPanel.x, innerPanel.x + innerPanel.width - clamped.width);
  const maxY = Math.max(innerPanel.y, innerPanel.y + innerPanel.height - clamped.height);
  const stepX = Math.max(24, Math.round((maxX - innerPanel.x) / 8));
  const stepY = Math.max(24, Math.round((maxY - innerPanel.y) / 10));
  for (let y = innerPanel.y; y <= maxY; y += stepY) {
    for (let x = innerPanel.x; x <= maxX; x += stepX) push(x, y);
  }
  push(innerPanel.x, innerPanel.y); push(maxX, innerPanel.y); push(innerPanel.x, maxY); push(maxX, maxY);

  const area = Math.max(1, clamped.width * clamped.height);
  const origCenter = boxCenter(originalBox);
  let best = clamped;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const cand of candidates) {
    const rawHit = totalOverlapArea(cand, faceObstacles, 0);
    const haloHit = totalOverlapArea(cand, faceObstacles, clearancePx);
    const c = boxCenter(cand);
    let score = -Math.hypot(c.x - origCenter.x, c.y - origCenter.y) * 1.15 - Math.abs(Math.hypot(c.x - mouth.x, c.y - mouth.y) - 220) * 0.12;
    if (haloHit > 0) score -= 4_000 + (haloHit / area) * 12_000;
    if (rawHit > 0) score -= 80_000 + (rawHit / area) * 160_000;
    if (score > bestScore) { bestScore = score; best = cand; }
  }
  return best;
}

function buildPerimeterOrigin(box: RectBox, ux: number, uy: number, meta: SmartBalloonGeometryMeta): Point2D {
  const center = boxCenter(box);
  const rx = Math.max(8, box.width * meta.perimeterRatioX);
  const ry = Math.max(8, box.height * meta.perimeterRatioY);
  const scale = 1 / Math.max(0.001, Math.hypot(ux / rx, uy / ry));
  return { x: center.x + ux * scale, y: center.y + uy * scale };
}

function rotateUnit(ux: number, uy: number, deg: number): { readonly ux: number; readonly uy: number } {
  const rad = (deg * Math.PI) / 180;
  return { ux: ux * Math.cos(rad) - uy * Math.sin(rad), uy: ux * Math.sin(rad) + uy * Math.cos(rad) };
}

function computeAimPoint(box: RectBox, anchor: SpeakerMouthAnchor): Point2D {
  const center = boxCenter(box);
  if (center.y > anchor.jaw.y + 12) {
    return { x: Math.round(anchor.mouth.x * 0.35 + anchor.jaw.x * 0.65), y: Math.round(anchor.mouth.y * 0.35 + anchor.jaw.y * 0.65) };
  }
  return { x: Math.round(anchor.mouth.x * 0.85 + anchor.jaw.x * 0.15), y: Math.round(anchor.mouth.y * 0.85 + anchor.jaw.y * 0.15) };
}

function checkSegmentAvoidsEyes(start: Point2D, end: Point2D, eyeBoxes: readonly RectBox[]): boolean {
  return eyeBoxes.every((eye) => segmentRectIntersectionT(start, end, expandBox(eye, 8)) === null);
}

function buildTailShape(
  kind: SmartBalloonKind, origin: Point2D, tip: Point2D,
  baseLeft: Point2D, baseRight: Point2D, eyeBoxes: readonly RectBox[],
): { readonly curveControl: Point2D | null; readonly polygonPoints: readonly Point2D[]; readonly thoughtDots: readonly ThoughtDot[]; readonly svgTailPath: string } {
  if (kind === "narration") return { curveControl: null, polygonPoints: [], thoughtDots: [], svgTailPath: "" };
  const vx = tip.x - origin.x;
  const vy = tip.y - origin.y;
  const len = Math.max(1, Math.hypot(vx, vy));
  const nx = -vy / len;
  const ny = vx / len;

  if (kind === "thought") {
    const dots: ThoughtDot[] = [];
    for (const [t, radius] of [[0.28, 9], [0.62, 6.2], [0.92, 4]] as const) {
      const pt: Point2D = { x: Math.round(origin.x + vx * t), y: Math.round(origin.y + vy * t) };
      if (!eyeBoxes.some((eye) => pointInsideBox(pt, expandBox(eye, radius + 4)))) dots.push({ x: pt.x, y: pt.y, radius });
    }
    const svgTailPath = dots.map((d) => {
      const r = round1(d.radius);
      return `M ${d.x - r} ${d.y} A ${r} ${r} 0 1 0 ${d.x + r} ${d.y} A ${r} ${r} 0 1 0 ${d.x - r} ${d.y} Z`;
    }).join(" ");
    return { curveControl: null, polygonPoints: [], thoughtDots: dots, svgTailPath };
  }

  if (kind === "shout") {
    const kinkA: Point2D = { x: Math.round(origin.x + vx * 0.44 + nx * 9), y: Math.round(origin.y + vy * 0.44 + ny * 9) };
    const kinkB: Point2D = { x: Math.round(origin.x + vx * 0.56 - nx * 7), y: Math.round(origin.y + vy * 0.56 - ny * 7) };
    const polygonPoints: readonly Point2D[] = [baseLeft, kinkA, tip, kinkB, baseRight];
    return { curveControl: null, polygonPoints, thoughtDots: [], svgTailPath: `M ${polygonPoints.map((pt) => `${pt.x} ${pt.y}`).join(" L ")} Z` };
  }

  const bendSign = vx >= 0 ? -1 : 1;
  const bendMag = kind === "whisper" ? Math.min(10, len * 0.1) : Math.min(16, len * 0.14);
  const curveControl: Point2D = { x: Math.round(origin.x + vx * 0.48 + nx * bendMag * bendSign), y: Math.round(origin.y + vy * 0.48 + ny * bendMag * bendSign) };
  const polygonPoints: readonly Point2D[] = [baseLeft, tip, baseRight];
  const svgTailPath = `M ${baseLeft.x} ${baseLeft.y} Q ${curveControl.x} ${curveControl.y} ${tip.x} ${tip.y} Q ${curveControl.x} ${curveControl.y} ${baseRight.x} ${baseRight.y} Z`;
  return { curveControl, polygonPoints, thoughtDots: [], svgTailPath };
}

/**
 * 자석식 말풍선 꼬리 앵커링 알고리즘.
 * 화자 입·턱 랜드마크를 조준하면서 본체가 얼굴 박스와 패널 안전 여백을 침범하지 않게 보정하고,
 * normal / thought / shout / whisper / narration 유형별 꼬리 기하를 계산한다.
 */
export function computeMagneticTailAnchor(input: MagneticTailAnchorInput): MagneticTailAnchorResult {
  assertBox(input.balloonBox, "balloonBox");
  const panelBounds: RectBox = input.panelBounds ?? { x: 0, y: 0, width: DEFAULT_PANEL_WIDTH, height: DEFAULT_PANEL_HEIGHT };
  assertBox(panelBounds, "panelBounds");
  if (input.safeMargin !== undefined) assertFinite(input.safeMargin, "safeMargin");
  if (input.faceClearancePx !== undefined) assertFinite(input.faceClearancePx, "faceClearancePx");
  if (input.mouthGapPx !== undefined) assertFinite(input.mouthGapPx, "mouthGapPx");
  if (input.minTailLengthPx !== undefined) assertFinite(input.minTailLengthPx, "minTailLengthPx");
  if (input.maxTailLengthPx !== undefined) assertFinite(input.maxTailLengthPx, "maxTailLengthPx");
  if (input.magneticSnapRadiusPx !== undefined) assertFinite(input.magneticSnapRadiusPx, "magneticSnapRadiusPx");

  const bubbleKind: SmartBalloonKind = input.bubbleKind ?? "normal";
  const meta = SMART_BALLOON_GEOMETRY_META[bubbleKind];
  const safeMargin = Math.min(Math.max(0, Math.round(input.safeMargin ?? DEFAULT_ANCHOR_SAFE_MARGIN)), Math.max(0, Math.floor(Math.min(panelBounds.width, panelBounds.height) / 2 - 8)));
  const faceClearancePx = Math.max(0, Math.round(input.faceClearancePx ?? DEFAULT_FACE_CLEARANCE_PX));
  const minTailLen = Math.max(12, Math.round(input.minTailLengthPx ?? DEFAULT_MIN_TAIL_LENGTH_PX));
  const maxTailLen = Math.max(minTailLen, Math.round(input.maxTailLengthPx ?? DEFAULT_MAX_TAIL_LENGTH_PX));
  const mouthGapPx = Math.max(8, Math.round((input.mouthGapPx ?? DEFAULT_MOUTH_GAP_PX) + meta.mouthGapOffsetPx));
  const snapRadiusPx = Math.max(40, Math.round(input.magneticSnapRadiusPx ?? DEFAULT_MAGNETIC_SNAP_RADIUS_PX));
  const protectedZones = input.protectedZones ?? [];

  const speakerAnchor = input.speakerAnchor ?? resolveSpeakerMouthAnchor({
    mouthLandmark: input.mouthTarget, jawLandmark: input.jawTarget, faceBox: input.faceBox, eyesBox: input.eyesBox,
    facing: input.facing, protectedZones, speakerZoneId: input.speakerZoneId, referencePoint: boxCenter(input.balloonBox),
    canvasWidth: panelBounds.width, canvasHeight: panelBounds.height,
  });

  const innerPanel: RectBox = { x: panelBounds.x + safeMargin, y: panelBounds.y + safeMargin, width: Math.max(16, panelBounds.width - safeMargin * 2), height: Math.max(16, panelBounds.height - safeMargin * 2) };
  const faceObstacles: RectBox[] = [
    ...(speakerAnchor.faceBox ? [speakerAnchor.faceBox] : []),
    ...(speakerAnchor.eyesBox ? [speakerAnchor.eyesBox] : []),
    ...(input.faceBox ? [input.faceBox] : []),
    ...(input.eyesBox ? [input.eyesBox] : []),
    ...protectedZones.filter((z) => z.kind === "face" || z.kind === "eyes").map((z) => z.box),
  ];
  const eyeObstacles: RectBox[] = [
    ...(speakerAnchor.eyesBox ? [speakerAnchor.eyesBox] : []),
    ...(input.eyesBox ? [input.eyesBox] : []),
    ...protectedZones.filter((z) => z.kind === "eyes").map((z) => z.box),
  ];

  const originalBalloonBox: RectBox = { x: Math.round(input.balloonBox.x), y: Math.round(input.balloonBox.y), width: Math.round(input.balloonBox.width), height: Math.round(input.balloonBox.height) };
  const adjustedBox = resolveBodyClearance(originalBalloonBox, innerPanel, faceObstacles, faceClearancePx, speakerAnchor.mouth, input.allowBodyReposition ?? true);
  const origC = boxCenter(originalBalloonBox);
  const adjC = boxCenter(adjustedBox);
  const bodyDisplacementPx = Math.round(Math.hypot(adjC.x - origC.x, adjC.y - origC.y));
  const bodyRepositioned = adjustedBox.x !== originalBalloonBox.x || adjustedBox.y !== originalBalloonBox.y || adjustedBox.width !== originalBalloonBox.width || adjustedBox.height !== originalBalloonBox.height;
  const faceClearanceSatisfied = totalOverlapArea(adjustedBox, faceObstacles, 0) === 0;
  const marginClearanceSatisfied = adjustedBox.x >= innerPanel.x && adjustedBox.y >= innerPanel.y && adjustedBox.x + adjustedBox.width <= innerPanel.x + innerPanel.width && adjustedBox.y + adjustedBox.height <= innerPanel.y + innerPanel.height;

  const aimPoint = computeAimPoint(adjustedBox, speakerAnchor);
  const mouthDistancePx = Math.round(Math.hypot(speakerAnchor.mouth.x - adjC.x, speakerAnchor.mouth.y - adjC.y));
  const baseDirection = classifyTailDirection(aimPoint.x - adjC.x, aimPoint.y - adjC.y);

  if (!meta.hasTail) {
    const pt: Point2D = { x: Math.round(adjC.x), y: Math.round(adjustedBox.y + adjustedBox.height) };
    return {
      bubbleKind, tailStyle: meta.tailStyle, hasTail: false, balloonBox: adjustedBox, originalBalloonBox,
      bodyRepositioned, bodyDisplacementPx, faceClearanceSatisfied, marginClearanceSatisfied, avoidsEyes: true,
      isMagneticallySnapped: false, snapStrength: 0, speakerAnchor, aimPoint, aimAlignmentDeg: 0,
      tailDirection: baseDirection, tailLengthPx: 0, mouthDistancePx,
      tipToMouthDistancePx: Math.round(Math.hypot(speakerAnchor.mouth.x - pt.x, speakerAnchor.mouth.y - pt.y)),
      tailOriginX: pt.x, tailOriginY: pt.y, tailTipX: pt.x, tailTipY: pt.y,
      tailBaseLeftX: pt.x, tailBaseLeftY: pt.y, tailBaseRightX: pt.x, tailBaseRightY: pt.y,
      tailCurveControl: null, tailPolygonPoints: [], thoughtDots: [], svgTailPath: "",
    };
  }

  const rawDist = Math.max(1, Math.hypot(aimPoint.x - adjC.x, aimPoint.y - adjC.y));
  const baseUx = (aimPoint.x - adjC.x) / rawDist;
  const baseUy = (aimPoint.y - adjC.y) / rawDist;
  let chosenOrigin = buildPerimeterOrigin(adjustedBox, baseUx, baseUy, meta);

  const computeTipForRay = (origin: Point2D, target: Point2D) => {
    const dist = Math.max(1, Math.hypot(target.x - origin.x, target.y - origin.y));
    const ux = (target.x - origin.x) / dist;
    const uy = (target.y - origin.y) / dist;
    const length = clamp(dist - mouthGapPx, Math.min(minTailLen, dist * 0.72), Math.min(maxTailLen, Math.max(minTailLen, dist - 8)));
    return { tip: { x: origin.x + ux * length, y: origin.y + uy * length }, ux, uy, length };
  };

  let ray = computeTipForRay(chosenOrigin, aimPoint);
  let avoidsEyes = checkSegmentAvoidsEyes(chosenOrigin, ray.tip, eyeObstacles);

  if (!avoidsEyes && eyeObstacles.length > 0) {
    outer: for (const candidateTarget of [speakerAnchor.jaw, aimPoint] as const) {
      for (const offsetDeg of [0, 14, -14, 24, -24, 34, -34]) {
        const rotated = rotateUnit(baseUx, baseUy, offsetDeg);
        const testOrigin = buildPerimeterOrigin(adjustedBox, rotated.ux, rotated.uy, meta);
        const testRay = computeTipForRay(testOrigin, candidateTarget);
        if (checkSegmentAvoidsEyes(testOrigin, testRay.tip, eyeObstacles)) {
          chosenOrigin = testOrigin;
          ray = testRay;
          avoidsEyes = true;
          break outer;
        }
      }
    }
    if (!avoidsEyes) {
      let minEnterT = 1;
      for (const eye of eyeObstacles) {
        const hitT = segmentRectIntersectionT(chosenOrigin, ray.tip, expandBox(eye, 8));
        if (hitT !== null && hitT < minEnterT) minEnterT = hitT;
      }
      const safeBeforeEye = Math.max(8, ray.length * minEnterT - 6);
      ray = { tip: { x: chosenOrigin.x + ray.ux * safeBeforeEye, y: chosenOrigin.y + ray.uy * safeBeforeEye }, ux: ray.ux, uy: ray.uy, length: safeBeforeEye };
      avoidsEyes = checkSegmentAvoidsEyes(chosenOrigin, ray.tip, eyeObstacles);
    }
  }

  const originRounded: Point2D = { x: Math.round(chosenOrigin.x), y: Math.round(chosenOrigin.y) };
  const tipRounded: Point2D = { x: Math.round(ray.tip.x), y: Math.round(ray.tip.y) };
  const baseLeft: Point2D = { x: Math.round(chosenOrigin.x - ray.uy * meta.baseHalfWidthPx), y: Math.round(chosenOrigin.y + ray.ux * meta.baseHalfWidthPx) };
  const baseRight: Point2D = { x: Math.round(chosenOrigin.x + ray.uy * meta.baseHalfWidthPx), y: Math.round(chosenOrigin.y - ray.ux * meta.baseHalfWidthPx) };
  const shape = buildTailShape(bubbleKind, originRounded, tipRounded, baseLeft, baseRight, eyeObstacles);

  const actualDx = tipRounded.x - originRounded.x;
  const actualDy = tipRounded.y - originRounded.y;
  const tailLengthPx = Math.round(Math.hypot(actualDx, actualDy));
  const toAimDx = aimPoint.x - originRounded.x;
  const toAimDy = aimPoint.y - originRounded.y;
  const dotCos = clamp((actualDx * toAimDx + actualDy * toAimDy) / (Math.max(1, tailLengthPx) * Math.max(1, Math.hypot(toAimDx, toAimDy))), -1, 1);
  const aimAlignmentDeg = round1((Math.acos(dotCos) * 180) / Math.PI);
  const tipToMouthDistancePx = Math.round(Math.hypot(speakerAnchor.mouth.x - tipRounded.x, speakerAnchor.mouth.y - tipRounded.y));

  const distanceFactor = clamp(1 - Math.max(0, tipToMouthDistancePx - mouthGapPx) / Math.max(60, snapRadiusPx), 0, 1);
  const alignmentFactor = clamp(1 - aimAlignmentDeg / 45, 0, 1);
  const snapStrength = round2(clamp(distanceFactor * 0.6 + alignmentFactor * 0.4, 0, 1) * (faceClearanceSatisfied && avoidsEyes ? 1 : 0.45));

  return {
    bubbleKind, tailStyle: meta.tailStyle, hasTail: true, balloonBox: adjustedBox, originalBalloonBox,
    bodyRepositioned, bodyDisplacementPx, faceClearanceSatisfied, marginClearanceSatisfied, avoidsEyes,
    isMagneticallySnapped: avoidsEyes && tipToMouthDistancePx <= snapRadiusPx && aimAlignmentDeg <= 32,
    snapStrength, speakerAnchor, aimPoint, aimAlignmentDeg,
    tailDirection: classifyTailDirection(actualDx, actualDy), tailLengthPx, mouthDistancePx, tipToMouthDistancePx,
    tailOriginX: originRounded.x, tailOriginY: originRounded.y, tailTipX: tipRounded.x, tailTipY: tipRounded.y,
    tailBaseLeftX: baseLeft.x, tailBaseLeftY: baseLeft.y, tailBaseRightX: baseRight.x, tailBaseRightY: baseRight.y,
    tailCurveControl: shape.curveControl, tailPolygonPoints: shape.polygonPoints, thoughtDots: shape.thoughtDots, svgTailPath: shape.svgTailPath,
  };
}
