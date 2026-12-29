import {
  captureStudioAiGeneratedAssetProvenance,
  finalizeStudioAiGeneratedAssetProvenance,
} from "../ai/studio-ai-generated-asset-model";
import {
  assertCutDimensions, assertCutRgbaBuffer, clamp01, createCutRgbaBuffer,
  CUT_POSE_LABELS, CUT_POSE_PRESETS, CUT_PSD_FOLDERS, DEFAULT_CUT_BLUELINE_HEX,
  parseHexRgb, resolveCharacterPalette,
  type CutCharacterPalette, type CutPerspectiveGuide, type CutPosePreset,
  type CutProductionLayer, type CutRgb, type CutRgbaBuffer,
  type CutServerAiAdapterDeps, type CutServerAiImagePayload,
  type CutServerAiRasterOutput, type CutServerAiResult,
  type CutServerAiSketchRequest, type CutSketchDraftRequest,
} from "./cut-production-types";

export const KOREAN_WEBTOON_HEAD_RATIO = 7.5;
const DEFAULT_SERVER_IMAGE_ENDPOINT = "/api/studio-ai/images";

interface Point2 { readonly x: number; readonly y: number; }
interface PoseRig {
  readonly headCenter: Point2; readonly headRx: number; readonly headRy: number; readonly headTiltRad: number;
  readonly chin: Point2; readonly neckBase: Point2;
  readonly chestCenter: Point2; readonly chestRx: number; readonly chestRy: number;
  readonly waistCenter: Point2; readonly pelvisCenter: Point2; readonly pelvisW: number; readonly pelvisH: number;
  readonly lShoulder: Point2; readonly rShoulder: Point2;
  readonly lElbow: Point2; readonly rElbow: Point2;
  readonly lHand: Point2; readonly rHand: Point2;
  readonly lHip: Point2; readonly rHip: Point2;
  readonly lKnee: Point2; readonly rKnee: Point2;
  readonly lFoot: Point2; readonly rFoot: Point2;
  readonly faceTurn: number; readonly bustOnly?: boolean;
}

export interface CutSketchDraftResult {
  readonly layer: CutProductionLayer;
  readonly headUnitPx: number;
  readonly headRatio: number;
  readonly pose: CutPosePreset;
  readonly resolvedPalette: Required<CutCharacterPalette>;
  readonly perspective: { readonly horizonY: number; readonly vanishingX: number; readonly gridDensity: number; };
  readonly bluelinePixelCount: number;
  readonly joints: Readonly<Record<string, Point2>>;
}

function mixRgb(a: CutRgb, b: CutRgb, t: number): CutRgb {
  const k = clamp01(t);
  return { r: Math.round(a.r + (b.r - a.r) * k), g: Math.round(a.g + (b.g - a.g) * k), b: Math.round(a.b + (b.b - a.b) * k) };
}

/** 팔레트 힌트를 반영하되 블루라인 억제 임계치(b - max(r, g) > 28)를 넘도록 청색 우위를 유지한다. */
function blueBiasedHint(baseBlue: CutRgb, hintHex: string | undefined): CutRgb {
  if (!hintHex) return baseBlue;
  const mixed = mixRgb(baseBlue, parseHexRgb(hintHex, baseBlue), 0.22);
  const maxRg = Math.max(mixed.r, mixed.g);
  if (mixed.b - maxRg >= 52) return mixed;
  const scale = maxRg > 199 ? 199 / maxRg : 1;
  return { r: Math.round(mixed.r * scale), g: Math.round(mixed.g * scale), b: Math.min(255, maxRg + 56) };
}

function blendPixel(buffer: CutRgbaBuffer, x: number, y: number, color: CutRgb, alpha: number): void {
  if (x < 0 || y < 0 || x >= buffer.width || y >= buffer.height) return;
  const srcA = clamp01(alpha);
  if (srcA <= 0) return;
  const idx = (y * buffer.width + x) * 4;
  const dstA = buffer.data[idx + 3]! / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buffer.data[idx] = Math.round((color.r * srcA + buffer.data[idx]! * dstA * (1 - srcA)) / outA);
  buffer.data[idx + 1] = Math.round((color.g * srcA + buffer.data[idx + 1]! * dstA * (1 - srcA)) / outA);
  buffer.data[idx + 2] = Math.round((color.b * srcA + buffer.data[idx + 2]! * dstA * (1 - srcA)) / outA);
  buffer.data[idx + 3] = Math.round(outA * 255);
}

