/**
 * 레이어 컬러와 표현색이 레이어의 색을 바꾸는 규칙(31차 개정, R1, 설계 문서 3.16절).
 *
 * CSP는 저장된 그림을 그대로 두고 캔버스에 얹을 때 색을 바꾼다. 밝기가 0인 색은 주 색, 255인 색은 보조 색, 그 사이는 두 색을 섞은 색이 된다. 폴더의
 * 레이어 컬러는 폴더를 합친 그림에 한 번 걸리고, 안의 레이어나 폴더에 클리핑한 레이어로 물려지지 않는다.
 *
 * 저장된 그림에는 표현색이 이미 들어 있다. 벡터와 글자, 채움은 그릴 때 색을 정하므로 표현색도 함께 걸어야 한다.
 */

export interface ClipRgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** 표현색 미리보기(`PreviewColorType*`). 저장된 그림을 회색이나 흑백으로 바꿔 보여 준다. */
export interface ClipPreviewColor {
  readonly mode: "gray" | "monochrome";
  readonly black: boolean;
  readonly white: boolean;
  /** 검정과 흰색 가운데 하나만 쓸 때 나머지 쪽 밝기를 투명하게 뺀다. 꺼져 있으면 모두 그 한 색으로 칠한다. */
  readonly colorToAlpha: boolean;
  /** 흑백으로 바꿀 때 레이어의 불투명도를 곱한 알파를 기준값과 견준다. */
  readonly applyOpacity: boolean;
  /** 이 밝기부터 흰색이다(1~255). */
  readonly imageThreshold: number;
  /** 이 알파부터 칠한다(1~255). */
  readonly alphaThreshold: number;
}

/** 어두운 색을 `main`, 밝은 색을 `sub`로 옮긴다. `monochrome`이면 섞지 않고 둘 가운데 하나로 바꾼다. */
export interface ClipColorMap {
  readonly main: ClipRgb;
  readonly sub: ClipRgb;
  readonly monochrome: boolean;
}

/** 색을 정하는 데 필요한 레이어의 값. */
export interface ClipColorSource {
  readonly drawColorEnabled: boolean;
  readonly drawColor: ClipRgb | null;
  readonly drawSubColor: ClipRgb | null;
  readonly expressionColor: { readonly index: number; readonly black: boolean; readonly white: boolean } | null;
  readonly previewColor: ClipPreviewColor | null;
}

const BLACK: ClipRgb = Object.freeze({ r: 0, g: 0, b: 0 });
const WHITE: ClipRgb = Object.freeze({ r: 255, g: 255, b: 255 });

const plain = (color: ClipRgb): ClipColorMap => ({ main: color, sub: color, monochrome: false });

const drawColors = ({ drawColorEnabled, drawColor, drawSubColor }: ClipColorSource): Pick<ClipColorMap, "main" | "sub"> =>
  drawColorEnabled ? { main: drawColor ?? BLACK, sub: drawSubColor ?? WHITE } : { main: BLACK, sub: WHITE };

/** 덮임 정도만 저장되는 표현색인지: 그레이나 모노크롬이고 검정과 흰색 가운데 하나만 켜져 있다. */
const isCoverageOnly = ({ expressionColor }: Pick<ClipColorSource, "expressionColor">): boolean =>
  expressionColor !== null && expressionColor.index !== 0 && expressionColor.black !== expressionColor.white;

/** 표현색 때문에 획을 그릴 때 줄어드는 것(R1). */
export interface ClipDrawnLimits {
  /** 모노크롬: 획의 가장자리를 옅게 하지 않는다. */
  readonly isAliased: boolean;
  /** 검정이나 흰색 하나만 쓴다: 화소에 색이 남지 않고 덮은 정도만 남는다. */
  readonly isCoverageOnly: boolean;
}

export function clipDrawnLimits(source: Pick<ClipColorSource, "expressionColor">): ClipDrawnLimits {
  return { isAliased: source.expressionColor?.index === 2, isCoverageOnly: isCoverageOnly(source) };
}

/** 저장된 그림과 폴더를 합친 그림에 걸 색. 레이어 컬러가 꺼져 있으면 null이다. 덮임 정도만 저장된 그림은 통째로 주 색이 된다. */
export function clipStoredColorMap(source: ClipColorSource): ClipColorMap | null {
  if (!source.drawColorEnabled) return null;
  const { main, sub } = drawColors(source);
  return isCoverageOnly(source) ? plain(main) : { main, sub, monochrome: false };
}

