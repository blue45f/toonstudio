/**
 * 초보자 노-러닝커브 빠른 만화 연출 엔진:
 * 1) 원클릭 컬러 -> 흑백 스크린톤 망점 변환 프리셋 및 순수 픽셀 하프톤 엔진
 * 2) 만화 감정 기호 스탬프(땀방울 · 화남 · 물음표 · 느낌표 · 반짝임 · 집중선) 벡터 세트
 */

export type MonochromeScreentonePresetId =
  | "print-60lpi"
  | "webtoon-soft"
  | "ink-high-contrast";

export interface MonochromeScreentonePreset {
  readonly id: MonochromeScreentonePresetId;
  readonly label: string;
  readonly summary: string;
  readonly keywords: readonly string[];
  readonly lpi: number;
  readonly angleDeg: number;
  readonly contrast: number;
  readonly gamma: number;
  readonly dotSpacingPx: number;
  readonly maxDotRadiusPx: number;
}

export const MONOCHROME_SCREENTONE_CONVERSION_PRESETS: readonly MonochromeScreentonePreset[] =
  Object.freeze([
    {
      id: "print-60lpi",
      label: "인쇄 60선 흑백 망점 변환",
      summary: "단행본·모아레 억제 표준 45도 하프톤",
      keywords: ["흑백", "망점", "변환", "스크린톤", "인쇄", "60선"],
      lpi: 60,
      angleDeg: 45,
      contrast: 1.25,
      gamma: 1.0,
      dotSpacingPx: 6,
      maxDotRadiusPx: 2.6,
    },
    {
      id: "webtoon-soft",
      label: "웹툰 45선 부드러운 망점 변환",
      summary: "모바일 가독성을 지킨 회색조 톤 변환",
      keywords: ["흑백", "망점", "변환", "웹툰", "45선", "부드러운"],
      lpi: 45,
      angleDeg: 45,
      contrast: 1.15,
      gamma: 1.08,
      dotSpacingPx: 8,
      maxDotRadiusPx: 3.3,
    },
    {
      id: "ink-high-contrast",
      label: "극화체 고대비 잉크 망점 변환",
      summary: "명암 대비를 강조한 강렬한 흑백 마감",
      keywords: ["흑백", "망점", "고대비", "극화", "잉크", "30도"],
      lpi: 50,
      angleDeg: 30,
      contrast: 1.5,
      gamma: 0.9,
      dotSpacingPx: 7,
      maxDotRadiusPx: 3.1,
    },
  ]);

const PRESET_MAP = new Map<MonochromeScreentonePresetId, MonochromeScreentonePreset>(
  MONOCHROME_SCREENTONE_CONVERSION_PRESETS.map((preset) => [preset.id, preset]),
);

