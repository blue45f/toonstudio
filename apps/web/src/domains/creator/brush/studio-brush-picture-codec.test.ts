/** 회색 그림을 몇 KB로 적고 똑같이 되읽는다. */
import { describe, expect, it } from "vitest";

import { sha256HexPortable } from "../studio-sha256";
import { decodeStudioBrushPicture } from "./studio-brush-picture-codec";
import { encodeStudioBrushPicture } from "./studio-brush-picture-encoder";

type Field = (x: number, y: number) => number;

const drawn = (width: number, height: number, field: Field) => Uint8Array.from(
  { length: width * height },
  (_, index) => Math.min(255, Math.max(0, Math.round(field(index % width, Math.floor(index / width))))),
);

/** 되풀이가 없는 0..1 난수. 칸마다 섞는다. */
function random(x: number, y: number): number {
  const mixed = (Math.imul(x, 374_761_393) + Math.imul(y, 668_265_263)) | 0;
  const hash = Math.imul(mixed ^ (mixed >>> 13), 1_274_126_177);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4_294_967_296;
}

/** 이웃 몇 칸에 걸친 종이 결. 5칸 안팎의 봉우리와 골이 있다. */
const paper: Field = (x, y) => {
  let sum = 0;
  for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) sum += random(x + dx, y + dy) - 0.5;
  return 128 + 45 * sum;
};

function spread(values: ArrayLike<number>): number {
  let sum = 0, squares = 0;
  for (let index = 0; index < values.length; index += 1) {
    sum += values[index]!;
    squares += values[index]! ** 2;
  }
  return Math.sqrt(squares / values.length - (sum / values.length) ** 2);
}

/** 획에 저장된 글자와 그것이 풀린 그림. 하나는 대비가 큰 무늬이고, 하나는 네모 경계를 이어야 하는 매끈한 결이다. */
const STORED_PICTURES = {
  "대비가 큰 무늬": {
    width: 20, height: 12,
    data: "VwD7weA84fvhCE4PkRhQPwBzoMti4L2X9W36FnT5BndYrsVYetuNCO7qQUycSyCpe+pFj5vhU06pfIHu/zojp3dnXTNzBJn9iFk0"
      + "tduubZyRDdq0LMS9BZx/mUXVn+bBevyxu80GJPGtb60fxDPI+az4ETAwCnZ3",
    sha256: "a1c6e5cd68ef78c9e18ffa3367e91ec72b67c4218a59a01a4dfec0299e8d8d2e",
  },
  "매끈한 결": {
    width: 44, height: 30,
    data: "ebiAL0DoAAAAAAALi0DLavtNNFXlCpWO+Lz7Y7QDw2BxtqhNokcNBYzw55vbNFk/Ph1GhzWXaS1B55Qe4EGDzCaXr34vtS8PvP8kmD/168fkskLRYRI7pPmp",
    sha256: "05475e3d40404f7fd9920970f57c1207de82c4e7072d732469cc6a26bbb4c5cb",
  },
} as const;

/** 이웃한 두 열의 평균 차이. 8칸 네모의 경계, 타일의 이음매, 네모 안쪽으로 나눠 잰다. */
function columnSteps(values: ArrayLike<number>, width: number): { border: number; seam: number; inside: number } {
  const steps = Array.from({ length: width }, (_, x) => {
    let sum = 0;
    for (let row = 0; row < values.length; row += width) sum += Math.abs(values[row + x]! - values[row + (x + 1) % width]!);
    return sum;
  });
  const mean = (some: number[]) => some.reduce((sum, step) => sum + step, 0) / some.length;
  return {
    border: mean(steps.filter((_, x) => x % 8 === 7 && x < width - 1)),
    seam: steps[width - 1]!,
    inside: mean(steps.filter((_, x) => x % 8 !== 7 && x < width - 1)),
  };
}

const difference = (a: ArrayLike<number>, b: ArrayLike<number>) => Float64Array.from(a, (value, index) => value - b[index]!);
const bytesOf = (data: string) => atob(data).length;