function drawSegment(buffer: CutRgbaBuffer, a: Point2, b: Point2, thickness: number, color: CutRgb, alpha: number): void {
  const half = Math.max(0.6, thickness * 0.5);
  const pad = Math.ceil(half + 1);
  const minX = Math.max(0, Math.floor(Math.min(a.x, b.x) - pad));
  const maxX = Math.min(buffer.width - 1, Math.ceil(Math.max(a.x, b.x) + pad));
  const minY = Math.max(0, Math.floor(Math.min(a.y, b.y) - pad));
  const maxY = Math.min(buffer.height - 1, Math.ceil(Math.max(a.y, b.y) + pad));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const t = lenSq > 0 ? clamp01(((x - a.x) * dx + (y - a.y) * dy) / lenSq) : 0;
      const dist = Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
      if (dist <= half + 0.85) blendPixel(buffer, x, y, color, alpha * clamp01((half + 0.85 - dist) / 1.1));
    }
  }
}

function drawEllipseOutline(buffer: CutRgbaBuffer, center: Point2, rx: number, ry: number, thickness: number, color: CutRgb, alpha: number, tiltRad = 0): void {
  const cosT = Math.cos(tiltRad);
  const sinT = Math.sin(tiltRad);
  const steps = Math.max(24, Math.ceil(2 * Math.PI * Math.max(rx, ry) * 0.9));
  let prev: Point2 | null = null;
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    const lx = Math.cos(theta) * rx;
    const ly = Math.sin(theta) * ry;
    const next = { x: center.x + lx * cosT - ly * sinT, y: center.y + lx * sinT + ly * cosT };
    if (prev) drawSegment(buffer, prev, next, thickness, color, alpha);
    prev = next;
  }
}

