import {
  assertCutDimensions, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS,
  parseHexRgb, resolveCharacterPalette,
  type CutCharacterPalette, type CutProductionLayer, type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";

export type CutTurnaroundViewId = "front" | "three-quarter" | "side" | "back";

export type CutWardrobeTemplateId = "modern-coat" | "school-uniform" | "hunter-armor" | "rofan-dress";

export const CUT_WARDROBE_TEMPLATE_IDS: readonly CutWardrobeTemplateId[] = Object.freeze([
  "modern-coat", "school-uniform", "hunter-armor", "rofan-dress",
]);

export const CUT_WARDROBE_TEMPLATE_LABELS: Readonly<Record<CutWardrobeTemplateId, string>> = Object.freeze({
  "modern-coat": "현대 코트",
  "school-uniform": "교복",
  "hunter-armor": "헌터 갑주",
  "rofan-dress": "로맨스 판타지 드레스",
});

export interface WardrobeChecklistItem {
  readonly id: string;
  readonly partKo: string;
  readonly expectedHex: string;
  readonly asymmetryRuleKo: string;
  readonly required: boolean;
}

export interface TurnaroundViewCell {
  readonly viewId: CutTurnaroundViewId;
  readonly labelKo: string;
  readonly x: number;
  readonly width: number;
}

const VIEW_SPECS: readonly { readonly viewId: CutTurnaroundViewId; readonly labelKo: string }[] = Object.freeze([
  { viewId: "front", labelKo: "정면" },
  { viewId: "three-quarter", labelKo: "반측면" },
  { viewId: "side", labelKo: "측면" },
  { viewId: "back", labelKo: "후면" },
]);

const TEMPLATE_PALETTES: Readonly<Record<CutWardrobeTemplateId, Required<CutCharacterPalette>>> = Object.freeze({
  "modern-coat": { hair: "#2B2732", skin: "#F5D6C3", primaryOutfit: "#495264", secondaryOutfit: "#29303C", accent: "#C46555", inkColor: "#1F1D26" },
  "school-uniform": { hair: "#2C2836", skin: "#F7DAC8", primaryOutfit: "#2B3B5E", secondaryOutfit: "#394152", accent: "#B8424B", inkColor: "#1E1D26" },
  "hunter-armor": { hair: "#262B36", skin: "#F2D2BE", primaryOutfit: "#3C4654", secondaryOutfit: "#202630", accent: "#4D9BC2", inkColor: "#1A1D24" },
  "rofan-dress": { hair: "#4A342B", skin: "#F8DDD0", primaryOutfit: "#7B4660", secondaryOutfit: "#E8DCCB", accent: "#C89B54", inkColor: "#2A2024" },
});

const STRICT_HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu;
const MAX_RGB_DIST = Math.hypot(255, 255, 255);
const MATCH_THRESHOLD = 0.16;
const HEAD_RATIO = 7.5;

function setPixelBlend(buf: CutRgbaBuffer, x: number, y: number, rgb: CutRgb, alpha: number): void {
  if (x < 0 || y < 0 || x >= buf.width || y >= buf.height) return;
  const srcA = clamp01(alpha);
  if (srcA <= 0) return;
  const i = (y * buf.width + x) * 4;
  const dstA = buf.data[i + 3]! / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  const inv = dstA * (1 - srcA);
  buf.data[i] = Math.round((rgb.r * srcA + buf.data[i]! * inv) / outA);
  buf.data[i + 1] = Math.round((rgb.g * srcA + buf.data[i + 1]! * inv) / outA);
  buf.data[i + 2] = Math.round((rgb.b * srcA + buf.data[i + 2]! * inv) / outA);
  buf.data[i + 3] = Math.round(outA * 255);
}

function fillEllipse(buf: CutRgbaBuffer, cx: number, cy: number, rx: number, ry: number, rgb: CutRgb, a = 1): void {
  const srx = Math.max(0.8, rx);
  const sry = Math.max(0.8, ry);
  for (let y = Math.max(0, Math.floor(cy - sry - 1)); y <= Math.min(buf.height - 1, Math.ceil(cy + sry + 1)); y += 1) {
    for (let x = Math.max(0, Math.floor(cx - srx - 1)); x <= Math.min(buf.width - 1, Math.ceil(cx + srx + 1)); x += 1) {
      if (((x - cx) / srx) ** 2 + ((y - cy) / sry) ** 2 <= 1) setPixelBlend(buf, x, y, rgb, a);
    }
  }
}

function fillTrapezoid(
  buf: CutRgbaBuffer, cx: number, topY: number, botY: number, topHalfW: number, botHalfW: number, rgb: CutRgb, alpha = 1,
): void {
  const y0 = Math.max(0, Math.floor(topY));
  const y1 = Math.min(buf.height - 1, Math.ceil(botY));
  const h = Math.max(1, botY - topY);
  for (let y = y0; y <= y1; y += 1) {
    const hw = topHalfW + (botHalfW - topHalfW) * clamp01((y - topY) / h);
    for (let x = Math.max(0, Math.floor(cx - hw)); x <= Math.min(buf.width - 1, Math.ceil(cx + hw)); x += 1) {
      setPixelBlend(buf, x, y, rgb, alpha);
    }
  }
}

function drawGuideLine(buf: CutRgbaBuffer, x0: number, x1: number, y: number, rgb: CutRgb, alpha: number): void {
  const iy = Math.round(y);
  if (iy < 0 || iy >= buf.height) return;
  for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(buf.width - 1, Math.ceil(x1)); x += 1) {
    setPixelBlend(buf, x, iy, rgb, alpha);
  }
}

