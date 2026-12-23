/** 획을 쌓고 얹는 정수 식(설계 문서 3.25절)을 화소마다 큰 정수로 따로 셈해, 무작위 레이어에서 모듈과 견준다. */
import { describe, expect, it } from "vitest";

import { graphWith, manual } from "../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import { seededRandom, strokeOf, strokeStyle } from "../../../../tests/corpus/formats/chunked-sqlite-stroke-fixtures";
import { clipPaperGrain } from "../chunked-sqlite-paper-grain";
import { CLIP_TIP_UNIT, clipTipPicture, layClipTip, type ClipTipSource } from "../chunked-sqlite-stamp-image";
import { visitClipStamps } from "../chunked-sqlite-stamp-path";
import { clipRoundTip, clipSoftTipProfile, layClipRoundTip } from "../chunked-sqlite-stamp-round";
import { createClipStrokeSheet, type ClipStrokeArea } from "../chunked-sqlite-stroke-sheet";

import type { ClipBrushTexture } from "../chunked-sqlite-brush-texture";
import type { ClipBrushPictures, ClipBrushTipImage } from "../chunked-sqlite-brush-tips";
import type { ClipBrushStyle } from "../chunked-sqlite-brush-types";
import type { ClipVectorObject } from "../chunked-sqlite-vector-types";

const FULL = 32_768;
/** 256화소 조각 넷의 경계에 걸친 칸. */
const AREA: ClipStrokeArea = { x: 236, y: 240, width: 44, height: 36 };
const CLIP = { left: AREA.x, top: AREA.y, right: AREA.x + AREA.width, bottom: AREA.y + AREA.height };
const ERASE = 27;
const REPLACE = 31;

type Rgb = readonly [number, number, number];
interface Scene {
  readonly pictures: ClipBrushPictures;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly isAliased: boolean;
  readonly isCoverageOnly: boolean;
}

/** 정수를 곱하고 나눈 몫(버림). */
const part = (a: number, b: number, by: number): number => Number((BigInt(a) * BigInt(b)) / BigInt(by));
const level = (value: number): number => Math.floor(value * FULL + 0.50000001);
/** `under`를 `share`만큼 `over`로 옮긴 8비트 값(반올림). */
const blend = (under: number, over: number, share: number): number => Number((BigInt(over) * BigInt(share) + BigInt(under) * BigInt(FULL - share) + BigInt(0x4000)) / BigInt(32_768));
const cellAt = (x: number, y: number): number => (y - AREA.y) * AREA.width + x - AREA.x;

/** 찍기 하나가 화소마다 덮는 정도와 색. */
type Dab = Map<number, { readonly amount: number; readonly color: Rgb }>;

function pictureDab(x: number, y: number, tip: ClipBrushTipImage, stamp: Parameters<typeof layClipTip>[3], object: ClipVectorObject, isCoverageOnly: boolean): Dab {
  const dab: Dab = new Map();
  const picture = clipTipPicture(tip, stamp);
  const { width, height, data } = picture;
  const [main, sub] = [object.mainColor, object.subColor];
  const read = ({ u, v, du, dv }: ClipTipSource, step: number): readonly number[] | null => {
    const [column, row] = [Math.floor((u + step * du) / CLIP_TIP_UNIT), Math.floor((v + step * dv) / CLIP_TIP_UNIT)];
    if (column < 0 || row < 0 || column >= width || row >= height) return null;
    const pixel = [...data.subarray((row * width + column) * 4, (row * width + column) * 4 + 4)];
    return pixel[3] === 0 ? null : pixel;
  };
  layClipTip(x, y, picture, stamp, CLIP, (from, to, line, upper, lower) => {
    for (let column = from; column <= to; column += 1) {
      const step = column - from;
      const samples = lower === null ? [read(upper, step)] : [upper, lower].flatMap((source) => [read(source, 2 * step), read(source, 2 * step + 1)]);
      const seen = samples.filter((sample) => sample !== null);
      if (seen.length === 0) continue;
      let amount = part(seen.reduce((sum, sample) => sum + sample[3]!, 0), level(stamp.flow), 255 * samples.length);
      const [r, g, b] = [0, 1, 2].map((channel) => Math.floor(seen.reduce((sum, sample) => sum + sample[channel]!, 0) / seen.length)) as [number, number, number];
      let color: Rgb = [main.r, main.g, main.b];
      if (isCoverageOnly) amount = tip.isColored ? part(4_211_070 - r * 4_936 - g * 9_687 - b * 1_891, amount, 4_211_070) : part(255 - r, amount, 255);
      else if (tip.isColored) color = [r, g, b];
      else {
        const light = Math.floor((r * 257 + 1) / 2);
        color = [blend(main.r, sub.r, light), blend(main.g, sub.g, light), blend(main.b, sub.b, light)];
      }
      dab.set(cellAt(column, line), { amount, color });
    }
  });
  return dab;
}

