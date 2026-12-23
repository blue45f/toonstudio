import { describe, expect, it } from "vitest";

import { applyClipTimelineTransform, type ClipTimelineTransform } from "../chunked-sqlite-keyframe";
import {
  clipMaterialBounds,
  clipMaterialLayout,
  isClipMaterialPixelated,
  isClipMaterialUpright,
  paintClipMaterial,
  type ClipMaterialCorners,
  type ClipMaterialPaintJob,
} from "../chunked-sqlite-material-paint";

import type { ClipLayer } from "../chunked-sqlite-document-types";
import type { ClipMaterialInfo, ClipMaterialTile } from "../chunked-sqlite-material";
import type { ClipPicture } from "../chunked-sqlite-picture";

const still: ClipTimelineTransform = { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };
const PLAIN_TILE: ClipMaterialTile = { across: false, down: false, fold: false, flip: null };
const NEAREST = 1;
const BILINEAR = 3;
const BICUBIC = 4;
const AVERAGE = 5;

type Pixel = readonly [red: number, green: number, blue: number, alpha: number];

function pictureOf(width: number, height: number, pixelAt: (x: number, y: number) => Pixel): ClipPicture {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(pixelAt(x, y), (y * width + x) * 4);
  return { width, height, data };
}

/** 화소마다 빨강이 `x + 10y`인 불투명한 그림. */
const numbered = (width: number, height: number): ClipPicture => pictureOf(width, height, (x, y) => [x + 10 * y, 0, 0, 255]);

interface Spec extends Partial<Omit<ClipMaterialPaintJob, "layout" | "area">> {
  readonly transform?: Partial<ClipTimelineTransform>;
  readonly corners?: ClipMaterialCorners;
  /** x, y, 폭, 높이. */
  readonly area: readonly [number, number, number, number];
}

const paint = ({ picture = numbered(3, 2), transform, corners, tile = null, qualityCode = NEAREST, reducesPerspective = true, area: [x, y, width, height] }: Spec): Promise<Uint8Array> =>
  paintClipMaterial({ picture, layout: { transform: { ...still, ...transform }, corners: corners ?? null }, tile, qualityCode, reducesPerspective, area: { x, y, width, height } }, async () => {});

/** 줄마다 빨강 값. 투명한 칸은 "."이다. */
async function reds(spec: Spec): Promise<string[]> {
  const data = await paint(spec);
  const [, , width, height] = spec.area;
  return Array.from({ length: height }, (_row, y) => Array.from({ length: width }, (_cell, x) => (data[(y * width + x) * 4 + 3] === 0 ? "." : `${data[(y * width + x) * 4]}`)).join(" "));
}

/** 줄 하나의 [빨강, 알파]. */
async function row(spec: Spec): Promise<(readonly [number, number])[]> {
  const data = await paint(spec);
  return Array.from({ length: spec.area[2] }, (_cell, x) => [data[x * 4]!, data[x * 4 + 3]!] as const);
}