describe("회색 그림을 작게 적기", () => {
  it.each([[16, 16], [100, 100], [150, 96], [7, 130], [1, 1]])("넉넉하면 %i×%i 그림이 거의 그대로 돌아온다", (width, height) => {
    const gray = drawn(width, height, (x, y) => 128 + 100 * Math.sin(x / 9) * Math.cos(y / 7) + 20 * (random(x, y) - 0.5));
    const encoded = encodeStudioBrushPicture(width, height, gray, 60_000);
    expect(encoded).toMatchObject({ width, height });
    const decoded = decodeStudioBrushPicture(encoded);
    expect(decoded).toHaveLength(width * height);
    expect(Math.max(...difference(decoded, gray).map(Math.abs))).toBeLessThanOrEqual(1);
  });

  it("256칸 종이 결을 4.5KB에 담아도 결의 세기와 자리가 남는다", () => {
    const gray = drawn(256, 256, paper), encoded = encodeStudioBrushPicture(256, 256, gray, 4_608);
    expect(bytesOf(encoded.data)).toBeLessThanOrEqual(4_608);
    const decoded = decodeStudioBrushPicture(encoded);
    expect(spread(decoded) / spread(gray)).toBeGreaterThan(0.85);
    expect(spread(difference(decoded, gray)) / spread(gray)).toBeLessThan(0.55);
  });

  it("규칙적인 무늬와 흐린 얼룩은 같은 크기에서 거의 그대로다", () => {
    const weave: Field = (x, y) => (Math.floor(x / 8) + Math.floor(y / 8)) % 2 * 150 + 50;
    const clouds: Field = (x, y) => 128 + 60 * Math.sin(x / 41) * Math.sin(y / 37) + 40 * Math.sin((x + y) / 23);
    for (const field of [weave, clouds]) {
      const gray = drawn(256, 256, field), decoded = decodeStudioBrushPicture(encodeStudioBrushPicture(256, 256, gray, 4_608));
      expect(spread(difference(decoded, gray)) / spread(gray)).toBeLessThan(0.02);
    }
  });

  it("매끈한 결을 아주 작게 적어도 8칸 네모의 경계와 타일의 이음매가 드러나지 않는다", () => {
    // 가로로 흐르는 나뭇결. 폭 204칸은 8로 나누어떨어지지 않는다.
    const wood: Field = (x, y) => {
      const across = x / 204 * 2 * Math.PI, down = y / 180 * 2 * Math.PI;
      return 128 + 60 * Math.sin(9 * down + 5 * Math.sin(across)) + 25 * Math.sin(across + 5 * down);
    };
    const gray = drawn(204, 180, wood), decoded = decodeStudioBrushPicture(encodeStudioBrushPicture(204, 180, gray, 600));
    const { border, seam, inside } = columnSteps(decoded, 204);
    expect(border / inside).toBeLessThan(2.5);
    expect(seam / inside).toBeLessThan(2.5);
    expect(spread(difference(decoded, gray)) / spread(gray)).toBeLessThan(0.28);
  });

  it("허락한 크기를 넘지 않으면서, 크기를 더 주면 더 닮는다", () => {
    const gray = drawn(192, 192, paper);
    const errors = [400, 1_500, 4_608, 12_000].map((bytes) => {
      const encoded = encodeStudioBrushPicture(192, 192, gray, bytes);
      expect(bytesOf(encoded.data)).toBeLessThanOrEqual(bytes);
      return spread(difference(decodeStudioBrushPicture(encoded), gray));
    });
    expect(errors).toEqual([...errors].sort((a, b) => b - a));
    expect(errors[3]! / errors[0]!).toBeLessThan(0.2);
  });

  it.each(Object.entries(STORED_PICTURES))("저장된 글자는 언제나 같은 그림으로 풀린다: %s", (_, { sha256, ...stored }) => {
    // 결과가 달라지면 이미 그린 그림이 달라진다.
    expect(sha256HexPortable(decodeStudioBrushPicture(stored))).toBe(sha256);
  });

  it("망가진 글자도 끝까지 읽고, 그림의 크기를 지킨다", () => {
    for (const data of ["AAAA", "////", "/w==", btoa("\u00a5".repeat(600)), btoa(Array.from({ length: 900 }, (_, index) => String.fromCharCode(Math.floor(random(index, 3) * 256))).join(""))]) {
      expect(decodeStudioBrushPicture({ width: 256, height: 40, data })).toHaveLength(256 * 40);
    }
  });
});

