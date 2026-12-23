/** 고른 그림이 사방으로 이어지는 질감 타일이 된다. */
import { describe, expect, it, vi } from "vitest";

import { averageStudioGray } from "./studio-brush-grain-tile-fit";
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

interface Tile { readonly width: number; readonly height: number; readonly texels: ArrayLike<number> }

/** 맞닿는 가장자리의 차이가 안쪽 이웃끼리의 차이의 몇 배인가. 1 안팎이면 이음매가 보이지 않는다. */
function seamRatio({ width, height, texels }: Tile): number {
  let wrap = 0, inner = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const here = texels[y * width + x]!;
      const right = Math.abs(here - texels[y * width + (x + 1) % width]!), below = Math.abs(here - texels[((y + 1) % height) * width + x]!);
      if (x === width - 1) wrap += right; else inner += right / (width - 1);
      if (y === height - 1) wrap += below; else inner += below / (height - 1);
    }
  }
  return wrap / inner;
}

/** 섞은 띠 한가운데의 대비 ÷ 섞지 않은 곳의 대비. 타일의 첫 1/8이 맞은편과 섞인 띠다. */
function blendedContrast({ width, height, texels }: Tile): number {
  const deviation = (values: number[]) => {
    const mean = average(values);
    return Math.sqrt(average(values.map((value) => (value - mean) ** 2)));
  };
  const blended: number[] = [], untouched: number[] = [];
  Array.from(texels).forEach((value, index) => {
    const x = index % width / width, y = Math.floor(index / width) / height;
    if (Math.min(x, y) >= 1 / 8) untouched.push(value);
    else if ([x, y].some((position) => position >= 1 / 32 && position < 3 / 32)) blended.push(value);
  });
  return deviation(blended) / deviation(untouched);
}

