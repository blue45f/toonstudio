import { describe, expect, it } from "vitest";

import {
  groupStudioComicOcrTextBlocks,
  otsuStudioComicOcrThreshold,
  splitStudioComicOcrLines,
  splitStudioComicOcrWideLine,
  studioComicOcrInkMask,
  studioComicOcrInkSide,
  toStudioComicOcrGray,
} from "./studio-comic-ocr-layout";
import type { StudioComicOcrBox, StudioComicOcrDetection, StudioComicOcrLabel } from "./studio-comic-ocr-types";

function box(x1: number, y1: number, x2: number, y2: number): StudioComicOcrBox {
  return { x1, y1, x2, y2 };
}

function det(label: StudioComicOcrLabel, value: StudioComicOcrBox, score = 0.9): StudioComicOcrDetection {
  return { label, box: value, score };
}

/** 합성 글리프를 그릴 회색조 영역(행 우선). */
interface Raster {
  readonly width: number;
  readonly height: number;
  readonly gray: Uint8ClampedArray;
}

function blank(width: number, height: number, value = 255): Raster {
  return { width, height, gray: new Uint8ClampedArray(width * height).fill(value) };
}

/** [x1, x2) × [y1, y2)를 value로 칠한다. */
function paint(raster: Raster, x1: number, y1: number, x2: number, y2: number, value = 0): void {
  for (let y = y1; y < y2; y += 1) raster.gray.fill(value, y * raster.width + x1, y * raster.width + x2);
}

/** 사각형 글리프 count개를 한 줄로 그린다. 잉크 가로 범위의 끝(배타)을 돌려준다. */
function glyphRow(raster: Raster, left: number, top: number, height: number, count: number, glyph = 16, gap = 4): number {
  for (let index = 0; index < count; index += 1) {
    const x = left + index * (glyph + gap);
    paint(raster, x, top, x + glyph, top + height);
  }
  return left + count * glyph + (count - 1) * gap;
}

function invert(raster: Raster): Raster {
  return { ...raster, gray: raster.gray.map((value) => 255 - value) };
}

function split(raster: Raster, trimSides = false): StudioComicOcrBox[] {
  return splitStudioComicOcrLines(raster.gray, raster.width, raster.height, { trimSides });
}

/** 줄 세 개(높이 20, 간격 20, 글리프 5개)를 그린 200×120 영역. */
function threeLines(): Raster {
  const raster = blank(200, 120);
  for (const top of [10, 50, 90]) glyphRow(raster, 40, top, 20, 5);
  return raster;
}

/** 줄 높이 20 → 위아래 여백 2.4px(바깥으로 내림·올림), 잉크 [40, 136) ± 5px. */
const THREE_LINE_BOXES = [box(35, 7, 141, 33), box(35, 47, 141, 73), box(35, 87, 141, 113)];

