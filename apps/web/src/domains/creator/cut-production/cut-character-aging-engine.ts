import {
  assertCutDimensions, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS, parseHexRgb, resolveCharacterPalette,
  type CutCharacterPalette, type CutProductionLayer, type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";

export type CutAgeStageId = "child" | "teen" | "young-adult" | "middle-aged" | "elder";

export const CUT_AGE_STAGE_IDS: readonly CutAgeStageId[] = Object.freeze([
  "child", "teen", "young-adult", "middle-aged", "elder",
]);

export const CUT_AGE_STAGE_LABELS: Readonly<Record<CutAgeStageId, string>> = Object.freeze({
  child: "유년기", teen: "10대", "young-adult": "청년", "middle-aged": "중년", elder: "노년",
});

export interface AgeStageProfile {
  readonly id: CutAgeStageId;
  readonly labelKo: string;
  readonly headToBodyRatio: number;
  readonly eyeSizeScale: number;
  readonly jawTaperRatio: number;
  readonly wrinkleStrength: number;
  readonly silverHairMix: number;
  readonly postureTiltDeg: number;
  readonly summaryKo: string;
}

export const CUT_AGE_STAGE_PROFILES: Readonly<Record<CutAgeStageId, AgeStageProfile>> = Object.freeze({
  child: Object.freeze({
    id: "child", labelKo: CUT_AGE_STAGE_LABELS.child, headToBodyRatio: 5.0,
    eyeSizeScale: 1.28, jawTaperRatio: 0.72, wrinkleStrength: 0, silverHairMix: 0, postureTiltDeg: 0,
    summaryKo: "5등신 비례에 큰 눈과 둥근 볼, 매끈한 피부를 적용해요.",
  }),
  teen: Object.freeze({
    id: "teen", labelKo: CUT_AGE_STAGE_LABELS.teen, headToBodyRatio: 6.5,
    eyeSizeScale: 1.12, jawTaperRatio: 0.84, wrinkleStrength: 0, silverHairMix: 0, postureTiltDeg: 0,
    summaryKo: "6.5등신 성장 비례와 또렷해진 턱선으로 정리해요.",
  }),
  "young-adult": Object.freeze({
    id: "young-adult", labelKo: CUT_AGE_STAGE_LABELS["young-adult"], headToBodyRatio: 7.5,
    eyeSizeScale: 1.0, jawTaperRatio: 1.0, wrinkleStrength: 0.08, silverHairMix: 0, postureTiltDeg: 0,
    summaryKo: "7.5등신 기본 체형과 균형 잡힌 눈매·턱선을 유지해요.",
  }),
  "middle-aged": Object.freeze({
    id: "middle-aged", labelKo: CUT_AGE_STAGE_LABELS["middle-aged"], headToBodyRatio: 7.3,
    eyeSizeScale: 0.88, jawTaperRatio: 0.92, wrinkleStrength: 0.48, silverHairMix: 0.28, postureTiltDeg: 1.8,
    summaryKo: "7.3등신에 잔주름과 약간의 은발, 차분한 눈매를 더해요.",
  }),
  elder: Object.freeze({
    id: "elder", labelKo: CUT_AGE_STAGE_LABELS.elder, headToBodyRatio: 6.8,
    eyeSizeScale: 0.78, jawTaperRatio: 0.82, wrinkleStrength: 0.92, silverHairMix: 0.78, postureTiltDeg: 6.2,
    summaryKo: "6.8등신의 약간 숙인 자세와 깊은 주름, 은발 톤을 반영해요.",
  }),
});

interface Point2 { readonly x: number; readonly y: number; }

const STATURE_SCALES: Readonly<Record<CutAgeStageId, number>> = Object.freeze({
  child: 0.78, teen: 0.9, "young-adult": 1.0, "middle-aged": 0.99, elder: 0.93,
});
const SHOULDER_WIDTH_FACTORS: Readonly<Record<CutAgeStageId, number>> = Object.freeze({
  child: 1.15, teen: 1.4, "young-adult": 1.75, "middle-aged": 1.86, elder: 1.66,
});
const SILVER_HAIR_RGB: CutRgb = Object.freeze({ r: 214, g: 217, b: 224 });
const SCLERA_RGB: CutRgb = Object.freeze({ r: 252, g: 252, b: 254 });
const IRIS_RGB: CutRgb = Object.freeze({ r: 58, g: 76, b: 108 });
const LCG_MULT = 0x19660d;
const LCG_INC = 0x3c6ef35f;
const UINT32_SPAN = 2 ** 32;

function seededRandom(seed: number): () => number {
  let state = (Math.floor(seed) >>> 0) || 1;
  return () => {
    state = (Math.imul(state, LCG_MULT) + LCG_INC) >>> 0;
    return state / UINT32_SPAN;
  };
}

function mixRgb(a: CutRgb, b: CutRgb, t: number): CutRgb {
  const k = clamp01(t);
  return { r: Math.round(a.r + (b.r - a.r) * k), g: Math.round(a.g + (b.g - a.g) * k), b: Math.round(a.b + (b.b - a.b) * k) };
}

function shadeRgb(rgb: CutRgb, factor: number): CutRgb {
  return {
    r: Math.max(0, Math.min(255, Math.round(rgb.r * factor))),
    g: Math.max(0, Math.min(255, Math.round(rgb.g * factor))),
    b: Math.max(0, Math.min(255, Math.round(rgb.b * factor))),
  };
}

function blendPixel(buf: CutRgbaBuffer, x: number, y: number, rgb: CutRgb, alpha: number): void {
  if (x < 0 || y < 0 || x >= buf.width || y >= buf.height) return;
  const srcA = clamp01(alpha);
  if (srcA <= 0) return;
  const idx = (y * buf.width + x) * 4;
  const dstA = buf.data[idx + 3]! / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  const inv = dstA * (1 - srcA);
  buf.data[idx] = Math.round((rgb.r * srcA + buf.data[idx]! * inv) / outA);
  buf.data[idx + 1] = Math.round((rgb.g * srcA + buf.data[idx + 1]! * inv) / outA);
  buf.data[idx + 2] = Math.round((rgb.b * srcA + buf.data[idx + 2]! * inv) / outA);
  buf.data[idx + 3] = Math.round(outA * 255);
}

function fillEllipse(buf: CutRgbaBuffer, cx: number, cy: number, rx: number, ry: number, rgb: CutRgb, alpha = 1): void {
  const srx = Math.max(0.75, rx);
  const sry = Math.max(0.75, ry);
  for (let y = Math.max(0, Math.floor(cy - sry - 1)); y <= Math.min(buf.height - 1, Math.ceil(cy + sry + 1)); y += 1) {
    for (let x = Math.max(0, Math.floor(cx - srx - 1)); x <= Math.min(buf.width - 1, Math.ceil(cx + srx + 1)); x += 1) {
      const d = ((x - cx) / srx) ** 2 + ((y - cy) / sry) ** 2;
      if (d <= 1) blendPixel(buf, x, y, rgb, alpha * clamp01((1 - d) * 6 + 0.35));
    }
  }
}

function fillTaperedBand(
  buf: CutRgbaBuffer, topC: Point2, botC: Point2, topHalfW: number, botHalfW: number, rgb: CutRgb, alpha = 1,
): void {
  const span = Math.max(1, botC.y - topC.y);
  for (let y = Math.max(0, Math.floor(Math.min(topC.y, botC.y))); y <= Math.min(buf.height - 1, Math.ceil(Math.max(topC.y, botC.y))); y += 1) {
    const t = clamp01((y - topC.y) / span);
    const cx = topC.x + (botC.x - topC.x) * t;
    const hw = topHalfW + (botHalfW - topHalfW) * t;
    for (let x = Math.max(0, Math.floor(cx - hw)); x <= Math.min(buf.width - 1, Math.ceil(cx + hw)); x += 1) {
      blendPixel(buf, x, y, rgb, alpha);
    }
  }
}

function drawStroke(buf: CutRgbaBuffer, a: Point2, b: Point2, width: number, rgb: CutRgb, alpha = 1): void {
  const half = Math.max(0.5, width * 0.5);
  const pad = Math.ceil(half + 1);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - pad)); y <= Math.min(buf.height - 1, Math.ceil(Math.max(a.y, b.y) + pad)); y += 1) {
    for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - pad)); x <= Math.min(buf.width - 1, Math.ceil(Math.max(a.x, b.x) + pad)); x += 1) {
      const t = lenSq > 0 ? clamp01(((x - a.x) * dx + (y - a.y) * dy) / lenSq) : 0;
      const dist = Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
      if (dist <= half + 0.75) blendPixel(buf, x, y, rgb, alpha * clamp01((half + 0.75 - dist) / 0.95));
    }
  }
}

