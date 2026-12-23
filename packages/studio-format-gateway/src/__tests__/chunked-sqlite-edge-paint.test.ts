/** 레이어 효과 '테두리'를 두르는 식. 빠르게 두르는 함수를, 화소마다 무늬 전체를 찍는 느린 식과 견준다. */
import { describe, expect, it } from "vitest";

import { CLIP_EDGE_MAX_WIDTH, clipLayerEdge, paintClipEdge, type ClipAlphaPicture } from "../chunked-sqlite-edge-paint";

import type { ClipLayer } from "../chunked-sqlite-document";
import type { ClipLayerEffects } from "../chunked-sqlite-effect-types";
import type { ClipPreviewColor } from "../chunked-sqlite-layer-color";

const pace = async (): Promise<void> => {};

type Stamp = (dx: number, dy: number) => (alpha: number) => number;

/** CSP가 둘레를 두르는 무늬. 바깥쪽 반지름은 `width + 0.5`이고 마지막 1px에서 옅어진다. */
function outlineReference(width: number, scale: number): { readonly reach: number; readonly at: Stamp } {
  const radius = (width + 0.5) * scale;
  const reach = Math.ceil(radius);
  const inner = Math.min(1, radius);
  const strength = Math.min(1, width - 0.5);
  const byte = (share: number): number => Math.floor(share * 65_535) >> 8;
  return {
    reach,
    at: (dx, dy) => {
      const distance = Math.hypot(dx, dy);
      const [least, most] = [Math.min(Math.abs(dx), Math.abs(dy)), Math.max(Math.abs(dx), Math.abs(dy))];
      // 정수로 그린 원의 안쪽.
      if (most > reach || (least > 0 && (least - 1) ** 2 + most * (most - 1) > reach * reach + 1)) return () => 0;
      const low = distance <= radius ? 255 : distance < radius + 1 ? byte(radius + 1 - distance) : 0;
      const high = strength <= 0 || distance >= radius ? 0 : distance <= radius - inner ? byte(strength) : byte((1 - (distance - (radius - inner)) / inner) * strength);
      return (alpha) => Math.floor((low * alpha + high * (255 - alpha)) / 255);
    },
  };
}

/** CSP가 불투명도를 따라 두르는 무늬(100%로 볼 때의 굵기를 배율에 맞춘 것). */
function opacityReference(width: number, scale: number): { readonly reach: number; readonly at: Stamp } {
  const radius = (width - 0.5) * scale + 1;
  return {
    reach: Math.max(0, Math.ceil(radius - 1)),
    at: (dx, dy) => {
      const distance = Math.hypot(dx, dy);
      const weight = distance <= radius - 1 ? 255 : distance < radius ? Math.floor((radius - distance) * 255) : 0;
      return (alpha) => Math.floor((weight * alpha + 127) / 255);
    },
  };
}

/** 화소마다 무늬 전체를 찍어 가장 진한 값을 남긴다. 그림보다 사방으로 `reach`만큼 넓다. */
function paintSlowly({ width, height, data }: ClipAlphaPicture, { reach, at }: { readonly reach: number; readonly at: Stamp }): readonly number[] {
  const across = width + 2 * reach;
  const out = new Array<number>(across * (height + 2 * reach)).fill(0);
  for (let dy = -reach; dy <= reach; dy += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      const value = at(dx, dy);
      data.forEach((alpha, index) => {
        if (alpha === 0) return;
        const to = (Math.floor(index / width) + reach + dy) * across + (index % width) + reach + dx;
        out[to] = Math.max(out[to]!, value(alpha));
      });
    }
  }
  return out;
}

/** 두른 테두리를 `paintSlowly`와 같은 크기의 그림에 놓는다. */
async function paintWhole(source: ClipAlphaPicture, edge: Parameters<typeof paintClipEdge>[1], scale: number, reach: number): Promise<readonly number[]> {
  const across = source.width + 2 * reach;
  const out = new Array<number>(across * (source.height + 2 * reach)).fill(0);
  const painted = await paintClipEdge(source, edge, scale, pace);
  painted?.data.forEach((value, index) => {
    const x = painted.x + (index % painted.width) + reach;
    const y = painted.y + Math.floor(index / painted.width) + reach;
    out[y * across + x] = value;
  });
  return out;
}

/** 씨앗이 같으면 늘 같은 그림. */
function pictureOf(width: number, height: number, seed: number, valueOf: (roll: number, next: () => number) => number): ClipAlphaPicture {
  let state = seed;
  const next = (): number => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
  return { width, height, data: Uint8Array.from({ length: width * height }, () => valueOf(next(), next)) };
}

