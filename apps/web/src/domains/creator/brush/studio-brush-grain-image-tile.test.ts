/** 고른 그림이 사방으로 이어지는 질감 타일이 된다. */
import { describe, expect, it, vi } from "vitest";

import { averageStudioGraySquare } from "./studio-brush-grain-tile-fit";
import {
  makeStudioBrushGrainImageTile,
  readStudioBrushGrainImage,
  studioBrushGrainImageErrorCode,
  type StudioBrushGrainImage,
} from "./studio-brush-grain-image-tile";
import { resolveStudioBrushGrainTileTexels } from "./studio-brush-grain-tile";

type Field = (x: number, y: number) => number;

/** 가로세로 0..1 좌표의 식으로 만든 그림. */
function picture(size: number, field: Field): StudioBrushGrainImage {
  return {
    size,
    luminance: Uint8Array.from({ length: size * size }, (_, index) => (
      Math.round(Math.min(255, Math.max(0, field(((index % size) + 0.5) / size, (Math.floor(index / size) + 0.5) / size))))
    )),
  };
}

/** 가장자리가 맞지 않는 종이: 격자마다 다른 밝기를 부드럽게 이은 얼룩(0..1). */
function paper(cells: number): Field {
  const value = (column: number, row: number) => {
    // 칸마다 섞어야 숨은 되풀이가 없다. 한 번 곱하기만 하면 규칙적인 격자가 된다.
    const mixed = (Math.imul(column, 374_761_393) + Math.imul(row, 668_265_263)) | 0;
    const hash = Math.imul(mixed ^ (mixed >>> 13), 1_274_126_177);
    return ((hash ^ (hash >>> 16)) >>> 0) / 4_294_967_296;
  };
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const u = x * cells, v = y * cells, i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j);
    return (value(i, j) * (1 - a) + value(i + 1, j) * a) * (1 - b) + (value(i, j + 1) * (1 - a) + value(i + 1, j + 1) * a) * b;
  };
}

const textureOf = (image: StudioBrushGrainImage, coverage?: number) => (
  resolveStudioBrushGrainTileTexels(makeStudioBrushGrainImageTile(image, coverage))
);

const average = (values: ArrayLike<number>) => Array.from(values).reduce((sum, value) => sum + value, 0) / values.length;

function correlation(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const ma = average(a), mb = average(b);
  let ab = 0, aa = 0, bb = 0;
  for (let index = 0; index < a.length; index += 1) {
    const da = a[index]! - ma, db = b[index]! - mb;
    ab += da * db; aa += da * da; bb += db * db;
  }
  return ab / Math.sqrt(aa * bb);
}

/** 맞닿는 가장자리의 차이가 안쪽 이웃끼리의 차이의 몇 배인가. 1 안팎이면 이음매가 보이지 않는다. */
function seamRatio(texels: ArrayLike<number>, size: number): number {
  let wrap = 0, inner = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const here = texels[y * size + x]!;
      const right = Math.abs(here - texels[y * size + (x + 1) % size]!), below = Math.abs(here - texels[((y + 1) % size) * size + x]!);
      if (x === size - 1) wrap += right; else inner += right / (size - 1);
      if (y === size - 1) wrap += below; else inner += below / (size - 1);
    }
  }
  return wrap / inner;
}

/** 섞은 띠 한가운데의 대비 ÷ 섞지 않은 곳의 대비. 타일의 첫 1/8이 맞은편과 섞인 띠다. */
function blendedContrast(texels: ArrayLike<number>, size: number): number {
  const deviation = (values: number[]) => {
    const mean = average(values);
    return Math.sqrt(average(values.map((value) => (value - mean) ** 2)));
  };
  const blended: number[] = [], untouched: number[] = [];
  Array.from(texels).forEach((value, index) => {
    const x = index % size / size, y = Math.floor(index / size) / size;
    if (Math.min(x, y) >= 1 / 8) untouched.push(value);
    else if ([x, y].some((position) => position >= 1 / 32 && position < 3 / 32)) blended.push(value);
  });
  return deviation(blended) / deviation(untouched);
}