function buildPalette(templateId: CutWardrobeTemplateId, partial?: Partial<CutCharacterPalette>): Required<CutCharacterPalette> {
  const base = TEMPLATE_PALETTES[templateId];
  return resolveCharacterPalette({
    hair: partial?.hair ?? base.hair,
    skin: partial?.skin ?? base.skin,
    primaryOutfit: partial?.primaryOutfit ?? base.primaryOutfit,
    secondaryOutfit: partial?.secondaryOutfit ?? base.secondaryOutfit,
    accent: partial?.accent ?? base.accent,
    inkColor: partial?.inkColor ?? base.inkColor,
  });
}

function buildChecklist(templateId: CutWardrobeTemplateId, p: Required<CutCharacterPalette>): readonly WardrobeChecklistItem[] {
  const headItems: WardrobeChecklistItem[] = [
    { id: `${templateId}-hair`, partKo: "머리카락 기본색", expectedHex: p.hair, asymmetryRuleKo: "앞머리 가르마 방향 고정", required: true },
    { id: `${templateId}-skin`, partKo: "피부 기본색", expectedHex: p.skin, asymmetryRuleKo: "목·손등 명암 일치 유지", required: true },
  ];
  if (templateId === "modern-coat") {
    return [
      ...headItems,
      { id: "coat-outer", partKo: "롱코트 몸판", expectedHex: p.primaryOutfit, asymmetryRuleKo: "왼쪽 깃 브로치 위치 고정", required: true },
      { id: "coat-inner", partKo: "이너·바지", expectedHex: p.secondaryOutfit, asymmetryRuleKo: "후면 트임 길이 무릎 아래 유지", required: true },
      { id: "coat-accent", partKo: "머플러·단추 포인트", expectedHex: p.accent, asymmetryRuleKo: "우측 단추 겹침 방향 유지", required: false },
    ];
  }
  if (templateId === "school-uniform") {
    return [
      ...headItems,
      { id: "uniform-blazer", partKo: "교복 재킷", expectedHex: p.primaryOutfit, asymmetryRuleKo: "왼쪽 가슴 교표 위치 고정", required: true },
      { id: "uniform-bottom", partKo: "치마·하의", expectedHex: p.secondaryOutfit, asymmetryRuleKo: "주름 간격 일정 유지", required: true },
      { id: "uniform-ribbon", partKo: "리본·넥타이 포인트", expectedHex: p.accent, asymmetryRuleKo: "매듭 비대칭 꼬리 길이 고정", required: false },
    ];
  }
  if (templateId === "hunter-armor") {
    return [
      ...headItems,
      { id: "armor-plate", partKo: "흉갑·견갑 장갑판", expectedHex: p.primaryOutfit, asymmetryRuleKo: "왼쪽 어깨 견갑 대형 유지", required: true },
      { id: "armor-undersuit", partKo: "이너 슈트·부츠", expectedHex: p.secondaryOutfit, asymmetryRuleKo: "허리 파우치 우측 배치", required: true },
      { id: "armor-core", partKo: "코어·스트랩 포인트", expectedHex: p.accent, asymmetryRuleKo: "좌측 어깨에서 우측 허리 대각선 스트랩 유지", required: true },
    ];
  }
  return [
    ...headItems,
    { id: "dress-skirt", partKo: "드레스 스커트", expectedHex: p.primaryOutfit, asymmetryRuleKo: "허리 뒤 리본 매듭 크기 고정", required: true },
    { id: "dress-bodice", partKo: "코르셋·소매 배색", expectedHex: p.secondaryOutfit, asymmetryRuleKo: "프릴 단 수 동일 유지", required: true },
    { id: "dress-jewel", partKo: "가슴 보석·금장 포인트", expectedHex: p.accent, asymmetryRuleKo: "중앙 펜던트 좌우 대칭 유지", required: false },
  ];
}