describe("글자 덩어리 묶기", () => {
  it("말풍선 안 글자는 겹치는 넓이가 가장 큰 말풍선에 붙고, 겹침이 글자 넓이의 절반보다 작으면 말풍선 밖 글자가 된다", () => {
    const left = box(0, 0, 100, 100);
    const right = box(80, 0, 200, 100);
    const result = groupStudioComicOcrTextBlocks([
      det("bubble", left),
      det("bubble", right),
      // [70, 110) × [10, 30): 왼쪽 말풍선과 30, 오른쪽과 30 겹침 → 같으면 작은 말풍선(왼쪽).
      det("text_bubble", box(70, 10, 110, 30)),
      // [90, 130) × [40, 60): 오른쪽과 40(전부), 왼쪽과 10 → 오른쪽.
      det("text_bubble", box(90, 40, 130, 60)),
      // [180, 260) × [70, 90): 오른쪽과 20/80 = 0.25 → 말풍선 밖.
      det("text_bubble", box(180, 70, 260, 90)),
    ]);
    expect(result.bubbles).toBe(2);
    expect(result.skippedVertical).toBe(0);
    expect(result.blocks).toEqual([
      { id: "b1", kind: "bubble-text", textBox: box(70, 10, 110, 30), textBoxes: [box(70, 10, 110, 30)], container: left, order: 0 },
      { id: "b2", kind: "bubble-text", textBox: box(90, 40, 130, 60), textBoxes: [box(90, 40, 130, 60)], container: right, order: 1 },
      { id: "b3", kind: "free-text", textBox: box(180, 70, 260, 90), textBoxes: [box(180, 70, 260, 90)], order: 2 },
    ]);
    expect(result.blocks[2]).not.toHaveProperty("container");
  });

  it("말풍선 밖 글자도 말풍선 안에 0.8 이상 들어가면 말풍선 안 글자로 보고, 그보다 적으면 말풍선 밖 글자로 둔다", () => {
    const bubble = box(0, 0, 100, 100);
    // 가로 100px 중 80px이 말풍선 안 → 0.8.
    const inside = groupStudioComicOcrTextBlocks([det("bubble", bubble), det("text_free", box(20, 10, 120, 30))]);
    expect(inside.blocks).toEqual([
      expect.objectContaining({ kind: "bubble-text", container: bubble, textBox: box(20, 10, 120, 30) }),
    ]);
    // 79px만 안 → 0.79.
    const outside = groupStudioComicOcrTextBlocks([det("bubble", bubble), det("text_free", box(21, 10, 121, 30))]);
    expect(outside.blocks).toEqual([expect.objectContaining({ kind: "free-text", textBox: box(21, 10, 121, 30) })]);
    expect(outside.bubbles).toBe(1);
  });

  it("한 말풍선 안의 글자 상자들은 덩어리 하나로 합치고 위에서 아래 순서로 둔다", () => {
    const bubble = box(0, 0, 200, 200);
    const result = groupStudioComicOcrTextBlocks([
      det("text_bubble", box(30, 120, 170, 150)),
      det("bubble", bubble),
      det("text_bubble", box(40, 20, 160, 50)),
      det("text_free", box(50, 70, 150, 100)),
    ]);
    expect(result.blocks).toEqual([
      {
        id: "b1",
        kind: "bubble-text",
        textBox: box(30, 20, 170, 150),
        textBoxes: [box(40, 20, 160, 50), box(50, 70, 150, 100), box(30, 120, 170, 150)],
        container: bubble,
        order: 0,
      },
    ]);
  });

  it("높이 / 너비가 2.5 이상인 글자 상자는 세로쓰기로 보고 건너뛰며 센다", () => {
    const result = groupStudioComicOcrTextBlocks([
      det("bubble", box(0, 0, 100, 300)),
      det("text_bubble", box(40, 20, 60, 70)), // 50 / 20 = 2.5 → 건너뜀.
      det("text_free", box(300, 0, 320, 49.8)), // 49.8 / 20 = 2.49 → 읽음.
      det("text_free", box(400, 0, 410, 100)), // 10 → 건너뜀.
    ]);
    expect(result.skippedVertical).toBe(2);
    expect(result.bubbles).toBe(1);
    expect(result.blocks).toEqual([expect.objectContaining({ id: "b1", kind: "free-text", textBox: box(300, 0, 320, 49.8) })]);
  });

  it("다른 클래스로 같은 글자를 두 번 잡은 상자는 덩어리 하나로 합친다", () => {
    const bubble = box(0, 0, 100, 100);
    const result = groupStudioComicOcrTextBlocks([
      det("bubble", bubble),
      det("text_bubble", box(60, 20, 100, 50)),
      // 말풍선 안 비율 1200/1650 ≈ 0.73(0.8 미만)이라 말풍선 밖 글자 후보지만, 위 상자를 다 품어 같은 글자다.
      det("text_free", box(60, 20, 115, 50)),
      // 말풍선 없는 두 상자가 같은 글자(작은 쪽이 큰 쪽에 다 들어감)면 말풍선 밖 덩어리 하나가 된다.
      det("text_bubble", box(300, 300, 400, 340)),
      det("text_free", box(310, 305, 390, 335)),
    ]);
    expect(result.blocks).toEqual([
      expect.objectContaining({
        id: "b1",
        kind: "bubble-text",
        textBox: box(60, 20, 115, 50),
        textBoxes: [box(60, 20, 100, 50), box(60, 20, 115, 50)],
        container: bubble,
      }),
      expect.objectContaining({
        id: "b2",
        kind: "free-text",
        textBox: box(300, 300, 400, 340),
        textBoxes: [box(300, 300, 400, 340), box(310, 305, 390, 335)],
      }),
    ]);
  });

  it("좌표가 유한하지 않거나 넓이가 없는 상자는 무시하고, 글자가 없는 말풍선도 말풍선 수에 센다", () => {
    const result = groupStudioComicOcrTextBlocks([
      det("bubble", box(0, 0, 100, 100)),
      det("bubble", box(0, 0, Number.NaN, 100)),
      det("bubble", box(200, 200, 300, 300)),
      det("text_bubble", box(10, 10, 10, 50)),
      det("text_free", box(Number.POSITIVE_INFINITY, 0, 10, 10)),
      det("text_bubble", box(20, 20, 80, 40)),
    ]);
    expect(result.bubbles).toBe(2);
    expect(result.skippedVertical).toBe(0);
    expect(result.blocks.map((block) => block.textBox)).toEqual([box(20, 20, 80, 40)]);
  });

  it("읽기 순서: 위에서 아래로 읽고, 세로 범위가 낮은 쪽 높이의 절반 이상 겹치면 같은 행으로 보아 왼쪽부터 읽는다", () => {
    const detections = [
      det("text_free", box(300, 10, 400, 50)), // A: 첫 행 오른쪽(겹침 30/40 → 같은 행).
      det("text_free", box(10, 20, 110, 60)), // B: 첫 행 왼쪽.
      det("text_free", box(150, 41, 250, 81)), // C: A와 9/40, B와 19/40 → 둘째 행.
      det("text_free", box(10, 70, 110, 110)), // D: C와 11/40 → 셋째 행.
      det("text_free", box(300, 80, 400, 120)), // E: D와 30/40 → 셋째 행 오른쪽.
    ];
    const result = groupStudioComicOcrTextBlocks(detections);
    expect(result.blocks.map((block) => [block.id, block.order, block.textBox.x1, block.textBox.y1])).toEqual([
      ["b1", 0, 10, 20],
      ["b2", 1, 300, 10],
      ["b3", 2, 150, 41],
      ["b4", 3, 10, 70],
      ["b5", 4, 300, 80],
    ]);
    // 입력 순서를 바꿔도 같은 순서·id가 나온다.
    const reversed = groupStudioComicOcrTextBlocks([...detections].reverse());
    expect(reversed.blocks).toEqual(result.blocks);
  });

  it("작은 덩어리는 기준 덩어리와 낮은 쪽 높이로 겹침을 재므로 큰 덩어리 옆이면 같은 행이 된다", () => {
    const result = groupStudioComicOcrTextBlocks([
      det("text_free", box(10, 0, 200, 400)), // 키 큰 효과음(높이 / 너비 2.1이라 세로쓰기는 아니다).
      det("text_free", box(250, 150, 350, 180)), // 효과음 세로 범위 안의 작은 글자 → 같은 행.
      det("text_free", box(250, 390, 350, 430)), // 겹침 10/40 → 다음 행.
    ]);
    expect(result.blocks.map((block) => block.textBox.x1 + ":" + block.textBox.y1)).toEqual(["10:0", "250:150", "250:390"]);
  });

  it("입력 배열과 상자를 바꾸지 않는다", () => {
    const detections = Object.freeze([
      Object.freeze(det("bubble", Object.freeze(box(0, 0, 100, 100)))),
      Object.freeze(det("text_bubble", Object.freeze(box(30, 60, 70, 80)))),
      Object.freeze(det("text_bubble", Object.freeze(box(30, 20, 70, 40)))),
    ]);
    const result = groupStudioComicOcrTextBlocks(detections);
    expect(result.blocks[0].textBoxes).toEqual([box(30, 20, 70, 40), box(30, 60, 70, 80)]);
    expect(detections[1].box).toEqual(box(30, 60, 70, 80));
  });
});