/** 이어 붙인 타일에 보이는 어두운 덩어리들의 넓이(작은 것부터). 맞은편 가장자리끼리는 이웃이다. */
function darkBlobAreas(texels: ArrayLike<number>, size: number): number[] {
  const waiting = new Set(Array.from(texels).flatMap((value, index) => (value < 128 ? [index] : [])));
  const areas: number[] = [];
  for (const first of waiting) {
    waiting.delete(first);
    const blob = [first];
    for (const index of blob) {
      const x = index % size, y = Math.floor(index / size);
      for (const next of [y * size + (x + 1) % size, y * size + (x + size - 1) % size, ((y + 1) % size) * size + x, ((y + size - 1) % size) * size + x]) {
        if (waiting.delete(next)) blob.push(next);
      }
    }
    areas.push(blob.length);
  }
  return areas.sort((a, b) => a - b);
}

describe("그림으로 질감 타일 만들기", () => {
  it("이미 사방으로 이어지는 무늬는 모양과 자리를 그대로 둔다", () => {
    const dots = picture(192, (x, y) => (Math.hypot(((x * 4) % 1) - 0.5, ((y * 4) % 1) - 0.5) < 0.3 ? 0 : 255));
    const { size, texels } = textureOf(dots);
    expect(size).toBe(96);
    const expected = averageStudioGraySquare(dots.luminance, 192, 96);
    // 텍셀당 4비트라 한 단계(17)의 절반까지는 어긋난다.
    expect(Math.max(...texels.map((value, index) => Math.abs(value - expected[index]!)))).toBeLessThanOrEqual(9);
  });

  it("선이 가장자리에 놓인 바둑판도 이어지는 무늬로 알아본다", () => {
    const { texels } = textureOf(picture(96, (x, y) => ((x < 0.5) === (y < 0.5) ? 0 : 255)));
    expect([...texels]).toEqual([...picture(96, (x, y) => ((x < 0.5) === (y < 0.5) ? 0 : 255)).luminance]);
  });

  // 한 장만 보면 우연히 가파른 줄이 이음매에 놓이기도 해서 여러 장의 평균을 본다.
  it.each<[string, readonly ((sheet: Field) => Field)[]]>([
    ["가장자리가 맞지 않는", [(sheet) => sheet]],
    ["한 방향으로만 이어지는", [
      (sheet) => (x, y) => sheet(x + 1, y) * (1 - x) + sheet(x, y) * x,
      (sheet) => (x, y) => sheet(x, y + 1) * (1 - y) + sheet(x, y) * y,
    ]],
  ])("%s 그림도 이음매 없이 이어진다", (_name, variants) => {
    const images = [7.4, 9.4, 13.4, 17.4, 23.4, 30.4].flatMap((cells) => (
      variants.map((variant) => picture(384, (x, y) => 40 + 180 * variant(paper(cells))(x, y)))
    ));
    expect(average(images.map((image) => seamRatio(averageStudioGraySquare(image.luminance, 384, 96), 96)))).toBeGreaterThan(2.5);
    expect(average(images.map((image) => {
      const { size, texels } = textureOf(image);
      return seamRatio(texels, size);
    }))).toBeLessThan(1.2);
  });

  it.each([5.25, 6.4])("선이 뚜렷해 가장자리 차이가 티 나지 않는 무늬(한 폭에 %f번)도 되풀이에 맞춰 자른다", (across) => {
    const { size, texels } = textureOf(picture(384, (x, y) => (
      (x * across) % 1 < 0.7 && (y * across) % 1 < 0.7 ? 40 : 220
    )));
    const areas = darkBlobAreas(texels, size), middle = areas[areas.length >> 1]!;
    expect(areas[0]! / middle).toBeGreaterThan(0.75);
    expect(areas.at(-1)! / middle).toBeLessThan(1.25);
  });

  it.each([
    [7.3, 7.3, 0], [7.3, 7.3, 4], [11.6, 11.6, -3], [5.2, 5.2, 2], [2.6, 2.6, -1.2], [3.7, 2.96, 0], [4.1, 3.8, 0],
  ])("가로 %f번, 세로 %f번 되풀이되는 물방울을 %f도 기울여 찍어도 이음매에서 잘리거나 겹치지 않는다", (across, down, degrees) => {
    const angle = degrees * Math.PI / 180;
    const { size, texels } = textureOf(picture(384, (x, y) => {
      const u = (x * Math.cos(angle) + y * Math.sin(angle)) * across, v = (y * Math.cos(angle) - x * Math.sin(angle)) * down;
      return Math.hypot(u - Math.floor(u) - 0.5, v - Math.floor(v) - 0.5) < 0.34 ? 40 : 220;
    }));
    const areas = darkBlobAreas(texels, size), middle = areas[areas.length >> 1]!;
    expect(areas[0]! / middle).toBeGreaterThan(0.75);
    expect(areas.at(-1)! / middle).toBeLessThan(1.25);
  });

  it.each([8.9, 9.4, 10.4])("되풀이가 없는 얼룩(한 폭에 %f칸)은 길게 잘라 같은 얼룩이 자주 보이지 않는다", (cells) => {
    // 128칸 그림에서 낼 수 있는 가장 긴 타일은 92칸이다.
    expect(textureOf(picture(128, (x, y) => 40 + 180 * paper(cells)(x, y))).size).toBeGreaterThan(86);
  });

  it.each<[string, Field[]]>([
    ["되풀이가 없는 종이", [30.4, 40.4, 50.4, 60.4].map((cells) => (x, y) => 60 + 140 * paper(cells)(x, y))],
    ["되풀이되는 물결", [(x, y) => 127.5 + 60 * Math.sin(2 * Math.PI * 7.3 * x) * Math.sin(2 * Math.PI * 7.3 * y)]],
  ])("%s의 섞은 띠는 나머지보다 옅어지거나 짙어지지 않는다", (_name, fields) => {
    const contrast = average(fields.map((field) => {
      const { size, texels } = textureOf(picture(384, field));
      return blendedContrast(texels, size);
    }));
    expect(contrast).toBeGreaterThan(0.9);
    expect(contrast).toBeLessThan(1.1);
  });

  it("아주 촘촘한 줄이 굵은 물결무늬로 바뀌지 않는다", () => {
    const sheet: Field = (x, y) => 60 + 140 * paper(9.4)(x, y);
    const plain = textureOf(picture(240, sheet)).texels;
    for (const across of [0, 1]) {
      const lined = picture(240, (x, y) => sheet(x, y) + (Math.floor((across ? x : y) * 240) % 2 ? 40 : -40));
      expect(correlation(textureOf(lined).texels, plain)).toBeGreaterThan(0.9);
    }
  });

  it.each<[string, Field]>([
    ["한쪽으로 어두워지는", (x, y) => 1 - 0.3 * x - 0.1 * y],
    ["가장자리가 어두운", (x, y) => 1 - 0.7 * ((x - 0.5) ** 2 + (y - 0.5) ** 2)],
  ])("조명이 %s 사진도 고르게 비춘 사진과 같은 질감이 된다", (_name, light) => {
    const sheet: Field = (x, y) => 220 * (0.88 + 0.12 * paper(19.4)(x, y));
    const even = textureOf(picture(384, sheet)).texels;
    const uneven = textureOf(picture(384, (x, y) => sheet(x, y) * light(x, y))).texels;
    expect(correlation(uneven, even)).toBeGreaterThan(0.95);
  });

  it("대비가 약한 종이도 질감 진하기가 듣도록 검정부터 흰색까지 편다", () => {
    const { texels } = textureOf(picture(384, (x, y) => 200 + 14 * paper(19.4)(x, y)));
    expect([Math.min(...texels), Math.max(...texels)]).toEqual([0, 255]);
  });

  it("넓은 바탕에 작은 점 하나뿐이어도 그 점을 남긴다", () => {
    const { texels } = textureOf(picture(96, (x, y) => (Math.hypot(x - 0.5, y - 0.5) < 0.03 ? 40 : 230)));
    expect([Math.min(...texels), Math.max(...texels)]).toEqual([0, 255]);
  });

  it("그림에서 쓸 넓이를 줄이면 가운데만 크게 쓴다", () => {
    // 가운데 절반에는 가로 네 칸짜리 줄무늬, 바깥에는 세로로 바뀌는 무늬.
    const image = picture(384, (x, y) => {
      const inside = Math.abs(x - 0.5) < 0.25 && Math.abs(y - 0.5) < 0.25;
      return 127.5 + 120 * Math.sin(2 * Math.PI * (inside ? (x - 0.25) * 8 : y * 12));
    });
    const { size, texels } = textureOf(image, 0.5);
    const stripes = Uint8Array.from({ length: size * size }, (_, index) => 127.5 + 120 * Math.sin((2 * Math.PI * 4 * ((index % size) + 0.5)) / size));
    expect(correlation(texels, stripes)).toBeGreaterThan(0.99);
    expect(correlation(textureOf(image).texels, stripes)).toBeLessThan(0.7);
  });

  it.each([[16, 16], [41, 40], [96, 96], [1_024, 96]])("한 변이 %i칸인 그림은 %i칸 타일이 된다", (side, size) => {
    expect(textureOf(picture(side, (x) => (x < 0.5 ? 0 : 255))).size).toBe(size);
  });

  it("무늬가 없는 그림은 만들지 않는다", () => {
    expect(() => makeStudioBrushGrainImageTile(picture(96, () => 210))).toThrow(expect.objectContaining({ code: "blank" }));
    // 조명만 다른 매끈한 벽.
    expect(() => makeStudioBrushGrainImageTile(picture(384, (x) => 200 - 60 * x))).toThrow(expect.objectContaining({ code: "blank" }));
  });
});