/** 이어 붙인 타일에 보이는 어두운 덩어리들의 넓이(작은 것부터). 맞은편 가장자리끼리는 이웃이다. */
function darkBlobAreas({ width, height, texels }: Tile): number[] {
  const waiting = new Set(Array.from(texels).flatMap((value, index) => (value < 128 ? [index] : [])));
  const areas: number[] = [];
  for (const first of waiting) {
    waiting.delete(first);
    const blob = [first];
    for (const index of blob) {
      const x = index % width, y = Math.floor(index / width);
      for (const next of [y * width + (x + 1) % width, y * width + (x + width - 1) % width, ((y + 1) % height) * width + x, ((y + height - 1) % height) * width + x]) {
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
    const { width, height, texels } = textureOf(dots);
    expect([width, height]).toEqual([192, 192]);
    expect(correlation(texels, dots.luminance)).toBeGreaterThan(0.998);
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
    expect(average(images.map((image) => seamRatio({ width: 384, height: 384, texels: image.luminance })))).toBeGreaterThan(2.5);
    expect(average(images.map((image) => seamRatio(textureOf(image))))).toBeLessThan(1.2);
  });

  it.each([5.25, 6.4])("선이 뚜렷해 가장자리 차이가 티 나지 않는 무늬(한 폭에 %f번)도 되풀이에 맞춰 자른다", (across) => {
    const areas = darkBlobAreas(textureOf(picture(384, (x, y) => (
      (x * across) % 1 < 0.7 && (y * across) % 1 < 0.7 ? 40 : 220
    )))), middle = areas[areas.length >> 1]!;
    expect(areas[0]! / middle).toBeGreaterThan(0.75);
    expect(areas.at(-1)! / middle).toBeLessThan(1.25);
  });

  it.each([
    [7.3, 7.3, 0], [7.3, 7.3, 4], [11.6, 11.6, -3], [5.2, 5.2, 2], [2.6, 2.6, -1.2], [3.7, 2.96, 0], [4.1, 3.8, 0],
  ])("가로 %f번, 세로 %f번 되풀이되는 물방울을 %f도 기울여 찍어도 이음매에서 잘리거나 겹치지 않는다", (across, down, degrees) => {
    const angle = degrees * Math.PI / 180;
    const areas = darkBlobAreas(textureOf(picture(384, (x, y) => {
      const u = (x * Math.cos(angle) + y * Math.sin(angle)) * across, v = (y * Math.cos(angle) - x * Math.sin(angle)) * down;
      return Math.hypot(u - Math.floor(u) - 0.5, v - Math.floor(v) - 0.5) < 0.34 ? 40 : 220;
    }))), middle = areas[areas.length >> 1]!;
    expect(areas[0]! / middle).toBeGreaterThan(0.75);
    expect(areas.at(-1)! / middle).toBeLessThan(1.25);
  });

  it.each([8.9, 9.4, 10.4, 13.4])("되풀이가 없는 얼룩(한 폭에 %f칸)은 길게 잘라 같은 얼룩이 자주 보이지 않는다", (cells) => {
    // 128칸 그림에서 낼 수 있는 가장 긴 타일은 94칸이다.
    const { width, height } = textureOf(picture(128, (x, y) => 40 + 180 * paper(cells)(x, y)));
    expect(Math.min(width, height)).toBeGreaterThan(80);
  });

  it.each<[string, Field[]]>([
    ["되풀이가 없는 종이", [30.4, 40.4, 50.4, 60.4].map((cells) => (x, y) => 60 + 140 * paper(cells)(x, y))],
    ["되풀이되는 물결", [(x, y) => 127.5 + 60 * Math.sin(2 * Math.PI * 7.3 * x) * Math.sin(2 * Math.PI * 7.3 * y)]],
  ])("%s의 섞은 띠는 나머지보다 옅어지거나 짙어지지 않는다", (_name, fields) => {
    const contrast = average(fields.map((field) => blendedContrast(textureOf(picture(384, field)))));
    expect(contrast).toBeGreaterThan(0.9);
    expect(contrast).toBeLessThan(1.1);
  });

  it("아주 촘촘한 줄이 굵은 물결무늬로 바뀌지 않는다", () => {
    const sheet: Field = (x, y) => 60 + 140 * paper(9.4)(x, y);
    const plain = textureOf(picture(1_024, sheet)).texels;
    for (const across of [0, 1]) {
      const lined = picture(1_024, (x, y) => sheet(x, y) + (Math.floor((across ? x : y) * 1_024) % 2 ? 40 : -40));
      expect(correlation(textureOf(lined).texels, plain)).toBeGreaterThan(0.9);
    }
  });

  it.each<[string, Field]>([
    ["한쪽으로 어두워지는", (x, y) => 1 - 0.3 * x - 0.1 * y],
    ["가장자리가 어두운", (x, y) => 1 - 0.7 * ((x - 0.5) ** 2 + (y - 0.5) ** 2)],
  ])("조명이 %s 사진도 고르게 비춘 사진과 같은 질감이 된다", (_name, light) => {
    // 되풀이가 뚜렷해 두 사진을 같은 자리에서 자른다. 결은 12%, 조명은 30%까지 다르다.
    const sheet: Field = (x, y) => 220 * (0.94 + 0.06 * Math.sin(2 * Math.PI * 7.3 * x) * Math.sin(2 * Math.PI * 7.3 * y));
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
    const { width, height, texels } = textureOf(image, 0.5);
    expect([width, height]).toEqual([192, 192]);
    const stripes = Uint8Array.from({ length: 192 * 192 }, (_, index) => 127.5 + 120 * Math.sin((2 * Math.PI * 4 * ((index % 192) + 0.5)) / 192));
    expect(correlation(texels, stripes)).toBeGreaterThan(0.99);
    const whole = textureOf(image);
    expect(correlation(averageStudioGray(whole.texels, whole.width, whole.height, 96, 96), averageStudioGray(stripes, 192, 192, 96, 96))).toBeLessThan(0.7);
  });

  it.each([[16, 16], [41, 41], [96, 96], [256, 256], [1_024, 256]])("이어지는 그림의 한 변이 %i칸이면 타일은 %i칸이다", (side, size) => {
    expect(textureOf(picture(side, (x) => (x < 0.5 ? 0 : 255)))).toMatchObject({ width: size, height: size });
  });

  it.each([256, 345, 384, 700])("한 변이 %i칸인 그림을 345칸까지는 줄이지도 흐리지도 않는다", (side) => {
    // 이웃한 칸끼리의 차이가 무늬의 세기에 견줘 그림에서와 같아야 한다. 줄이면 커지고 흐리면 작아진다.
    const cells = Math.min(side, 345), sheet = picture(side, (x, y) => 40 + 180 * paper(cells / 4)(x, y));
    const fineness = (width: number, texels: ArrayLike<number>) => {
      const mean = average(texels);
      const steps = Array.from(texels).flatMap((value, index) => ((index + 1) % width ? [(texels[index + 1]! - value) ** 2] : []));
      return Math.sqrt(average(steps) / average(Array.from(texels, (value) => (value - mean) ** 2)));
    };
    const { width, texels } = textureOf(sheet);
    const expected = averageStudioGray(sheet.luminance, side, side, cells, cells);
    const ratio = fineness(width, texels) / fineness(cells, expected);
    expect(ratio).toBeGreaterThan(0.85);
    expect(ratio).toBeLessThan(1.15);
  });

  it.each([[3.7, 2.96], [2.96, 3.7], [5.3, 2.7]])("가로 %f번, 세로 %f번 되풀이되는 둥근 점은 타일에서도 둥글다", (across, down) => {
    const radius = 0.3 / Math.max(across, down);
    const { width, height, texels } = textureOf(picture(384, (x, y) => (
      Math.hypot(x - (Math.floor(x * across) + 0.5) / across, y - (Math.floor(y * down) + 0.5) / down) < radius ? 40 : 220
    )));
    // 점 하나의 가로 길이와 세로 길이: 어두운 칸이 가장 많은 줄과 칸줄에서 이어진 길이를 잰다.
    const runs = (length: number, lines: number, at: (step: number, line: number) => number) => {
      let longest = 0;
      for (let line = 0; line < lines; line += 1) {
        for (let step = 0, run = 0; step < 2 * length; step += 1) {
          run = texels[at(step % length, line)]! < 128 ? run + 1 : 0;
          longest = Math.max(longest, run);
        }
      }
      return longest;
    };
    const wide = runs(width, height, (step, line) => line * width + step), tall = runs(height, width, (step, line) => step * width + line);
    expect(wide / tall).toBeGreaterThan(0.94);
    expect(wide / tall).toBeLessThan(1.06);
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