describe("회색조와 Otsu 문턱", () => {
  it("Rec.601 휘도를 반올림하고 알파는 쓰지 않는다", () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 255, 128, 255, 255, 255, 0, 0, 0, 0, 255, 10, 20, 30, 255]);
    expect([...toStudioComicOcrGray(rgba, 3, 2)]).toEqual([76, 150, 29, 255, 0, 18]);
  });

  it("버퍼 길이나 크기가 맞지 않으면 RangeError", () => {
    expect(() => toStudioComicOcrGray(new Uint8ClampedArray(15), 2, 2)).toThrow(RangeError);
    expect(() => toStudioComicOcrGray(new Uint8ClampedArray(0), 0, 0)).toThrow(RangeError);
    expect(() => splitStudioComicOcrLines(new Uint8ClampedArray(10), 3, 3, { trimSides: false })).toThrow(RangeError);
    expect(() => splitStudioComicOcrWideLine(new Uint8ClampedArray(9), 3, 3.5, box(0, 0, 1, 1))).toThrow(RangeError);
  });

  it("두 무리로 나뉜 값 사이에 문턱을 두고, 문턱 이하가 어두운 쪽이다", () => {
    const values = [...Array(60).fill(40), 38, 42, ...Array(40).fill(200), 205];
    const threshold = otsuStudioComicOcrThreshold(values);
    expect(threshold).toBeGreaterThanOrEqual(42);
    expect(threshold).toBeLessThan(200);
    // 두 값뿐이면 분산이 같은 문턱 가운데 가장 작은 값(아래 값)이다.
    expect(otsuStudioComicOcrThreshold(new Uint8ClampedArray([0, 255, 255, 0]))).toBe(0);
  });

  it("값이 한 가지면 그 값, 값이 없으면 0이고, 유한하지 않은 값은 빼고 소수는 반올림한다", () => {
    expect(otsuStudioComicOcrThreshold(new Uint8ClampedArray([77, 77, 77]))).toBe(77);
    expect(otsuStudioComicOcrThreshold([])).toBe(0);
    expect(otsuStudioComicOcrThreshold([Number.NaN, 10.4, Number.POSITIVE_INFINITY, 199.6, 300, -5])).toBe(10);
  });
});