/** PNG 머리(서명과 IHDR)만 있는 파일. 크기 검사는 머리만 읽는다. */
function pngFile(width: number, height: number, bytes = 64): File {
  const head = new Uint8Array(Math.max(33, bytes));
  head.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(head.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return new File([head], "paper.png", { type: "image/png" });
}

describe("고른 파일 읽기", () => {
  it("투명한 곳은 흰 종이로 보고, 색은 눈에 보이는 밝기로 바꾼다", async () => {
    const data = new Uint8ClampedArray(16 * 16 * 4).fill(255);
    data.set([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 0, 0, 0, 0, 128]);
    const image = await readStudioBrushGrainImage(pngFile(16, 16), async () => ({ size: 16, data }));
    expect(image.size).toBe(16);
    expect([...image.luminance.subarray(0, 6)]).toEqual([54, 182, 18, 255, 127, 255]);
  });

  it.each([
    ["빈 파일", new File([], "a.png", { type: "image/png" }), "empty"],
    ["그림이 아닌 파일", new File([new Uint8Array(64)], "a.txt"), "type"],
    ["너무 큰 파일", pngFile(100, 100, 16 * 1_024 * 1_024 + 1), "bytes"],
    ["너무 작은 그림", pngFile(300, 12), "small"],
    ["픽셀이 너무 많은 그림", pngFile(9_000, 9_000), "pixels"],
  ])("%s은 풀지 않고 까닭을 알려 준다", async (_name, file, code) => {
    const decode = vi.fn();
    const reason = await readStudioBrushGrainImage(file, decode).catch((error: unknown) => error);
    expect(studioBrushGrainImageErrorCode(reason)).toBe(code);
    expect(decode).not.toHaveBeenCalled();
  });

  it("브라우저가 풀지 못한 그림은 읽지 못했다고 알린다", async () => {
    const reason = await readStudioBrushGrainImage(pngFile(64, 64), async () => { throw new TypeError("decode failed"); }).catch((error: unknown) => error);
    expect(studioBrushGrainImageErrorCode(reason)).toBe("decode");
  });
});