function drawFaceAndHair(
  baseBuf: CutRgbaBuffer, lineBuf: CutRgbaBuffer, headC: Point2, headRx: number, headRy: number,
  profile: AgeStageProfile, hairRgb: CutRgb, skinRgb: CutRgb, inkRgb: CutRgb, lineW: number, rand: () => number,
): void {
  const jawWidthFactor = 1 - (profile.jawTaperRatio - 0.65) * 0.48;
  const chinY = headC.y + headRy * (0.9 + profile.jawTaperRatio * 0.2);
  fillEllipse(baseBuf, headC.x, headC.y - headRy * 0.14, headRx * 1.12, headRy * 1.02, hairRgb, 1);
  fillEllipse(baseBuf, headC.x, headC.y - headRy * 0.08, headRx * 0.94, headRy * 0.86, skinRgb, 1);
  fillTaperedBand(baseBuf, { x: headC.x, y: headC.y + headRy * 0.05 }, { x: headC.x, y: chinY }, headRx * 0.9, headRx * 0.28 * jawWidthFactor, skinRgb, 1);
  fillEllipse(baseBuf, headC.x, headC.y - headRy * 0.54, headRx * 1.06, headRy * 0.52, hairRgb, 1);
  if (profile.silverHairMix > 0.15) {
    const strands = profile.id === "elder" ? 7 : 4;
    for (let i = 0; i < strands; i += 1) {
      const span = (i / Math.max(1, strands - 1) - 0.5) * 1.6;
      const sx = headC.x + span * headRx * 0.8 + (rand() - 0.5) * 1.2;
      drawStroke(baseBuf, { x: sx, y: headC.y - headRy * 0.92 }, { x: sx + span * headRx * 0.25, y: headC.y - headRy * 0.15 }, lineW * 1.15, SILVER_HAIR_RGB, clamp01(profile.silverHairMix * 0.85));
    }
  }
  const chinL: Point2 = { x: headC.x - headRx * 0.28 * jawWidthFactor, y: chinY };
  const chinR: Point2 = { x: headC.x + headRx * 0.28 * jawWidthFactor, y: chinY };
  drawStroke(lineBuf, { x: headC.x - headRx * 0.9, y: headC.y + headRy * 0.05 }, chinL, lineW, inkRgb, 0.95);
  drawStroke(lineBuf, { x: headC.x + headRx * 0.9, y: headC.y + headRy * 0.05 }, chinR, lineW, inkRgb, 0.95);
  drawStroke(lineBuf, chinL, chinR, lineW, inkRgb, 0.95);
  drawStroke(lineBuf, { x: headC.x - headRx * 1.02, y: headC.y - headRy * 0.35 }, { x: headC.x + headRx * 1.02, y: headC.y - headRy * 0.32 }, lineW * 0.9, inkRgb, 0.72);

  const eyeY = headC.y + headRy * 0.04;
  const eyeOffX = headRx * 0.37;
  const eyeRx = headRx * 0.2 * profile.eyeSizeScale;
  const eyeRy = headRy * 0.15 * profile.eyeSizeScale;
  for (const dir of [-1, 1] as const) {
    const ex = headC.x + dir * eyeOffX;
    fillEllipse(baseBuf, ex, eyeY, eyeRx, eyeRy, SCLERA_RGB, 1);
    fillEllipse(baseBuf, ex, eyeY, eyeRx * 0.62, eyeRy * 0.82, IRIS_RGB, 1);
    drawStroke(lineBuf, { x: ex - eyeRx * 1.05, y: eyeY - eyeRy * 0.5 }, { x: ex + eyeRx * 1.05, y: eyeY - eyeRy * (profile.id === "elder" ? 0.15 : 0.55) }, lineW * 1.15, inkRgb, 0.98);
    drawStroke(lineBuf, { x: ex - eyeRx, y: eyeY - eyeRy * 1.85 }, { x: ex + eyeRx, y: eyeY - eyeRy * 1.95 }, lineW * 0.9, mixRgb(hairRgb, inkRgb, 0.35), 0.9);
  }
  drawStroke(lineBuf, { x: headC.x - headRx * 0.18, y: headC.y + headRy * 0.58 }, { x: headC.x + headRx * 0.18, y: headC.y + headRy * 0.58 }, lineW * 0.85, inkRgb, 0.9);

  if (profile.wrinkleStrength > 0.15) {
    const wAlpha = clamp01(profile.wrinkleStrength * 0.92);
    const foldCount = profile.wrinkleStrength >= 0.7 ? 3 : 2;
    for (let k = 0; k < foldCount; k += 1) {
      const fy = headC.y - headRy * (0.28 + k * 0.11) + (rand() - 0.5) * 0.6;
      drawStroke(lineBuf, { x: headC.x - headRx * 0.44, y: fy }, { x: headC.x + headRx * 0.44, y: fy }, lineW * 0.72, inkRgb, wAlpha * 0.85);
    }
    for (const dir of [-1, 1] as const) {
      const nx = headC.x + dir * headRx * 0.22;
      drawStroke(lineBuf, { x: nx, y: headC.y + headRy * 0.28 }, { x: nx + dir * headRx * 0.16, y: headC.y + headRy * 0.58 }, lineW * 0.78, inkRgb, wAlpha);
      drawStroke(lineBuf, { x: headC.x + dir * (eyeOffX - eyeRx * 0.75), y: eyeY + eyeRy * 1.15 }, { x: headC.x + dir * (eyeOffX + eyeRx * 0.8), y: eyeY + eyeRy * 1.3 }, lineW * 0.68, inkRgb, wAlpha * 0.82);
      if (profile.wrinkleStrength >= 0.7) {
        drawStroke(lineBuf, { x: headC.x + dir * (eyeOffX + eyeRx * 0.95), y: eyeY }, { x: headC.x + dir * (eyeOffX + eyeRx * 1.45), y: eyeY - eyeRy * 0.35 }, lineW * 0.65, inkRgb, wAlpha);
        drawStroke(lineBuf, { x: headC.x + dir * (eyeOffX + eyeRx * 0.95), y: eyeY + eyeRy * 0.35 }, { x: headC.x + dir * (eyeOffX + eyeRx * 1.42), y: eyeY + eyeRy * 0.6 }, lineW * 0.65, inkRgb, wAlpha);
      }
    }
  }
}