describe("바로 놓은 원본", () => {
  it("원래 크기면 화소를 그대로 옮기고, 원본 밖은 투명하다", async () => {
    expect(await reds({ transform: { center: { x: 1, y: 1 }, position: { x: 3, y: 2 } }, area: [0, 0, 7, 4] })).toEqual([". . . . . . .", ". . 0 1 2 . .", ". . 10 11 12 . .", ". . . . . . ."]);
    // 자리가 반이면 0에서 먼 쪽의 칸에 놓고, 품질이 섞는 것이어도 섞지 않는다.
    expect(await reds({ transform: { position: { x: 1.5, y: -0.5 } }, qualityCode: BICUBIC, area: [0, -1, 5, 2] })).toEqual([". . 0 1 2", ". . 10 11 12"]);
  });

  it("네 채널을 모두 제자리에 옮긴다. 섞어 뽑을 때도 같다", async () => {
    const picture = pictureOf(2, 1, (x) => (x === 0 ? [10, 20, 30, 255] : [50, 80, 110, 255]));
    expect([...(await paint({ picture, area: [0, 0, 2, 1] }))]).toEqual([10, 20, 30, 255, 50, 80, 110, 255]);
    // 두 배로 늘이면 가운데 두 칸이 4분의 1씩 섞인다. 두 끝은 원본 밖의 투명한 화소와 섞여 색은 그대로다.
    const stretched = [...(await paint({ picture, transform: { scaleX: 2 }, qualityCode: BILINEAR, area: [0, 0, 4, 1] }))];
    expect(stretched.slice(4, 12)).toEqual([20, 35, 50, 255, 40, 65, 90, 255]);
    expect([stretched.slice(0, 3), stretched.slice(12, 15)]).toEqual([[10, 20, 30], [50, 80, 110]]);
  });

  it("음수 배율은 뒤집는다", async () => {
    expect(await reds({ transform: { scaleX: -1 }, area: [-4, 0, 5, 2] })).toEqual([". 2 1 0 .", ". 12 11 10 ."]);
    expect(await reds({ transform: { scaleY: -1 }, area: [0, -2, 3, 2] })).toEqual(["10 11 12", "0 1 2"]);
  });

  it("늘인 크기는 두 변을 반올림해 정하고, 크기가 0이 되면 그리지 않는다", async () => {
    const box = (transform: Partial<ClipTimelineTransform>) => clipMaterialBounds({ transform: { ...still, ...transform }, corners: null }, 10, 4);
    expect(box({ scaleX: 0.26, scaleY: 1.5, position: { x: 2.5, y: -2.5 } })).toEqual({ x: 3, y: -3, width: 2, height: 7 });
    expect(box({ scaleX: -1, position: { x: 5, y: 0 } })).toEqual({ x: -5, y: 0, width: 10, height: 4 });
    expect(await reds({ transform: { scaleX: 0.1 }, area: [-1, 0, 3, 1] })).toEqual([". . ."]);
    expect(await reds({ transform: { scaleX: 2 }, area: [0, 0, 7, 1] })).toEqual(["0 0 1 1 2 2 ."]);
  });

  it("빈 원본과 빈 범위도 받는다", async () => {
    expect([...(await paint({ picture: { width: 0, height: 0, data: new Uint8Array() }, area: [0, 0, 1, 1] }))]).toEqual([0, 0, 0, 0]);
    expect(await paint({ area: [0, 0, 0, 5] })).toHaveLength(0);
  });
});

describe("되풀이", () => {
  const cases: readonly { readonly name: string; readonly tile: Partial<ClipMaterialTile>; readonly expected: readonly string[] }[] = [
    { name: "가로로만 되풀이하면 위아래는 투명하다", tile: { across: true }, expected: [". . . . . . . .", "2 0 1 2 0 1 2 0", "12 10 11 12 10 11 12 10", ". . . . . . . .", ". . . . . . . ."] },
    { name: "세로로만 되풀이하면 좌우는 투명하다", tile: { down: true }, expected: [". 10 11 12 . . . .", ". 0 1 2 . . . .", ". 10 11 12 . . . .", ". 0 1 2 . . . .", ". 10 11 12 . . . ."] },
    { name: "두 방향으로 되풀이한다", tile: { across: true, down: true }, expected: ["12 10 11 12 10 11 12 10", "2 0 1 2 0 1 2 0", "12 10 11 12 10 11 12 10", "2 0 1 2 0 1 2 0", "12 10 11 12 10 11 12 10"] },
    { name: "되접으면 한 칸 건너 거울에 비춘 그림이다", tile: { across: true, down: true, fold: true }, expected: ["0 0 1 2 2 1 0 0", "0 0 1 2 2 1 0 0", "10 10 11 12 12 11 10 10", "10 10 11 12 12 11 10 10", "0 0 1 2 2 1 0 0"] },
    { name: "가로로 되풀이하며 뒤집으면 모든 칸이 좌우로 뒤집힌다", tile: { across: true, flip: "horizontal" }, expected: [". . . . . . . .", "0 2 1 0 2 1 0 2", "10 12 11 10 12 11 10 12", ". . . . . . . .", ". . . . . . . ."] },
    { name: "되풀이하지 않고 뒤집으면 위아래로 뒤집힌다", tile: { flip: "vertical" }, expected: [". . . . . . . .", ". 10 11 12 . . . .", ". 0 1 2 . . . .", ". . . . . . . .", ". . . . . . . ."] },
  ];
  it.each(cases)("$name", async ({ tile, expected }) => {
    expect(await reds({ tile: { ...PLAIN_TILE, ...tile }, transform: { position: { x: 1, y: 1 } }, area: [0, 0, 8, 5] })).toEqual(expected);
    // 돌린 그림과 같은 식으로 되짚어 뽑아도 같다.
    const corners: ClipMaterialCorners = [{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 1, y: 3 }, { x: 4, y: 3 }];
    expect(await reds({ tile: { ...PLAIN_TILE, ...tile }, corners, area: [0, 0, 8, 5] })).toEqual(expected);
  });

  it("되풀이하는 간격은 반올림한 크기다", async () => {
    // 3px의 1.5배는 4.5px이라 자리가 0이면 5px이다.
    expect(await reds({ tile: { ...PLAIN_TILE, across: true }, transform: { scaleX: 1.5 }, area: [0, 0, 11, 1] })).toEqual(["0 0 1 2 2 0 0 1 2 2 0"]);
  });

  it("섞어 뽑을 때 이음매 너머의 화소는 옆 칸의 것이다", async () => {
    const picture = pictureOf(2, 1, (x) => [x * 100, 0, 0, 255]);
    const spec: Spec = { picture, transform: { scaleX: 2 }, qualityCode: BILINEAR, area: [0, 0, 5, 1] };
    expect(await row({ ...spec, tile: { ...PLAIN_TILE, across: true, down: true } })).toEqual([[25, 255], [25, 255], [75, 255], [75, 255], [25, 255]]);
    expect(await row(spec)).toEqual([[0, 191], [25, 255], [75, 255], [100, 191], [0, 0]]);
  });

  it("작은 무늬를 넓게 깔아도 한 번 깐 것과 이어진다", async () => {
    const picture = numbered(7, 5);
    const tile = { ...PLAIN_TILE, across: true, down: true, fold: true };
    const wide = await paint({ picture, tile, transform: { position: { x: 3, y: 2 } }, area: [-20, -11, 64, 40] });
    const wrap = (at: number, size: number) => (Math.floor(at / size) % 2 === 0 ? at - Math.floor(at / size) * size : size - 1 - (at - Math.floor(at / size) * size));
    const expected = pictureOf(64, 40, (x, y) => [wrap(x - 23, 7) + 10 * wrap(y - 13, 5), 0, 0, 255]);
    expect(Buffer.from(wide).equals(Buffer.from(expected.data))).toBe(true);
  });
});

