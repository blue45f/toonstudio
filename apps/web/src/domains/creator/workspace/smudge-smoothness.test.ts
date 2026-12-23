/**
 * 문지른 자국이 매끄러운지.
 *
 * 도장은 바로 앞 도장 자리의 색을 끌어온다. 도장 사이가 선보다 넓으면 끌려온 선이 그 간격으로 줄지어 남아 빗살처럼 보인다.
 */
import { describe, expect, it } from "vitest";

import { smudgeStroke, type SmudgeStrokeOptions } from "./smudge";
import { smudgeStride } from "./smudge-path";

type Rgba = readonly [number, number, number, number];

const WHITE: Rgba = [255, 255, 255, 255];
const INK: Rgba = [20, 20, 24, 255];

function picture(width: number, height: number, colorAt: (x: number, y: number) => Rgba): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(colorAt(x, y), (y * width + x) * 4);
  return data;
}

/** 어두워졌다가 다시 밝아지는 골의 수. 8단계(0~255)보다 얕은 골은 눈에 띄지 않아 세지 않는다. */
function countDips(values: readonly number[], depth = 8): number {
  let dips = 0, high = values[0]!, low = values[0]!, falling = false;
  for (const value of values) {
    if (falling) {
      if (value < low) low = value;
      else if (value > low + depth) { dips += 1; falling = false; high = value; }
    } else if (value > high) high = value;
    else if (value < high - depth) { falling = true; low = value; }
  }
  return dips;
}

type Way = "가로" | "세로";

/** 선을 가로질러 문지른 뒤, 획의 가운데에서 가장자리까지 세 칸마다 선 앞쪽의 밝기를 읽는다. */
function smearsAcrossLine(way: Way, radius: number, lineWidth: number, strength: number, options: SmudgeStrokeOptions): number[][] {
  const long = Math.round(radius * 9), wide = Math.round(radius * 2) + 20, line = Math.round(radius * 3), middle = wide / 2;
  const width = way === "가로" ? long : wide, height = way === "가로" ? wide : long;
  const place = (along: number, side: number) => (way === "가로" ? { x: along, y: side } : { x: side, y: along });
  const data = picture(width, height, (x, y) => {
    const along = way === "가로" ? x : y;
    return along >= line && along < line + lineWidth ? INK : WHITE;
  });
  smudgeStroke(data, width, height, [place(radius, middle), place(radius * 8, middle)], radius, strength, options);
  const read = (side: number) => Array.from({ length: long - line - lineWidth }, (_, index) => {
    const { x, y } = place(line + lineWidth + index, side);
    return data[(y * width + x) * 4]!;
  });
  return Array.from({ length: Math.ceil(radius / 3) }, (_, index) => read(Math.floor(middle) + index * 3));
}

