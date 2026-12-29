import {
  assertCutRgbaBuffer, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS, parseHexRgb,
  type CutLightingMood, type CutProductionLayer, type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";

export type CutEraId = "modern" | "joseon" | "medieval" | "wuxia" | "cyberpunk";

export const CUT_ERA_IDS: readonly CutEraId[] = Object.freeze([
  "modern", "joseon", "medieval", "wuxia", "cyberpunk",
]);

export const CUT_ERA_LABELS: Readonly<Record<CutEraId, string>> = Object.freeze({
  modern: "현대",
  joseon: "조선시대",
  medieval: "중세 판타지",
  wuxia: "무협",
  cyberpunk: "사이버펑크",
});

export type CutArtStyleId =
  | "webtoon-cel"
  | "ink-wash"
  | "watercolor"
  | "noir-halftone"
  | "pastel-storybook"
  | "cyberpunk-neon";

export const CUT_ART_STYLE_IDS: readonly CutArtStyleId[] = Object.freeze([
  "webtoon-cel", "ink-wash", "watercolor", "noir-halftone", "pastel-storybook", "cyberpunk-neon",
]);

export const CUT_ART_STYLE_LABELS: Readonly<Record<CutArtStyleId, string>> = Object.freeze({
  "webtoon-cel": "웹툰 셀",
  "ink-wash": "동양화 수묵",
  watercolor: "수채화",
  "noir-halftone": "누아르 망점",
  "pastel-storybook": "동화 파스텔",
  "cyberpunk-neon": "사이버펑크",
});

export interface EraTransferPreset {
  readonly id: CutEraId;
  readonly labelKo: string;
  readonly outfitSummaryKo: string;
  readonly backgroundSummaryKo: string;
  readonly propsKo: readonly string[];
  readonly paletteHexes: readonly string[];
  readonly linkedMood: CutLightingMood;
  readonly promptHintKo: string;
}

export const CUT_ERA_PRESETS: Readonly<Record<CutEraId, EraTransferPreset>> = Object.freeze({
  modern: Object.freeze({
    id: "modern", labelKo: CUT_ERA_LABELS.modern,
    outfitSummaryKo: "테일러드 코트와 셔츠, 니트 중심의 현대 일상복",
    backgroundSummaryKo: "도심 유리 외벽과 가로등, 아스팔트 보도",
    propsKo: Object.freeze(["스마트폰", "서류가방", "손목시계", "머그컵"]),
    paletteHexes: Object.freeze(["#3E5D82", "#C9D3DF", "#293242", "#D96B6B"]),
    linkedMood: "neutral-day",
    promptHintKo: "도심 거리와 단정한 일상복, 맑은 주광 구도",
  }),
  joseon: Object.freeze({
    id: "joseon", labelKo: CUT_ERA_LABELS.joseon,
    outfitSummaryKo: "저고리·두루마기·도포 겹옷과 고름, 갓 매무새",
    backgroundSummaryKo: "기와 처마와 한옥 창살, 돌담길과 매화 가지",
    propsKo: Object.freeze(["갓", "옥비녀", "노리개", "접선 부채"]),
    paletteHexes: Object.freeze(["#2E5A6B", "#E8DCC4", "#4A3528", "#B8473E"]),
    linkedMood: "warm-sunset",
    promptHintKo: "한옥 마당과 기와 처마, 한복 자락과 노을 역광",
  }),
  medieval: Object.freeze({
    id: "medieval", labelKo: CUT_ERA_LABELS.medieval,
    outfitSummaryKo: "견갑과 망토, 허리 벨트로 여민 튜닉과 갑주",
    backgroundSummaryKo: "석조 성벽 아치와 문장 깃발, 횃불 회랑",
    propsKo: Object.freeze(["장검", "문장 방패", "망토 브로치", "횃불"]),
    paletteHexes: Object.freeze(["#4C5A6E", "#C8B89A", "#2C2430", "#C79B46"]),
    linkedMood: "dramatic-rim",
    promptHintKo: "석조 성채 회랑, 망토와 갑주 실루엣, 강한 림라이트",
  }),
  wuxia: Object.freeze({
    id: "wuxia", labelKo: CUT_ERA_LABELS.wuxia,
    outfitSummaryKo: "넓은 소매 도포와 허리 띠, 가죽 호완과 무복",
    backgroundSummaryKo: "안개 낀 대나무 숲과 정자 지붕, 절벽 위 석등",
    propsKo: Object.freeze(["죽립", "옥패", "장검 검집", "비단 머리띠"]),
    paletteHexes: Object.freeze(["#2B4D46", "#D6DDD5", "#1F2A33", "#C65A47"]),
    linkedMood: "cool-night",
    promptHintKo: "달빛 아래 대나무 숲과 정자, 흩날리는 도포와 청광",
  }),
  cyberpunk: Object.freeze({
    id: "cyberpunk", labelKo: CUT_ERA_LABELS.cyberpunk,
    outfitSummaryKo: "고기능 테크웨어 재킷과 전술 스트랩, 발광 소매",
    backgroundSummaryKo: "비 젖은 네온 골목과 입체 간판, 고가 모노레일",
    propsKo: Object.freeze(["고글 바이저", "발광 단말기", "케이블 팩", "홀로그램 배지"]),
    paletteHexes: Object.freeze(["#1E2C47", "#3CE6F2", "#1B1230", "#F03EA8"]),
    linkedMood: "dramatic-rim",
    promptHintKo: "비 젖은 야간 도심 골목, 시안·마젠타 네온 역광과 테크웨어",
  }),
});

const PAPER_WARM: CutRgb = { r: 244, g: 238, b: 224 };
const COTTON_PAPER: CutRgb = { r: 250, g: 243, b: 230 };
const INK_CHARCOAL: CutRgb = { r: 26, g: 26, b: 30 };
const PASTEL_MIST: CutRgb = { r: 248, g: 236, b: 244 };
const NEON_DARK: CutRgb = { r: 26, g: 18, b: 62 };
const NEON_CYAN: CutRgb = { r: 48, g: 235, b: 248 };
const NEON_MAGENTA: CutRgb = { r: 242, g: 58, b: 178 };

const clampByte = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(255, Math.round(v))) : 0);
const luma = (r: number, g: number, b: number): number => 0.299 * r + 0.587 * g + 0.114 * b;