describe("뽑는 법", () => {
  const picture = pictureOf(4, 1, (x) => [[0, 200, 40, 120][x]!, 0, 0, 255]);

  it("품질 번호가 섞는 법을 정한다", async () => {
    const at = (qualityCode: number, scaleX = 1.5) => row({ picture, qualityCode, transform: { scaleX }, area: [1, 0, 4, 1] }).then((cells) => cells.map(([red]) => red));
    // 늘인 6칸 가운데 1~4번의 가운데는 원본의 1, 1.667, 2.333, 3이다.
    expect(await at(NEAREST)).toEqual([200, 200, 40, 120]);
    expect(await at(BILINEAR)).toEqual([100, 173, 67, 80]);
    // 계수가 -1인 3차 핵. 양 끝 칸은 밖의 투명한 화소 하나를 뺀 무게로 나눈다: (200·0.625 - 40·0.125) ÷ 1.125.
    expect(await at(BICUBIC)).toEqual([107, 195, 62, 67]);
  });

  it("면적 평균은 칸이 덮는 원본의 몫만큼 섞는다", async () => {
    expect(await row({ picture, qualityCode: AVERAGE, transform: { scaleX: 0.75 }, area: [0, 0, 3, 1] })).toEqual([[50, 255], [120, 255], [100, 255]]);
    expect(await row({ picture, qualityCode: AVERAGE, transform: { scaleX: -0.75 }, area: [-3, 0, 3, 1] })).toEqual([[100, 255], [120, 255], [50, 255]]);
  });

  it("면적 평균은 불투명도도 덮는 몫만큼 섞는다", async () => {
    const faint = pictureOf(4, 1, (x) => [80, 0, 0, [100, 200, 0, 50][x]!]);
    expect(await row({ picture: faint, transform: { scaleX: 0.5 }, qualityCode: AVERAGE, area: [0, 0, 2, 1] })).toEqual([[80, 150], [80, 25]]);
  });

  it("자동 품질은 원본과 결과의 크기 비로 정하고, 뒤집거나 되풀이하면 양선형이다", async () => {
    const big = pictureOf(10, 10, (x) => [(x * 97) % 256, 0, 0, 255]);
    const same = async (scaleX: number, tile: ClipMaterialTile | null, expected: number): Promise<void> => {
      const spec: Spec = { picture: big, tile, transform: { scaleX, scaleY: Math.abs(scaleX) }, area: [scaleX < 0 ? -40 : 0, 0, 40, 1] };
      for (const qualityCode of [0, 2, 9]) expect(await row({ ...spec, qualityCode })).toEqual(await row({ ...spec, qualityCode: expected }));
    };
    await same(4, null, NEAREST);
    await same(1.5, null, BILINEAR);
    await same(0.6, null, BILINEAR);
    await same(0.3, null, AVERAGE);
    await same(4, { ...PLAIN_TILE, across: true }, BILINEAR);
    await same(-0.3, null, BILINEAR);
  });

  it("색은 알파를 곱해 섞어서 투명한 화소의 색이 번지지 않는다", async () => {
    const edge = pictureOf(2, 1, (x) => (x === 0 ? [200, 10, 0, 255] : [0, 0, 250, 0]));
    const cells = await paint({ picture: edge, qualityCode: BILINEAR, transform: { scaleX: 2, scaleY: 2 }, tile: { ...PLAIN_TILE, down: true }, area: [0, 0, 4, 1] });
    expect([...cells]).toEqual([200, 10, 0, 191, 200, 10, 0, 191, 200, 10, 0, 64, 0, 0, 0, 0]);
  });
});