function drawFigure(
  buf: CutRgbaBuffer, cell: TurnaroundViewCell, templateId: CutWardrobeTemplateId, p: Required<CutCharacterPalette>,
): void {
  const hair = parseHexRgb(p.hair);
  const skin = parseHexRgb(p.skin);
  const primary = parseHexRgb(p.primaryOutfit);
  const secondary = parseHexRgb(p.secondaryOutfit);
  const accent = parseHexRgb(p.accent);
  const ink = parseHexRgb(p.inkColor);
  const unit = (buf.height * 0.84) / HEAD_RATIO;
  const topY = buf.height * 0.08;
  const cx = cell.x + cell.width * 0.5;
  const widthScale = cell.viewId === "side" ? 0.54 : cell.viewId === "three-quarter" ? 0.86 : 1;
  const shoulderW = unit * 0.92 * widthScale;
  const hipW = unit * 0.62 * widthScale;

  for (let hIdx = 0; hIdx <= 7; hIdx += 1) {
    drawGuideLine(buf, cell.x + cell.width * 0.08, cell.x + cell.width * 0.92, topY + hIdx * unit, ink, 0.14);
  }
  const headCy = topY + unit * 0.5;
  fillEllipse(buf, cx, headCy, unit * 0.36 * (cell.viewId === "side" ? 0.88 : 1), unit * 0.44, skin);
  const hairShift = cell.viewId === "side" ? -unit * 0.08 : 0;
  fillEllipse(buf, cx + hairShift, headCy - unit * 0.09, unit * 0.4 * (cell.viewId === "side" ? 0.92 : 1), unit * 0.41, hair);
  if (cell.viewId === "back") {
    fillEllipse(buf, cx, headCy + unit * 0.14, unit * 0.38, unit * 0.3, hair);
  } else {
    fillTrapezoid(buf, cx, topY + unit * 0.9, topY + unit * 1.24, unit * 0.14 * widthScale, unit * 0.18 * widthScale, skin);
  }

  const armOffset = shoulderW * 0.95;
  if (cell.viewId !== "side") {
    fillTrapezoid(buf, cx - armOffset, topY + unit * 1.32, topY + unit * 3.7, unit * 0.14, unit * 0.1, secondary);
    fillTrapezoid(buf, cx + armOffset, topY + unit * 1.32, topY + unit * 3.7, unit * 0.14, unit * 0.1, secondary);
    fillTrapezoid(buf, cx - unit * 0.25 * widthScale, topY + unit * 3.85, topY + unit * 7.25, unit * 0.2, unit * 0.13, secondary);
    fillTrapezoid(buf, cx + unit * 0.25 * widthScale, topY + unit * 3.85, topY + unit * 7.25, unit * 0.2, unit * 0.13, secondary);
  } else {
    fillTrapezoid(buf, cx, topY + unit * 1.32, topY + unit * 3.7, unit * 0.17, unit * 0.11, secondary);
    fillTrapezoid(buf, cx, topY + unit * 3.85, topY + unit * 7.25, unit * 0.24, unit * 0.15, secondary);
  }

  if (templateId === "modern-coat") {
    fillTrapezoid(buf, cx, topY + unit * 1.22, topY + unit * 5.65, shoulderW, hipW * 1.26, primary);
    fillTrapezoid(buf, cx, topY + unit * 3.05, topY + unit * 3.24, hipW * 0.98, hipW * 0.98, secondary);
    if (cell.viewId !== "back") fillEllipse(buf, cx - shoulderW * 0.36, topY + unit * 1.82, unit * 0.12, unit * 0.08, accent);
  } else if (templateId === "school-uniform") {
    fillTrapezoid(buf, cx, topY + unit * 1.22, topY + unit * 3.35, shoulderW, hipW * 0.95, primary);
    fillTrapezoid(buf, cx, topY + unit * 3.3, topY + unit * 5.1, hipW * 0.96, hipW * 1.28, secondary);
    if (cell.viewId !== "back") fillEllipse(buf, cx, topY + unit * 1.62, unit * 0.13, unit * 0.1, accent);
  } else if (templateId === "hunter-armor") {
    fillEllipse(buf, cx - shoulderW * 0.78, topY + unit * 1.35, unit * 0.28 * widthScale, unit * 0.2, primary);
    if (cell.viewId !== "side") fillEllipse(buf, cx + shoulderW * 0.78, topY + unit * 1.35, unit * 0.22 * widthScale, unit * 0.17, primary);
    fillTrapezoid(buf, cx, topY + unit * 1.25, topY + unit * 3.6, shoulderW * 0.94, hipW * 0.9, primary);
    fillTrapezoid(buf, cx, topY + unit * 1.85, topY + unit * 2.15, unit * 0.22, unit * 0.22, accent);
  } else {
    fillTrapezoid(buf, cx, topY + unit * 1.24, topY + unit * 3.15, shoulderW * 0.85, hipW * 0.72, secondary);
    fillTrapezoid(buf, cx, topY + unit * 3.08, topY + unit * 7.1, hipW * 0.75, hipW * 2.15, primary);
    fillEllipse(buf, cx, topY + (cell.viewId === "back" ? unit * 3.2 : unit * 1.65), unit * 0.2, unit * 0.12, accent);
  }
  fillTrapezoid(buf, cx, topY + unit * 7.18, topY + unit * 7.42, unit * 0.42 * widthScale, unit * 0.46 * widthScale, ink, 0.7);
}