function lerpRgb(a: CutRgb, b: CutRgb, t: number): CutRgb {
  const k = clamp01(t);
  return { r: a.r + (b.r - a.r) * k, g: a.g + (b.g - a.g) * k, b: a.b + (b.b - a.b) * k };
}

function retoneToLum(target: CutRgb, sourceLum: number): CutRgb {
  const tLum = Math.max(12, luma(target.r, target.g, target.b));
  const scale = clamp01(sourceLum / 255) * 1.45;
  const factor = Math.max(0.18, Math.min(2.2, ((sourceLum + (tLum - sourceLum) * 0.22) / tLum) * 0.72 + scale * 0.28));
  return { r: clampByte(target.r * factor), g: clampByte(target.g * factor), b: clampByte(target.b * factor) };
}

function setPixelBlend(buf: CutRgbaBuffer, x: number, y: number, rgb: CutRgb, alpha: number): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= buf.width || iy >= buf.height) return;
  const srcA = clamp01(alpha);
  if (srcA <= 0) return;
  const i = (iy * buf.width + ix) * 4;
  const dstA = buf.data[i + 3]! / 255;
  const outA = srcA + dstA * (1 - srcA);
  const inv = dstA * (1 - srcA);
  buf.data[i] = clampByte((rgb.r * srcA + buf.data[i]! * inv) / outA);
  buf.data[i + 1] = clampByte((rgb.g * srcA + buf.data[i + 1]! * inv) / outA);
  buf.data[i + 2] = clampByte((rgb.b * srcA + buf.data[i + 2]! * inv) / outA);
  buf.data[i + 3] = clampByte(outA * 255);
}

function drawSegment(
  buf: CutRgbaBuffer, x0: number, y0: number, x1: number, y1: number, rgb: CutRgb, alpha: number, thick: number,
): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  const r = Math.max(0, Math.round(thick - 1));
  for (let s = 0; s <= steps; s += 1) {
    const t = s / steps;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (dx * dx + dy * dy <= r * r + 0.4) setPixelBlend(buf, cx + dx, cy + dy, rgb, alpha);
      }
    }
  }
}

