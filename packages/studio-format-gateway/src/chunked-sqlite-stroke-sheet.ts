/**
 * @file chunked-sqlite-stroke-sheet.ts
 * @description 벡터 레이어의 획을 하나씩 찍어 한 장의 그림에 얹는다(36차 개정, 설계 문서 3.25절). 찍는 자리는 `chunked-sqlite-stamp-path.ts`, 끝의 모양은
 *              `chunked-sqlite-stamp-round.ts`와 `chunked-sqlite-stamp-image.ts`, 종이 질감은 `chunked-sqlite-paper-grain.ts`, 찍지 않고 채우는 펜은
 *              `chunked-sqlite-stroke-outline.ts`에 있다.
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 찍기를 쌓고 다 쌓은 획을 레이어에 얹는 코드를 정적 분석해(R1) 알아냈다. 디컴파일한 코드는 옮기지 않았고
 * 식만 자체 표현으로 적었다. CELSYS 공식 샘플(R0)에 렌더가 저장된 획 레이어로 화소까지 맞춰 보았다.
 * - 획 하나를 0~32768로 세는 판에 쌓은 다음 획의 불투명도를 곱해 레이어에 얹는다. 그래서 획이 스스로 겹쳐도 자기 불투명도를 넘지 않는다.
 * - 찍기 하나는 찍기의 불투명도까지만 진해지고, 거기까지 남은 양에 흐름을 곱한 만큼 다가간다. 겹쳐 진해지지 않는 설정은 더 진한 쪽을 남긴다.
 * - 끝 모양 그림에 밝기나 색이 있으면 화소마다 색도 쌓는다. 색은 이번 찍기가 차지하는 몫만큼 섞인다.
 * - 지우개는 레이어의 불투명도를 줄이고, 알파를 바꾸는 합성은 레이어의 불투명도를 획의 불투명도로 바꾼다.
 */

import { clipPaperGrain, type ClipPaperGrain, type ClipPaperPress } from "./chunked-sqlite-paper-grain";
import { CLIP_STAMP_TILE, CLIP_TIP_UNIT, clipTipPicture, layClipTip, type ClipTipSource } from "./chunked-sqlite-stamp-image";
import { visitClipStamps } from "./chunked-sqlite-stamp-path";
import { CLIP_STAMP_FULL, clipRoundTip, clipSoftTipProfile, layClipRoundTip, type ClipStampClip } from "./chunked-sqlite-stamp-round";
import { isClipOutlinedStroke, layClipOutline } from "./chunked-sqlite-stroke-outline";
import { clipVectorPolyline } from "./chunked-sqlite-vector-path";
import { clipVectorStrokeLine } from "./chunked-sqlite-vector-stroke";

import type { ClipBrushStamp } from "./chunked-sqlite-brush-stamp";
import type { ClipBrushPictures, ClipBrushTipImage } from "./chunked-sqlite-brush-tips";
import type { ClipBrushStyle } from "./chunked-sqlite-brush-types";
import type { ClipDrawnLimits, ClipRgb } from "./chunked-sqlite-layer-color";
import type { ClipPicture } from "./chunked-sqlite-picture";
import type { ClipVectorObject } from "./chunked-sqlite-vector-types";

/** 획을 얹는 법 가운데 일반 합성이 아닌 것(`BrushStyle.CompositeMode`). 다른 값은 일반 합성으로 얹는다. */
export const CLIP_STROKE_COMPOSITE = Object.freeze({ erase: 27, replaceAlpha: 31 });

/** 그림이 놓이는 칸(캔버스 화소). */
export interface ClipStrokeArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 획 하나를 찍은 결과. 찍을 수 없는 설정이면 `unsupported`, 남은 양이 모자라면 `over-budget`이고 둘 다 아무것도 얹지 않는다. */
export type ClipStampedStroke = "stamped" | "unsupported" | "over-budget";