const PICTURES = {
  "드문드문 놓인 옅은 점": pictureOf(17, 13, 3, (roll, next) => (roll < 0.06 ? Math.ceil(next() * 255) : 0)),
  "옅은 얼룩": pictureOf(17, 13, 5, (roll, next) => (roll < 0.6 ? Math.floor(next() * 254) : 0)),
  "구멍 난 덩어리": pictureOf(17, 13, 7, (roll) => (roll < 0.55 ? 255 : roll < 0.7 ? 120 : 0)),
} as const;

describe("paintClipEdge", () => {
  const cases = Object.entries(PICTURES).flatMap(([name, picture]) =>
    ([[0, 1], [0.4, 1], [1, 1], [1.2, 1], [1.5, 1], [2, 1], [5.9, 1], [1, 0.25], [2, 0.3], [8, 0.25], [13.2, 0.5], [3, 2.84]] as const).map(([width, scale]) => ({ name, picture, width, scale })),
  );

  it.each(cases)("둘레를 두른 결과가 화소마다 무늬를 찍은 것과 같다: $name, 굵기 $width, 배율 $scale", async ({ picture, width, scale }) => {
    const reference = outlineReference(width, scale);
    const expected = paintSlowly(picture, reference);
    expect(await paintWhole(picture, { width, followsOpacity: false, isAliased: false }, scale, reference.reach)).toEqual(expected);
    expect(await paintWhole(picture, { width, followsOpacity: false, isAliased: true }, scale, reference.reach)).toEqual(expected.map((value) => (value >= 128 ? 255 : 0)));
  });

  it.each(cases)("불투명도를 따라 두른 결과가 화소마다 무늬를 찍은 것과 같다: $name, 굵기 $width, 배율 $scale", async ({ picture, width, scale }) => {
    const reference = opacityReference(width, scale);
    // 반지름이 화소 하나에 못 미치면 테두리가 없다.
    const expected = reference.reach === 0 ? picture.data.length : paintSlowly(picture, reference);
    const painted = await paintWhole(picture, { width, followsOpacity: true, isAliased: false }, scale, reference.reach);
    if (reference.reach === 0) expect(painted.every((value) => value === 0)).toBe(true);
    else expect(painted).toEqual(expected);
  });

  const dot: ClipAlphaPicture = { width: 1, height: 1, data: Uint8Array.of(255) };

  it.each([24.5, 37.5, 52.5, 72.5])("굵은 테두리도 정수로 그린 원으로 자른다: 굵기 %d", async (width) => {
    const reference = outlineReference(width, 1);
    expect(await paintWhole(dot, { width, followsOpacity: false, isAliased: false }, 1, reference.reach)).toEqual(paintSlowly(dot, reference));
  });

  it("큰 반지름에서는 정수로 그린 원 밖의 값을 남기지 않는다", async () => {
    const reference = outlineReference(29.5, 1);
    const painted = await paintWhole(dot, { width: 29.5, followsOpacity: false, isAliased: false }, 1, reference.reach);
    expect(painted).toEqual(paintSlowly(dot, reference));
    // (7, 30)은 가운데에서 30.8px이라 식만 보면 옅게 칠해지지만 원 밖이다.
    expect(painted[0 * 61 + 30 + 7]).toBe(0);
    expect(painted[0 * 61 + 30 + 6]).toBeGreaterThan(0);
  });

  it("곧은 가장자리에서 테두리의 바깥은 둘레를 두르면 굵기 + 0.5px, 불투명도를 따르면 굵기 − 0.5px 떨어진다", async () => {
    // 왼쪽 네 칸은 불투명하고 다섯째 칸은 `alpha`만큼 덮인 세로로 긴 그림. 가운데 줄에서 다섯째 칸 바깥을 칠한 넓이를 잰다.
    const outside = async (alpha: number, followsOpacity: boolean, scale = 1): Promise<number> => {
      const tall: ClipAlphaPicture = { width: 5, height: 61, data: Uint8Array.from({ length: 5 * 61 }, (_value, index) => (index % 5 === 4 ? alpha : 255)) };
      const painted = (await paintClipEdge(tall, { width: 8, followsOpacity, isAliased: false }, scale, pace))!;
      const start = (30 - painted.y) * painted.width;
      return painted.data.subarray(start + 5 - painted.x, start + painted.width).reduce((sum, value) => sum + value / 255, 0);
    };
    expect(await outside(255, false)).toBeCloseTo(8.5, 1);
    expect(await outside(255, false, 2)).toBeCloseTo(17, 1);
    // 가장자리의 화소가 절반만 덮였으면 테두리도 그만큼 안쪽에 온다.
    expect(await outside(128, false)).toBeCloseTo(8, 1);
    expect(await outside(255, true)).toBeCloseTo(7.5, 1);
    expect(await outside(255, true, 2)).toBeCloseTo(15, 1);
  });

  it("그림의 여백과 상관없이, 칠한 곳을 감싼 네모를 반지름만큼 넓힌 그림을 준다", async () => {
    const data = new Uint8Array(40 * 30);
    data[12 * 40 + 25] = 255;
    data[14 * 40 + 27] = 90;
    const painted = (await paintClipEdge({ width: 40, height: 30, data }, { width: 4, followsOpacity: false, isAliased: false }, 1, pace))!;
    expect(painted).toMatchObject({ x: 20, y: 7, width: 13, height: 13 });
    // 가장자리에 붙은 그림도 밖으로 넓힌다.
    const corner = (await paintClipEdge({ width: 2, height: 2, data: Uint8Array.of(255, 0, 0, 0) }, { width: 1, followsOpacity: true, isAliased: false }, 1, pace))!;
    expect(corner).toMatchObject({ x: -1, y: -1, width: 3, height: 3 });
    expect([...corner.data]).toEqual([21, 127, 21, 127, 255, 127, 21, 127, 21]);
  });

  it("칠한 화소가 없으면 null이고, 줄을 옮겨 가며 틈틈이 쉰다", async () => {
    expect(await paintClipEdge({ width: 3, height: 3, data: new Uint8Array(9) }, { width: 4, followsOpacity: false, isAliased: false }, 1, pace)).toBeNull();
    let rests = 0;
    const tall: ClipAlphaPicture = { width: 1, height: 100, data: new Uint8Array(100).fill(255) };
    await paintClipEdge(tall, { width: 2, followsOpacity: false, isAliased: false }, 1, async () => {
      rests += 1;
    });
    expect(rests).toBeGreaterThan(5);
  });
});