function fillRect(buf: CutRgbaBuffer, x0: number, y0: number, w: number, h: number, rgb: CutRgb, alpha: number): void {
  const endX = Math.min(buf.width - 1, Math.ceil(x0 + w));
  const endY = Math.min(buf.height - 1, Math.ceil(y0 + h));
  for (let y = Math.max(0, Math.floor(y0)); y <= endY; y += 1) {
    for (let x = Math.max(0, Math.floor(x0)); x <= endX; x += 1) setPixelBlend(buf, x, y, rgb, alpha);
  }
}

function drawEraPropOverlay(
  era: EraTransferPreset,
  width: number,
  height: number,
): CutProductionLayer & { readonly aiProvenance: undefined } {
  const rgba = createCutRgbaBuffer(width, height);
  const primary = parseHexRgb(era.paletteHexes[0]);
  const secondary = parseHexRgb(era.paletteHexes[1]);
  const deep = parseHexRgb(era.paletteHexes[2]);
  const accent = parseHexRgb(era.paletteHexes[3]);
  const thick = Math.max(1, Math.round(Math.min(width, height) / 48));

  if (era.id === "modern") {
    fillRect(rgba, width * 0.76, height * 0.68, width * 0.14, height * 0.22, deep, 0.85);
    fillRect(rgba, width * 0.78, height * 0.71, width * 0.1, height * 0.15, secondary, 0.72);
    drawSegment(rgba, width * 0.14, height * 0.16, width * 0.34, height * 0.16, accent, 0.78, thick);
  } else if (era.id === "joseon") {
    drawSegment(rgba, width * 0.2, height * 0.18, width * 0.8, height * 0.18, deep, 0.9, thick + 1);
    fillRect(rgba, width * 0.38, height * 0.08, width * 0.24, height * 0.1, deep, 0.88);
    drawSegment(rgba, width * 0.74, height * 0.56, width * 0.88, height * 0.78, accent, 0.86, thick);
    drawSegment(rgba, width * 0.74, height * 0.56, width * 0.68, height * 0.76, secondary, 0.82, thick);
  } else if (era.id === "medieval") {
    drawSegment(rgba, width * 0.72, height * 0.62, width * 0.88, height * 0.62, accent, 0.92, thick);
    drawSegment(rgba, width * 0.72, height * 0.62, width * 0.8, height * 0.86, primary, 0.86, thick + 1);
    drawSegment(rgba, width * 0.88, height * 0.62, width * 0.8, height * 0.86, primary, 0.86, thick + 1);
    drawSegment(rgba, width * 0.18, height * 0.22, width * 0.28, height * 0.42, secondary, 0.84, thick);
  } else if (era.id === "wuxia") {
    drawSegment(rgba, width * 0.18, height * 0.22, width * 0.5, height * 0.09, secondary, 0.88, thick);
    drawSegment(rgba, width * 0.82, height * 0.22, width * 0.5, height * 0.09, secondary, 0.88, thick);
    drawSegment(rgba, width * 0.18, height * 0.22, width * 0.82, height * 0.22, deep, 0.82, thick);
    drawSegment(rgba, width * 0.8, height * 0.52, width * 0.8, height * 0.82, accent, 0.88, thick);
  } else {
    fillRect(rgba, width * 0.18, height * 0.14, width * 0.64, height * 0.08, secondary, 0.72);
    drawSegment(rgba, width * 0.12, height * 0.12, width * 0.26, height * 0.12, accent, 0.92, thick);
    drawSegment(rgba, width * 0.12, height * 0.12, width * 0.12, height * 0.26, accent, 0.92, thick);
    drawSegment(rgba, width * 0.88, height * 0.88, width * 0.74, height * 0.88, secondary, 0.92, thick);
    drawSegment(rgba, width * 0.88, height * 0.88, width * 0.88, height * 0.74, secondary, 0.92, thick);
  }

  return {
    id: `cut-era-prop-overlay-${era.id}`,
    name: `${era.labelKo} 소품 가이드`,
    role: "foreground-fx",
    folder: CUT_PSD_FOLDERS.foregroundFx,
    rgba,
    blendMode: "normal",
    opacity: 0.9,
    clipBelow: false,
    visible: true,
    source: { isServerAi: false },
    aiProvenance: undefined,
  };
}