function buildPoseRig(pose: CutPosePreset, width: number, height: number, seedOffset: number): { readonly rig: PoseRig; readonly headUnitPx: number; } {
  const cx = width * 0.5 + seedOffset * width * 0.008;
  const bust = pose === "close-up-bust";
  const headUnit = bust ? Math.min(height * 0.42, width * 0.44) : (height * 0.84) / KOREAN_WEBTOON_HEAD_RATIO;
  const originY = bust ? height * 0.36 : height * 0.08 + headUnit * 0.5;
  const p = (hx: number, vy: number): Point2 => ({ x: cx + hx * headUnit, y: originY + vy * headUnit });
  if (bust) {
    return { headUnitPx: headUnit, rig: {
      headCenter: p(0, -0.05), headRx: headUnit * 0.38, headRy: headUnit * 0.45, headTiltRad: -0.04,
      chin: p(0.02, 0.48), neckBase: p(0, 0.72), chestCenter: p(0, 1.15), chestRx: headUnit * 0.74, chestRy: headUnit * 0.48,
      waistCenter: p(0, 1.65), pelvisCenter: p(0, 2.0), pelvisW: headUnit * 0.95, pelvisH: headUnit * 0.45,
      lShoulder: p(-0.88, 0.95), rShoulder: p(0.92, 0.98), lElbow: p(-1.12, 1.8), rElbow: p(1.16, 1.8),
      lHand: p(-1.15, 2.4), rHand: p(1.18, 2.4), lHip: p(-0.48, 2.0), rHip: p(0.48, 2.0),
      lKnee: p(-0.5, 2.9), rKnee: p(0.5, 2.9), lFoot: p(-0.5, 3.8), rFoot: p(0.5, 3.8), faceTurn: 0.14, bustOnly: true,
    } };
  }
  const base: PoseRig = {
    headCenter: p(0, 0), headRx: headUnit * 0.36, headRy: headUnit * 0.44, headTiltRad: 0,
    chin: p(0, 0.5), neckBase: p(0, 0.8), chestCenter: p(0, 1.65), chestRx: headUnit * 0.62, chestRy: headUnit * 0.62,
    waistCenter: p(0, 2.45), pelvisCenter: p(0, 3.15), pelvisW: headUnit * 0.96, pelvisH: headUnit * 0.58,
    lShoulder: p(-0.82, 1.15), rShoulder: p(0.82, 1.15), lElbow: p(-0.98, 2.2), rElbow: p(0.98, 2.2),
    lHand: p(-1.05, 3.35), rHand: p(1.05, 3.35), lHip: p(-0.42, 3.25), rHip: p(0.42, 3.25),
    lKnee: p(-0.46, 5.05), rKnee: p(0.46, 5.05), lFoot: p(-0.52, 6.85), rFoot: p(0.52, 6.85), faceTurn: 0,
  };
  const overrides: Partial<Record<Exclude<CutPosePreset, "standing-front" | "close-up-bust">, Partial<PoseRig>>> = {
    "three-quarter": {
      headCenter: p(0.08, 0), chin: p(0.14, 0.5), headTiltRad: 0.04,
      lShoulder: p(-0.72, 1.18), rShoulder: p(0.68, 1.12), lElbow: p(-0.86, 2.24), rElbow: p(0.94, 2.15),
      lHand: p(-0.78, 3.3), rHand: p(0.88, 3.22), lHip: p(-0.34, 3.24), rHip: p(0.36, 3.18),
      lKnee: p(-0.22, 5.02), rKnee: p(0.56, 5.06), lFoot: p(-0.18, 6.82), rFoot: p(0.64, 6.86), faceTurn: 0.34,
    },
    walking: {
      headCenter: p(0.12, 0.05), chin: p(0.18, 0.52), headTiltRad: 0.06, chestCenter: p(0.08, 1.65), waistCenter: p(0, 2.48),
      lShoulder: p(-0.76, 1.18), rShoulder: p(0.72, 1.14), lElbow: p(-1.12, 2.15), rElbow: p(1.06, 2.1),
      lHand: p(-1.42, 3.0), rHand: p(1.38, 2.95), lKnee: p(-0.68, 4.92), rKnee: p(0.68, 4.86),
      lFoot: p(-1.12, 6.62), rFoot: p(0.92, 6.72), faceTurn: 0.28,
    },
    "action-leap": {
      headCenter: p(0.18, 0.32), chin: p(0.28, 0.78), headTiltRad: 0.16, neckBase: p(0.14, 1.05),
      chestCenter: p(0.06, 1.78), waistCenter: p(-0.12, 2.52), pelvisCenter: p(-0.22, 3.18),
      lShoulder: p(-0.72, 1.25), rShoulder: p(0.78, 1.48), lElbow: p(-1.45, 0.85), rElbow: p(1.42, 2.05),
      lHand: p(-1.92, 0.35), rHand: p(1.98, 2.55), lHip: p(-0.56, 3.15), rHip: p(0.14, 3.28),
      lKnee: p(-1.15, 4.25), rKnee: p(0.88, 4.35), lFoot: p(-0.62, 5.45), rFoot: p(1.46, 5.9), faceTurn: 0.42,
    },
    "seated-dialogue": {
      headCenter: p(-0.08, 0.6), chin: p(-0.02, 1.08), headTiltRad: -0.05, neckBase: p(-0.06, 1.38),
      chestCenter: p(-0.04, 2.15), waistCenter: p(-0.02, 2.95), pelvisCenter: p(0, 3.65),
      lShoulder: p(-0.82, 1.72), rShoulder: p(0.78, 1.7), lElbow: p(-1.08, 2.75), rElbow: p(0.95, 2.65),
      lHand: p(-0.35, 3.15), rHand: p(1.22, 3.35), lHip: p(-0.42, 3.72), rHip: p(0.38, 3.68),
      lKnee: p(-0.88, 4.65), rKnee: p(0.98, 4.62), lFoot: p(-0.72, 6.22), rFoot: p(0.86, 6.25), faceTurn: -0.22,
    },
  };
  const patch = pose === "standing-front" ? undefined : overrides[pose];
  return { headUnitPx: headUnit, rig: patch ? { ...base, ...patch } : base };
}

