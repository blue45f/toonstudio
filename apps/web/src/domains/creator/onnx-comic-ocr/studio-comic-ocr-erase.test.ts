import { describe, expect, it } from "vitest";

import { contentAwareFillHasWork, contentAwareFillPixels } from "../studio-content-aware-fill";
import { estimateStudioComicOcrColors } from "./studio-comic-ocr-colors";
import {
  fillStudioComicOcrMask,
  planStudioComicOcrErase,
  refineStudioComicOcrFreeTextMask,
  studioComicOcrFillCrop,
  studioComicOcrMaskImageData,
  studioComicOcrSolidFillFor,
  type StudioComicOcrErasePlan,
  type StudioComicOcrSolidErasePlan,
} from "./studio-comic-ocr-erase";
import type { StudioComicOcrBlock, StudioComicOcrBox, StudioComicOcrLine } from "./studio-comic-ocr-types";

function box(x1: number, y1: number, x2: number, y2: number): StudioComicOcrBox {
  return { x1, y1, x2, y2 };
}

function line(value: StudioComicOcrBox): StudioComicOcrLine {
  return { box: value, text: "가나다", confidence: 0.9 };
}

const WHITE = { r: 255, g: 255, b: 255 };

function block(overrides: Partial<StudioComicOcrBlock> & Pick<StudioComicOcrBlock, "kind" | "textBox">): StudioComicOcrBlock {
  return {
    id: "b1",
    textBoxes: [overrides.textBox],
    order: 0,
    lines: [],
    text: "가나다",
    confidence: 0.9,
    lineHeight: 20,
    colors: { background: WHITE, ink: { r: 0, g: 0, b: 0 }, backgroundSpread: 0 },
    ...overrides,
  };
}

/** 자연 좌표 (x, y)의 마스크 값(crop 밖이면 0). */
function maskAt(plan: StudioComicOcrErasePlan, x: number, y: number): number {
  if (x < plan.crop.x1 || x >= plan.crop.x2 || y < plan.crop.y1 || y >= plan.crop.y2) return 0;
  return plan.mask[(y - plan.crop.y1) * plan.width + (x - plan.crop.x1)];
}

function erasedCount(plan: StudioComicOcrErasePlan): number {
  return plan.mask.reduce((count, value) => count + (value === 255 ? 1 : 0), 0);
}

/** 자연 크기 RGBA 그림(흰 바탕)과 사각형 칠하기. */
function image(width: number, height: number) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const paint = (rect: StudioComicOcrBox, rgb: readonly [number, number, number]) => {
    for (let y = rect.y1; y < rect.y2; y += 1) {
      for (let x = rect.x1; x < rect.x2; x += 1) data.set([...rgb, 255], (y * width + x) * 4);
    }
  };
  const pixel = (x: number, y: number) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
  return { data, width, height, paint, pixel };
}

/** 런타임이 하는 일(crop 꺼내기 → 채우기 → 되붙이기)을 버퍼로 흉내 낸다. */
function cropOut(data: Uint8ClampedArray, width: number, plan: StudioComicOcrErasePlan): Uint8ClampedArray {
  const out = new Uint8ClampedArray(plan.width * plan.height * 4);
  for (let y = 0; y < plan.height; y += 1) {
    const start = ((plan.crop.y1 + y) * width + plan.crop.x1) * 4;
    out.set(data.subarray(start, start + plan.width * 4), y * plan.width * 4);
  }
  return out;
}

function pasteBack(data: Uint8ClampedArray, width: number, plan: StudioComicOcrErasePlan, pixels: Uint8ClampedArray): void {
  for (let y = 0; y < plan.height; y += 1) {
    data.set(pixels.subarray(y * plan.width * 4, (y + 1) * plan.width * 4), ((plan.crop.y1 + y) * width + plan.crop.x1) * 4);
  }
}

