/**
 * @file chunked-sqlite-tone-paint.ts
 * @description 레이어 효과 '톤'을 CLIP STUDIO PAINT 5.1.5(macOS)가 거는 식대로 그림에 건다(32차 개정, 설계 문서 3.21절).
 *
 * 톤을 걸면 그림의 화소는 검정, 흰색, 투명 셋 가운데 하나가 된다. CSP는 레이어의 그림 대신 이것을 얹는다. 레이어 컬러와 표현색 미리보기, 불투명도와 합성 모드는
 * 톤을 건 그림에 걸리고, 테두리 효과는 톤을 걸기 전의 그림에 두른다. 농도는 셋 가운데 하나로 정한다.
 *
 * - 그림의 색: 진한 만큼 검은 점을 찍고, 점 사이는 불투명한 만큼 흰색으로 채운다. 불투명한 회색은 흰 바탕의 검은 망점이 된다.
 * - 그림의 밝기: 검은 점만 찍고 사이는 비워 둔다.
 * - 정해 둔 값: 그림이 있는 곳에 크기가 같은 점을 찍는다.
 *
 * CSP는 톤을 화면에 줄여 보일 때 점 대신 회색을 쓴다. 이 모듈은 100%로 볼 때와 내보낼 때의 그림만 만든다.
 */
import { CLIP_TONE_NOISE_SHAPE, createClipToneNoise } from "./chunked-sqlite-tone-noise";
import { CLIP_TONE_LEVELS, createClipToneLattice, type ClipToneScreen } from "./chunked-sqlite-tone-screen";

import type { ClipExtent, ClipLayer } from "./chunked-sqlite-document-types";

/** 레이어에 걸 톤. */
export interface ClipTone {
  readonly screen: ClipToneScreen;
  /** 농도를 가져오는 곳. 정해 둔 값은 %다. */
  readonly density: "color" | "brightness" | { readonly percent: number };
  /** 망점의 격자가 시작하는 캔버스의 자리(px). */
  readonly origin: { readonly x: number; readonly y: number };
  /** 포스터화의 표: 어두운 정도(0~255)를 농도(0~255)로 바꾼다. 포스터화하지 않으면 null이다. */
  readonly posterize: Uint8Array | null;
  /** 톤의 농도에 넣을 레이어의 불투명도(0~1). 넣고 나면 톤을 건 그림은 불투명하게 얹는다. 넣지 않는 톤이면 1이다. */
  readonly opacity: number;
}

/** 톤을 걸 그림(RGBA8, 직선 알파). */
export interface ClipToneSource {
  /** 그림이 놓이는 캔버스의 칸. */
  readonly extent: ClipExtent;
  readonly data: Uint8Array;
  /** 톤보다 먼저 거는 마스크(화소마다 하나). */
  readonly mask?: Uint8Array;
}

/** 쉴지 확인하는 간격(줄). */
const PACED_ROWS = 64;
const OPAQUE = 255;
/** 화소에 칠할 것. 비우는 곳은 −1이다. */
const [BLACK, WHITE, EMPTY] = [0, 255, -1];

const clamp = (value: number, highest: number): number => Math.min(highest, Math.max(0, value));

type ToneSettings = NonNullable<NonNullable<ClipLayer["effects"]>["tone"]>;

/** 밝기 문턱보다 어두운 곳에 그 농도를 쓰고, 여럿이 맞으면 가장 진한 것을 쓴다. 가장 밝은 곳은 늘 비고, 가장 어두운 곳은 늘 가득 찬다. */
function posterizeTable({ posterize }: ToneSettings): Uint8Array | null {
  if (posterize?.enabled !== true) return null;
  const table = new Uint8Array(256);
  for (const { threshold, density } of posterize.levels) {
    const depth = Math.floor((clamp(density, 100) * 0xffff_ffff) / 100 / 0x100_0000);
    for (let dark = Math.max(0, 256 - threshold); dark < 256; dark += 1) table[dark] = Math.max(table[dark]!, depth);
  }
  table[0] = 0;
  table[OPAQUE] = OPAQUE;
  return table;
}