describe("문지른 자국의 매끄러움", () => {
  const brushes: readonly (readonly [string, SmudgeStrokeOptions])[] = [
    ["기본 붓", {}], ["단단한 붓", { hardness: 0.8 }], ["물감처럼 섞는 붓", { mixModel: "pigment" }],
  ];

  describe.each(brushes)("%s", (_name, options) => {
    it.each([
      [28, 4, 0.45], [28, 4, 0.8], [28, 3, 1], [112, 6, 0.45], [112, 6, 0.8],
      // 도장이 두 칸씩 움직이는 크기다. 한 자리만 읽으면 짝수 칸과 홀수 칸이 섞이지 않아 잔결이 남는다.
      [40 / 3, 1, 0.45], [40 / 3, 3, 0.8], [14, 3, 0.45], [16, 1, 0.45],
      // 읽는 자리 사이가 선보다 벌어지면, 붓의 옆쪽에 선이 옅게 줄지어 남는다.
      [26, 1, 0.45], [28, 3, 0.45], [30, 1, 0.2], [33, 2, 0.45], [60, 4, 0.2],
    ])(
      "반지름 %d px 로 %i px 선을 세기 %d 로 문질러도 선의 복사본이 줄지어 남지 않는다",
      (radius, lineWidth, strength) => {
        for (const way of ["가로", "세로"] as const) {
          for (const smear of smearsAcrossLine(way, radius, lineWidth, strength, options)) {
            // 끌려온 선 자체가 만드는 골 하나까지는 자연스럽다.
            expect(countDips(smear)).toBeLessThanOrEqual(1);
          }
        }
      },
    );
  });

  it.each([
    [420, 0.45], [420, 1], [567, 0.45], [567, 0.8], [567, 1], [833, 0.45], [833, 1],
  ])("큰 그림의 아주 큰 붓(반지름 %i px, 세기 %d)은 도장을 더 띄워도 선의 복사본이 줄지어 남지 않는다", (radius, strength) => {
    const width = 5200, height = 12, from = 2000;
    for (const lineWidth of [4, 24]) {
      const data = picture(width, height, (x) => (x >= from && x < from + lineWidth ? INK : WHITE));
      smudgeStroke(data, width, height, [{ x: 900, y: 6 }, { x: 4400, y: 6 }], radius, strength);
      const smear = Array.from({ length: 2400 }, (_, index) => data[(6 * width + from + lineWidth + index) * 4]!);
      expect(countDips(smear)).toBe(0);
    }
  });

  it("도장 사이는 붓이 클수록 넓고, 아주 큰 붓에서도 반지름의 0.35배를 넘지 않는다", () => {
    expect([10, 60, 80, 100, 400, 560, 1000].map((radius) => Math.round((smudgeStride(radius) / radius) * 100))).toEqual([15, 15, 20, 25, 25, 35, 35]);
    expect(smudgeStride(4000)).toBe(512);
  });

  it.each([[0.3], [0.45], [0.7], [0.9], [1]])("불투명한 그림의 짧은 계산은 알파를 곱해 섞는 계산과 같은 색을 낸다(세기 %d)", (strength) => {
    const width = 220, height = 90;
    const smudged = (alpha: number) => {
      // 알파 254 는 눈에는 불투명하지만 짧은 계산을 쓰지 않는다.
      const data = picture(width, height, (x, y) => [(x * 37 + y * 11) % 256, (x * 5 + y * 71) % 256, x < 110 ? 30 : 220, alpha]);
      smudgeStroke(data, width, height, [{ x: 40, y: 30 }, { x: 180, y: 62 }], 24, strength, { hardness: 0.6 });
      return data;
    };
    const opaque = smudged(255), almost = smudged(254);
    let worst = 0;
    for (let at = 0; at < opaque.length; at += 1) if (at % 4 !== 3) worst = Math.max(worst, Math.abs(opaque[at]! - almost[at]!));
    expect(worst).toBeLessThanOrEqual(2);
  });

  it.each([
    [28, 0.1], [28, 0.2], [28, 0.45], [12, 0.2], [12, 0.45],
  ])("한 픽셀에 한 단계씩 밝아지는 명암도 반지름 %i px, 세기 %d 만큼 끌려간다", (radius, strength) => {
    const width = 240, height = 100, row = 50;
    const stroke = [{ x: 40, y: row }, { x: 200, y: row }];
    const smudged = (colorAt: (x: number) => number) => {
      const data = picture(width, height, (x) => [colorAt(x), colorAt(x), colorAt(x), 255]);
      smudgeStroke(data, width, height, stroke, radius, strength);
      return (x: number) => data[(row * width + x) * 4]!;
    };
    // 또렷한 경계에서 색이 끌려간 거리(px). 명암에서는 그 거리만큼의 단계가 바뀌어야 한다. 도장마다 바뀌는 양이 한 단계보다 작아도 쌓인다.
    const edge = smudged((x) => (x < 100 ? 0 : 255));
    const dragged = Array.from({ length: 90 }, (_, index) => (255 - edge(100 + index)) / 255).reduce((a, b) => a + b, 0);
    const ramp = smudged((x) => 10 + x);
    const moved = Array.from({ length: 60 }, (_, index) => 10 + 110 + index - ramp(110 + index)).reduce((a, b) => a + b, 0) / 60;
    expect(moved / dragged).toBeGreaterThan(0.8);
    expect(moved / dragged).toBeLessThan(1.2);
  });

  it.each([
    ["획이 시작하는 자리", [{ x: 160, y: 110 }, { x: 360, y: 110 }]],
    ["직각으로 꺾은 자리", [{ x: 160, y: 200 }, { x: 160, y: 110 }, { x: 360, y: 110 }]],
    ["되돌아온 자리", [{ x: 360, y: 110 }, { x: 160, y: 110 }, { x: 360, y: 110 }]],
  ])("%s에서도 붓이 닿은 적 없는 색은 끌어오지 않는다", (_name, stroke) => {
    // 반지름 100 px 붓의 왼쪽 끝은 x = 60 이고, 검정은 x = 58 까지다.
    const width = 500, height = 320;
    const data = picture(width, height, (x) => (x < 59 ? INK : WHITE));
    smudgeStroke(data, width, height, stroke, 100, 1, { hardness: 1 });
    let darkest = 255;
    for (let y = 0; y < height; y += 1) for (let x = 60; x < width; x += 1) darkest = Math.min(darkest, data[(y * width + x) * 4]!);
    expect(darkest).toBe(255);
  });

  it.each([
    [8, 45], [12, 45], [20, 45], [28, 45], [60, 45], [8, 45.3], [28, 45.6], [16, 47], [28, 50], [12, 40],
  ])("계단진 대각선을 가로질러 문질러도(반지름 %i px, %d°) 한 칸씩 걸러 진한 체스판 무늬가 생기지 않는다", (radius, degrees) => {
    const size = Math.round(radius * 6) + 30, start = Math.round(radius * 1.4) + 6, line = 2 * Math.round(start + radius * 0.6);
    const turn = (degrees * Math.PI) / 180, from = start - radius * 0.4, reach = radius * 4;
    for (const lineWidth of [1, 3]) {
      for (const strength of [0.2, 0.45, 0.8, 1]) {
        const data = picture(size, size, (x, y) => (x + y >= line && x + y < line + lineWidth ? INK : WHITE));
        smudgeStroke(data, size, size, [{ x: from, y: from }, { x: from + Math.cos(turn) * reach, y: from + Math.sin(turn) * reach }], radius, strength);
        const middle = Math.round(line / 2), side = Math.round(radius * 0.4);
        for (let row = middle - side; row <= middle + side; row += 2) {
          const smear = Array.from({ length: size - line - lineWidth + row }, (_, index) => data[(row * size + line + lineWidth - row + index) * 4]!);
          expect(countDips(smear)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it.each([
    [28, 45], [60, 45], [112, 45], [28, 20], [28, 40], [60, 50],
  ])("비스듬한 선을 그 방향으로 따라 문지르면(반지름 %i px, %d°) 선은 제자리에서 조금 부드러워질 뿐이다", (radius, degrees) => {
    const size = radius * 6, middle = size / 2, turn = (degrees * Math.PI) / 180, along = Math.cos(turn), across = Math.sin(turn);
    const data = picture(size, size, (x, y) => {
      const ink = Math.max(0, Math.min(1, 2.5 - Math.abs((y - middle) * along - (x - middle) * across)));
      return [255 - 235 * ink, 255 - 235 * ink, 255 - 235 * ink, 255];
    });
    const reach = radius * 1.8;
    smudgeStroke(data, size, size, [
      { x: middle - along * reach, y: middle - across * reach }, { x: middle + along * reach, y: middle + across * reach },
    ], radius, 0.45);
    let ink = 0, off = 0, spread = 0;
    for (let distance = -20; distance <= 20; distance += 1) {
      for (let side = -12; side <= 12; side += 0.5) {
        const x = Math.round(middle + along * distance - across * side), y = Math.round(middle + across * distance + along * side);
        const dark = 255 - data[(y * size + x) * 4]!;
        ink += dark;
        off += dark * side;
        spread += dark * side * side;
      }
    }
    expect(Math.abs(off / ink)).toBeLessThan(0.15);
    // 문지르기 전의 폭(표준편차)은 1.25px 이다.
    expect(Math.sqrt(spread / ink)).toBeLessThan(1.8);
  });

  it.each([28, 8])("스무 번 왔다 갔다 한 긴 획도 끝까지 문지른다(반지름 %i px)", (radius) => {
    const width = 640, height = 400;
    const checker = () => picture(width, height, (x, y) => (((x >> 4) + (y >> 4)) % 2 === 0 ? INK : WHITE));
    const data = checker(), before = checker();
    const points = Array.from({ length: 21 }, (_, turn) => ({ x: turn % 2 ? 610 : 30, y: 30 + turn * 17 })); // 약 12,000px
    smudgeStroke(data, width, height, points, radius, 0.45);
    const lastRow = points.at(-1)!.y * width;
    expect(Array.from({ length: 100 }, (_, x) => (lastRow + 200 + x) * 4).some((at) => data[at] !== before[at])).toBe(true);
  });

  // 값은 도장 사이가 반지름의 0.35배이던 때 잰 것이다. 줄무늬를 없애면서 세기의 느낌까지 바꾸지 않는다.
  it.each([
    [0.2, undefined, 4.3, 90], [0.45, undefined, 12.1, 234], [0.8, undefined, 35.9, 552],
    [1, undefined, 84.8, 931], [0.6, 0.8, 64, 2042], [1, 1, 243.8, 10886],
  ])("세기 %d, 단단함 %s: 색이 끌려가는 양은 도장을 띄엄띄엄 찍던 때와 비슷하다", (strength, hardness, midRow, whole) => {
    const width = 360, height = 80, edge = 100;
    const data = picture(width, height, (x) => (x < edge ? [0, 0, 0, 255] : WHITE));
    smudgeStroke(data, width, height, [{ x: 40, y: 40 }, { x: 320, y: 40 }], 28, strength, { hardness });
    const dragged = (row: number) => Array.from({ length: width - edge }, (_, index) => (255 - data[(row * width + edge + index) * 4]!) / 255).reduce((a, b) => a + b, 0);
    const total = Array.from({ length: height }, (_, row) => dragged(row)).reduce((a, b) => a + b, 0);
    expect(dragged(40) / midRow).toBeGreaterThan(0.75);
    expect(dragged(40) / midRow).toBeLessThan(1.25);
    expect(total / whole).toBeGreaterThan(0.75);
    expect(total / whole).toBeLessThan(1.25);
  });

  it.each([[0.1], [-0.27], [0.8], [3.7], [1.5], [2 / 3], [0.5], [4 / 3]])("기울기가 %d 인 획에서도 색은 획을 벗어나지 않고 따라간다", (slope) => {
    const width = 420, height = 420, radius = 30, reach = Math.hypot(1, slope);
    const at = (distance: number) => ({ x: 210 + distance / reach, y: 210 + distance * slope / reach });
    const start = at(-150), end = at(150);
    // 획의 시작 둘레만 까맣다.
    const data = picture(width, height, (x, y) => (Math.hypot(x - start.x, y - start.y) < 40 ? [0, 0, 0, 255] : WHITE));
    smudgeStroke(data, width, height, [start, end], radius, 1);
    for (const distance of [-60, 0, 60, 120]) {
      const middle = at(distance);
      let ink = 0, off = 0;
      for (let side = -20; side <= 20; side += 1) {
        const x = Math.round(middle.x - side * slope / reach), y = Math.round(middle.y + side / reach);
        const dark = 255 - data[(y * width + x) * 4]!;
        ink += dark;
        off += dark * side;
      }
      expect(ink).toBeGreaterThan(0);
      expect(Math.abs(off / ink)).toBeLessThan(1.5);
    }
  });
});
