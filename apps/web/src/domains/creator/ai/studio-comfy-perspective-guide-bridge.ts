/**
 * 2D 원근·보조 격자(`curvilinear` 2점 원호 · `concentric` 동심원 · `radial` 방사 · `fisheye` 어안 곡선) +
 * 말풍선 안전영역(`BalloonSafeZoneMaskLayout`) → ComfyUI ControlNet Lineart 8-bit PNG 통합 합성 브리지.
 *
 * 3D 스테이지를 열지 않고도 2D 자·투시 패널(`StudioRulersPanel`)의 소실점·원호·방사 격자와
 * 말풍선 배제 여백(순백색 255) 및 보완 인물 실루엣 앵커를 단일 ControlNet 입력 PNG로 합성해 스테이징한다.
 */

import type {
  GuideLine,
  GuidePoint,
  PerspectiveAuxiliaryGuideKind,
  PerspectiveGridDensity,
  PerspectiveGuide,
} from "../drawing/studio-perspective-guide";
import {
  buildPerspectiveGuideSegments,
  createDefaultPerspectiveGuide,
  type PerspectiveGuideDisplayMode,
} from "../drawing/studio-perspective-guide-authoring";
import type { StudioPerspectiveGuideState } from "../drawing/studio-perspective-guide-state";

import {
  balloonSafeZoneShortBadgeKo,
  encodeGrayscaleLineartPngDataUrl,
  resolveBalloonSafeZonePlan,
  type BalloonSafeZoneMaskLayout,
  type SafeZoneCompositionPlan,
} from "./studio-comfy-balloon-safezone-mask";
import {
  stageStudioComfyLineartGuide,
  type StudioComfyLineartGuidePacket,
} from "./studio-comfy-lineart-guide-bridge";

export interface Render2dPerspectiveComfyGuideInput {
  /** `StudioRulersPanel`이 방출한 상태 스냅샷(주어지면 guide·밀도·표시모드·보조격자 기본값으로 사용). */
  readonly state?: StudioPerspectiveGuideState;
  /** 직접 지정하는 2D 투시 가이드(미지정 시 state.guide 또는 기본 2점 투시 사용). */
  readonly guide?: PerspectiveGuide;
  /** 원본 가이드가 정의된 캔버스 크기(목표 해상도로 비례 스케일할 때 사용). */
  readonly sourceCanvas?: { readonly width: number; readonly height: number };
  /** 생성할 ControlNet 가이드 PNG 가로 픽셀(64~1024, 기본 512). */
  readonly width?: number;
  /** 생성할 ControlNet 가이드 PNG 세로 픽셀(64~1280, 기본 720 — 웹툰 세로 컷 비율). */
  readonly height?: number;
  readonly anchor?: GuidePoint;
  readonly gridDensity?: PerspectiveGridDensity;
  readonly displayMode?: PerspectiveGuideDisplayMode;
  readonly fisheyeStrength?: number;
  readonly auxiliaryKind?: PerspectiveAuxiliaryGuideKind;
  readonly auxiliaryCenter?: GuidePoint;
  /** 말풍선이 배치될 영역을 순백색(255)으로 비울 안전영역 레이아웃(기본 "none"). */
  readonly balloonSafeZoneLayout?: BalloonSafeZoneMaskLayout;
  /** 말풍선 여백의 반대편 보완 구도에 인물 머리·어깨 앵커 실루엣을 함께 그릴지 여부(기본 true). */
  readonly includeSubjectAnchor?: boolean;
  /** 선 두께(1~3px, 기본 1). */
  readonly lineThicknessPx?: number;
}

export interface Rendered2dPerspectiveComfyGuide {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly segmentCount: number;
  readonly auxiliarySegmentCount: number;
  readonly plan: SafeZoneCompositionPlan;
  readonly summaryLabelKo: string;
}

function scalePoint(
  point: GuidePoint | undefined,
  sx: number,
  sy: number,
): GuidePoint | undefined {
  if (!point) return undefined;
  return { x: point.x * sx, y: point.y * sy };
}

function scalePerspectiveGuide(
  guide: PerspectiveGuide,
  sx: number,
  sy: number,
): PerspectiveGuide {
  if (Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6) return guide;
  return {
    ...guide,
    left: scalePoint(guide.left, sx, sy),
    right: scalePoint(guide.right, sx, sy),
    vertical: scalePoint(guide.vertical, sx, sy),
  };
}