/** 4열(정면·반측면·측면·후면) 7.5등신 전신 턴어라운드 시트와 복장 체크리스트를 생성한다. */
export function buildFourViewTurnaroundSheet(input: {
  readonly width?: number;
  readonly height?: number;
  readonly templateId: CutWardrobeTemplateId;
  readonly palette?: Partial<CutCharacterPalette>;
}): {
  readonly sheetLayer: CutProductionLayer & { readonly aiProvenance: undefined };
  readonly views: readonly TurnaroundViewCell[];
  readonly wardrobeChecklist: readonly WardrobeChecklistItem[];
  readonly summaryKo: string;
} {
  const width = input.width ?? 960;
  const height = input.height ?? 560;
  assertCutDimensions(width, height);
  const palette = buildPalette(input.templateId, input.palette);
  const buf = createCutRgbaBuffer(width, height);
  const baseCellW = Math.floor(width / 4);
  const views: TurnaroundViewCell[] = VIEW_SPECS.map((spec, idx) => {
    const x = idx * baseCellW;
    return { viewId: spec.viewId, labelKo: spec.labelKo, x, width: idx === 3 ? width - x : baseCellW };
  });
  for (const cell of views) drawFigure(buf, cell, input.templateId, palette);
  const wardrobeChecklist = buildChecklist(input.templateId, palette);
  const templateLabel = CUT_WARDROBE_TEMPLATE_LABELS[input.templateId];

  return {
    sheetLayer: {
      id: `cut-turnaround-${input.templateId}`,
      name: `4방향 전신 턴어라운드 시트 (${templateLabel})`,
      role: "base-color",
      folder: CUT_PSD_FOLDERS.characterColor,
      rgba: buf,
      blendMode: "normal",
      opacity: 1,
      clipBelow: false,
      visible: true,
      source: { isServerAi: false },
      aiProvenance: undefined,
    },
    views,
    wardrobeChecklist,
    summaryKo: `${templateLabel} 기준 4방향(정면·반측면·측면·후면) 턴어라운드 시트와 복장 점검 항목 ${wardrobeChecklist.length}개를 만들었어요.`,
  };
}