function compositeReshootGuideAsBlueline(target: CutRgbaBuffer, guide: CutRgbaBuffer, blue: CutRgb): void {
  for (let y = 0; y < target.height; y += 1) {
    const sy = Math.min(guide.height - 1, Math.floor((y * guide.height) / target.height));
    for (let x = 0; x < target.width; x += 1) {
      const sx = Math.min(guide.width - 1, Math.floor((x * guide.width) / target.width));
      const idx = (sy * guide.width + sx) * 4;
      const a = guide.data[idx + 3]! / 255;
      if (a <= 0.04) continue;
      const lum = (0.299 * guide.data[idx]! + 0.587 * guide.data[idx + 1]! + 0.114 * guide.data[idx + 2]!) / 255;
      const strength = clamp01((1 - lum) * a * 0.85);
      if (strength > 0.04) blendPixel(target, x, y, blue, strength);
    }
  }
}

function drawPerspectiveLines(buffer: CutRgbaBuffer, perspective: CutPerspectiveGuide | undefined, blue: CutRgb) {
  const horizonY = Math.round(clamp01(perspective?.horizonYRatio ?? 0.62) * (buffer.height - 1));
  const vanishingX = Math.round(clamp01(perspective?.vanishingXRatio ?? 0.5) * (buffer.width - 1));
  const gridDensity = Math.max(2, Math.min(12, Math.round(perspective?.gridDensity ?? 6)));
  drawSegment(buffer, { x: 0, y: horizonY }, { x: buffer.width - 1, y: horizonY }, 1.1, blue, 0.28);
  const vp = { x: vanishingX, y: horizonY };
  for (let i = 0; i < gridDensity; i += 1) {
    const ratio = i / (gridDensity - 1);
    drawSegment(buffer, vp, { x: ratio * (buffer.width - 1), y: buffer.height - 1 }, 0.9, blue, 0.2);
    if (i > 0 && i < gridDensity - 1) drawSegment(buffer, vp, { x: ratio * (buffer.width - 1), y: 0 }, 0.8, blue, 0.12);
  }
  return { horizonY, vanishingX, gridDensity };
}

function drawCroquisFigure(buffer: CutRgbaBuffer, rig: PoseRig, headUnit: number, blue: CutRgb, hairBlue: CutRgb, outfitBlue: CutRgb): void {
  const stroke = Math.max(1.2, Math.min(2.6, headUnit * 0.032));
  const fine = Math.max(0.9, stroke * 0.72);
  drawEllipseOutline(buffer, rig.headCenter, rig.headRx, rig.headRy, stroke, blue, 0.88, rig.headTiltRad);
  drawSegment(buffer, { x: rig.headCenter.x - rig.headRx * 0.88, y: rig.headCenter.y + rig.headRy * 0.35 }, rig.chin, stroke, blue, 0.85);
  drawSegment(buffer, { x: rig.headCenter.x + rig.headRx * 0.88, y: rig.headCenter.y + rig.headRy * 0.35 }, rig.chin, stroke, blue, 0.85);
  drawSegment(buffer, { x: rig.headCenter.x + rig.faceTurn * rig.headRx * 0.55, y: rig.headCenter.y - rig.headRy }, rig.chin, fine, blue, 0.55);
  const eyeY = rig.headCenter.y + rig.headRy * 0.12;
  drawSegment(buffer, { x: rig.headCenter.x - rig.headRx * 0.85, y: eyeY }, { x: rig.headCenter.x + rig.headRx * 0.85, y: eyeY }, fine, blue, 0.55);
  const crown = { x: rig.headCenter.x, y: rig.headCenter.y - rig.headRy * 0.15 };
  drawEllipseOutline(buffer, crown, rig.headRx * 1.18, rig.headRy * 1.12, fine, hairBlue, 0.65, rig.headTiltRad);
  drawSegment(buffer, { x: crown.x - rig.headRx * 1.05, y: crown.y }, { x: rig.headCenter.x - rig.headRx * 1.18, y: rig.chin.y + headUnit * 0.25 }, fine, hairBlue, 0.6);
  drawSegment(buffer, { x: crown.x + rig.headRx * 1.05, y: crown.y }, { x: rig.headCenter.x + rig.headRx * 1.18, y: rig.chin.y + headUnit * 0.2 }, fine, hairBlue, 0.6);
  drawSegment(buffer, rig.chin, rig.neckBase, stroke, blue, 0.78);
  drawSegment(buffer, rig.neckBase, rig.chestCenter, fine, blue, 0.55);
  drawSegment(buffer, rig.lShoulder, rig.rShoulder, stroke, blue, 0.82);
  drawEllipseOutline(buffer, rig.chestCenter, rig.chestRx, rig.chestRy, stroke, blue, 0.76);
  drawSegment(buffer, rig.lShoulder, { x: rig.waistCenter.x - rig.chestRx * 0.72, y: rig.waistCenter.y }, stroke, outfitBlue, 0.72);
  drawSegment(buffer, rig.rShoulder, { x: rig.waistCenter.x + rig.chestRx * 0.72, y: rig.waistCenter.y }, stroke, outfitBlue, 0.72);
  if (!rig.bustOnly) {
    drawSegment(buffer, rig.chestCenter, rig.waistCenter, fine, blue, 0.5);
    drawSegment(buffer, rig.waistCenter, rig.pelvisCenter, fine, blue, 0.5);
    const pw = rig.pelvisW * 0.5;
    const ph = rig.pelvisH * 0.5;
    const [tl, tr, br, bl] = [
      { x: rig.pelvisCenter.x - pw * 0.82, y: rig.pelvisCenter.y - ph }, { x: rig.pelvisCenter.x + pw * 0.82, y: rig.pelvisCenter.y - ph },
      { x: rig.pelvisCenter.x + pw, y: rig.pelvisCenter.y + ph }, { x: rig.pelvisCenter.x - pw, y: rig.pelvisCenter.y + ph },
    ];
    for (const [a, b] of [[tl, tr], [tr, br], [br, bl], [bl, tl]] as const) drawSegment(buffer, a, b, stroke, outfitBlue, 0.75);
    for (const [a, b] of [[rig.lHip, rig.lKnee], [rig.lKnee, rig.lFoot], [rig.rHip, rig.rKnee], [rig.rKnee, rig.rFoot]] as const) drawSegment(buffer, a, b, stroke, blue, 0.8);
    drawEllipseOutline(buffer, rig.lKnee, headUnit * 0.12, headUnit * 0.12, fine, blue, 0.7);
    drawEllipseOutline(buffer, rig.rKnee, headUnit * 0.12, headUnit * 0.12, fine, blue, 0.7);
  }
  for (const [a, b] of [[rig.lShoulder, rig.lElbow], [rig.lElbow, rig.lHand], [rig.rShoulder, rig.rElbow], [rig.rElbow, rig.rHand]] as const) drawSegment(buffer, a, b, stroke, blue, 0.8);
  for (const joint of [rig.lShoulder, rig.rShoulder, rig.lElbow, rig.rElbow]) drawEllipseOutline(buffer, joint, headUnit * 0.11, headUnit * 0.11, fine, blue, 0.72);
}