describe("줄인 원본", () => {
  /** 열마다 0과 200이 번갈아 나오는 그림. 반으로 줄이면 100이다. */
  const stripes = (width: number, height = 2): ClipPicture => pictureOf(width, height, (x) => [(x % 2) * 200, 0, 0, 255]);
  const first = async (spec: Omit<Spec, "area">): Promise<number> => (await row({ ...spec, area: [0, 0, 1, 1] }))[0]![0];

  it("배율보다 작지 않은 가장 작은 단계에서 뽑는다", async () => {
    expect(await first({ picture: stripes(128), transform: { scaleX: 0.5, scaleY: 0.5 } })).toBe(100);
    expect(await first({ picture: stripes(128), transform: { scaleX: 0.51, scaleY: 0.5 } })).not.toBe(100);
    // 한 방향만 줄이면 줄인 원본을 쓰지 않는다.
    expect(await first({ picture: stripes(128), transform: { scaleX: 0.5 } })).toBe(200);
    // 두 번 줄여야 네 열이 섞인다.
    const steps = pictureOf(256, 16, (x) => [[0, 0, 100, 200][x % 4]!, 0, 0, 255]);
    expect(await first({ picture: steps, transform: { scaleX: 0.25, scaleY: 0.25 } })).toBe(75);
    expect(await first({ picture: steps, transform: { scaleX: -0.25, scaleY: 0.3 }, tile: { ...PLAIN_TILE, across: true, down: true } })).toBe(150);
  });

  it("긴 변이 64px보다 작아지거나 되풀이하는 그림의 짧은 변이 4px보다 작아지면 더 줄이지 않는다", async () => {
    const half = { scaleX: 0.5, scaleY: 0.5 };
    expect(await first({ picture: stripes(127), transform: half })).toBe(0);
    const tile = { ...PLAIN_TILE, across: true };
    expect(await first({ picture: stripes(128, 8), tile, transform: half })).toBe(100);
    expect(await first({ picture: stripes(128, 7), tile, transform: half })).toBe(200);
  });

  it("원근은 정보가 허락하고 되풀이하지 않을 때만 줄인 원본을 쓴다", async () => {
    const spec = { picture: stripes(128, 8), transform: { scaleX: 0.5, scaleY: 0.5 }, corners: [{ x: 0, y: 0 }, { x: 64, y: 0 }, { x: 0, y: 4 }, { x: 64, y: 4 }] } as const;
    expect(await first({ ...spec, reducesPerspective: true })).toBe(100);
    expect(await first({ ...spec, reducesPerspective: false })).toBe(200);
    expect(await first({ ...spec, tile: { ...PLAIN_TILE, across: true } })).toBe(200);
  });

  it("줄일 때도 색을 알파로 무게를 둬 섞는다", async () => {
    const picture = pictureOf(128, 2, (x, y) => (x % 2 === 0 ? (y === 0 ? [200, 0, 0, 255] : [100, 0, 0, 85]) : [255, 255, 255, 0]));
    expect(await row({ picture, transform: { scaleX: 0.5, scaleY: 0.5 }, area: [0, 0, 2, 1] })).toEqual([[175, 85], [175, 85]]);
    const clear = pictureOf(128, 2, () => [9, 9, 9, 0]);
    expect(await row({ picture: clear, transform: { scaleX: 0.5, scaleY: 0.5 }, area: [0, 0, 1, 1] })).toEqual([[0, 0]]);
  });
});