describe("말풍선 안 글자 지우기 계획", () => {
  it("글자 상자와 줄 상자를 r_b만큼 넓혀 단색(배경색)으로 지우고, crop은 마스크를 감싸는 최소 영역이다", () => {
    const plan = planStudioComicOcrErase(
      block({
        kind: "bubble-text",
        textBox: box(40, 30, 160, 70),
        container: box(0, 0, 200, 100),
        lines: [line(box(35, 28, 165, 50)), line(box(35, 50, 120, 72))],
        lineHeight: 25, // r_b = round(2) = 2.
        colors: { background: { r: 250, g: 248, b: 240 }, ink: { r: 0, g: 0, b: 0 }, backgroundSpread: 3 },
      }),
      400,
      300,
    );
    expect(plan.mode).toBe("solid");
    expect(plan.fill).toEqual({ r: 250, g: 248, b: 240 });
    expect(plan.crop).toEqual(box(33, 26, 167, 74));
    expect([plan.width, plan.height, plan.mask.length]).toEqual([134, 48, 134 * 48]);
    expect(maskAt(plan, 33, 26)).toBe(255); // 첫 줄 상자 왼쪽 위 - 2px.
    expect(maskAt(plan, 166, 51)).toBe(255); // 첫 줄 상자 오른쪽 + 2px 안.
    expect(maskAt(plan, 166, 73)).toBe(0); // 둘째 줄은 x 122까지라 여기는 남긴다.
    expect(maskAt(plan, 121, 73)).toBe(255);
    expect(new Set(plan.mask)).toEqual(new Set([0, 255]));
    expect(plan.blockId).toBe("b1");
  });

  it("팽창 r_b는 줄 높이의 8%를 반올림해 2~8px로 자른다", () => {
    const at = (lineHeight: number) =>
      planStudioComicOcrErase(
        block({ kind: "bubble-text", textBox: box(100, 100, 200, 140), container: box(0, 0, 400, 400), lineHeight }),
        400,
        400,
      ).crop;
    expect(at(10)).toEqual(box(98, 98, 202, 142)); // round(0.8) = 1 → 2.
    expect(at(50)).toEqual(box(96, 96, 204, 144)); // round(4) = 4.
    expect(at(200)).toEqual(box(92, 92, 208, 148)); // round(16) → 8.
    expect(at(0)).toEqual(box(97, 97, 203, 143)); // 줄 높이가 없으면 글자 상자 높이 40 → round(3.2) = 3.
  });

  it("말풍선 상자를 max(4px, 짧은 변의 6%)만큼 줄인 안쪽으로 잘라 테두리선을 지키고, 안쪽에 온전히 들어가는 픽셀만 쓴다", () => {
    const small = planStudioComicOcrErase(
      block({ kind: "bubble-text", textBox: box(2, 10, 98, 50), container: box(0, 0, 100, 60) }),
      300,
      300,
    );
    // 짧은 변 60의 6% = 3.6 → 4px. 넓힌 상자 [0, 8)–[100, 52)를 [4, 96)×[4, 56)으로 자른다.
    expect(small.crop).toEqual(box(4, 8, 96, 52));
    const large = planStudioComicOcrErase(
      block({ kind: "bubble-text", textBox: box(10.5, 30, 290, 120), container: box(0.5, 0, 300.5, 200) }),
      400,
      400,
    );
    // 짧은 변 200의 6% = 12 → 안쪽 [12.5, 288.5) → 온전한 픽셀 [13, 288).
    expect(large.crop).toEqual(box(13, 28, 288, 122));
    expect(erasedCount(large)).toBe(large.width * large.height);
  });

  it("바탕 휘도 편차가 질감 기준(12)을 넘으면 내용 인식 채우기로 바꾸고, crop은 넓힌 영역을 말풍선 안쪽으로 자른 것이다", () => {
    const base = {
      kind: "bubble-text" as const,
      textBox: box(100, 100, 200, 130),
      container: box(50, 50, 400, 300),
      lineHeight: 25,
    };
    const flat = planStudioComicOcrErase(
      block({ ...base, colors: { background: WHITE, ink: WHITE, backgroundSpread: 12 } }),
      500,
      500,
    );
    expect(flat.mode).toBe("solid");
    const textured = planStudioComicOcrErase(
      block({ ...base, colors: { background: WHITE, ink: WHITE, backgroundSpread: 12.5 } }),
      500,
      500,
    );
    expect(textured.mode).toBe("content-aware");
    expect(textured.fill).toBeUndefined();
    // 마스크 [98, 98)–[202, 132)를 max(32, 34) = 34만큼 넓히고 말풍선 안쪽 [65, 385)×[65, 285)로 자른다.
    expect(textured.crop).toEqual(box(65, 65, 236, 166));
    expect(erasedCount(textured)).toBe(104 * 34);
    expect(maskAt(textured, 97, 110)).toBe(0);
    expect(maskAt(textured, 98, 110)).toBe(255);
  });

  it("편차가 0이어도 옅은 점 스크린톤·그라데이션 말풍선은 실제 색 추정으로 내용 인식 채우기가 된다(검토 재현)", () => {
    // 240×110 읽기 영역: 검은 막대 글자 두 줄 아래 바탕만 바꾼다.
    const region = (background: (x: number, y: number) => readonly [number, number, number]) => {
      const rgba = new Uint8ClampedArray(240 * 110 * 4);
      for (let y = 0; y < 110; y += 1) {
        for (let x = 0; x < 240; x += 1) {
          const glyph = ((y >= 18 && y < 46) || (y >= 62 && y < 90)) && x >= 20 && x < 220 && x % 34 < 26 && (x + y) % 9 < 5;
          rgba.set([...(glyph ? [0, 0, 0] : background(x, y)), 255], (y * 240 + x) * 4);
        }
      }
      return estimateStudioComicOcrColors(rgba, 240, 110);
    };
    const modeFor = (colors: StudioComicOcrBlock["colors"]) =>
      planStudioComicOcrErase(
        block({ kind: "bubble-text", textBox: box(100, 100, 340, 210), container: box(40, 40, 400, 270), lineHeight: 30, colors }),
        500,
        500,
      ).mode;
    const tone = region((x, y) => (x % 5 < 2 && y % 5 < 2 ? [150, 150, 150] : [255, 255, 255]));
    expect(tone.backgroundSpread).toBe(0);
    expect(modeFor(tone)).toBe("content-aware");
    const gradient = region((_x, y) => {
      const value = Math.round(255 - (10 * y) / 109);
      return [value, value, Math.min(255, value + 8)];
    });
    expect(modeFor(gradient)).toBe("content-aware");
    expect(modeFor(region(() => [255, 255, 255]))).toBe("solid");
  });

  it("말풍선이 너무 작아 안쪽이 없으면 지울 픽셀이 없는 1×1 계획을 돌려준다", () => {
    const plan = planStudioComicOcrErase(
      block({ kind: "bubble-text", textBox: box(20, 20, 24, 24), container: box(18, 18, 26, 26) }),
      100,
      100,
    );
    expect(plan.mode).toBe("solid");
    expect(plan.crop).toEqual(box(20, 20, 21, 21));
    expect([...plan.mask]).toEqual([0]);
  });
});