/** 레이어에 걸 톤. 톤이 꺼져 있거나 망점의 간격을 정할 수 없으면 null이다. */
export function clipLayerTone({ effects, placement, opacity }: Pick<ClipLayer, "effects" | "placement" | "opacity">): ClipTone | null {
  const tone = effects?.tone ?? null;
  if (tone?.enabled !== true) return null;
  const screen = tone.dotShape === CLIP_TONE_NOISE_SHAPE ? createClipToneNoise(tone) : createClipToneLattice(tone);
  if (screen === null) return null;
  return {
    screen,
    density: tone.densitySource === 2 ? { percent: clamp(tone.fixedDensity, 100) } : tone.densitySource === 1 ? "brightness" : "color",
    origin: { x: placement.layerOffsetX + placement.renderOffsetX + tone.offset.x, y: placement.layerOffsetY + placement.renderOffsetY + tone.offset.y },
    posterize: posterizeTable(tone),
    opacity: tone.reflectLayerOpacity === true ? opacity : 1,
  };
}

/** 톤을 건 그림이 톤을 걸기 전 그림의 모양을 채우는 비율. 그림에서 농도를 가져오면 자리마다 달라, 모두 채우는 것으로 본다. */
export function clipToneShare({ density, opacity }: ClipTone): number {
  return typeof density === "string" ? opacity : (density.percent / 100) * opacity;
}

/** 색의 농도(0~4096). CSP는 밝기의 무게를 파랑부터 거꾸로 건다. S1도 CSP의 출력에서 같은 무게를 쟀다. */
const densityOf = (r: number, g: number, b: number): number => CLIP_TONE_LEVELS - Math.floor(((28 * r + 77 * g + 151 * b) * 16) / OPAQUE);
/** 포스터화할 때 보는 어두운 정도(0~255). */
const darknessOf = (r: number, g: number, b: number): number => OPAQUE - Math.min(OPAQUE, Math.trunc(0.298912 * r + 0.586611 * g + 0.114478 * b));

/** 그림에 톤을 건 새 그림. */
export async function paintClipTone({ screen, density, origin, posterize, opacity }: ClipTone, { extent, data, mask }: ClipToneSource, pace: () => Promise<void>): Promise<Uint8Array> {
  const { width, height } = extent;
  const painted = new Uint8Array(data.length);
  /** 농도에 곱할 불투명도(0~256). */
  const share = Math.round(opacity * 256);
  const percent = typeof density === "string" ? null : density.percent;
  /** 정해 둔 농도는 어디서나 같은 점이다. 톤보다 먼저 거는 마스크가 있으면 마스크만큼 옅은 검정으로 보고 찍는다. */
  const isEven = percent !== null && mask === undefined;
  const values = isEven ? screen.dots(Math.floor((percent * share) / 256)) : screen.thresholds();
  const levels = new Int16Array(width);
  const even = percent === null ? null : Math.trunc((percent * OPAQUE) / 100);

  /** 문턱이 `level`인 화소에 칠할 것. */
  const inkAt = (at: number, stored: number, level: number): number => {
    const r = data[at]!;
    const g = data[at + 1]!;
    const b = data[at + 2]!;
    let alpha = mask === undefined ? stored : Math.round(((even ?? stored) * mask[at / 4]!) / OPAQUE);
    let amount = even === null ? densityOf(r, g, b) : CLIP_TONE_LEVELS;
    if (posterize !== null) {
      const dark = even === null ? darknessOf(r, g, b) : OPAQUE;
      if (density === "color") {
        const gray = OPAQUE - posterize[dark]!;
        alpha = posterize[alpha]!;
        amount = densityOf(gray, gray, gray);
      } else {
        alpha = posterize[Math.trunc((dark * alpha) / OPAQUE)]!;
        amount = CLIP_TONE_LEVELS;
      }
    }
    alpha = (alpha * 257 * share) >> 16;
    if (alpha === 0) return EMPTY;
    if (amount * alpha === CLIP_TONE_LEVELS * OPAQUE || level < Math.floor((amount * alpha) / OPAQUE)) return BLACK;
    return density === "color" && (alpha === OPAQUE || level < Math.floor((alpha * CLIP_TONE_LEVELS) / OPAQUE)) ? WHITE : EMPTY;
  };

  for (let row = 0; row < height; row += 1) {
    if (row % PACED_ROWS === 0) await pace();
    values.readRow(extent.x - origin.x, extent.y + row - origin.y, levels);
    for (let column = 0; column < width; column += 1) {
      const at = (row * width + column) * 4;
      const level = levels[column]!;
      const stored = data[at + 3]!;
      const ink = stored === 0 ? EMPTY : isEven ? (level === 1 ? BLACK : EMPTY) : inkAt(at, stored, level);
      if (ink === EMPTY) continue;
      painted[at] = ink;
      painted[at + 1] = ink;
      painted[at + 2] = ink;
      painted[at + 3] = OPAQUE;
    }
  }
  return painted;
}