describe("돌린 원본", () => {
  it("원래 크기로 90도씩 돌리면 화소를 그대로 옮긴다", async () => {
    const turned = (rotationDegrees: number, area: Spec["area"]) => reds({ transform: { rotationDegrees }, qualityCode: BICUBIC, area });
    expect(await turned(90, [-2, 0, 2, 3])).toEqual(["10 0", "11 1", "12 2"]);
    expect(await turned(180, [-3, -2, 3, 2])).toEqual(["12 11 10", "2 1 0"]);
    expect(await turned(-90, [0, -3, 2, 3])).toEqual(["2 12", "1 11", "0 10"]);
  });

  it("칸의 가운데를 되돌린 자리에서 뽑는다", async () => {
    const picture = numbered(9, 6);
    const transform = { center: { x: 4, y: 3 }, position: { x: 8, y: 7 }, scaleX: 1.4, scaleY: 0.8, rotationDegrees: 25 };
    const data = await paint({ picture, transform, area: [0, 0, 16, 14] });
    // 원본의 화소마다 가운데가 놓이는 칸은 그 화소의 색이다.
    let checked = 0;
    for (let y = 0; y < 6; y += 1) {
      for (let x = 0; x < 9; x += 1) {
        const spot = applyClipTimelineTransform({ ...still, ...transform }, { x: x + 0.5, y: y + 0.5 });
        const [column, line] = [Math.floor(spot.x), Math.floor(spot.y)];
        // 칸의 가운데에 가까이 놓인 화소만 본다.
        if (Math.hypot(spot.x - column - 0.5, spot.y - line - 0.5) > 0.3) continue;
        checked += 1;
        expect(data[(line * 16 + column) * 4]).toBe(x + 10 * y);
      }
    }
    expect(checked).toBeGreaterThan(8);
  });

  it("고른 색의 그림은 돌려도 안쪽이 같은 색이고 가장자리만 옅어진다", async () => {
    const picture = pictureOf(20, 20, () => [120, 60, 30, 255]);
    for (const qualityCode of [0, 2, 3, 4, AVERAGE]) {
      const data = await paint({ picture, qualityCode, transform: { center: { x: 10, y: 10 }, position: { x: 16, y: 16 }, rotationDegrees: 45 }, area: [0, 0, 32, 32] });
      expect([...data.subarray((16 * 32 + 16) * 4, (16 * 32 + 16) * 4 + 4)]).toEqual([120, 60, 30, 255]);
      const alphas = Array.from({ length: 32 }, (_cell, x) => data[(16 * 32 + x) * 4 + 3]!);
      expect(data[3]).toBe(0);
      expect(alphas.some((alpha) => alpha > 0 && alpha < 255)).toBe(true);
      for (let at = 0; at < data.length; at += 4) if (data[at + 3]! > 0) expect(Math.abs(data[at]! - 120)).toBeLessThanOrEqual(1);
    }
  });

  it("돌린 무늬는 범위를 빈틈없이 채운다", async () => {
    const picture = numbered(5, 4);
    const spec: Spec = { picture, qualityCode: BILINEAR, transform: { rotationDegrees: 30 }, area: [-9, -7, 25, 19] };
    const alphas = (data: Uint8Array) => data.filter((_value, index) => index % 4 === 3);
    expect(alphas(await paint({ ...spec, tile: { ...PLAIN_TILE, across: true, down: true } })).every((alpha) => alpha === 255)).toBe(true);
    expect(alphas(await paint(spec)).filter((alpha) => alpha > 0).length).toBeLessThan(60);
  });

  it("놓인 칸은 네 귀퉁이를 감싸고 반 화소 넉넉하다", () => {
    const layout = { transform: { ...still, center: { x: 2, y: 1 }, position: { x: 10, y: 20 }, rotationDegrees: 90 }, corners: null };
    expect(isClipMaterialUpright(layout)).toBe(false);
    expect(clipMaterialBounds(layout, 4, 2)).toEqual({ x: 8, y: 17, width: 4, height: 6 });
    expect(isClipMaterialUpright({ ...layout, transform: still })).toBe(true);
  });
});