export function generateCharacterAgeStageLayers(input: {
  readonly width: number;
  readonly height: number;
  readonly ageStage: CutAgeStageId;
  readonly palette?: Partial<CutCharacterPalette>;
  readonly seed?: number;
}): {
  readonly profile: AgeStageProfile;
  readonly baseColorLayer: CutProductionLayer & { readonly aiProvenance: undefined };
  readonly lineartLayer: CutProductionLayer & { readonly aiProvenance: undefined };
  readonly summaryKo: string;
} {
  assertCutDimensions(input.width, input.height);
  const profile = CUT_AGE_STAGE_PROFILES[input.ageStage];
  const palette = resolveCharacterPalette(input.palette);
  const baseBuf = createCutRgbaBuffer(input.width, input.height);
  const lineBuf = createCutRgbaBuffer(input.width, input.height);
  const rand = seededRandom(input.seed ?? 42);

  const hairRgb = mixRgb(parseHexRgb(palette.hair), SILVER_HAIR_RGB, profile.silverHairMix);
  const skinRgb = parseHexRgb(palette.skin);
  const primaryRgb = parseHexRgb(palette.primaryOutfit);
  const secondaryRgb = parseHexRgb(palette.secondaryOutfit);
  const accentRgb = parseHexRgb(palette.accent);
  const inkRgb = parseHexRgb(palette.inkColor);
  const groundY = input.height * 0.93;
  const figureH = input.height * 0.85 * STATURE_SCALES[input.ageStage];
  const headH = figureH / profile.headToBodyRatio;
  const headRx = Math.min(input.width * 0.24, headH * 0.44);
  const headRy = headH * 0.5;
  const spineShiftX = Math.sin((profile.postureTiltDeg * Math.PI) / 180) * figureH * 0.36;
  const cx = input.width * 0.5 - spineShiftX * 0.3;
  const hipY = groundY - figureH * 0.48;
  const shoulderY = groundY - figureH + headH * 1.18;
  const neckTopY = groundY - figureH + headH * 0.92;
  const shoulderHalfW = Math.min(input.width * 0.34, headRx * SHOULDER_WIDTH_FACTORS[input.ageStage]);
  const shoulderX = cx + spineShiftX * 0.72;
  const hipHalfW = shoulderHalfW * (input.ageStage === "child" ? 0.88 : 0.72);
  const lineW = Math.max(0.95, Math.min(3.4, Math.min(input.width, input.height) * 0.0095));
  const legW = Math.max(2, hipHalfW * 0.4);

  for (const dir of [-1, 1] as const) {
    fillTaperedBand(baseBuf, { x: cx + dir * hipHalfW * 0.52, y: hipY }, { x: cx + dir * hipHalfW * 0.44, y: groundY }, legW, legW * 0.68, secondaryRgb, 1);
    drawStroke(lineBuf, { x: cx + dir * hipHalfW * 0.52, y: hipY }, { x: cx + dir * hipHalfW * 0.44, y: groundY }, lineW, inkRgb, 0.95);
    fillTaperedBand(baseBuf, { x: shoulderX + dir * shoulderHalfW * 0.92, y: shoulderY + headH * 0.08 }, { x: shoulderX + dir * shoulderHalfW * 1.02, y: hipY + headH * 0.25 }, legW * 0.65, legW * 0.46, primaryRgb, 1);
    fillEllipse(baseBuf, shoulderX + dir * shoulderHalfW * 1.02, hipY + headH * 0.32, legW * 0.46, legW * 0.56, skinRgb, 1);
    drawStroke(lineBuf, { x: shoulderX + dir * shoulderHalfW * 1.04, y: shoulderY + headH * 0.08 }, { x: shoulderX + dir * shoulderHalfW * 1.12, y: hipY + headH * 0.26 }, lineW * 0.9, inkRgb, 0.9);
  }
  fillTaperedBand(baseBuf, { x: shoulderX, y: shoulderY }, { x: cx, y: hipY + headH * 0.1 }, shoulderHalfW, hipHalfW * 0.92, primaryRgb, 1);
  fillTaperedBand(baseBuf, { x: shoulderX, y: shoulderY }, { x: cx, y: shoulderY + headH * 0.55 }, shoulderHalfW * 0.32, shoulderHalfW * 0.18, accentRgb, 1);
  drawStroke(lineBuf, { x: shoulderX - shoulderHalfW, y: shoulderY }, { x: cx - hipHalfW * 0.92, y: hipY + headH * 0.1 }, lineW, inkRgb, 0.95);
  drawStroke(lineBuf, { x: shoulderX + shoulderHalfW, y: shoulderY }, { x: cx + hipHalfW * 0.92, y: hipY + headH * 0.1 }, lineW, inkRgb, 0.95);
  fillTaperedBand(baseBuf, { x: shoulderX + spineShiftX * 0.1, y: neckTopY }, { x: shoulderX, y: shoulderY + headH * 0.08 }, headRx * 0.28, headRx * 0.34, shadeRgb(skinRgb, 0.9), 1);
  drawFaceAndHair(baseBuf, lineBuf, { x: shoulderX + spineShiftX * 0.28, y: groundY - figureH + headRy }, headRx, headRy, profile, hairRgb, skinRgb, inkRgb, lineW, rand);

  return {
    profile,
    baseColorLayer: {
      id: `cut-age-base-${input.ageStage}`, name: `연령 밑색 (${profile.labelKo})`,
      role: "base-color", folder: CUT_PSD_FOLDERS.characterColor, rgba: baseBuf,
      blendMode: "normal", opacity: 1, clipBelow: false, visible: true,
      source: { isServerAi: false }, aiProvenance: undefined,
    },
    lineartLayer: {
      id: `cut-age-lineart-${input.ageStage}`, name: `연령 선화 (${profile.labelKo})`,
      role: "lineart", folder: CUT_PSD_FOLDERS.characterColor, rgba: lineBuf,
      blendMode: "normal", opacity: 1, clipBelow: false, visible: true,
      source: { isServerAi: false }, aiProvenance: undefined,
    },
    summaryKo: `${profile.labelKo}(${profile.headToBodyRatio}등신) 밑색·선화 레이어를 생성했어요.`,
  };
}