describe("말풍선 밖 글자 지우기 계획", () => {
  it("글자 상자를 r_f만큼 넓혀 내용 인식 채우기로 지우고, crop은 글자 상자를 max(32px, 상자 높이)만큼 넓힌 영역이다", () => {
    const plan = planStudioComicOcrErase(
      block({
        kind: "free-text",
        textBox: box(100, 100, 200, 140),
        lines: [line(box(80, 95, 220, 145))], // 말풍선 밖 글자는 줄 상자를 마스크에 넣지 않는다.
        lineHeight: 30, // r_f = round(5.4) = 5.
      }),
      1000,
      1000,
    );
    expect(plan.mode).toBe("content-aware");
    expect(plan.crop).toEqual(box(60, 60, 240, 180));
    expect(erasedCount(plan)).toBe(110 * 50);
    expect(maskAt(plan, 95, 95)).toBe(255);
    expect(maskAt(plan, 94, 95)).toBe(0);
    expect(maskAt(plan, 204, 144)).toBe(255);
    expect(maskAt(plan, 205, 144)).toBe(0);
  });

  it("팽창 r_f는 줄 높이의 18%를 반올림해 4~14px로 자른다", () => {
    const bounds = (lineHeight: number) => {
      const plan = planStudioComicOcrErase(block({ kind: "free-text", textBox: box(300, 300, 400, 340), lineHeight }), 1000, 1000);
      const first = plan.mask.indexOf(255);
      return { x: plan.crop.x1 + (first % plan.width), y: plan.crop.y1 + Math.floor(first / plan.width), count: erasedCount(plan) };
    };
    expect(bounds(10)).toEqual({ x: 296, y: 296, count: 108 * 48 }); // round(1.8) = 2 → 4.
    expect(bounds(50)).toEqual({ x: 291, y: 291, count: 118 * 58 }); // round(9) = 9.
    expect(bounds(100)).toEqual({ x: 286, y: 286, count: 128 * 68 }); // round(18) → 14.
  });

  it("말풍선 상자가 없는 말풍선 안 글자도 말풍선 밖 글자처럼 지우고, 그림 가장자리에서는 그림 안으로 자른다", () => {
    const plan = planStudioComicOcrErase(block({ kind: "bubble-text", textBox: box(5, 990, 95, 1000) }), 100, 1000);
    expect(plan.mode).toBe("content-aware");
    // 줄 높이 20 → r_f = round(3.6) = 4 → 넓힌 상자 [1, 99)×[986, 1004)를 그림 안 [986, 1000)으로 자른다.
    expect(plan.crop).toEqual(box(0, 958, 100, 1000));
    expect(maskAt(plan, 1, 999)).toBe(255);
    expect(maskAt(plan, 0, 999)).toBe(0);
    expect(erasedCount(plan)).toBe(98 * 14);
  });

  it("그림 크기나 상자 좌표가 올바르지 않으면 RangeError", () => {
    const free = block({ kind: "free-text", textBox: box(10, 10, 20, 20) });
    expect(() => planStudioComicOcrErase(free, 0, 10)).toThrow(RangeError);
    expect(() => planStudioComicOcrErase(free, 10.5, 10)).toThrow(RangeError);
    expect(() => planStudioComicOcrErase({ ...free, lines: [line(box(0, 0, Number.NaN, 4))] }, 100, 100)).toThrow(RangeError);
    expect(() => studioComicOcrFillCrop(box(0, 0, Number.POSITIVE_INFINITY, 4), 100, 100)).toThrow(RangeError);
  });
});