describe("원근으로 놓은 원본", () => {
  const TRAPEZOID: ClipMaterialCorners = [{ x: 10, y: 0 }, { x: 30, y: 0 }, { x: 0, y: 30 }, { x: 40, y: 30 }];

  it("두 대각선이 만나는 곳에 원본의 가운데가 온다", async () => {
    // 위가 절반 너비라 대각선은 위에서 1/3 자리에서 만난다.
    const picture = pictureOf(40, 40, (x, y) => [x < 20 ? 50 : 100, y < 20 ? 50 : 100, 0, 255]);
    const data = await paint({ picture, corners: TRAPEZOID, area: [0, 0, 40, 30] });
    const at = (x: number, y: number) => [...data.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 4)];
    expect([at(19, 9), at(20, 9), at(19, 10), at(20, 10)]).toEqual([[50, 50, 0, 255], [100, 50, 0, 255], [50, 100, 0, 255], [100, 100, 0, 255]]);
    // 네모 밖은 투명하다.
    expect([at(4, 9), at(35, 9), at(8, 1), at(31, 1)].map(([, , , alpha]) => alpha)).toEqual([0, 0, 0, 0]);
    expect([at(4, 20), at(35, 20)].map(([, , , alpha]) => alpha)).toEqual([255, 255]);
  });

  it("좌우가 뒤집힌 귀퉁이도 그리고, 한 줄로 눌린 귀퉁이는 그리지 않는다", async () => {
    const [a, b, c, d] = TRAPEZOID;
    const picture = pictureOf(40, 40, (x) => [x < 20 ? 50 : 100, 0, 0, 255]);
    const data = await paint({ picture, corners: [b, a, d, c], area: [0, 0, 40, 30] });
    expect([data[(20 * 40 + 10) * 4], data[(20 * 40 + 30) * 4]]).toEqual([100, 50]);
    const flat = await paint({ corners: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 0 }], area: [0, 0, 6, 2] });
    expect(flat.every((value) => value === 0)).toBe(true);
  });

  it("소실선 너머에는 그리지 않는다", async () => {
    // 아래로 갈수록 급히 넓어지는 귀퉁이라 위쪽 멀리에는 거울에 비친 그림이 생길 수 있다.
    const data = await paint({ tile: { ...PLAIN_TILE, across: true, down: true }, corners: TRAPEZOID, area: [0, -60, 40, 60] });
    const filled = (y: number) => data[((y + 60) * 40 + 20) * 4 + 3];
    // 두 옆변은 y = -30에서 만난다.
    expect([filled(-20), filled(-29), filled(-31), filled(-50)]).toEqual([255, 255, 0, 0]);
  });
});

// ---------------------------------------------------------------------------
// 놓는 법
// ---------------------------------------------------------------------------

const info = (partial: Partial<ClipMaterialInfo> = {}): ClipMaterialInfo => ({
  shape: "place",
  shapeCode: 1,
  tile: null,
  width: 10,
  height: 8,
  scaleX: 1,
  scaleY: 1,
  rotationDegrees: 0,
  center: { x: 5, y: 4 },
  position: { x: 25, y: 34 },
  qualityCode: 0,
  reducesPerspective: true,
  columns: 2,
  rows: 2,
  vertices: [{ x: 20, y: 30 }, { x: 30, y: 30 }, { x: 20, y: 38 }, { x: 30, y: 38 }],
  ...partial,
});
const PLACED: ClipTimelineTransform = { center: { x: 105, y: 54 }, position: { x: 125, y: 84 }, scaleX: 2, scaleY: 3, rotationDegrees: 40 };

type LayoutLayer = Parameters<typeof clipMaterialLayout>[0];
const layerWith = (material: ClipLayer["material"], transform: ClipTimelineTransform | null = null): LayoutLayer => ({
  material,
  transform,
  placement: { layerOffsetX: 100, layerOffsetY: 50, renderOffsetX: 7, renderOffsetY: 7, maskOffsetX: 0, maskOffsetY: 0, maskRenderOffsetX: 0, maskRenderOffsetY: 0, drawToRenderOffscreenType: null },
});
const ORIGIN = { x: 100, y: 50 };