function roundDab(x: number, y: number, stamp: Parameters<typeof clipRoundTip>[2] & { readonly flow: number }, { mainColor }: ClipVectorObject, hardness: number): Dab {
  const dab: Dab = new Map();
  const tip = clipRoundTip(x, y, stamp);
  if (tip === null) return dab;
  const profile = clipSoftTipProfile(tip, hardness);
  const shade = new Uint16Array(1);
  layClipRoundTip(tip, CLIP, (from, to, line, cover) => {
    for (let column = from; column <= to; column += 1) {
      profile?.(column, column, line, shade);
      const amount = part(cover, level(stamp.flow), FULL);
      dab.set(cellAt(column, line), { amount: profile === null ? amount : part(shade[0]!, amount, FULL), color: [mainColor.r, mainColor.g, mainColor.b] });
    }
  });
  return dab;
}

/** 획 하나를 화소마다 쌓은 다음 레이어에 얹는다. */
function layLiteral(layer: number[][], object: ClipVectorObject, style: ClipBrushStyle, { pictures, offsetX, offsetY, isAliased, isCoverageOnly }: Scene): void {
  const pile = new Map<number, { value: number; color: Rgb }>();
  const grain = clipPaperGrain(style, pictures.textures);
  const { StyleFlag, CompositeMode, PatternStyle } = style.integers;
  const spot = (cell: number): readonly [number, number] => [(cell % AREA.width) + AREA.x - offsetX, Math.floor(cell / AREA.width) + AREA.y - offsetY];
  const tips = pictures.tips.get(PatternStyle) ?? null;
  visitClipStamps(object, style, { size: object.brushSize ?? 0, tips, isAliased }, (x, y, stamp, tip) => {
    const limit = level(stamp.opacity);
    const press = grain?.isPerStamp === true ? grain.press(stamp.textureDensity, level(stamp.flow)) : null;
    const dab = tip === null ? roundDab(x + offsetX, y + offsetY, stamp, object, style.values.Hardness) : pictureDab(x + offsetX, y + offsetY, tip, stamp, object, isCoverageOnly);
    for (const [cell, { amount, color }] of dab) {
      const pressed = press === null || amount === 0 ? amount : press(amount, ...spot(cell));
      const alone = part(limit, pressed, FULL);
      const before = pile.get(cell);
      if (alone === 0) continue;
      if (before === undefined || before.value === 0) {
        pile.set(cell, { value: alone, color });
        continue;
      }
      const value = (StyleFlag & 0x1000) !== 0 ? Math.max(before.value, alone) : alone === FULL ? FULL : before.value + part(Math.max(0, limit - before.value), pressed, FULL);
      // 이번 찍기가 차지하는 몫만큼 색이 섞인다. 더 진해지지 않는 설정은 진한 쪽의 색을 남긴다.
      const share = (StyleFlag & 0x1000) !== 0 ? (alone > before.value ? FULL : 0) : value === alone ? FULL : part(limit, pressed, value);
      pile.set(cell, { value, color: [0, 1, 2].map((channel) => blend(before.color[channel]!, color[channel]!, share)) as [number, number, number] });
    }
  });
  const strength = level(object.opacity);
  const press = grain?.isPerStamp === false ? grain.press(style.values.TextureDensityBase, strength) : null;
  for (const [cell, { value, color }] of pile) {
    const pixel = layer[cell]!;
    const under = pixel[3]!;
    if (CompositeMode === REPLACE) {
      const target = press === null ? strength : press(strength, ...spot(cell));
      const goal = target === 0 ? 0 : Math.floor((target - 1) / 128);
      const alpha = blend(under, goal, value);
      const share = under === 0 || value === FULL ? FULL : goal === 0 ? 0 : Math.min(FULL, part(goal, value, alpha));
      for (let channel = 0; channel < 3; channel += 1) pixel[channel] = blend(pixel[channel]!, color[channel]!, share);
      pixel[3] = alpha;
      continue;
    }
    let amount = part(value, strength, FULL);
    if (press !== null && amount > 0) amount = press(amount, ...spot(cell));
    if (amount === 0) continue;
    if (CompositeMode === ERASE) {
      pixel[3] = blend(under, 0, amount);
      continue;
    }
    if (under === 0 || amount === FULL) {
      layer[cell] = [...color, Math.floor((amount - 1) / 128)];
      continue;
    }
    const alpha = blend(under, 255, amount);
    for (let channel = 0; channel < 3; channel += 1) pixel[channel] = blend(pixel[channel]!, color[channel]!, under === 255 ? amount : part(amount, 255, alpha));
    pixel[3] = alpha;
  }
}