describe("잘라낼 영역·채우기·마스크 변환", () => {
  it("studioComicOcrFillCrop은 max(32px, 상자 높이)만큼 넓혀 그림 안의 정수 상자로 자른다", () => {
    expect(studioComicOcrFillCrop(box(100.5, 100.25, 150.5, 120.75), 1000, 1000)).toEqual(box(68, 68, 183, 153));
    expect(studioComicOcrFillCrop(box(100, 100, 150, 180), 1000, 1000)).toEqual(box(20, 20, 230, 260));
    expect(studioComicOcrFillCrop(box(10, 10, 50, 30), 60, 40)).toEqual(box(0, 0, 60, 40));
    expect(studioComicOcrFillCrop(box(500, 500, 520, 510), 100, 100)).toEqual(box(100, 100, 100, 100));
  });

  it("fillStudioComicOcrMask는 마스크 픽셀만 한 색으로 바꾸고, 알파는 기본 255이며 넘긴 값을 쓴다", () => {
    const rgba = new Uint8ClampedArray([1, 2, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11]);
    fillStudioComicOcrMask(rgba, new Uint8Array([255, 0, 255]), { r: 20.4, g: 300, b: -5 });
    expect([...rgba]).toEqual([20, 255, 0, 255, 4, 5, 6, 7, 20, 255, 0, 255]);
    fillStudioComicOcrMask(rgba, new Uint8Array([0, 255, 0]), WHITE, 149.6);
    expect([...rgba.subarray(4, 8)]).toEqual([255, 255, 255, 150]);
    expect(() => fillStudioComicOcrMask(new Uint8ClampedArray(8), new Uint8Array(3), WHITE)).toThrow(RangeError);
    expect(() => fillStudioComicOcrMask(new Uint8ClampedArray(4), new Uint8Array(1), { r: Number.NaN, g: 0, b: 0 })).toThrow(RangeError);
    expect(() => fillStudioComicOcrMask(new Uint8ClampedArray(4), new Uint8Array(1), WHITE, Number.NaN)).toThrow(RangeError);
  });

  it("studioComicOcrMaskImageData는 흰색 RGBA에 알파 = 마스크로 바꾼다", () => {
    const image = studioComicOcrMaskImageData(new Uint8Array([0, 255, 128, 0]), 2, 2);
    expect(image.width).toBe(2);
    expect(image.height).toBe(2);
    expect([...image.data]).toEqual([255, 255, 255, 0, 255, 255, 255, 255, 255, 255, 255, 128, 255, 255, 255, 0]);
    expect(() => studioComicOcrMaskImageData(new Uint8Array(3), 2, 2)).toThrow(RangeError);
  });
});