/** RGB 거리 기반으로 필수 복장 색상 매칭과 선 굵기 편차를 점검해 0~100점을 반환한다. */
export function auditWardrobeConsistency(input: {
  readonly checklist: readonly WardrobeChecklistItem[];
  readonly observedPaletteHexes: readonly string[];
  readonly observedLineWeightPx?: number;
  readonly expectedLineWeightPx?: number;
}): {
  readonly score: number;
  readonly matchedCount: number;
  readonly missingItemsKo: readonly string[];
  readonly fixSuggestionsKo: readonly string[];
  readonly summaryKo: string;
} {
  const observed = input.observedPaletteHexes
    .filter((hex) => typeof hex === "string" && STRICT_HEX_RE.test(hex.trim()))
    .map((hex) => parseHexRgb(hex));

  let matchedCount = 0;
  let weightedSum = 0;
  let totalWeight = 0;
  const missingItemsKo: string[] = [];
  const fixSuggestionsKo: string[] = [];

  for (const item of input.checklist) {
    const target = parseHexRgb(item.expectedHex);
    const weight = item.required ? 1 : 0.4;
    totalWeight += weight;
    let minDist = 1;
    for (const obs of observed) {
      const dist = Math.hypot(target.r - obs.r, target.g - obs.g, target.b - obs.b) / MAX_RGB_DIST;
      if (dist < minDist) minDist = dist;
    }
    if (observed.length > 0 && minDist <= MATCH_THRESHOLD) {
      matchedCount += 1;
      weightedSum += weight;
    } else {
      const proximity = observed.length > 0 ? clamp01(1 - (minDist - MATCH_THRESHOLD) / 0.45) : 0;
      weightedSum += weight * proximity * 0.45;
      if (item.required) {
        missingItemsKo.push(`${item.partKo}(${item.expectedHex})`);
        fixSuggestionsKo.push(`${item.partKo} 색상을 ${item.expectedHex} 근처로 맞추고 ${item.asymmetryRuleKo}`);
      } else {
        fixSuggestionsKo.push(`보조 항목 ${item.partKo}(${item.expectedHex}) 배색을 점검해 보세요.`);
      }
    }
  }

  let score = totalWeight > 0 ? (weightedSum / totalWeight) * 100 : 100;
  const obsW = input.observedLineWeightPx;
  const expW = input.expectedLineWeightPx;
  if (obsW !== undefined && expW !== undefined && Number.isFinite(obsW) && Number.isFinite(expW) && expW > 0) {
    const diff = Math.abs(obsW - expW);
    if (diff > 0.35) {
      score -= Math.min(25, ((diff - 0.35) / 2.15) * 25);
      fixSuggestionsKo.push(`외곽선 굵기(${obsW.toFixed(1)}px)를 기준(${expW.toFixed(1)}px)에 가깝게 조정하세요.`);
    }
  }

  const roundedScore = Math.max(0, Math.min(100, Math.round(score)));
  const summaryKo = `복장 일관성 ${roundedScore}점 (일치 ${matchedCount}/${input.checklist.length}개${missingItemsKo.length > 0 ? `, 필수 누락 ${missingItemsKo.length}개` : ""}).`;
  return { score: roundedScore, matchedCount, missingItemsKo, fixSuggestionsKo, summaryKo };
}