function stampPixel(
  lum: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  tone: number,
  radius: number,
): void {
  if (radius <= 0) {
    if (x >= 0 && x < width && y >= 0 && y < height) {
      const idx = y * width + x;
      if (tone < (lum[idx] ?? 255)) lum[idx] = tone;
    }
    return;
  }
  for (let dy = -radius; dy <= radius; dy += 1) {
    const py = y + dy;
    if (py < 0 || py >= height) continue;
    const row = py * width;
    for (let dx = -radius; dx <= radius; dx += 1) {
      const px = x + dx;
      if (px < 0 || px >= width) continue;
      const idx = row + px;
      if (tone < (lum[idx] ?? 255)) lum[idx] = tone;
    }
  }
}

function drawSegmentOnLuminance(
  lum: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  tone: number,
  thicknessPx: number,
): void {
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  const dx = Math.abs(tx - cx);
  const dy = -Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx + dy;
  const radius = Math.max(0, Math.min(2, Math.floor((thicknessPx - 1) / 2)));
  const maxSteps = width + height + 8;

  for (let step = 0; step < maxSteps; step += 1) {
    stampPixel(lum, width, height, cx, cy, tone, radius);
    if (cx === tx && cy === ty) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      cx += sx;
    }
    if (e2 <= dx) {
      err += dx;
      cy += sy;
    }
  }
}

function toneForFamily(family: GuideLine["family"]): number {
  switch (family) {
    case "horizon":
      return 38;
    case "left":
    case "right":
    case "vertical":
      return 82;
    case "auxiliary":
      return 104;
  }
}

function describePerspectiveGuideKo(params: {
  readonly kind: PerspectiveGuide["kind"];
  readonly displayMode: PerspectiveGuideDisplayMode;
  readonly auxiliaryKind: PerspectiveAuxiliaryGuideKind;
  readonly safeZoneLayout: BalloonSafeZoneMaskLayout;
}): string {
  const kindKo =
    params.kind === "one-point"
      ? "1점 투시"
      : params.kind === "three-point"
        ? "3점 투시"
        : "2점 투시";
  const parts: string[] = [`2D ${kindKo}`];
  if (params.displayMode === "fisheye") {
    parts.push("어안 곡선");
  }
  if (params.auxiliaryKind === "curvilinear") {
    parts.push("원호 보조선");
  } else if (params.auxiliaryKind === "concentric") {
    parts.push("동심원 격자");
  } else if (params.auxiliaryKind === "radial") {
    parts.push("방사 격자");
  }
  const safeBadge = balloonSafeZoneShortBadgeKo(params.safeZoneLayout);
  if (safeBadge) parts.push(safeBadge);
  return parts.join(" · ");
}

/**
 * 2D 투시·원호·동심원·방사·어안 격자와 말풍선 안전영역을 합성한 8-bit 그레이스케일 ControlNet PNG 데이터 URL을 생성한다.
 */