/** 벡터·글자·채움처럼 그릴 때 색을 정하는 레이어에 걸 색. 바꿀 것이 없으면 null이다. */
export function clipDrawnColorMap(source: ClipColorSource): ClipColorMap | null {
  const { main, sub } = drawColors(source);
  const { expressionColor, previewColor } = source;
  if (previewColor !== null) {
    if (previewColor.black && previewColor.white) return { main, sub, monochrome: previewColor.mode === "monochrome" };
    return plain(previewColor.white ? sub : main);
  }
  if (expressionColor === null || expressionColor.index === 0) return source.drawColorEnabled ? { main, sub, monochrome: false } : null;
  if (expressionColor.black && expressionColor.white) return { main, sub, monochrome: expressionColor.index === 2 };
  return plain(!source.drawColorEnabled && expressionColor.white ? WHITE : main);
}

/** 색의 밝기(0~255, 소수). */
export function clipBrightness(r: number, g: number, b: number): number {
  return Math.min(255, 0.298912 * r + 0.586611 * g + 0.114478 * b);
}

function mapBrightness(value: number, { main, sub, monochrome }: ClipColorMap): ClipRgb {
  if (monochrome) return value >= 127.5 ? sub : main;
  const level = Math.trunc(value);
  if (level === 0) return main;
  if (level === 255) return sub;
  const weight = (level * 0x101 + 1) >> 1;
  const mix = (from: number, to: number): number => (to * weight + from * (0x8000 - weight) + 0x4000) >> 15;
  return { r: mix(main.r, sub.r), g: mix(main.g, sub.g), b: mix(main.b, sub.b) };
}

/** 색 하나를 차례로 바꾼다. 안쪽(레이어 자신) 것부터 건다. */
export function mapClipColor(color: ClipRgb, maps: readonly ClipColorMap[]): ClipRgb {
  return maps.reduce((current, map) => mapBrightness(clipBrightness(current.r, current.g, current.b), map), color);
}

/** RGBA8 버퍼의 색을 그 자리에서 바꾼다. 알파는 그대로 두고, 투명한 화소는 건드리지 않는다. */
export function recolorClipPixels(rgba: Uint8Array, maps: readonly ClipColorMap[]): void {
  if (maps.length === 0) return;
  // 바뀐 색은 밝기만으로 정해지므로 밝기 256단계의 결과를 미리 만든다.
  const table = new Uint8Array(256 * 3);
  for (let level = 0; level < 256; level += 1) {
    const { r, g, b } = mapClipColor({ r: level, g: level, b: level }, maps);
    table[level * 3] = r;
    table[level * 3 + 1] = g;
    table[level * 3 + 2] = b;
  }
  for (let at = 0; at + 3 < rgba.length; at += 4) {
    if (rgba[at + 3] === 0) continue;
    const from = Math.trunc(clipBrightness(rgba[at] ?? 0, rgba[at + 1] ?? 0, rgba[at + 2] ?? 0)) * 3;
    rgba[at] = table[from] ?? 0;
    rgba[at + 1] = table[from + 1] ?? 0;
    rgba[at + 2] = table[from + 2] ?? 0;
  }
}

/**
 * 표현색 미리보기를 RGBA8 버퍼에 그 자리에서 건다. `opacityRaw`는 레이어의 불투명도(0~256)이고, 흑백으로 바꾸면서 불투명도를 쓰는 설정
 * (`applyOpacity`)이면 얹을 때는 불투명도를 다시 걸지 않는다.
 */
export function convertClipPreviewPixels(rgba: Uint8Array, preview: ClipPreviewColor, opacityRaw: number): void {
  const { black, white, imageThreshold, alphaThreshold } = preview;
  const isSplit = preview.colorToAlpha && black !== white;
  const paint = (at: number, level: number): void => {
    rgba[at] = level;
    rgba[at + 1] = level;
    rgba[at + 2] = level;
  };
  for (let at = 0; at + 3 < rgba.length; at += 4) {
    const alpha = rgba[at + 3] ?? 0;
    if (alpha === 0) continue;
    const level = Math.trunc(clipBrightness(rgba[at] ?? 0, rgba[at + 1] ?? 0, rgba[at + 2] ?? 0));
    if (preview.mode === "gray") {
      if (isSplit) {
        paint(at, white ? 255 : 0);
        rgba[at + 3] = Math.trunc((alpha * (white ? level : 255 - level)) / 255);
      } else {
        paint(at, !white ? 0 : !black ? 255 : level);
      }
      continue;
    }
    const covered = preview.applyOpacity ? (alpha * opacityRaw) >> 8 : alpha;
    if (covered < alphaThreshold) {
      paint(at, 255);
      rgba[at + 3] = 0;
      continue;
    }
    const isBright = level >= imageThreshold;
    if (isSplit) {
      paint(at, isBright ? 255 : 0);
      rgba[at + 3] = isBright === white ? 255 : 0;
    } else {
      paint(at, white && (!black || isBright) ? 255 : 0);
      rgba[at + 3] = 255;
    }
  }
}