describe("clipMaterialLayout", () => {
  it("놓는 변환을 원본 화소 좌표에서 레이어 화소 좌표로 가는 변환으로 바꾼다", () => {
    const layout = clipMaterialLayout(layerWith({ ...info(), original: { origin: ORIGIN, placement: PLACED } }));
    expect(layout).toEqual({ transform: { center: { x: 5, y: 4 }, position: { x: 25, y: 34 }, scaleX: 2, scaleY: 3, rotationDegrees: 40 }, corners: null });
  });

  it("키프레임이 자리를 정하면 그 변환을 쓰고, 변환이 없으면 제자리다", () => {
    const material = { ...info(), original: { origin: { x: 103, y: 50 }, placement: null } };
    const keyed = clipMaterialLayout(layerWith(material, { ...PLACED, scaleX: 1 }));
    expect(keyed?.transform).toEqual({ center: { x: 2, y: 4 }, position: { x: 25, y: 34 }, scaleX: 1, scaleY: 3, rotationDegrees: 40 });
    const unmoved = clipMaterialLayout(layerWith(material))!;
    expect(applyClipTimelineTransform(unmoved.transform, { x: 0, y: 0 })).toEqual({ x: 3, y: 0 });
  });

  it("놓는 변환이 있으면 레이어의 변환(애니메이션 폴더의 것)은 넣지 않는다", () => {
    const material = { ...info(), original: { origin: ORIGIN, placement: PLACED } };
    expect(clipMaterialLayout(layerWith(material, still))).toEqual(clipMaterialLayout(layerWith(material)));
  });

  it("이미지 소재가 아니거나 이미 놓인 그림이면 null이다", () => {
    expect(clipMaterialLayout(layerWith(null))).toBeNull();
    expect(clipMaterialLayout(layerWith({ ...info(), original: null }))).toBeNull();
  });

  describe("원근", () => {
    const vertices = [{ x: 20, y: 30 }, { x: 32, y: 30 }, { x: 18, y: 38 }, { x: 30, y: 40 }];
    const perspective = (partial: Partial<ClipMaterialInfo> = {}, placement: ClipTimelineTransform | null = PLACED, keyed: ClipTimelineTransform | null = null) =>
      clipMaterialLayout(layerWith({ ...info({ shape: "perspective", shapeCode: 2, vertices, ...partial }), original: { origin: ORIGIN, placement } }, keyed))?.corners ?? null;

    it("저장된 네 귀퉁이를 그대로 쓴다", () => {
      expect(perspective()).toEqual(vertices);
      // 점이 셋씩 늘어선 표에서는 첫 두 열과 두 줄이다.
      const wide = [vertices[0]!, vertices[1]!, { x: 0, y: 0 }, vertices[2]!, vertices[3]!, { x: 0, y: 0 }];
      expect(perspective({ columns: 3, vertices: wide })).toEqual(vertices);
    });

    it("종류가 원근이 아니거나 점이 모자라면 귀퉁이가 없다", () => {
      expect(perspective({ shape: "mesh" })).toBeNull();
      expect(perspective({ shape: "place" })).toBeNull();
      expect(perspective({ vertices: vertices.slice(0, 3) })).toBeNull();
      expect(perspective({ columns: 1 })).toBeNull();
    });

    const rounded = (corners: ClipMaterialCorners | null) => corners?.map(({ x, y }) => [Math.round(x * 1e6) / 1e6 + 0, Math.round(y * 1e6) / 1e6 + 0]);
    const at = { x: 160, y: 90 };

    it("키프레임이 자리만 바꾸면 귀퉁이도 그만큼 옮긴다", () => {
      const moved = perspective({}, null, { ...still, position: at });
      expect(rounded(moved)).toEqual(vertices.map(({ x, y }) => [x + 35, y + 6]));
    });

    it("키프레임의 배율은 저장된 배율과의 비만큼 두 변의 방향으로 늘인다", () => {
      const square = [{ x: 20, y: 30 }, { x: 30, y: 30 }, { x: 20, y: 38 }, { x: 30, y: 38 }];
      const scaled = perspective({ vertices: square, scaleX: 2, scaleY: 0.5 }, null, { ...still, position: at, scaleX: 6, scaleY: 1 });
      expect(rounded(scaled)).toEqual([[45, 32], [75, 32], [45, 48], [75, 48]]);
      // 기운 귀퉁이는 변의 방향으로 늘어난다: 가로 방향은 (0, 0)→(10, 0), 세로 방향은 (0, 0)→(6, 8).
      const slanted = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 6, y: 8 }, { x: 16, y: 8 }];
      const taller = perspective({ vertices: slanted, position: { x: 0, y: 0 } }, null, { ...still, position: ORIGIN, scaleY: 2 });
      expect(rounded(taller)).toEqual([[0, 0], [10, 0], [12, 16], [22, 16]]);
    });

    it("키프레임의 회전은 저장된 회전과의 차만큼 돌린다", () => {
      const square = [{ x: 20, y: 30 }, { x: 30, y: 30 }, { x: 20, y: 38 }, { x: 30, y: 38 }];
      const turned = perspective({ vertices: square, rotationDegrees: 30 }, null, { ...still, position: at, rotationDegrees: 120 });
      expect(rounded(turned)).toEqual([[64, 35], [64, 45], [56, 35], [56, 45]]);
    });

    it("눌린 귀퉁이나 배율 0은 옮기기만 한다", () => {
      const keyed = { ...still, position: at, scaleX: 9, scaleY: 9, rotationDegrees: 70 };
      const flat = vertices.map(({ x }) => ({ x, y: 30 }));
      expect(rounded(perspective({ vertices: flat }, null, keyed))).toEqual(flat.map(({ x, y }) => [x + 35, y + 6]));
      const point = vertices.map(() => ({ x: 1, y: 1 }));
      expect(rounded(perspective({ vertices: point }, null, keyed))).toEqual(point.map(() => [36, 7]));
      expect(rounded(perspective({ scaleX: 0 }, null, keyed))).toEqual(vertices.map(({ x, y }) => [x + 35, y + 6]));
    });
  });
});