/** 결정적 `$0` 로컬 7.5등신 한국 웹툰 블루라인 스케치 생성기. */
export function generateLocalCutSketchDraft(request: CutSketchDraftRequest): CutSketchDraftResult {
  assertCutDimensions(request.width, request.height);
  if (!CUT_POSE_PRESETS.includes(request.pose)) throw new TypeError(`지원하지 않는 포즈 프리셋이에요: ${String(request.pose)}`);
  if (request.reshootGuideRgba) assertCutRgbaBuffer(request.reshootGuideRgba);
  const buffer = createCutRgbaBuffer(request.width, request.height);
  const baseBlue = parseHexRgb(request.lineColor ?? DEFAULT_CUT_BLUELINE_HEX, { r: 59, g: 130, b: 196 });
  const resolvedPalette = resolveCharacterPalette(request.paletteHint);
  const seedOffset = Number.isFinite(request.seed) ? (((request.seed ?? 0) % 5) - 2) * 0.5 : 0;
  if (request.reshootGuideRgba) compositeReshootGuideAsBlueline(buffer, request.reshootGuideRgba, baseBlue);
  const perspective = drawPerspectiveLines(buffer, request.perspective, baseBlue);
  const { rig, headUnitPx } = buildPoseRig(request.pose, request.width, request.height, seedOffset);
  drawCroquisFigure(buffer, rig, headUnitPx, baseBlue, blueBiasedHint(baseBlue, request.paletteHint?.hair), blueBiasedHint(baseBlue, request.paletteHint?.primaryOutfit));
  let bluelinePixelCount = 0;
  for (let i = 0; i < buffer.data.length; i += 4) {
    if (buffer.data[i + 3]! > 0 && buffer.data[i + 2]! - Math.max(buffer.data[i]!, buffer.data[i + 1]!) > 28) bluelinePixelCount += 1;
  }
  return {
    layer: {
      id: `cut-sketch-${request.pose}`, name: `러프 스케치 · ${CUT_POSE_LABELS[request.pose]}`,
      role: "rough-sketch", folder: CUT_PSD_FOLDERS.roughSketch, rgba: buffer,
      blendMode: "normal", opacity: 0.9, clipBelow: false, visible: true, source: { isServerAi: false },
    },
    headUnitPx, headRatio: KOREAN_WEBTOON_HEAD_RATIO, pose: request.pose, resolvedPalette, perspective, bluelinePixelCount,
    joints: { headCenter: rig.headCenter, chin: rig.chin, neckBase: rig.neckBase, lShoulder: rig.lShoulder, rShoulder: rig.rShoulder, pelvisCenter: rig.pelvisCenter, lKnee: rig.lKnee, rKnee: rig.rKnee },
  };
}