/** 획 대신 얹는 그림. */
export interface ClipLaidPicture extends ClipPicture {
  /** 왼쪽 위의 자리(캔버스 화소). */
  readonly x: number;
  readonly y: number;
  /** 화소 한 변의 길이(캔버스 화소). 1보다 크면 화소를 되풀이해 늘린다. */
  readonly pixel: number;
}

/** 획을 얹어 가는 그림. */
export interface ClipStrokeSheet {
  readonly area: ClipStrokeArea;
  /** 지금까지 얹은 것(직선 알파 RGBA8). */
  readonly data: Uint8Array;
  /** 획 하나를 찍어 얹는다. */
  readonly stamp: (object: ClipVectorObject, style: ClipBrushStyle) => Promise<ClipStampedStroke>;
  /** 이미 칠해 둔 그림을 획 하나처럼 얹는다. */
  readonly lay: (picture: ClipLaidPicture, opacity: number, isEraser: boolean) => void;
}

export interface ClipStrokeSheetOptions extends ClipDrawnLimits {
  readonly brushPictures: ClipBrushPictures | null;
  /** 레이어 오프셋(캔버스 px). 획의 좌표와 종이 질감은 레이어의 왼쪽 위에서, 칠하는 조각과 화소는 캔버스의 왼쪽 위에서 센다(R1·R0). */
  readonly offsetX: number;
  readonly offsetY: number;
  /** 앞으로 더 찍을 수 있는 화소 수. 겹쳐 찍는 것도 센다. */
  readonly budget: { stampedPixels: number };
  /** 이따금 부른다(이벤트 루프 양보와 중단 확인). */
  readonly pace: () => Promise<void>;
}

/** 획을 쌓는 판의 조각. */
interface Tile {
  readonly left: number;
  readonly top: number;
  readonly cover: Uint16Array;
  /** 화소마다의 색(셋씩). 색을 쌓는 획에서만 쓴다. */
  readonly colors: Uint8Array | null;
  /** 획이 닿은 칸(캔버스 화소). 다 쌓은 뒤에 여기만 훑는다. */
  firstRow: number;
  lastRow: number;
  firstColumn: number;
  lastColumn: number;
}

/** 찍기 하나. */
interface Stamp {
  readonly x: number;
  readonly y: number;
  readonly value: ClipBrushStamp;
  readonly tip: ClipBrushTipImage | null;
}

const TILE_PIXELS = CLIP_STAMP_TILE * CLIP_STAMP_TILE;
/** 조각의 번호를 매길 때 한 줄에 두는 칸 수. 한 장에 담을 수 있는 조각보다 많다. */
const TILES_PER_ROW = 1 << 20;
/** `StyleFlag`에서 찍기가 겹쳐도 진해지지 않는 설정의 비트. */
const NO_BUILD_UP = 0x1000;
/** 채워 그리는 획을 꺾은선으로 바꿀 때 벗어나도 되는 거리(px)와 꼭짓점의 최대. */
const OUTLINE_LINE = { tolerance: 0.02, maxVertices: 1 << 18 } as const;
/** 이만큼 찍을 때마다 다른 일에 차례를 넘긴다(화소). */
const PACED_PIXELS = 4_000_000;
/** 색의 밝기를 재는 정수 무게(빨강·초록·파랑)와 그 합의 255배(R1). */
const LUMA = { r: 4_936, g: 9_687, b: 1_891, white: 4_211_070 } as const;

const levelOf = (value: number): number => Math.trunc(value * CLIP_STAMP_FULL + 0.50000001);

/** `under`를 `amount`(0~32768)만큼 `over` 쪽으로 옮긴다. */
const mixed = (under: number, over: number, amount: number): number => (over * amount + 0x4000 + under * (CLIP_STAMP_FULL - amount)) >> 15;

/** 끝 모양 그림에서 칠할 때 보는 것. */
interface TipPlate {
  readonly alpha: Uint8Array;
  /** 칠하는 화소가 모두 검정이라 획의 주색만 칠하는지. */
  readonly isDark: boolean;
}