export function render2dPerspectiveComfyGuideDataUrl(
  input: Render2dPerspectiveComfyGuideInput = {},
): Rendered2dPerspectiveComfyGuide {
  const width = Math.max(64, Math.min(1024, Math.floor(input.width ?? 512)));
  const height = Math.max(64, Math.min(1280, Math.floor(input.height ?? 720)));
  const targetCanvas = { width, height };

  const srcCanvas = input.sourceCanvas ?? input.state?.canvas ?? targetCanvas;
  const sx = srcCanvas.width > 0 ? width / srcCanvas.width : 1;
  const sy = srcCanvas.height > 0 ? height / srcCanvas.height : 1;

  const rawGuide =
    input.guide ??
    input.state?.guide ??
    createDefaultPerspectiveGuide("two-point", srcCanvas);
  const scaledGuide = scalePerspectiveGuide(rawGuide, sx, sy);

  const gridDensity = input.gridDensity ?? input.state?.gridDensity ?? "standard";
  const displayMode = input.displayMode ?? input.state?.displayMode ?? "linear";
  const auxiliaryKind =
    input.auxiliaryKind ??
    input.state?.auxiliaryKind ??
    rawGuide.auxiliaryKind ??
    "none";
  const safeZoneLayout = input.balloonSafeZoneLayout ?? "none";
  const thicknessPx = Math.max(1, Math.min(3, Math.round(input.lineThicknessPx ?? 1)));

  const segments = buildPerspectiveGuideSegments({
    guide: scaledGuide,
    canvas: targetCanvas,
    anchor: scalePoint(input.anchor, sx, sy),
    options: {
      density: gridDensity,
      displayMode,
      fisheyeStrength: input.fisheyeStrength,
      auxiliaryKind,
      auxiliaryCenter: scalePoint(input.auxiliaryCenter, sx, sy),
    },
  });

  const lum = new Uint8Array(width * height);
  lum.fill(255);

  // 1) 컷 외곽 테두리
  drawSegmentOnLuminance(lum, width, height, 3, 3, width - 4, 3, 48, 1);
  drawSegmentOnLuminance(lum, width, height, width - 4, 3, width - 4, height - 4, 48, 1);
  drawSegmentOnLuminance(lum, width, height, width - 4, height - 4, 3, height - 4, 48, 1);
  drawSegmentOnLuminance(lum, width, height, 3, height - 4, 3, 3, 48, 1);

  // 2) 소실점 격자 + 원호/동심원/방사/어안 세그먼트 래스터화
  let auxiliarySegmentCount = 0;
  for (const seg of segments) {
    if (seg.family === "auxiliary") auxiliarySegmentCount += 1;
    const segThickness = seg.family === "horizon" ? Math.min(3, thicknessPx + 1) : thicknessPx;
    drawSegmentOnLuminance(
      lum,
      width,
      height,
      seg.from.x,
      seg.from.y,
      seg.to.x,
      seg.to.y,
      toneForFamily(seg.family),
      segThickness,
    );
  }

  // 3) 말풍선 여백 반대편 보완 구도에 인물 헤드·어깨 실루엣 가이드 배치
  const plan = resolveBalloonSafeZonePlan(width, height, safeZoneLayout);
  if (input.includeSubjectAnchor !== false) {
    const { cx, headCy, headRadius, shoulderWidth, torsoBottomY } = plan.subjectAnchor;
    const circleSteps = 36;
    for (let i = 0; i < circleSteps; i += 1) {
      const a0 = (i / circleSteps) * Math.PI * 2;
      const a1 = ((i + 1) / circleSteps) * Math.PI * 2;
      drawSegmentOnLuminance(
        lum,
        width,
        height,
        cx + Math.cos(a0) * headRadius,
        headCy + Math.sin(a0) * headRadius,
        cx + Math.cos(a1) * headRadius,
        headCy + Math.sin(a1) * headRadius,
        24,
        Math.min(3, thicknessPx + 1),
      );
    }
    const shoulderY = headCy + Math.round(headRadius * 1.35);
    const halfShoulder = Math.round(shoulderWidth * 0.5);
    const halfWaist = Math.round(shoulderWidth * 0.36);
    drawSegmentOnLuminance(
      lum,
      width,
      height,
      cx - halfShoulder,
      shoulderY,
      cx + halfShoulder,
      shoulderY,
      24,
      thicknessPx,
    );
    drawSegmentOnLuminance(
      lum,
      width,
      height,
      cx - halfShoulder,
      shoulderY,
      cx - halfWaist,
      torsoBottomY,
      24,
      thicknessPx,
    );
    drawSegmentOnLuminance(
      lum,
      width,
      height,
      cx + halfShoulder,
      shoulderY,
      cx + halfWaist,
      torsoBottomY,
      24,
      thicknessPx,
    );
  }

  // 4) 말풍선 안전영역 배제 사각형은 순백색(255)으로 덮어 선화 침범을 원천 차단
  for (const rect of plan.exclusionRects) {
    const x0 = Math.max(0, Math.min(width, rect.x));
    const y0 = Math.max(0, Math.min(height, rect.y));
    const x1 = Math.max(x0, Math.min(width, rect.x + rect.width));
    const y1 = Math.max(y0, Math.min(height, rect.y + rect.height));
    for (let y = y0; y < y1; y += 1) {
      lum.fill(255, y * width + x0, y * width + x1);
    }
  }

  return {
    dataUrl: encodeGrayscaleLineartPngDataUrl(width, height, lum),
    width,
    height,
    segmentCount: segments.length,
    auxiliarySegmentCount,
    plan,
    summaryLabelKo: describePerspectiveGuideKo({
      kind: scaledGuide.kind,
      displayMode,
      auxiliaryKind,
      safeZoneLayout,
    }),
  };
}

/**
 * 2D 투시·보조 격자 + 말풍선 안전영역 ControlNet 가이드를 생성해 즉시 ComfyUI 브리지 슬롯에 스테이징한다.
 */
export function stage2dPerspectiveComfyGuide(
  input: Render2dPerspectiveComfyGuideInput & {
    readonly actorId?: string | null;
    readonly cutLabel?: string | null;
  } = {},
): StudioComfyLineartGuidePacket {
  const rendered = render2dPerspectiveComfyGuideDataUrl(input);
  const prefix = input.cutLabel?.trim()
    ? `${input.cutLabel.trim()} · ${rendered.summaryLabelKo}`
    : rendered.summaryLabelKo;
  return stageStudioComfyLineartGuide({
    actorId: input.actorId,
    origin: "2d-layered-canvas",
    labelKo: prefix,
    suggestedFileName: "perspective2d_controlnet_guide.png",
    dataUrl: rendered.dataUrl,
    balloonSafeZoneLayout: input.balloonSafeZoneLayout,
  });
}
