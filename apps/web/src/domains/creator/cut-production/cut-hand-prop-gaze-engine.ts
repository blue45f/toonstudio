import {
  clamp01,
  createCutRgbaBuffer,
  CUT_PSD_FOLDERS,
  DEFAULT_CUT_BLUELINE_HEX,
  DEFAULT_CUT_INK_HEX,
  parseHexRgb,
  type CutProductionLayer,
  type CutRgb,
  type CutRgbaBuffer,
} from "./cut-production-types";

export type CutHandPropPoseId =
  | "sword-grip"
  | "smartphone-hold"
  | "cup-hold"
  | "pointing"
  | "clenched-fist"
  | "open-reach";

export const CUT_HAND_PROP_POSE_IDS: readonly CutHandPropPoseId[] = Object.freeze([
  "sword-grip",
  "smartphone-hold",
  "cup-hold",
  "pointing",
  "clenched-fist",
  "open-reach",
]);

export const CUT_HAND_PROP_POSE_LABELS: Readonly<Record<CutHandPropPoseId, string>> = Object.freeze({
  "sword-grip": "검 쥐기",
  "smartphone-hold": "스마트폰",
  "cup-hold": "컵 들기",
  pointing: "지목",
  "clenched-fist": "주먹",
  "open-reach": "손 뻗기",
});

interface Pt {
  readonly x: number;
  readonly y: number;
}

function blendPx(buf: CutRgbaBuffer, x: number, y: number, color: CutRgb, alpha: number): void {
  if (x < 0 || y < 0 || x >= buf.width || y >= buf.height) return;
  const srcA = clamp01(alpha);
  if (srcA <= 0) return;
  const i = (y * buf.width + x) * 4;
  const dstA = buf.data[i + 3]! / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buf.data[i] = Math.round((color.r * srcA + buf.data[i]! * dstA * (1 - srcA)) / outA);
  buf.data[i + 1] = Math.round((color.g * srcA + buf.data[i + 1]! * dstA * (1 - srcA)) / outA);
  buf.data[i + 2] = Math.round((color.b * srcA + buf.data[i + 2]! * dstA * (1 - srcA)) / outA);
  buf.data[i + 3] = Math.round(outA * 255);
}

function drawSeg(buf: CutRgbaBuffer, a: Pt, b: Pt, thick: number, color: CutRgb, alpha = 1): void {
  const half = Math.max(0.6, thick * 0.5);
  const pad = Math.ceil(half + 1);
  const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - pad));
  const x1 = Math.min(buf.width - 1, Math.ceil(Math.max(a.x, b.x) + pad));
  const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - pad));
  const y1 = Math.min(buf.height - 1, Math.ceil(Math.max(a.y, b.y) + pad));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const t = lenSq > 0 ? clamp01(((x - a.x) * dx + (y - a.y) * dy) / lenSq) : 0;
      const dist = Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
      if (dist <= half + 0.8) blendPx(buf, x, y, color, alpha * clamp01((half + 0.8 - dist) / 1.05));
    }
  }
}

function drawPoly(buf: CutRgbaBuffer, pts: readonly Pt[], thick: number, color: CutRgb, alpha = 1, closed = false): void {
  for (let i = 1; i < pts.length; i += 1) drawSeg(buf, pts[i - 1]!, pts[i]!, thick, color, alpha);
  if (closed && pts.length > 2) drawSeg(buf, pts[pts.length - 1]!, pts[0]!, thick, color, alpha);
}

function drawRing(buf: CutRgbaBuffer, c: Pt, rx: number, ry: number, thick: number, color: CutRgb, alpha = 1): void {
  const steps = Math.max(16, Math.ceil(Math.max(rx, ry) * 6));
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    pts.push({ x: c.x + Math.cos(a) * rx, y: c.y + Math.sin(a) * ry });
  }
  drawPoly(buf, pts, thick, color, alpha);
}

function drawJointedFinger(
  buf: CutRgbaBuffer,
  pts: readonly Pt[],
  thick: number,
  color: CutRgb,
  alpha: number,
  showJoints: boolean,
): void {
  drawPoly(buf, pts, thick, color, alpha);
  if (showJoints) {
    const r = Math.max(1.2, thick * 0.62);
    for (let i = 1; i < pts.length - 1; i += 1) {
      drawRing(buf, pts[i]!, r, r, Math.max(0.8, thick * 0.45), color, alpha * 0.72);
    }
  }
}