describe("clipLayerEdge", () => {
  const PREVIEW: ClipPreviewColor = { mode: "monochrome", black: true, white: true, colorToAlpha: false, applyOpacity: false, imageThreshold: 128, alphaThreshold: 128 };
  type EdgeSource = Pick<ClipLayer, "effects" | "expressionColor" | "previewColor">;
  type EdgeFields = Partial<NonNullable<ClipLayerEffects["edge"]>>;
  const source = (edge: EdgeFields = {}, enabled: ClipLayerEffects["enabled"] = ["edge"], colors: Partial<EdgeSource> = {}): EdgeSource => ({
    effects: {
      version: 2,
      enabled,
      edge: { enabled: true, width: 4, color: { r: 10, g: 200, b: 30 }, antiAlias: true, followsOpacity: false, followsPreviewColor: false, ...edge },
      tone: null,
      textureMap: null,
      waterEdge: null,
      line: null,
    },
    expressionColor: null,
    previewColor: null,
    ...colors,
  });
  const stored = (mode: "color" | "gray" | "monochrome"): Partial<EdgeSource> => ({ expressionColor: { index: { color: 0, gray: 1, monochrome: 2 }[mode], black: true, white: true, mode } });

  it("켜진 테두리만 굵기와 색을 준다. 꺼졌거나 수채 경계이거나 굵기를 알 수 없으면 null이다", () => {
    expect(clipLayerEdge(source())).toEqual({ width: 4, color: { r: 10, g: 200, b: 30 }, followsOpacity: false, isAliased: false, followsPreviewColor: false });
    expect(clipLayerEdge(source({}, ["tone"]))).toBeNull();
    expect(clipLayerEdge(source({}, ["water-edge"]))).toBeNull();
    expect(clipLayerEdge(source({ width: Number.NaN }))).toBeNull();
    expect(clipLayerEdge(source({ width: -1 }))).toBeNull();
    expect(clipLayerEdge({ ...source(), effects: null })).toBeNull();
    expect(clipLayerEdge({ ...source(), effects: { ...source().effects!, edge: null } })).toBeNull();
    expect(clipLayerEdge(source({ width: 1e9 }))!.width).toBe(CLIP_EDGE_MAX_WIDTH);
  });

  it("모노크롬 그림, 모노크롬 미리보기, 톤, 안티에일리어싱 끄기는 딱 자른 테두리가 된다. 선 추출은 상관없다", () => {
    const isAliased = (value: EdgeSource): boolean => clipLayerEdge(value)!.isAliased;
    expect(isAliased(source({}, ["edge"], stored("gray")))).toBe(false);
    expect(isAliased(source({}, ["edge"], stored("monochrome")))).toBe(true);
    expect(isAliased(source({}, ["edge"], { previewColor: PREVIEW }))).toBe(true);
    expect(isAliased(source({}, ["edge"], { previewColor: { ...PREVIEW, mode: "gray" } }))).toBe(false);
    expect(isAliased(source({}, ["edge", "tone"]))).toBe(true);
    expect(isAliased(source({}, ["edge", "line"]))).toBe(false);
    expect(isAliased(source({ antiAlias: false }))).toBe(true);
  });

  it("불투명도를 따르는 설정은 모노크롬이 아니고 톤도 없을 때만 쓰고, 그때는 안티에일리어싱 설정을 보지 않는다", () => {
    const formOf = (value: EdgeSource) => {
      const { followsOpacity, isAliased } = clipLayerEdge(value)!;
      return [followsOpacity, isAliased];
    };
    expect(formOf(source({ followsOpacity: true, antiAlias: false }))).toEqual([true, false]);
    expect(formOf(source({ followsOpacity: true }, ["edge"], stored("gray")))).toEqual([true, false]);
    expect(formOf(source({ followsOpacity: true }, ["edge"], stored("monochrome")))).toEqual([false, true]);
    expect(formOf(source({ followsOpacity: true }, ["edge"], { previewColor: PREVIEW }))).toEqual([false, true]);
    expect(formOf(source({ followsOpacity: true }, ["edge", "tone"]))).toEqual([false, true]);
    expect(formOf(source({ followsOpacity: true }, ["edge", "line"]))).toEqual([true, false]);
  });

  it("표현색 미리보기는 테두리의 색을 바꾸고, 저장된 표현색은 바꾸지 않는다", () => {
    const colorOf = (colors: Partial<EdgeSource>) => clipLayerEdge(source({}, ["edge"], colors))!.color;
    // 밝기는 0.298912 × 10 + 0.586611 × 200 + 0.114478 × 30 = 123.7이다.
    expect(colorOf({ previewColor: { ...PREVIEW, mode: "gray" } })).toEqual({ r: 123, g: 123, b: 123 });
    expect(colorOf({ previewColor: PREVIEW })).toEqual({ r: 0, g: 0, b: 0 });
    expect(colorOf({ previewColor: { ...PREVIEW, imageThreshold: 123 } })).toEqual({ r: 255, g: 255, b: 255 });
    // 검정만 쓰는 설정이어도 테두리의 색은 밝기로만 정한다. 옅은 레이어도 마찬가지다.
    expect(colorOf({ previewColor: { ...PREVIEW, white: false, colorToAlpha: true, applyOpacity: true, imageThreshold: 100 } })).toEqual({ r: 255, g: 255, b: 255 });
    expect(colorOf({ previewColor: { ...PREVIEW, white: false, imageThreshold: 100 } })).toEqual({ r: 255, g: 255, b: 255 });
    expect(colorOf({ previewColor: { ...PREVIEW, mode: "gray", black: false } })).toEqual({ r: 123, g: 123, b: 123 });
    expect(colorOf(stored("monochrome"))).toEqual({ r: 10, g: 200, b: 30 });
  });

  it("표현색 미리보기를 건 그림에 두르는 것은 그 설정과 미리보기가 모두 켜지고 톤이 꺼졌을 때뿐이다", () => {
    const follows = (value: EdgeSource): boolean => clipLayerEdge(value)!.followsPreviewColor;
    expect(follows(source({ followsPreviewColor: true }, ["edge"], { previewColor: PREVIEW }))).toBe(true);
    expect(follows(source({ followsPreviewColor: false }, ["edge"], { previewColor: PREVIEW }))).toBe(false);
    expect(follows(source({ followsPreviewColor: true }))).toBe(false);
    expect(follows(source({ followsPreviewColor: true }, ["edge", "tone"], { previewColor: PREVIEW }))).toBe(false);
    expect(follows(source({ followsPreviewColor: true }, ["edge", "line"], { previewColor: PREVIEW }))).toBe(true);
  });
});