describe("crop 꺼내기 → 채우기 → 되붙이기", () => {
  it("단색 계획으로 말풍선 안 글자만 바탕색으로 지우고 테두리선과 crop 밖은 그대로 둔다", () => {
    const page = image(200, 120);
    const bubble = box(10, 10, 190, 110);
    page.paint(box(10, 10, 190, 14), [0, 0, 0]); // 위 테두리선.
    page.paint(box(186, 10, 190, 110), [0, 0, 0]); // 오른쪽 테두리선.
    page.paint(box(40, 40, 170, 60), [20, 20, 20]); // 글자.
    const plan = planStudioComicOcrErase(
      block({ kind: "bubble-text", textBox: box(40, 40, 170, 60), container: bubble, lines: [line(box(35, 37, 175, 63))] }),
      page.width,
      page.height,
    );
    expect(plan.mode).toBe("solid");
    const pixels = cropOut(page.data, page.width, plan);
    if (plan.mode === "solid") fillStudioComicOcrMask(pixels, plan.mask, plan.fill);
    pasteBack(page.data, page.width, plan, pixels);
    expect(page.pixel(40, 40)).toEqual([255, 255, 255, 255]);
    expect(page.pixel(169, 59)).toEqual([255, 255, 255, 255]);
    expect(page.pixel(187, 50)).toEqual([0, 0, 0, 255]);
    expect(page.pixel(100, 12)).toEqual([0, 0, 0, 255]);
  });

  it("내용 인식 계획의 마스크를 가짜 채우기와 실제 contentAwareFillPixels에 넘기면 마스크 픽셀만 바뀐다", () => {
    const page = image(240, 160);
    for (let x = 0; x < 240; x += 4) page.paint(box(x, 0, x + 2, 160), [180, 180, 180]); // 세로 줄무늬 바탕.
    page.paint(box(90, 70, 150, 90), [0, 0, 0]); // 말풍선 밖 글자.
    const plan = planStudioComicOcrErase(block({ kind: "free-text", textBox: box(90, 70, 150, 90), lineHeight: 20 }), 240, 160);
    expect(plan.mode).toBe("content-aware");
    const maskImage = studioComicOcrMaskImageData(plan.mask, plan.width, plan.height);
    expect(contentAwareFillHasWork(maskImage)).toBe(true);
    const source = { data: cropOut(page.data, page.width, plan), width: plan.width, height: plan.height };

    // 가짜 채우기: 알파 > 0인 픽셀을 한 색으로 칠한다.
    const fake = source.data.slice();
    for (let pixel = 0; pixel < plan.mask.length; pixel += 1) {
      if (maskImage.data[pixel * 4 + 3] > 0) fake.set([7, 8, 9, 255], pixel * 4);
    }
    const fakePage = image(240, 160);
    fakePage.data.set(page.data);
    pasteBack(fakePage.data, fakePage.width, plan, fake);
    expect(fakePage.pixel(120, 80)).toEqual([7, 8, 9, 255]);
    expect(fakePage.pixel(86, 80)).toEqual([7, 8, 9, 255]); // 넓힌 상자(r_f 4px)의 왼쪽 끝.
    expect(fakePage.pixel(85, 80)).toEqual(page.pixel(85, 80)); // 넓힌 상자 밖.
    expect(fakePage.pixel(10, 10)).toEqual(page.pixel(10, 10)); // crop 밖.

    const filled = contentAwareFillPixels(source, maskImage);
    for (let pixel = 0; pixel < plan.mask.length; pixel += 1) {
      if (plan.mask[pixel] === 0) {
        expect([...filled.data.subarray(pixel * 4, pixel * 4 + 4)]).toEqual([...source.data.subarray(pixel * 4, pixel * 4 + 4)]);
      }
    }
    const centre = ((80 - plan.crop.y1) * plan.width + (120 - plan.crop.x1)) * 4;
    expect(filled.data[centre]).toBeGreaterThan(100); // 검은 글자 자리를 주변 바탕으로 채웠다.
  });
});