function createProjector(w: number, h: number, scale: number, mirrorX: boolean): (nx: number, ny: number) => Pt {
  const cx = w * 0.5;
  const cy = h * 0.5;
  const unit = Math.min(w, h) * scale;
  return (nx: number, ny: number): Pt => ({
    x: cx + (mirrorX ? -(nx - 0.5) : nx - 0.5) * unit,
    y: cy + (ny - 0.5) * unit,
  });
}

function drawPoseGeometry(
  buf: CutRgbaBuffer,
  poseId: CutHandPropPoseId,
  p: (nx: number, ny: number) => Pt,
  stroke: number,
  color: CutRgb,
  sketch: boolean,
): void {
  const alpha = sketch ? 0.88 : 0.96;
  const fine = Math.max(0.95, stroke * 0.72);
  const propAlpha = sketch ? 0.72 : 0.92;

  if (poseId === "sword-grip") {
    drawPoly(buf, [p(0.68, 0.08), p(0.62, 0.38), p(0.55, 0.4)], stroke * 1.15, color, propAlpha);
    drawPoly(buf, [p(0.68, 0.08), p(0.56, 0.35), p(0.55, 0.4)], fine, color, propAlpha);
    drawPoly(buf, [p(0.42, 0.38), p(0.7, 0.42), p(0.69, 0.47), p(0.41, 0.43)], stroke, color, propAlpha, true);
    drawPoly(buf, [p(0.52, 0.46), p(0.47, 0.82), p(0.41, 0.81), p(0.46, 0.45)], stroke, color, propAlpha, true);
    drawRing(buf, p(0.43, 0.84), stroke * 1.8, stroke * 1.5, fine, color, propAlpha);
    drawPoly(buf, [p(0.36, 0.49), p(0.56, 0.5), p(0.54, 0.71), p(0.35, 0.7)], stroke, color, alpha, true);
    for (let i = 0; i < 4; i += 1) {
      const y = 0.51 + i * 0.052;
      drawJointedFinger(buf, [p(0.38, y), p(0.54, y + 0.005), p(0.57, y + 0.032), p(0.47, y + 0.04)], fine * 1.15, color, alpha, sketch);
    }
    drawJointedFinger(buf, [p(0.39, 0.52), p(0.48, 0.5), p(0.56, 0.54)], stroke * 0.95, color, alpha, sketch);
    return;
  }

  if (poseId === "smartphone-hold") {
    drawPoly(buf, [p(0.36, 0.14), p(0.66, 0.14), p(0.66, 0.78), p(0.36, 0.78)], stroke * 1.15, color, propAlpha, true);
    drawPoly(buf, [p(0.39, 0.2), p(0.63, 0.2), p(0.63, 0.68), p(0.39, 0.68)], fine, color, propAlpha * 0.78, true);
    drawSeg(buf, p(0.47, 0.17), p(0.55, 0.17), fine, color, propAlpha);
    drawRing(buf, p(0.51, 0.73), stroke * 1.2, stroke * 1.2, fine * 0.85, color, propAlpha);
    drawPoly(buf, [p(0.33, 0.64), p(0.36, 0.9), p(0.61, 0.9), p(0.64, 0.79)], stroke, color, alpha, true);
    for (let i = 0; i < 4; i += 1) {
      const y = 0.36 + i * 0.095;
      drawJointedFinger(buf, [p(0.66, y), p(0.71, y + 0.015), p(0.67, y + 0.048)], fine * 1.1, color, alpha, sketch);
    }
    drawJointedFinger(buf, [p(0.34, 0.64), p(0.29, 0.5), p(0.4, 0.44), p(0.48, 0.48)], stroke * 0.95, color, alpha, sketch);
    return;
  }

  if (poseId === "cup-hold") {
    drawPoly(buf, [p(0.34, 0.26), p(0.66, 0.26), p(0.62, 0.76), p(0.38, 0.76)], stroke * 1.12, color, propAlpha, true);
    drawRing(buf, p(0.5, 0.26), stroke * 7.2, stroke * 1.9, fine, color, propAlpha);
    drawPoly(buf, [p(0.65, 0.36), p(0.77, 0.38), p(0.76, 0.58), p(0.63, 0.6)], stroke, color, propAlpha);
    drawPoly(buf, [p(0.28, 0.68), p(0.4, 0.88), p(0.6, 0.88), p(0.64, 0.74)], stroke, color, alpha, true);
    for (let i = 0; i < 3; i += 1) {
      const y = 0.38 + i * 0.1;
      drawJointedFinger(buf, [p(0.34, y), p(0.44, y + 0.01), p(0.54, y + 0.025)], fine * 1.1, color, alpha, sketch);
    }
    drawJointedFinger(buf, [p(0.63, 0.42), p(0.71, 0.44), p(0.7, 0.54), p(0.61, 0.56)], stroke * 0.9, color, alpha, sketch);
    drawJointedFinger(buf, [p(0.34, 0.66), p(0.24, 0.52), p(0.32, 0.42)], stroke * 0.95, color, alpha, sketch);
    return;
  }

  if (poseId === "pointing") {
    drawPoly(buf, [p(0.38, 0.52), p(0.64, 0.5), p(0.66, 0.78), p(0.39, 0.82)], stroke, color, alpha, true);
    drawPoly(buf, [p(0.44, 0.82), p(0.44, 0.94), p(0.62, 0.94), p(0.62, 0.79)], fine, color, alpha * 0.8);
    drawJointedFinger(buf, [p(0.45, 0.52), p(0.45, 0.3), p(0.46, 0.12)], stroke * 1.05, color, alpha, sketch);
    drawJointedFinger(buf, [p(0.52, 0.52), p(0.54, 0.61), p(0.51, 0.66)], fine * 1.1, color, alpha, sketch);
    drawJointedFinger(buf, [p(0.58, 0.54), p(0.6, 0.63), p(0.56, 0.68)], fine * 1.1, color, alpha, sketch);
    drawJointedFinger(buf, [p(0.63, 0.57), p(0.64, 0.66), p(0.6, 0.71)], fine * 1.05, color, alpha, sketch);
    drawJointedFinger(buf, [p(0.38, 0.64), p(0.34, 0.54), p(0.44, 0.54), p(0.5, 0.6)], stroke * 0.92, color, alpha, sketch);
    return;
  }

  if (poseId === "clenched-fist") {
    drawPoly(buf, [p(0.28, 0.38), p(0.72, 0.34), p(0.75, 0.68), p(0.3, 0.74)], stroke * 1.08, color, alpha, true);
    drawPoly(buf, [p(0.39, 0.74), p(0.4, 0.92), p(0.64, 0.92), p(0.64, 0.69)], fine, color, alpha * 0.82);
    for (let i = 0; i < 4; i += 1) {
      const x = 0.33 + i * 0.1;
      drawJointedFinger(buf, [p(x, 0.38), p(x + 0.01, 0.5), p(x - 0.005, 0.6)], stroke * 0.9, color, alpha, sketch);
    }
    drawJointedFinger(buf, [p(0.31, 0.6), p(0.42, 0.56), p(0.56, 0.59), p(0.6, 0.65)], stroke * 1.02, color, alpha, sketch);
    return;
  }

  // open-reach
  drawPoly(buf, [p(0.36, 0.54), p(0.64, 0.52), p(0.67, 0.78), p(0.39, 0.82)], stroke, color, alpha, true);
  drawPoly(buf, [p(0.43, 0.82), p(0.43, 0.95), p(0.62, 0.95), p(0.62, 0.79)], fine, color, alpha * 0.8);
  drawJointedFinger(buf, [p(0.36, 0.68), p(0.25, 0.56), p(0.16, 0.44)], stroke * 0.95, color, alpha, sketch);
  drawJointedFinger(buf, [p(0.4, 0.54), p(0.35, 0.36), p(0.32, 0.18)], stroke * 0.95, color, alpha, sketch);
  drawJointedFinger(buf, [p(0.48, 0.53), p(0.48, 0.31), p(0.48, 0.11)], stroke * 0.98, color, alpha, sketch);
  drawJointedFinger(buf, [p(0.56, 0.53), p(0.6, 0.34), p(0.64, 0.17)], stroke * 0.95, color, alpha, sketch);
  drawJointedFinger(buf, [p(0.63, 0.55), p(0.72, 0.42), p(0.79, 0.28)], stroke * 0.88, color, alpha, sketch);
}