describe("isClipMaterialPixelated", () => {
  const pixelated = (partial: Partial<ClipTimelineTransform>, qualityCode: number, corners: ClipMaterialCorners | null = null) => isClipMaterialPixelated({ transform: { ...still, ...partial }, corners }, qualityCode);

  it("화소를 섞지 않고 크기를 바꿀 때만 그렇다", () => {
    expect(pixelated({ scaleX: 1.5, scaleY: 1.5 }, NEAREST)).toBe(true);
    expect(pixelated({ rotationDegrees: 10 }, NEAREST)).toBe(true);
    expect(pixelated({ rotationDegrees: 10 }, 6)).toBe(true);
    expect(pixelated({}, NEAREST)).toBe(false);
    expect(pixelated({ rotationDegrees: 90 }, NEAREST)).toBe(false);
    expect(pixelated({ scaleX: 1.5, scaleY: 1.5 }, BILINEAR)).toBe(false);
    expect(pixelated({ rotationDegrees: 10 }, 0)).toBe(false);
  });

  it("자동 품질은 두 배보다 크게 키울 때 화소를 섞지 않는다", () => {
    expect(pixelated({ scaleX: 2.1, scaleY: 2.1 }, 0)).toBe(true);
    expect(pixelated({ scaleX: 2, scaleY: 2 }, 0)).toBe(false);
    expect(pixelated({ scaleX: -3, scaleY: 3 }, 0)).toBe(false);
    expect(pixelated({ scaleX: 0.1, scaleY: 0.1 }, 0)).toBe(false);
  });
});

describe("그리는 동안의 양보", () => {
  it("몇 줄마다 부르고, 중단하면 그대로 던진다", async () => {
    const job = (corners: ClipMaterialCorners | null, rows: number): ClipMaterialPaintJob => ({ picture: numbered(3, 2), layout: { transform: still, corners }, tile: null, qualityCode: BILINEAR, reducesPerspective: true, area: { x: 0, y: 0, width: 2, height: rows } });
    for (const corners of [null, [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 2 }, { x: 3, y: 2 }] as const]) {
      let calls = 0;
      await paintClipMaterial(job(corners, 100), async () => void (calls += 1));
      expect(calls).toBeGreaterThanOrEqual(7);
      await expect(paintClipMaterial(job(corners, 100), () => Promise.reject(new Error("멈춤")))).rejects.toThrow("멈춤");
    }
  });
});