function retoneLayerForEra(layer: CutProductionLayer, era: EraTransferPreset): CutProductionLayer {
  assertCutRgbaBuffer(layer.rgba);
  const { width, height, data } = layer.rgba;
  const out = createCutRgbaBuffer(width, height);
  const primary = parseHexRgb(era.paletteHexes[0]);
  const secondary = parseHexRgb(era.paletteHexes[1]);
  const shadow = parseHexRgb(era.paletteHexes[2]);
  const accent = parseHexRgb(era.paletteHexes[3]);
  const hiTarget = lerpRgb(accent, { r: 255, g: 255, b: 255 }, 0.55);

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]!;
    if (a === 0) continue;
    const orig: CutRgb = { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
    const lum = luma(orig.r, orig.g, orig.b);
    let target = primary;
    let mix = 0.24;
    if (layer.role === "base-color") {
      target = lum > 175 ? lerpRgb(primary, accent, 0.35) : primary;
      mix = 0.34;
    } else if (layer.role === "background") {
      target = lum < 110 ? lerpRgb(shadow, secondary, 0.25) : secondary;
      mix = 0.48;
    } else if (layer.role === "cel-shadow") {
      target = shadow;
      mix = 0.56;
    } else if (layer.role === "highlight") {
      target = hiTarget;
      mix = 0.38;
    } else if (layer.role === "lineart") {
      target = lerpRgb(shadow, { r: 16, g: 16, b: 20 }, 0.45);
      mix = 0.22;
    }
    const mapped = layer.role === "cel-shadow" || layer.role === "highlight"
      ? lerpRgb(orig, target, mix)
      : lerpRgb(orig, retoneToLum(target, lum), mix);
    out.data[i] = clampByte(mapped.r);
    out.data[i + 1] = clampByte(mapped.g);
    out.data[i + 2] = clampByte(mapped.b);
    out.data[i + 3] = a;
  }
  return { ...layer, rgba: out, source: { ...layer.source } };
}

export function applyEraTransferToLayers(input: {
  readonly layers: readonly CutProductionLayer[];
  readonly eraId: CutEraId;
}): {
  readonly era: EraTransferPreset;
  readonly layers: readonly CutProductionLayer[];
  readonly propOverlayLayer: CutProductionLayer & { readonly aiProvenance: undefined };
  readonly summaryKo: string;
} {
  const era = CUT_ERA_PRESETS[input.eraId];
  if (!era) throw new RangeError(`지원하지 않는 시대 프리셋이에요: ${String(input.eraId)}`);
  const layers = input.layers.map((layer) => retoneLayerForEra(layer, era));
  const firstRgba = input.layers[0]?.rgba;
  const propOverlayLayer = drawEraPropOverlay(era, firstRgba?.width ?? 64, firstRgba?.height ?? 64);
  return {
    era,
    layers,
    propOverlayLayer,
    summaryKo: `${era.labelKo} 시대로 레이어 ${layers.length}장을 리톤하고 ${era.propsKo.join("·")} 가이드 레이어를 추가했어요.`,
  };
}

function sampleBlur3x3(data: Uint8ClampedArray, width: number, height: number, x: number, y: number): CutRgb {
  let rSum = 0; let gSum = 0; let bSum = 0; let count = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    const yy = y + dy;
    if (yy < 0 || yy >= height) continue;
    for (let dx = -1; dx <= 1; dx += 1) {
      const xx = x + dx;
      if (xx < 0 || xx >= width) continue;
      const idx = (yy * width + xx) * 4;
      if (data[idx + 3]! === 0) continue;
      rSum += data[idx]!; gSum += data[idx + 1]!; bSum += data[idx + 2]!; count += 1;
    }
  }
  return count === 0 ? { r: 0, g: 0, b: 0 } : { r: rSum / count, g: gSum / count, b: bSum / count };
}