/** 다관절 손과 소품 실루엣을 청색 러프 스케치 또는 선화 투명 RGBA 레이어로 생성한다. */
export function generateHandPropPartLayer(input: {
  readonly width: number;
  readonly height: number;
  readonly poseId: CutHandPropPoseId;
  readonly mode: "rough-sketch" | "lineart";
  readonly inkColor?: string;
  readonly handScale?: number;
  readonly mirrorX?: boolean;
}): CutProductionLayer & { readonly aiProvenance: undefined; readonly poseId: CutHandPropPoseId } {
  const rgba = createCutRgbaBuffer(input.width, input.height);
  const isSketch = input.mode === "rough-sketch";
  const colorHex = input.inkColor ?? (isSketch ? DEFAULT_CUT_BLUELINE_HEX : DEFAULT_CUT_INK_HEX);
  const color = parseHexRgb(colorHex, parseHexRgb(isSketch ? DEFAULT_CUT_BLUELINE_HEX : DEFAULT_CUT_INK_HEX));
  const rawScale = input.handScale ?? 1;
  const handScale = Number.isFinite(rawScale) ? Math.max(0.45, Math.min(1.6, rawScale)) : 1;
  const stroke = Math.max(1.25, Math.min(3.4, Math.min(input.width, input.height) * 0.022 * handScale));
  const project = createProjector(input.width, input.height, Math.min(0.95, handScale * 0.88), Boolean(input.mirrorX));

  drawPoseGeometry(rgba, input.poseId, project, stroke, color, isSketch);

  const label = CUT_HAND_PROP_POSE_LABELS[input.poseId];
  return {
    id: `cut-hand-prop-${input.poseId}-${input.mode}-${input.width}x${input.height}`,
    name: isSketch ? `${label} 러프 스케치` : `${label} 선화 파츠`,
    role: isSketch ? "rough-sketch" : "lineart",
    folder: isSketch ? CUT_PSD_FOLDERS.roughSketch : CUT_PSD_FOLDERS.characterColor,
    rgba,
    blendMode: "normal",
    opacity: isSketch ? 0.9 : 1,
    clipBelow: false,
    visible: true,
    source: { isServerAi: false },
    aiProvenance: undefined,
    poseId: input.poseId,
  };
}