const plates = new WeakMap<ClipPicture, TipPlate>();

function plateOf(picture: ClipPicture): TipPlate {
  const known = plates.get(picture);
  if (known !== undefined) return known;
  const { data } = picture;
  const alpha = new Uint8Array(data.length / 4);
  let isDark = true;
  for (let index = 0, at = 0; index < alpha.length; index += 1, at += 4) {
    alpha[index] = data[at + 3]!;
    if (data[at + 3]! > 0 && (data[at]! | data[at + 1]! | data[at + 2]!) !== 0) isDark = false;
  }
  const plate = { alpha, isDark };
  plates.set(picture, plate);
  return plate;
}

/** 획 하나를 쌓는 동안 바뀌지 않는 것. */
interface StrokeInk {
  readonly main: ClipRgb;
  readonly sub: ClipRgb;
  readonly hardness: number;
  readonly buildsUp: boolean;
  readonly keepsColors: boolean;
  readonly isCoverageOnly: boolean;
}

/** 화소에 `amount`(0~32768)를 쌓는다. 찍기의 불투명도 `limit`을 넘지 않는다. */
function pileUp(cover: Uint16Array, at: number, amount: number, limit: number, buildsUp: boolean): void {
  const before = cover[at]!;
  if (buildsUp) {
    if (before < limit) cover[at] = before + (((limit - before) * amount) >> 15);
    return;
  }
  const alone = (limit * amount) >> 15;
  if (alone > before) cover[at] = alone;
}

/** 화소에 색과 함께 쌓는다. */
function pileUpColor({ cover, colors }: Tile, at: number, amount: number, limit: number, buildsUp: boolean, r: number, g: number, b: number): void {
  const whole = limit * amount;
  const alone = whole >> 15;
  if (alone === 0 || colors === null) return;
  const before = cover[at]!;
  let share = CLIP_STAMP_FULL;
  if (!buildsUp) {
    if (alone <= before) return;
    cover[at] = alone;
  } else if (before === 0 || alone === CLIP_STAMP_FULL) {
    cover[at] = alone;
  } else {
    const after = before + (before < limit ? ((limit - before) * amount) >> 15 : 0);
    cover[at] = after;
    if (after !== alone) share = Math.floor(whole / after);
  }
  const c = at * 3;
  colors[c] = mixed(colors[c]!, r, share);
  colors[c + 1] = mixed(colors[c + 1]!, g, share);
  colors[c + 2] = mixed(colors[c + 2]!, b, share);
}

/** 레이어의 그림 한 화소에 색을 `amount`(0~32768)만큼 얹는다. */
function layPixel(data: Uint8Array, at: number, amount: number, r: number, g: number, b: number): void {
  const under = data[at + 3]!;
  if (amount >= CLIP_STAMP_FULL || under === 0) {
    data[at] = r;
    data[at + 1] = g;
    data[at + 2] = b;
    data[at + 3] = (amount - 1) >> 7;
    return;
  }
  let share = amount;
  if (under !== 255) {
    const whole = (amount * 255 + (CLIP_STAMP_FULL - amount) * under + 0x4000) >> 15;
    data[at + 3] = whole;
    share = Math.floor((amount * 255) / whole);
  }
  data[at] = mixed(data[at]!, r, share);
  data[at + 1] = mixed(data[at + 1]!, g, share);
  data[at + 2] = mixed(data[at + 2]!, b, share);
}