/** 단색 계획(마스크 전부 255)과 그 crop 크기의 RGBA. */
function solidPlan(width: number, height: number, fill = WHITE): StudioComicOcrSolidErasePlan {
  return {
    blockId: "b1",
    mode: "solid",
    crop: box(0, 0, width, height),
    width,
    height,
    mask: new Uint8Array(width * height).fill(255),
    fill,
  };
}

describe("단색 채우기의 알파(반투명 말풍선)", () => {
  it("불투명한 말풍선이면 흰 바탕 위에서 잰 계획 색을 알파 255로 쓴다(예전과 같다)", () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4).fill(255);
    rgba.set([10, 10, 10, 255], 0);
    expect(studioComicOcrSolidFillFor(solidPlan(4, 4, { r: 250, g: 248, b: 240 }), rgba)).toEqual({ r: 250, g: 248, b: 240, a: 255 });
  });

  it("반투명 말풍선(알파 150)은 그 알파와 원래 색을 지키고, 불투명한 글자 픽셀은 색 계산에서 뺀다", () => {
    // 10×6: 바탕은 연노랑 (250, 240, 200) 알파 150, 왼쪽 두 열은 불투명한 검은 글자.
    const rgba = new Uint8ClampedArray(10 * 6 * 4);
    for (let pixel = 0; pixel < 60; pixel += 1) {
      rgba.set(pixel % 10 < 2 ? [0, 0, 0, 255] : [250, 240, 200, 150], pixel * 4);
    }
    // 흰 바탕에 합성해 잰 계획 색(253, 249, 233)이 아니라 레이어의 실제 색을 쓴다.
    const fill = studioComicOcrSolidFillFor(solidPlan(10, 6, { r: 253, g: 249, b: 233 }), rgba);
    expect(fill).toEqual({ r: 250, g: 240, b: 200, a: 150 });
    const plan = solidPlan(10, 6);
    fillStudioComicOcrMask(rgba, plan.mask, fill, fill.a);
    expect([...rgba.subarray(0, 4)]).toEqual([250, 240, 200, 150]);
  });

  it("투명한 자리의 글자는 투명하게 지운다", () => {
    const rgba = new Uint8ClampedArray(6 * 6 * 4);
    rgba.set([0, 0, 0, 255], 0);
    expect(studioComicOcrSolidFillFor(solidPlan(6, 6), rgba).a).toBe(0);
  });

  it("마스크가 0인 픽셀은 보지 않고, 크기가 맞지 않으면 RangeError", () => {
    const plan = { ...solidPlan(2, 1), mask: Uint8Array.of(255, 0) };
    // 마스크 픽셀(알파 255)만 보므로 옆의 투명 픽셀은 알파를 바꾸지 않는다.
    expect(studioComicOcrSolidFillFor(plan, Uint8ClampedArray.of(9, 9, 9, 255, 0, 0, 0, 0)).a).toBe(255);
    expect(() => studioComicOcrSolidFillFor(plan, new Uint8ClampedArray(4))).toThrow(RangeError);
  });
});