function applyStyleToLayer(layer: CutProductionLayer, styleId: CutArtStyleId, strength: number): CutProductionLayer {
  assertCutRgbaBuffer(layer.rgba);
  const { width, height, data } = layer.rgba;
  const out = createCutRgbaBuffer(width, height);
  if (strength === 0) {
    out.data.set(data);
    return { ...layer, rgba: out, source: { ...layer.source } };
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const a = data[i + 3]!;
      if (a === 0) continue;
      const orig: CutRgb = { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
      const lum = luma(orig.r, orig.g, orig.b);
      let styled: CutRgb;

      if (styleId === "webtoon-cel") {
        const br = Math.min(255, Math.round(orig.r / 64) * 64);
        const bg = Math.min(255, Math.round(orig.g / 64) * 64);
        const bb = Math.min(255, Math.round(orig.b / 64) * 64);
        styled = { r: br + (br - lum) * 0.14, g: bg + (bg - lum) * 0.14, b: bb + (bb - lum) * 0.14 };
      } else if (styleId === "ink-wash") {
        const blur = sampleBlur3x3(data, width, height, x, y);
        styled = lerpRgb(INK_CHARCOAL, PAPER_WARM, Math.pow(clamp01((luma(blur.r, blur.g, blur.b) * 0.55 + lum * 0.45) / 255), 0.92));
      } else if (styleId === "watercolor") {
        const blur = sampleBlur3x3(data, width, height, x, y);
        const edge = Math.hypot(orig.r - blur.r, orig.g - blur.g, orig.b - blur.b);
        const tinted = lerpRgb(lerpRgb(lerpRgb(blur, orig, 0.35), { r: lum, g: lum, b: lum }, 0.22), COTTON_PAPER, 0.24);
        styled = lerpRgb(tinted, INK_CHARCOAL, clamp01(edge / 110) * 0.28);
      } else if (styleId === "noir-halftone") {
        const norm = clamp01(lum / 255);
        const dist = Math.hypot(((x + y) % 4) / 4 - 0.5, ((((x - y) % 4) + 4) % 4) / 4 - 0.5);
        const inkDot = norm < 0.2 ? true : norm > 0.86 ? false : dist < (1 - norm) * 0.62;
        styled = inkDot ? { r: 22, g: 22, b: 28 } : { r: 244, g: 242, b: 236 };
      } else if (styleId === "pastel-storybook") {
        styled = lerpRgb({ r: orig.r * 0.62 + 96, g: orig.g * 0.62 + 96, b: orig.b * 0.62 + 96 }, PASTEL_MIST, 0.28);
      } else {
        const ri = (y * width + Math.min(width - 1, x + 1)) * 4;
        const di = (Math.min(height - 1, y + 1) * width + x) * 4;
        const rim = clamp01(Math.hypot(lum - luma(data[ri]!, data[ri + 1]!, data[ri + 2]!), lum - luma(data[di]!, data[di + 1]!, data[di + 2]!)) / 72);
        const duo = lum < 128
          ? lerpRgb(NEON_DARK, NEON_MAGENTA, clamp01(lum / 128))
          : lerpRgb(NEON_MAGENTA, NEON_CYAN, clamp01((lum - 128) / 127));
        styled = lerpRgb(duo, x < width / 2 ? NEON_CYAN : NEON_MAGENTA, rim * 0.55);
      }
      const blended = lerpRgb(orig, styled, strength);
      out.data[i] = clampByte(blended.r);
      out.data[i + 1] = clampByte(blended.g);
      out.data[i + 2] = clampByte(blended.b);
      out.data[i + 3] = a;
    }
  }
  return { ...layer, rgba: out, source: { ...layer.source } };
}

export function applyArtStyleTransferToLayers(input: {
  readonly layers: readonly CutProductionLayer[];
  readonly styleId: CutArtStyleId;
  readonly strength?: number;
}): {
  readonly styleId: CutArtStyleId;
  readonly labelKo: string;
  readonly layers: readonly CutProductionLayer[];
  readonly summaryKo: string;
} {
  const labelKo = CUT_ART_STYLE_LABELS[input.styleId];
  if (!labelKo) throw new RangeError(`지원하지 않는 화풍 프리셋이에요: ${String(input.styleId)}`);
  const strength = clamp01(input.strength ?? 1);
  const layers = input.layers.map((layer) => applyStyleToLayer(layer, input.styleId, strength));
  return {
    styleId: input.styleId,
    labelKo,
    layers,
    summaryKo: `${labelKo} 화풍(강도 ${Math.round(strength * 100)}%)을 레이어 ${layers.length}장에 일괄 적용했어요.`,
  };
}