/** 레이어의 그림 한 화소의 불투명도를 `target`(0~255)으로 바꾼다. `amount`(0~32768)만큼만 옮긴다. */
function replacePixel(data: Uint8Array, at: number, amount: number, target: number, r: number, g: number, b: number): void {
  const under = data[at + 3]!;
  const kept = CLIP_STAMP_FULL - amount;
  const whole = (target * amount + kept * under + 0x4000) >> 15;
  if (target > 0 || under === 0 || kept === 0) {
    const share = under === 0 || kept === 0 ? CLIP_STAMP_FULL : Math.min(CLIP_STAMP_FULL, Math.floor((target * amount) / whole));
    data[at] = mixed(data[at]!, r, share);
    data[at + 1] = mixed(data[at + 1]!, g, share);
    data[at + 2] = mixed(data[at + 2]!, b, share);
  }
  data[at + 3] = whole;
}

export function createClipStrokeSheet(area: ClipStrokeArea, { brushPictures, offsetX, offsetY, isAliased, isCoverageOnly, budget, pace }: ClipStrokeSheetOptions): ClipStrokeSheet {
  const clip: ClipStampClip = { left: area.x, top: area.y, right: area.x + area.width, bottom: area.y + area.height };
  const data = new Uint8Array(area.width * area.height * 4);
  /** 지금 쌓는 획이 닿은 조각과, 비워 둔 판. */
  const tiles = new Map<number, Tile>();
  const spareCovers: Uint16Array[] = [];
  const spareColors: Uint8Array[] = [];
  const grains = new WeakMap<ClipBrushStyle, { readonly grain: ClipPaperGrain | null }>();
  /** 부드러운 끝의 한 줄. */
  const shades = new Uint16Array(CLIP_STAMP_TILE);
  let latest: Tile | null = null;

  const grainOf = (style: ClipBrushStyle): ClipPaperGrain | null => {
    const known = grains.get(style) ?? { grain: clipPaperGrain(style, brushPictures?.textures) };
    grains.set(style, known);
    return known.grain;
  };

  const findTile = (x: number, y: number, keepsColors: boolean): Tile => {
    if (latest !== null && x >= latest.left && x < latest.left + CLIP_STAMP_TILE && y >= latest.top && y < latest.top + CLIP_STAMP_TILE) return latest;
    const [column, row] = [Math.floor(x / CLIP_STAMP_TILE), Math.floor(y / CLIP_STAMP_TILE)];
    const key = row * TILES_PER_ROW + column;
    latest = tiles.get(key) ?? {
      left: column * CLIP_STAMP_TILE,
      top: row * CLIP_STAMP_TILE,
      cover: spareCovers.pop() ?? new Uint16Array(TILE_PIXELS),
      colors: keepsColors ? (spareColors.pop() ?? new Uint8Array(TILE_PIXELS * 3)) : null,
      firstRow: y,
      lastRow: y,
      firstColumn: x,
      lastColumn: x,
    };
    tiles.set(key, latest);
    return latest;
  };
  /** `y`줄의 `from`부터 `to`까지 칠할 조각. `to`가 조각을 벗어나면 조각의 끝까지만 칠해야 한다. */
  const tileFor = (from: number, to: number, y: number, keepsColors: boolean): Tile => {
    const tile = findTile(from, y, keepsColors);
    if (y < tile.firstRow) tile.firstRow = y;
    if (y > tile.lastRow) tile.lastRow = y;
    if (from < tile.firstColumn) tile.firstColumn = from;
    const last = Math.min(to, tile.left + CLIP_STAMP_TILE - 1);
    if (last > tile.lastColumn) tile.lastColumn = last;
    return tile;
  };

  const stampRound = ({ x, y, value }: Stamp, { hardness, buildsUp }: StrokeInk, press: ClipPaperPress | null): void => {
    const tip = clipRoundTip(x, y, value);
    if (tip === null) return;
    const [limit, flow] = [levelOf(value.opacity), levelOf(value.flow)];
    const profile = clipSoftTipProfile(tip, hardness);
    layClipRoundTip(tip, clip, (from, to, line, cover) => {
      const whole = (cover * flow) >> 15;
      if (whole === 0) return;
      for (let column = from; column <= to; ) {
        const tile = tileFor(column, to, line, false);
        const first = column;
        const last = Math.min(to, tile.left + CLIP_STAMP_TILE - 1);
        if (profile !== null) profile(first, last, line, shades);
        for (let at = (line - tile.top) * CLIP_STAMP_TILE + column - tile.left; column <= last; column += 1, at += 1) {
          let amount = profile === null ? whole : (shades[column - first]! * whole) >> 15;
          if (press !== null && amount > 0) amount = press(amount, column - offsetX, line - offsetY);
          pileUp(tile.cover, at, amount, limit, buildsUp);
        }
      }
    });
  };

  const stampPicture = ({ x, y, value }: Stamp, tip: ClipBrushTipImage, { main, sub, buildsUp, keepsColors }: StrokeInk, press: ClipPaperPress | null): void => {
    const picture = clipTipPicture(tip, value);
    const { width, height, data: pixels } = picture;
    const { alpha, isDark } = plateOf(picture);
    const [limit, flow] = [levelOf(value.opacity), levelOf(value.flow)];
    const [lastU, lastV] = [width * CLIP_TIP_UNIT - 1, height * CLIP_TIP_UNIT - 1];
    const readsColors = !isDark && (keepsColors || isCoverageOnly);
    let [hits, opaque, red, green, blue] = [0, 0, 0, 0, 0];
    const pick = (u: number, v: number): void => {
      if (u < 0 || v < 0 || u > lastU || v > lastV) return;
      const index = (v >> 15) * width + (u >> 15);
      const own = alpha[index]!;
      if (own === 0) return;
      opaque += own;
      if (!readsColors) return;
      hits += 1;
      red += pixels[index * 4]!;
      green += pixels[index * 4 + 1]!;
      blue += pixels[index * 4 + 2]!;
    };
    const pickBoth = ({ u, v, du, dv }: ClipTipSource, step: number): void => {
      pick(u + 2 * step * du, v + 2 * step * dv);
      pick(u + (2 * step + 1) * du, v + (2 * step + 1) * dv);
    };
    layClipTip(x, y, picture, value, clip, (from, to, line, upper, lower) => {
      const tile = tileFor(from, to, line, keepsColors);
      let at = (line - tile.top) * CLIP_STAMP_TILE + from - tile.left;
      if (lower === null && !readsColors && !keepsColors && press === null) {
        // 가장자리를 옅게 하지 않는 검은 끝. 만화 펜의 획이 대부분 이렇다.
        let { u, v } = upper;
        for (let column = from; column <= to; column += 1, at += 1, u += upper.du, v += upper.dv) {
          if (u < 0 || v < 0 || u > lastU || v > lastV) continue;
          const own = alpha[(v >> 15) * width + (u >> 15)]!;
          if (own > 0) pileUp(tile.cover, at, Math.floor((own * flow) / 255), limit, buildsUp);
        }
        return;
      }
      for (let column = from; column <= to; column += 1, at += 1) {
        if (!keepsColors && buildsUp && tile.cover[at]! >= limit) continue;
        opaque = 0;
        if (readsColors) [hits, red, green, blue] = [0, 0, 0, 0];
        const step = column - from;
        if (lower === null) pick(upper.u + step * upper.du, upper.v + step * upper.dv);
        else {
          pickBoth(upper, step);
          pickBoth(lower, step);
        }
        if (opaque === 0) continue;
        let amount = Math.floor((opaque * flow) / (lower === null ? 255 : 1_020));
        let [r, g, b] = [main.r, main.g, main.b];
        if (readsColors) {
          [red, green, blue] = [Math.floor(red / hits), Math.floor(green / hits), Math.floor(blue / hits)];
          if (isCoverageOnly) amount = tip.isColored ? Math.floor(((LUMA.white - red * LUMA.r - green * LUMA.g - blue * LUMA.b) * amount) / LUMA.white) : Math.floor(((255 - red) * amount) / 255);
          else if (tip.isColored) [r, g, b] = [red, green, blue];
          else {
            const light = (red * 257 + 1) >> 1;
            [r, g, b] = [mixed(main.r, sub.r, light), mixed(main.g, sub.g, light), mixed(main.b, sub.b, light)];
          }
        }
        if (press !== null && amount > 0) amount = press(amount, column - offsetX, line - offsetY);
        if (keepsColors) pileUpColor(tile, at, amount, limit, buildsUp, r, g, b);
        else pileUp(tile.cover, at, amount, limit, buildsUp);
      }
    });
  };

  /** 다 쌓은 획을 레이어의 그림에 얹고 판을 비운다. */
  const layStroke = ({ mainColor, opacity }: ClipVectorObject, compositeMode: number, press: ClipPaperPress | null): void => {
    const strength = levelOf(opacity);
    for (const { left, top, cover, colors, firstRow, lastRow, firstColumn, lastColumn } of tiles.values()) {
      for (let y = firstRow; y <= lastRow; y += 1) {
        let from = (y - top) * CLIP_STAMP_TILE + firstColumn - left;
        let at = ((y - area.y) * area.width + firstColumn - area.x) * 4;
        for (let x = firstColumn; x <= lastColumn; x += 1, from += 1, at += 4) {
          const piled = cover[from]!;
          if (piled === 0) continue;
          cover[from] = 0;
          let { r, g, b } = mainColor;
          if (colors !== null) [r, g, b] = [colors[from * 3]!, colors[from * 3 + 1]!, colors[from * 3 + 2]!];
          if (compositeMode === CLIP_STROKE_COMPOSITE.replaceAlpha) {
            const target = press === null ? strength : press(strength, x - offsetX, y - offsetY);
            replacePixel(data, at, piled, target === 0 ? 0 : (target - 1) >> 7, r, g, b);
            continue;
          }
          let amount = (piled * strength) >> 15;
          if (press !== null && amount > 0) amount = press(amount, x - offsetX, y - offsetY);
          if (amount === 0) continue;
          if (compositeMode === CLIP_STROKE_COMPOSITE.erase) data[at + 3] = ((CLIP_STAMP_FULL - amount) * data[at + 3]! + 0x4000) >> 15;
          else layPixel(data, at, amount, r, g, b);
        }
      }
      spareCovers.push(cover);
      if (colors !== null) spareColors.push(colors);
    }
    tiles.clear();
    latest = null;
  };

  /** 외곽선으로 그리는 펜도 겹쳐 칠하는 양을 문서 예산에서 센다. */
  const fillOutline = (object: ClipVectorObject, style: ClipBrushStyle): ClipStampedStroke => {
    const path = clipVectorPolyline(object, OUTLINE_LINE.tolerance, OUTLINE_LINE.maxVertices);
    const line = path === null ? null : clipVectorStrokeLine(object, path, style, object.brushSize ?? 0, OUTLINE_LINE);
    if (line === null) return "unsupported";
    const limit = new Error("outline pixel budget exceeded");
    try {
      layClipOutline({ x: line.x.map((x) => x + offsetX), y: line.y.map((y) => y + offsetY), radius: line.radius }, clip, (from, to, y) => {
        const cost = to - from + 1;
        if (cost > budget.stampedPixels) throw limit;
        budget.stampedPixels -= cost;
        for (let column = from; column <= to; ) {
          const tile = tileFor(column, to, y, false);
          const last = Math.min(to, tile.left + CLIP_STAMP_TILE - 1);
          const start = (y - tile.top) * CLIP_STAMP_TILE - tile.left;
          tile.cover.fill(CLIP_STAMP_FULL, start + column, start + last + 1);
          column = last + 1;
        }
      });
    } catch (error) {
      if (error !== limit) throw error;
      // 획은 레이어에 아직 얹지 않았다. 부분적으로 칠한 임시 조각도 버린다.
      tiles.clear();
      latest = null;
      return "over-budget";
    }
    return "stamped";
  };

  const stampedPixels = ({ x, y, value: { size, thickness } }: Stamp): number => {
    const reach = size * Math.max(1, thickness) * 1.415 + 1;
    const [across, down] = [Math.min(clip.right, x + reach) - Math.max(clip.left, x - reach), Math.min(clip.bottom, y + reach) - Math.max(clip.top, y - reach)];
    return across > 0 && down > 0 ? across * down : 0;
  };

  return {
    area,
    data,
    stamp: async (object, style) => {
      const { StyleFlag, PatternStyle, CompositeMode } = style.integers;
      if (isClipOutlinedStroke(object, style, isAliased)) {
        const result = fillOutline(object, style);
        if (result === "stamped") layStroke(object, CompositeMode, null);
        if (result !== "unsupported") return result;
      }
      const tips = brushPictures?.tips.get(PatternStyle) ?? null;
      const stamps: Stamp[] = [];
      let cost = 0;
      const isSupported = visitClipStamps(object, style, { size: object.brushSize ?? 0, tips, isAliased }, (x, y, value, tip) => {
        const stamp = { x: x + offsetX, y: y + offsetY, value, tip };
        const pixels = stampedPixels(stamp);
        if (pixels === 0) return;
        cost += pixels;
        if (cost <= budget.stampedPixels) stamps.push(stamp);
      });
      if (!isSupported) return "unsupported";
      if (cost > budget.stampedPixels) return "over-budget";
      budget.stampedPixels -= cost;
      const usesPictures = (StyleFlag & 0x10) !== 0;
      const ink: StrokeInk = {
        main: object.mainColor,
        sub: object.subColor,
        hardness: style.values.Hardness,
        buildsUp: (StyleFlag & NO_BUILD_UP) === 0,
        keepsColors: usesPictures && !isCoverageOnly && CompositeMode !== CLIP_STROKE_COMPOSITE.erase && stamps.some(({ tip }) => tip !== null && !plateOf(tip).isDark),
        isCoverageOnly,
      };
      const grain = grainOf(style);
      let painted = 0;
      for (const stamp of stamps) {
        const { value, tip } = stamp;
        const press = grain?.isPerStamp === true ? grain.press(value.textureDensity, levelOf(value.flow)) : null;
        if (tip === null) stampRound(stamp, ink, press);
        else stampPicture(stamp, tip, ink, press);
        painted += stampedPixels(stamp);
        if (painted < PACED_PIXELS) continue;
        painted = 0;
        await pace();
      }
      layStroke(object, CompositeMode, grain?.isPerStamp === false ? grain.press(style.values.TextureDensityBase, levelOf(object.opacity)) : null);
      return "stamped";
    },
    lay: ({ x, y, pixel, width, height, data: pixels }, opacity, isEraser) => {
      const strength = levelOf(opacity);
      /** 캔버스의 화소 가운데가 놓이는 그림의 칸. */
      const cellOf = (at: number, origin: number, count: number): number => Math.min(count - 1, Math.max(0, Math.floor((at + 0.5 - origin) / pixel)));
      const [right, bottom] = [Math.min(clip.right, Math.ceil(x + width * pixel)), Math.min(clip.bottom, Math.ceil(y + height * pixel))];
      for (let row = Math.max(clip.top, Math.floor(y)); row < bottom; row += 1) {
        const start = cellOf(row, y, height) * width;
        for (let column = Math.max(clip.left, Math.floor(x)); column < right; column += 1) {
          const from = (start + cellOf(column, x, width)) * 4;
          const amount = Math.round((pixels[from + 3]! * strength) / 255);
          if (amount === 0) continue;
          const at = ((row - area.y) * area.width + column - area.x) * 4;
          if (isEraser) data[at + 3] = ((CLIP_STAMP_FULL - amount) * data[at + 3]! + 0x4000) >> 15;
          else layPixel(data, at, amount, pixels[from]!, pixels[from + 1]!, pixels[from + 2]!);
        }
      }
    },
  };
}