describe("말풍선 밖 글자 마스크 다듬기", () => {
  /** 120×80 흰 그림: 글자 상자 (30, 30)–(90, 50) 안에 검은 글리프 셋, 그 상자 오른쪽 끝에 그림(연보라 칸). */
  function freeTextScene() {
    const page = image(120, 80);
    for (const left of [34, 46, 58]) page.paint(box(left, 34, left + 8, 46), [0, 0, 0]);
    page.paint(box(80, 31, 90, 49), [190, 170, 230]); // 글자 상자 안이지만 잉크에서 r_f(4px)보다 먼 그림.
    const textBox = box(30, 30, 90, 50);
    const freeBlock = block({ kind: "free-text", textBox, lines: [line(box(32, 32, 68, 48))], lineHeight: 16 });
    const plan = planStudioComicOcrErase(freeBlock, 120, 80);
    return { page, plan, freeBlock, crop: cropOut(page.data, page.width, plan) };
  }

  it("사각형 마스크를 글자 잉크 주변 r_f로 줄여 상자 안의 그림을 지키고, 결과는 원래 마스크의 부분집합이다", () => {
    const { plan, freeBlock, crop } = freeTextScene();
    expect(plan.mode).toBe("content-aware");
    const refined = refineStudioComicOcrFreeTextMask(plan, freeBlock, crop);
    const at = (mask: Uint8Array, x: number, y: number) => mask[(y - plan.crop.y1) * plan.width + (x - plan.crop.x1)];
    // r_f = clamp(round(0.18 × 16), 4, 14) = 4: 잉크 [34, 66)×[34, 46)을 4px 넓힌 [30, 70)×[30, 50).
    expect(at(refined, 40, 40)).toBe(255);
    expect(at(refined, 30, 30)).toBe(255);
    expect(at(refined, 69, 40)).toBe(255);
    expect(at(refined, 70, 40)).toBe(0);
    expect(at(refined, 85, 40)).toBe(0); // 그림 칸은 지우지 않는다.
    expect(at(plan.mask, 85, 40)).toBe(255); // 다듬기 전 사각형은 그림까지 덮었다.
    for (let pixel = 0; pixel < refined.length; pixel += 1) {
      if (refined[pixel] !== 0) expect(plan.mask[pixel]).toBe(255);
    }
    expect(refined.filter((value) => value === 255).length).toBeLessThan(plan.mask.filter((value) => value === 255).length);
  });

  it("투명한 바탕의 글자도 흰 바탕에 합성해 잉크를 찾는다", () => {
    const { plan, freeBlock, crop } = freeTextScene();
    const transparent = crop.slice();
    for (let offset = 0; offset < transparent.length; offset += 4) {
      if (transparent[offset] === 255) transparent.set([0, 0, 0, 0], offset);
    }
    const refined = refineStudioComicOcrFreeTextMask(plan, freeBlock, transparent);
    expect(refined).not.toBe(plan.mask);
    expect(refined[(40 - plan.crop.y1) * plan.width + (40 - plan.crop.x1)]).toBe(255);
  });

  it("잉크를 믿을 수 없으면(잉크 3% 미만·60% 초과, 줄의 잉크 열 25% 미만) 사각형 마스크를 그대로 쓴다", () => {
    const { plan, freeBlock, crop } = freeTextScene();
    // 상자 테두리만 밝고 안쪽이 어두우면(어두운 쪽 65%, 밝은 쪽 35%) 소수 쪽이 30% 이상이라 테두리 규칙이 어두운
    // 쪽을 잉크로 보고, 그 비율이 60%를 넘는다.
    const dark = image(120, 80);
    dark.paint(box(32, 33, 88, 47), [20, 20, 20]);
    expect(refineStudioComicOcrFreeTextMask(plan, freeBlock, cropOut(dark.data, dark.width, plan))).toBe(plan.mask);
    // 상자에 잉크가 거의 없으면(3% 미만) 글자를 놓친 것이다.
    const empty = image(120, 80);
    empty.paint(box(50, 40, 51, 41), [0, 0, 0]);
    expect(refineStudioComicOcrFreeTextMask(plan, freeBlock, cropOut(empty.data, empty.width, plan))).toBe(plan.mask);
    // 인식한 줄이 잉크 없는 곳까지 길게 뻗으면(잉크 열 25% 미만) 줄 나누기를 믿지 않는다.
    const stretched = { ...freeBlock, lines: [line(box(30, 30, 90, 50)), line(box(0, 60, 120, 70))] };
    expect(refineStudioComicOcrFreeTextMask(plan, stretched, crop)).toBe(plan.mask);
  });

  it("말풍선 상자가 있는 말풍선 안 글자와 단색 계획은 다듬지 않고, 크기가 맞지 않으면 RangeError", () => {
    const { plan, freeBlock, crop } = freeTextScene();
    const bubble = { ...freeBlock, kind: "bubble-text" as const, container: box(0, 0, 120, 80) };
    expect(refineStudioComicOcrFreeTextMask(plan, bubble, crop)).toBe(plan.mask);
    const solid = solidPlan(plan.width, plan.height);
    expect(refineStudioComicOcrFreeTextMask(solid, freeBlock, crop)).toBe(solid.mask);
    expect(() => refineStudioComicOcrFreeTextMask(plan, freeBlock, new Uint8ClampedArray(4))).toThrow(RangeError);
  });
});