function clampByte(value: number): number {
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

/**
 * RGBA 컬러 픽셀 버퍼를 선택한 망점 프리셋의 순수 흑백(0 또는 255) 하프톤 스크린톤으로 변환한다.
 * 알파 채널은 그대로 보존해 투명 배경 위 인물/소품 레이어에도 바로 적용할 수 있다.
 */
export function convertRgbaToMonochromeScreentone(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  presetId: MonochromeScreentonePresetId = "print-60lpi",
): Uint8ClampedArray {
  const safeW = Math.max(0, Math.floor(width));
  const safeH = Math.max(0, Math.floor(height));
  const expectedLength = safeW * safeH * 4;
  if (rgba.length < expectedLength || safeW === 0 || safeH === 0) {
    return new Uint8ClampedArray(rgba);
  }

  const preset = PRESET_MAP.get(presetId) ?? MONOCHROME_SCREENTONE_CONVERSION_PRESETS[0]!;
  const out = new Uint8ClampedArray(expectedLength);
  const rad = (preset.angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cell = preset.dotSpacingPx;
  const halfCell = cell * 0.5;

  for (let y = 0; y < safeH; y += 1) {
    for (let x = 0; x < safeW; x += 1) {
      const idx = (y * safeW + x) * 4;
      const alpha = rgba[idx + 3] ?? 255;
      if (alpha === 0) {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
        continue;
      }

      const lumaRaw =
        0.299 * (rgba[idx] ?? 0) +
        0.587 * (rgba[idx + 1] ?? 0) +
        0.114 * (rgba[idx + 2] ?? 0);
      const gammaNorm = Math.pow(Math.max(0, Math.min(1, lumaRaw / 255)), preset.gamma);
      const contrasted = clampByte((gammaNorm * 255 - 128) * preset.contrast + 128);
      const darkness = 1 - contrasted / 255;

      const rx = x * cos - y * sin;
      const ry = x * sin + y * cos;
      const modX = ((rx % cell) + cell) % cell - halfCell;
      const modY = ((ry % cell) + cell) % cell - halfCell;
      const dist = Math.hypot(modX, modY);
      const radius = Math.sqrt(Math.max(0, Math.min(1, darkness))) * preset.maxDotRadiusPx;

      const ink = darkness > 0.92 ? 0 : darkness < 0.04 ? 255 : dist <= radius ? 0 : 255;
      out[idx] = ink;
      out[idx + 1] = ink;
      out[idx + 2] = ink;
      out[idx + 3] = alpha;
    }
  }
  return out;
}

/**
 * 선택한 흑백 망점 변환 프리셋을 캔버스에 바로 얹을 수 있는 벡터 스크린톤 SVG로 생성한다.
 */
export function buildMonochromeScreentoneOverlaySvg(
  presetId: MonochromeScreentonePresetId,
  width = 480,
  height = 640,
): string {
  const preset = PRESET_MAP.get(presetId) ?? MONOCHROME_SCREENTONE_CONVERSION_PRESETS[0]!;
  const tile = Math.max(8, Math.round(preset.dotSpacingPx * 1.8));
  const dotR = Number((preset.maxDotRadiusPx * 0.56).toFixed(2));
  const cx = Number((tile / 2).toFixed(2));
  const patternId = `mono-tone-${preset.id}`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<defs>`,
    `<pattern id="${patternId}" width="${tile}" height="${tile}" patternUnits="userSpaceOnUse" patternTransform="rotate(${preset.angleDeg})">`,
    `<circle cx="${cx}" cy="${cx}" r="${dotR}" fill="#111111" fill-opacity="0.72" />`,
    `</pattern>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="url(#${patternId})" />`,
    `</svg>`,
  ].join("");
}

export type ComicExpressionStampId =
  | "sweat-drop"
  | "anger-vein"
  | "question-mark"
  | "exclamation-double"
  | "sparkle-bloom"
  | "focus-burst";

export interface ComicExpressionStamp {
  readonly id: ComicExpressionStampId;
  readonly label: string;
  readonly shortLabel: string;
  readonly keywords: readonly string[];
  readonly width: number;
  readonly height: number;
  readonly svg: string;
}

function wrapStampSvg(width: number, height: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">${body}</svg>`;
}

function buildRadialFocusLines(): string {
  const cx = 120;
  const cy = 120;
  const lines: string[] = [];
  const count = 24;
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    const innerR = i % 2 === 0 ? 52 : 66;
    const outerR = 114;
    const x1 = (cx + Math.cos(angle) * innerR).toFixed(1);
    const y1 = (cy + Math.sin(angle) * innerR).toFixed(1);
    const x2 = (cx + Math.cos(angle) * outerR).toFixed(1);
    const y2 = (cy + Math.sin(angle) * outerR).toFixed(1);
    const strokeWidth = i % 3 === 0 ? 4.2 : 2.2;
    lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#141414" stroke-width="${strokeWidth}" stroke-linecap="round"/>`);
  }
  return lines.join("");
}

export const COMIC_EXPRESSION_STAMPS: readonly ComicExpressionStamp[] = Object.freeze([
  {
    id: "sweat-drop",
    label: "당황 땀방울",
    shortLabel: "땀방울",
    keywords: ["땀", "땀방울", "당황", "긴장", "식은땀", "스탬프"],
    width: 96,
    height: 120,
    svg: wrapStampSvg(
      96,
      120,
      `<path d="M48 12C48 12 80 54 80 78C80 96.778 65.673 110 48 110C30.327 110 16 96.778 16 78C16 54 48 12 48 12Z" fill="#DCEEFF" stroke="#141414" stroke-width="5" stroke-linejoin="round"/><path d="M36 62C33 70 33 82 40 91" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/>`,
    ),
  },
  {
    id: "anger-vein",
    label: "욱함 · 화남 마크",
    shortLabel: "화남",
    keywords: ["화남", "분노", "짜증", "핏줄", "욱", "스탬프"],
    width: 120,
    height: 120,
    svg: wrapStampSvg(
      120,
      120,
      `<path d="M22 46C38 46 46 38 46 22M98 46C82 46 74 38 74 22M22 74C38 74 46 82 46 98M98 74C82 74 74 82 74 98" stroke="#D92D20" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`,
    ),
  },
  {
    id: "question-mark",
    label: "어리둥절 물음표",
    shortLabel: "물음표",
    keywords: ["물음표", "의문", "갸웃", "?", "스탬프"],
    width: 110,
    height: 130,
    svg: wrapStampSvg(
      110,
      130,
      `<path d="M36 42C36 27 47 18 60 18C74 18 84 28 84 41C84 54 71 60 61 67C55 71 54 77 54 84" stroke="#141414" stroke-width="11" stroke-linecap="round"/><circle cx="54" cy="108" r="7.5" fill="#141414"/>`,
    ),
  },
  {
    id: "exclamation-double",
    label: "충격 · 놀람 느낌표",
    shortLabel: "느낌표",
    keywords: ["느낌표", "놀람", "충격", "깜짝", "!!", "스탬프"],
    width: 120,
    height: 130,
    svg: wrapStampSvg(
      120,
      130,
      `<path d="M40 18L34 80M82 18L76 80" stroke="#141414" stroke-width="12" stroke-linecap="round"/><circle cx="33" cy="106" r="8" fill="#141414"/><circle cx="75" cy="106" r="8" fill="#141414"/>`,
    ),
  },
  {
    id: "sparkle-bloom",
    label: "설렘 · 감동 반짝임",
    shortLabel: "반짝임",
    keywords: ["반짝임", "설렘", "감동", "빛", "스탬프"],
    width: 120,
    height: 120,
    svg: wrapStampSvg(
      120,
      120,
      `<path d="M56 14L64 46L96 54L64 62L56 94L48 62L16 54L48 46Z" fill="#FFE89E" stroke="#141414" stroke-width="4" stroke-linejoin="round"/><path d="M92 78L96 90L108 94L96 98L92 110L88 98L76 94L88 90Z" fill="#FFFFFF" stroke="#141414" stroke-width="3.5" stroke-linejoin="round"/>`,
    ),
  },
  {
    id: "focus-burst",
    label: "원클릭 집중선 세트",
    shortLabel: "집중선",
    keywords: ["집중선", "강조", "액션", "충격선", "효과선", "스탬프"],
    width: 240,
    height: 240,
    svg: wrapStampSvg(240, 240, buildRadialFocusLines()),
  },
]);

export function filterMonochromeScreentonePresets(
  query?: string,
): readonly MonochromeScreentonePreset[] {
  const q = query?.trim().toLowerCase() ?? "";
  if (!q) return MONOCHROME_SCREENTONE_CONVERSION_PRESETS;
  return MONOCHROME_SCREENTONE_CONVERSION_PRESETS.filter(
    (preset) =>
      preset.label.toLowerCase().includes(q) ||
      preset.summary.toLowerCase().includes(q) ||
      preset.keywords.some((kw) => kw.toLowerCase().includes(q)),
  );
}

export function filterComicExpressionStamps(
  query?: string,
): readonly ComicExpressionStamp[] {
  const q = query?.trim().toLowerCase() ?? "";
  if (!q) return COMIC_EXPRESSION_STAMPS;
  return COMIC_EXPRESSION_STAMPS.filter(
    (stamp) =>
      stamp.label.toLowerCase().includes(q) ||
      stamp.shortLabel.toLowerCase().includes(q) ||
      stamp.keywords.some((kw) => kw.toLowerCase().includes(q)),
  );
}