describe("잉크 쪽 판정", () => {
  it("소수 쪽이 잉크라 흰 바탕 검은 글자와 어두운 바탕 흰 글자를 모두 잉크 1로 표시한다", () => {
    const raster = threeLines();
    const ink = studioComicOcrInkMask(raster.gray, raster.width, raster.height);
    expect(ink[10 * raster.width + 45]).toBe(1); // 글리프 안.
    expect(ink[2 * raster.width + 2]).toBe(0); // 바탕.
    const night = invert(raster);
    expect(studioComicOcrInkSide(night.gray, night.width, night.height).inkIsDark).toBe(false);
    expect([...studioComicOcrInkMask(night.gray, night.width, night.height)]).toEqual([...ink]);
  });

  it("소수 쪽이 30% 이상으로 애매하면 바깥 테두리의 60% 이상을 차지하는 쪽을 바탕으로 본다", () => {
    // 60×24의 60%가 검은 글리프지만 테두리는 대부분 흰 바탕이라 어두운 쪽이 잉크다.
    const raster = blank(60, 24);
    for (const left of [4, 24, 44]) paint(raster, left, 3, left + 16, 21);
    expect(studioComicOcrInkSide(raster.gray, 60, 24).inkIsDark).toBe(true);
  });
});

describe("줄 나누기", () => {
  it("사각형 글리프 세 줄을 줄 상자 세 개로 나누고, 위아래로 줄 높이의 12%, 좌우로 0.25배 여백을 둔다", () => {
    expect(split(threeLines())).toEqual(THREE_LINE_BOXES);
  });

  it("어두운 바탕의 흰 글자도 같은 줄로 읽는다(소수 쪽을 잉크로 본다)", () => {
    expect(split(invert(threeLines()))).toEqual(THREE_LINE_BOXES);
  });

  it("말풍선 테두리선이 양옆에 있으면 trimSides가 가운데 90% 열로 행을 세어 줄을 나누고, 떨어진 테두리는 줄 상자에 넣지 않는다", () => {
    const raster = threeLines();
    paint(raster, 0, 0, 4, 120);
    paint(raster, 196, 0, 200, 120);
    // 테두리를 세면 모든 행이 켜져 영역 전체가 한 줄이 된다.
    expect(split(raster, false)).toEqual([box(0, 0, 200, 120)]);
    expect(split(raster, true)).toEqual(THREE_LINE_BOXES);
  });

  it("trimSides에서 가장자리 5% 안의 글자는 짧은 빈 열을 건너 줄 범위에 넣는다", () => {
    const raster = blank(400, 40);
    // 양옆 20열은 행 투영에서 빠진다. 첫 글자 [5, 18)은 그 안에 있고 다음 글자와 6px(줄 높이 0.5배 미만) 떨어져 있다.
    paint(raster, 5, 10, 18, 30);
    const right = glyphRow(raster, 24, 10, 20, 8);
    expect(right).toBe(180);
    // 잉크 [5, 180) ± 5px.
    expect(split(raster, true)).toEqual([box(0, 7, 185, 33)]);
  });

  it("잉크가 max(2px, 너비의 1%)보다 적은 행은 켜지지 않는다", () => {
    const thin = blank(400, 40);
    paint(thin, 100, 10, 103, 30); // 행마다 3px < 4px.
    expect(split(thin)).toEqual([]);
    const enough = blank(400, 40);
    paint(enough, 100, 10, 104, 30); // 행마다 4px.
    expect(split(enough)).toEqual([box(95, 7, 109, 33)]);
    expect(split(blank(50, 50))).toEqual([]);
  });

  it("자모가 위아래로 쌓여 빈 행이 생긴 음절(예: 흠)은 글자 폭을 기준으로 간격을 합쳐 한 줄로 읽는다", () => {
    const raster = blank(60, 52);
    const at = (x1: number, y1: number, x2: number, y2: number) => paint(raster, 10 + x1, 6 + y1, 10 + x2, 6 + y2);
    at(14, 0, 26, 3); // 위 짧은 획.
    at(6, 5, 34, 8); // 가로획(간격 2).
    at(10, 10, 30, 20); // 동그라미(간격 2).
    paint(raster, 23, 19, 37, 23, 255);
    at(2, 23, 38, 26); // ㅡ(간격 3).
    at(8, 29, 32, 40); // ㅁ(간격 3).
    paint(raster, 21, 38, 39, 43, 255);
    // 띠 높이 [3, 3, 10, 3, 11]의 중앙값 3만 보면 다섯 줄로 갈린다. 글자 폭 24가 기준이라 간격 7.2px 미만을 합친다.
    expect(split(raster)).toEqual([box(2, 1, 58, 51)]);
  });

  it("느낌표의 점처럼 가까운 조각은 줄에 붙인다", () => {
    const raster = blank(40, 50);
    paint(raster, 17, 5, 23, 33);
    paint(raster, 17, 37, 23, 43);
    expect(split(raster)).toEqual([box(7, 0, 33, 48)]);
  });

  it("가로획 모양 조각(으의 ㅡ)은 합치는 간격보다 조금 멀어도 위 글자에 붙이고, 같은 거리의 점 조각은 따로 둔다", () => {
    /** 글리프 두 개(폭 20·30, 높이 20)를 그린 영역: 띠 높이 중앙값 20, 글자 폭 30 → 기준 30. */
    const withGlyphs = (): Raster => {
      const raster = blank(70, 50);
      paint(raster, 5, 5, 25, 25);
      paint(raster, 30, 5, 60, 25);
      return raster;
    };
    const stroke = withGlyphs();
    paint(stroke, 3, 37, 33, 40); // ㅡ(폭 30): 간격 12는 합치는 간격 9(0.3배) 이상, 가로획 거리 18(0.6배) 미만.
    // 붙인 줄 [5, 40)(높이 35): 위아래 4.2px, 잉크 [3, 60) ± 8.75px.
    expect(split(stroke)).toEqual([box(0, 0, 69, 45)]);
    const dots = withGlyphs();
    for (const x of [6, 13, 20]) paint(dots, x, 37, x + 3, 40); // 점 조각: 거리 9(0.3배) 이상이라 따로 둔다.
    expect(split(dots)).toEqual([box(0, 2, 65, 28), box(5, 35, 24, 42)]);
  });

  it("두 줄 사이에 점만 있는 줄이 멀리 떨어져 있으면 이웃 줄에 붙이지 않고 한 줄로 둔다", () => {
    const raster = blank(200, 100);
    glyphRow(raster, 40, 10, 20, 5);
    for (const x of [90, 96, 102]) paint(raster, x, 45, x + 3, 48); // '……' 자리.
    glyphRow(raster, 40, 62, 20, 5);
    const lines = split(raster);
    expect(lines).toEqual([box(35, 7, 141, 33), box(89, 43, 106, 50), box(35, 59, 141, 85)]);
  });

  it("줄 간격이 빽빽해도 합친 높이가 기준의 2배를 넘으면 두 줄로 둔다", () => {
    const raster = blank(200, 70);
    glyphRow(raster, 40, 10, 20, 5);
    glyphRow(raster, 40, 35, 20, 5); // 간격 5 < 6(0.3 × 20)이지만 합치면 45 > 40.
    expect(split(raster)).toHaveLength(2);
  });
});