describe("createClipStrokeSheet: 정의대로 셈한 값", () => {
  const byPressure = manual({ flags: 0x11, pressureMin: 0.1, pressureGraph: graphWith(null, [[0, 0], [1, 1]]) });
  const ON = manual({ flags: 1 });

  const sceneOf = (random: () => number): Scene => {
    const tip = (id: number, kind: "검정" | "회색" | "색"): ClipBrushTipImage => {
      const [width, height] = [3 + Math.floor(random() * 9), 3 + Math.floor(random() * 9)];
      const data = new Uint8Array(width * height * 4);
      for (let at = 0; at < data.length; at += 4) {
        const alpha = random() < 0.25 ? 0 : 1 + Math.floor(random() * 255);
        const gray = Math.floor(random() * 256);
        data.set(kind === "검정" ? [0, 0, 0, alpha] : kind === "회색" ? [gray, gray, gray, alpha] : [gray, Math.floor(random() * 256), Math.floor(random() * 256), alpha], at);
      }
      return { id, width, height, data, isColored: kind === "색" };
    };
    const texture: ClipBrushTexture = { id: 7, width: 5, height: 3, alpha: Uint8Array.from({ length: 15 }, () => Math.floor(random() * 256)) };
    return {
      pictures: { tips: new Map([[1, { id: 1, order: 0, flips: 0, images: [tip(1, "검정"), tip(2, "검정")] }], [2, { id: 2, order: 0, flips: 0, images: [tip(3, "회색"), tip(4, "검정")] }], [3, { id: 3, order: 0, flips: 0, images: [tip(5, "색")] }]]), textures: new Map([[7, texture]]) },
      offsetX: Math.floor(random() * 40) - 20,
      offsetY: Math.floor(random() * 40) - 20,
      isAliased: random() < 0.15,
      isCoverageOnly: random() < 0.25,
    };
  };

  it.each([1, 2, 3, 4, 5, 6])("무작위 레이어 묶음 %s", async (seed) => {
    const random = seededRandom(seed * 101);
    let painted = 0;
    for (let round = 0; round < 25; round += 1) {
      const scene = sceneOf(random);
      const chance = (share: number): boolean => random() < share;
      const color = () => ({ r: Math.floor(random() * 256), g: Math.floor(random() * 256), b: Math.floor(random() * 256) });
      const sheet = createClipStrokeSheet(AREA, { brushPictures: scene.pictures, ...scene, budget: { stampedPixels: 1e9 }, pace: async () => {} });
      const layer = Array.from({ length: AREA.width * AREA.height }, () => [0, 0, 0, 0]);
      for (let index = 0; index < 4; index += 1) {
        const usesTip = chance(0.6);
        const place = () => ({ x: AREA.x - scene.offsetX + random() * AREA.width, y: AREA.y - scene.offsetY + random() * AREA.height, pressure: random(), stampOffset: random() * 3, tipCounter: Math.floor(random() * 4), randomState: Math.floor(random() * 2 ** 32) });
        const object = strokeOf([place(), place(), place()], { brushSize: 2 + random() * 7, mainColor: color(), subColor: color(), opacity: chance(0.3) ? 1 : chance(0.2) ? random() * 0.02 : random() });
        const textured = chance(0.4) ? 0x101 | (chance(0.5) ? 0x10 : 0) : 0;
        const style = strokeStyle(
          {
            StyleFlag: (usesTip ? 0x10 : 0) | (chance(0.3) ? 0x1000 : 0),
            PatternStyle: 1 + Math.floor(random() * 3),
            AntiAlias: Math.floor(random() * 4),
            AutoIntervalType: 0,
            RotationEffector: chance(0.5) ? 0x81 : 0,
            CompositeMode: index === 0 ? 0 : [0, 0, ERASE, REPLACE][Math.floor(random() * 4)]!,
            TextureFlag: textured,
            TexturePattern: 7,
            TextureComposite: Math.floor(random() * 4),
          },
          { IntervalBase: 0.25 + random() * 0.3, Hardness: chance(0.6) ? 1 : random(), FlowBase: 0.1 + random() * 0.9, RotationRandom: 1, TextureDensityBase: random(), TextureScale: 1 },
          { IntervalEffector: ON, FlowEffector: chance(0.5) ? ON : byPressure, OpacityEffector: chance(0.5) ? ON : byPressure },
        );
        expect(await sheet.stamp(object, style)).toBe("stamped");
        layLiteral(layer, object, style, scene);
      }
      const expected = layer.flat();
      const differs = expected.findIndex((value, at) => value !== sheet.data[at]);
      expect(differs === -1 ? null : { round, pixel: Math.floor(differs / 4), mine: [...sheet.data.subarray(differs - (differs % 4), differs - (differs % 4) + 4)], expected: expected.slice(differs - (differs % 4), differs - (differs % 4) + 4) }).toBeNull();
      painted += sheet.data.filter((value, at) => at % 4 === 3 && value > 0).length;
    }
    expect(painted).toBeGreaterThan(8_000);
  });
});