export function buildServerAiSketchPrompt(request: CutSketchDraftRequest, customPrompt?: string): string {
  return [
    `Korean webtoon blue pencil croquis rough sketch (${CUT_POSE_LABELS[request.pose]}), 7.5-head proportions`,
    request.perspective ? "include subtle perspective horizon guide lines" : "",
    customPrompt?.trim() ?? "",
  ].filter(Boolean).join(", ");
}

function parseServerImageJson(body: unknown): CutServerAiImagePayload | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const img = record.image && typeof record.image === "object" ? (record.image as Record<string, unknown>) : null;
  const base64 = typeof img?.base64 === "string" ? img.base64 : "";
  const contentType = typeof img?.contentType === "string" ? img.contentType : "";
  const width = typeof img?.width === "number" ? img.width : 0;
  const height = typeof img?.height === "number" ? img.height : 0;
  if (!base64 || !/^image\/(?:png|jpeg|webp)$/u.test(contentType) || width < 1 || height < 1) return null;
  return {
    dataUrl: `data:${contentType};base64,${base64}`, width, height,
    provider: typeof record.provider === "string" && record.provider.trim() ? record.provider.trim() : "server",
    model: typeof record.model === "string" && record.model.trim() ? record.model.trim() : "unknown",
  };
}

/** 서버 AI 이미지 요청 공통 어댑터. 실패 시 숨은 로컬 폴백을 절대 수행하지 않는다. */
export async function requestServerAiCutImage(input: {
  readonly prompt: string; readonly width: number; readonly height: number;
  readonly role: "rough-sketch" | "lineart"; readonly layerId: string; readonly layerName: string;
  readonly folder: CutProductionLayer["folder"]; readonly endpoint: string; readonly operationId: string;
  readonly referenceRgba?: CutRgbaBuffer; readonly deps?: CutServerAiAdapterDeps;
}): Promise<CutServerAiResult<CutServerAiRasterOutput>> {
  const deps = input.deps;
  if (deps?.signal?.aborted) return { ok: false, code: "cancelled", message: "서버 AI 요청을 취소했어요." };
  if (!input.prompt.trim()) return { ok: false, code: "invalid_input", message: "생성 요청 설명이 비어 있어요." };
  try {
    assertCutDimensions(input.width, input.height);
    if (input.referenceRgba) assertCutRgbaBuffer(input.referenceRgba);
  } catch (error) {
    return { ok: false, code: "invalid_input", message: error instanceof Error ? error.message : String(error) };
  }
  const captured = captureStudioAiGeneratedAssetProvenance({ provider: "server", model: "pending", transport: "server" }, "generated", deps?.now?.() ?? new Date());
  let payload: CutServerAiImagePayload;
  if (deps?.client) {
    const response = await deps.client({ prompt: input.prompt.trim(), referenceRgba: input.referenceRgba, operationId: input.operationId, endpoint: input.endpoint, signal: deps.signal });
    if (!response.ok) return response;
    payload = response.data;
  } else {
    const fetchFn = deps?.fetchFn ?? globalThis.fetch;
    if (typeof fetchFn !== "function") return { ok: false, code: "unconfigured", message: "서버 AI 요청을 보낼 fetch 클라이언트가 없어요." };
    let refDataUrl: string | undefined;
    if (input.referenceRgba) {
      if (!deps?.encodeReferenceDataUrl) {
        return { ok: false, code: "unconfigured", message: "참조 이미지를 서버 AI용으로 인코딩할 수단이 없어요." };
      }
      refDataUrl = deps.encodeReferenceDataUrl(input.referenceRgba);
    }
    const references = refDataUrl?.startsWith("data:image/png;base64,") ? [{ contentType: "image/png" as const, base64: refDataUrl.slice(22) }] : undefined;
    let res: Response;
    try {
      res = await fetchFn(input.endpoint, {
        method: "POST", credentials: "include", signal: deps?.signal,
        headers: { "Content-Type": "application/json", "Idempotency-Key": input.operationId },
        body: JSON.stringify({ promptVersion: 1, prompt: input.prompt.trim(), ...(references ? { references } : {}) }),
      });
    } catch (error) {
      if (deps?.signal?.aborted) return { ok: false, code: "cancelled", message: "서버 AI 요청을 취소했어요." };
      return { ok: false, code: "network_error", message: error instanceof Error ? error.message : "서버 AI에 연결하지 못했어요." };
    }
    if (!res.ok) return { ok: false, code: "http_error", status: res.status, message: `서버 AI 응답이 실패했어요(HTTP ${res.status}).` };
    if (deps?.signal?.aborted) return { ok: false, code: "cancelled", message: "서버 AI 요청을 취소했어요." };
    let json: unknown;
    try { json = await res.json(); } catch (error) {
      return { ok: false, code: "parse_error", message: error instanceof Error ? `서버 AI 응답을 읽지 못했어요: ${error.message}` : "서버 AI 응답 형식이 올바르지 않아요." };
    }
    const parsed = parseServerImageJson(json);
    if (!parsed) return { ok: false, code: "parse_error", message: "서버 AI 응답에서 유효한 이미지 데이터를 찾지 못했어요." };
    payload = parsed;
  }
  if (!deps?.decodeDataUrl) return { ok: false, code: "parse_error", message: "응답 이미지를 픽셀 버퍼로 변환할 디코더가 없어요." };
  let rgba: CutRgbaBuffer;
  try {
    rgba = await deps.decodeDataUrl(payload.dataUrl, input.width, input.height);
    if (deps?.signal?.aborted) return { ok: false, code: "cancelled", message: "서버 AI 요청을 취소했어요." };
    assertCutRgbaBuffer(rgba);
  } catch (error) {
    return { ok: false, code: "parse_error", message: error instanceof Error ? error.message : "응답 이미지 디코딩에 실패했어요." };
  }
  const provenance = finalizeStudioAiGeneratedAssetProvenance({ ...captured, provider: payload.provider.trim() || "server" }, { model: payload.model });
  return {
    ok: true,
    data: {
      dataUrl: payload.dataUrl, provenance,
      layer: {
        id: input.layerId, name: input.layerName, role: input.role, folder: input.folder, rgba,
        blendMode: "normal", opacity: 1, clipBelow: false, visible: true,
        source: { isServerAi: true, provider: provenance.provider, model: provenance.model, transport: provenance.transport, createdAt: provenance.createdAt },
      },
    },
  };
}

/** 사용자가 명시적으로 서버 AI를 선택했을 때만 호출되는 러프 스케치 어댑터(숨은 로컬 폴백 금지). */
export function generateServerAiSketchDraft(request: CutServerAiSketchRequest, deps?: CutServerAiAdapterDeps): Promise<CutServerAiResult<CutServerAiRasterOutput>> {
  if (!request.prompt.trim()) return Promise.resolve({ ok: false, code: "invalid_input", message: "스케치 생성 설명을 입력해 주세요." });
  return requestServerAiCutImage({
    prompt: buildServerAiSketchPrompt(request, request.prompt), width: request.width, height: request.height,
    role: "rough-sketch", layerId: `cut-sketch-ai-${request.pose}`, layerName: `AI 러프 스케치 · ${CUT_POSE_LABELS[request.pose]}`,
    folder: CUT_PSD_FOLDERS.roughSketch, endpoint: request.endpoint ?? DEFAULT_SERVER_IMAGE_ENDPOINT,
    operationId: request.operationId ?? `cut-sketch-${request.pose}`, referenceRgba: request.reshootGuideRgba, deps,
  });
}