function compositeLayerIntoCell(dst: CutRgbaBuffer, src: CutRgbaBuffer, offsetX: number): void {
  for (let y = 0; y < src.height; y += 1) {
    for (let x = 0; x < src.width; x += 1) {
      const si = (y * src.width + x) * 4;
      const sa = src.data[si + 3]! / 255;
      if (sa > 0) blendPixel(dst, offsetX + x, y, { r: src.data[si]!, g: src.data[si + 1]!, b: src.data[si + 2]! }, sa);
    }
  }
}

export function buildCharacterAgingTimelineStrip(input: {
  readonly cellWidth?: number;
  readonly cellHeight?: number;
  readonly palette?: Partial<CutCharacterPalette>;
}): {
  readonly width: number;
  readonly height: number;
  readonly rgba: CutRgbaBuffer;
  readonly stages: readonly AgeStageProfile[];
} {
  const cellWidth = input.cellWidth ?? 120;
  const cellHeight = input.cellHeight ?? 240;
  assertCutDimensions(cellWidth, cellHeight);
  const totalWidth = cellWidth * CUT_AGE_STAGE_IDS.length;
  assertCutDimensions(totalWidth, cellHeight);
  const rgba = createCutRgbaBuffer(totalWidth, cellHeight);
  const stages: AgeStageProfile[] = [];
  const groundLineY = Math.round(cellHeight * 0.93);
  for (let x = 0; x < totalWidth; x += 1) blendPixel(rgba, x, groundLineY, { r: 120, g: 132, b: 148 }, 0.38);
  CUT_AGE_STAGE_IDS.forEach((stageId, idx) => {
    const generated = generateCharacterAgeStageLayers({
      width: cellWidth, height: cellHeight, ageStage: stageId, palette: input.palette, seed: 42 + idx * 17,
    });
    compositeLayerIntoCell(rgba, generated.baseColorLayer.rgba, idx * cellWidth);
    compositeLayerIntoCell(rgba, generated.lineartLayer.rgba, idx * cellWidth);
    stages.push(generated.profile);
  });
  return { width: totalWidth, height: cellHeight, rgba, stages };
}