function clampPupil(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.max(-0.35, Math.min(0.35, value)) * 1000) / 1000 || 0;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10 || 0;
}

/** 화자·대상 가로 위치와 카메라 상하 각도로 시선 가이드·동공 오프셋 계획을 계산한다. */
export function computeCharacterEyeContactPlan(input: {
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly speakerXRatio: number;
  readonly targetXRatio: number;
  readonly cameraPitchDeg?: number;
}): {
  readonly angleDeg: number;
  readonly pupilOffsetXRatio: number;
  readonly pupilOffsetYRatio: number;
  readonly gazeGuidePoints: readonly [{ readonly x: number; readonly y: number }, { readonly x: number; readonly y: number }];
  readonly summaryKo: string;
} {
  const fw = Math.max(1, Number.isFinite(input.frameWidth) ? input.frameWidth : 1);
  const fh = Math.max(1, Number.isFinite(input.frameHeight) ? input.frameHeight : 1);
  const sx = clamp01(input.speakerXRatio) * fw;
  const tx = clamp01(input.targetXRatio) * fw;
  const eyeY = fh * 0.38;
  const pitchRaw = input.cameraPitchDeg ?? 0;
  const pitchDeg = Number.isFinite(pitchRaw) ? Math.max(-60, Math.min(60, pitchRaw)) : 0;
  const dx = tx - sx;
  const horizontalSpan = Math.max(fw * 0.12, Math.abs(dx));
  const dy = -Math.tan((pitchDeg * Math.PI) / 180) * horizontalSpan;
  const endY = Math.max(0, Math.min(fh, eyeY + dy));
  const angleDeg = round1((Math.atan2(endY - eyeY, dx) * 180) / Math.PI);
  const pupilOffsetXRatio = clampPupil((clamp01(input.targetXRatio) - clamp01(input.speakerXRatio)) * 0.55);
  const pupilOffsetYRatio = clampPupil(-pitchDeg / 90);
  const dirXKo = Math.abs(pupilOffsetXRatio) < 0.03 ? "정면" : pupilOffsetXRatio > 0 ? "오른쪽" : "왼쪽";
  const dirYKo = Math.abs(pupilOffsetYRatio) < 0.03 ? "수평" : pupilOffsetYRatio < 0 ? "위쪽" : "아래쪽";
  const summaryKo = `${dirXKo}·${dirYKo} 시선 (${angleDeg}°), 동공 (${pupilOffsetXRatio}, ${pupilOffsetYRatio})`;

  return {
    angleDeg,
    pupilOffsetXRatio,
    pupilOffsetYRatio,
    gazeGuidePoints: [
      { x: round1(sx), y: round1(eyeY) },
      { x: round1(tx), y: round1(endY) },
    ],
    summaryKo,
  };
}