describe("긴 줄 나누기", () => {
  /** 높이 24 줄(잉크 [2, 22)): 글리프 4개짜리 낱말 12개, 낱말 사이 8px. */
  function wideLine(wordGap = 8): Raster {
    const raster = blank(1000, 24);
    for (let word = 0; word < 12; word += 1) glyphRow(raster, 10 + word * (62 + wordGap), 2, 20, 4, 14, 2);
    return raster;
  }

  it("높이 48로 맞춰 너비 640 이하인 줄은 그대로 돌려준다", () => {
    const raster = wideLine();
    const line = box(5, 0, 325, 24); // 320 × 2 = 640.
    const result = splitStudioComicOcrWideLine(raster.gray, raster.width, raster.height, line);
    expect(result).toEqual([line]);
    expect(result[0]).toBe(line);
  });

  it("넘치면 가운데에 가장 가까운 빈 열 묶음에서 나누고, 조각마다 다시 나눠 모두 640 안에 넣는다", () => {
    const raster = wideLine();
    const line = box(5.5, 0, 846.25, 24);
    expect(splitStudioComicOcrWideLine(raster.gray, raster.width, raster.height, line)).toEqual([
      box(5.5, 0, 216, 24),
      box(216, 0, 426, 24),
      box(426, 0, 636, 24),
      box(636, 0, 846.25, 24),
    ]);
  });

  it("잉크 높이의 0.25배보다 좁은 빈 열이나 줄 끝의 빈 열에서는 나누지 않고, 나눌 곳이 없으면 그대로 둔다", () => {
    const narrow = wideLine(4); // 낱말 사이 4px < 5px(0.25 × 20).
    const line = box(0, 0, 800, 24);
    expect(splitStudioComicOcrWideLine(narrow.gray, narrow.width, narrow.height, line)).toEqual([line]);
    const solid = blank(1000, 24);
    paint(solid, 100, 2, 900, 22);
    expect(splitStudioComicOcrWideLine(solid.gray, solid.width, solid.height, box(0, 0, 1000, 24))).toEqual([
      box(0, 0, 1000, 24),
    ]);
    const empty = blank(1000, 24);
    expect(splitStudioComicOcrWideLine(empty.gray, empty.width, empty.height, box(0, 0, 1000, 24))).toEqual([
      box(0, 0, 1000, 24),
    ]);
  });
});
