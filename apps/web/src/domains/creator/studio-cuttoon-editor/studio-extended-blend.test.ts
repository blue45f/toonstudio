import { describe, expect, it } from "vitest";

import {
  blendExtended,
  blendExtendedRgb,
  EXTENDED_BLEND_MODE_DEFAULT,
  EXTENDED_BLEND_MODES,
  EXTENDED_BLEND_OPACITY_RANGE,
  extendedBlendModeLabel,
  isStudioExtendedBlendModeId,
  isStudioExtendedLayerBlendModeId,
  type StudioExtendedBlendModeId,
} from "../studio-extended-blend";

import type { StudioImageDataLike } from "../filter/filters";

/** 1×1 RGBA 픽셀 버퍼. */
function pixel(r: number, g: number, b: number, a = 255): StudioImageDataLike {
  return { data: new Uint8ClampedArray([r, g, b, a]), width: 1, height: 1 };
}

/** 단일 픽셀·양쪽 불투명·opacity 1 기준으로 결과 RGB 만 뽑는다(포토샵 레퍼런스 대조용). */
function blendOpaque(
  mode: StudioExtendedBlendModeId,
  base: [number, number, number],
  top: [number, number, number]
): [number, number, number] {
  const out = blendExtended(pixel(...base), pixel(...top), mode, 1);
  return [out.data[0]!, out.data[1]!, out.data[2]!];
}

describe("EXTENDED_BLEND_MODES 카탈로그", () => {
  it("병합 패널에 보이는 11개 모드가 지정된 한글 라벨로 존재한다", () => {
    expect(EXTENDED_BLEND_MODES.map((mode) => mode.label)).toEqual([
      "선형 닷지(더하기)",
      "선형 번",
      "비비드 라이트",
      "선형 라이트",
      "핀 라이트",
      "하드 믹스",
      "어두운 색상",
      "밝은 색상",
      "빼기",
      "나누기",
      "마커",
    ]);
    expect(new Set(EXTENDED_BLEND_MODES.map((mode) => mode.id)).size).toBe(11);
    for (const mode of EXTENDED_BLEND_MODES) {
      expect(mode.tip.length).toBeGreaterThan(0);
    }
  });

  it("id 가드·라벨 조회·기본값이 카탈로그와 일치한다", () => {
    expect(isStudioExtendedBlendModeId("linear-dodge")).toBe(true);
    expect(isStudioExtendedBlendModeId("multiply")).toBe(false);
    expect(extendedBlendModeLabel("divide")).toBe("나누기");
    expect(extendedBlendModeLabel("unknown-mode")).toBe("unknown-mode");
    expect(isStudioExtendedBlendModeId(EXTENDED_BLEND_MODE_DEFAULT)).toBe(true);
    // 마커는 병합할 때만 쓴다.
    expect(EXTENDED_BLEND_MODES.map(({ id }) => id).filter((id) => !isStudioExtendedLayerBlendModeId(id))).toEqual(["marker"]);
    expect(isStudioExtendedLayerBlendModeId("multiply")).toBe(false);
    expect(EXTENDED_BLEND_OPACITY_RANGE.max).toBe(1);
  });

  it("반전은 이름과 계산을 알지만, 캔버스가 그리기 전에는 목록에도 레이어의 모드에도 넣지 않는다", () => {
    expect(isStudioExtendedBlendModeId("invert")).toBe(true);
    expect(extendedBlendModeLabel("invert")).toBe("반전");
    expect(EXTENDED_BLEND_MODES.some(({ id }) => id === "invert")).toBe(false);
    expect(isStudioExtendedLayerBlendModeId("invert")).toBe(false);
  });
});

describe("blendExtended — 포토샵 레퍼런스 공식(불투명, opacity 1)", () => {
  it("선형 닷지: 더하기 + 255 클램프 (128+128=255)", () => {
    expect(blendOpaque("linear-dodge", [128, 128, 128], [128, 128, 128])).toEqual([255, 255, 255]);
    expect(blendOpaque("linear-dodge", [100, 100, 100], [50, 50, 50])).toEqual([150, 150, 150]);
    expect(blendOpaque("linear-dodge", [0, 0, 0], [0, 0, 0])).toEqual([0, 0, 0]);
  });

  it("선형 번: 합 − 255, 0 클램프 (128+128 → 1)", () => {
    expect(blendOpaque("linear-burn", [128, 128, 128], [128, 128, 128])).toEqual([1, 1, 1]);
    expect(blendOpaque("linear-burn", [200, 200, 200], [10, 10, 10])).toEqual([0, 0, 0]);
    expect(blendOpaque("linear-burn", [255, 255, 255], [255, 255, 255])).toEqual([255, 255, 255]);
  });

  it("비비드 라이트: cs≤0.5 색상 번 / cs>0.5 색상 닷지, 특이점 cs=0→0·cs=1→1", () => {
    // cs=51(0.2): 번 → 1 − (1−0.2)/0.4 = −1 → 0 클램프
    expect(blendOpaque("vivid-light", [51, 51, 51], [51, 51, 51])).toEqual([0, 0, 0]);
    // cs=204(0.8): 닷지 → 0.2/(2×0.2) = 0.5 → 128
    expect(blendOpaque("vivid-light", [51, 51, 51], [204, 204, 204])).toEqual([128, 128, 128]);
    // 흰 base 는 번으로도 못 태운다(1 유지)
    expect(blendOpaque("vivid-light", [255, 255, 255], [64, 64, 64])).toEqual([255, 255, 255]);
    expect(blendOpaque("vivid-light", [77, 77, 77], [0, 0, 0])).toEqual([0, 0, 0]);
    expect(blendOpaque("vivid-light", [77, 77, 77], [255, 255, 255])).toEqual([255, 255, 255]);
  });

  it("선형 라이트: cb + 2cs − 1, 양방향 클램프 (128,128 → 129)", () => {
    expect(blendOpaque("linear-light", [128, 128, 128], [128, 128, 128])).toEqual([129, 129, 129]);
    expect(blendOpaque("linear-light", [0, 0, 0], [64, 64, 64])).toEqual([0, 0, 0]);
    expect(blendOpaque("linear-light", [255, 255, 255], [192, 192, 192])).toEqual([255, 255, 255]);
  });

  it("핀 라이트: cs≤0.5 → min(cb,2cs) / cs>0.5 → max(cb,2cs−1)", () => {
    expect(blendOpaque("pin-light", [200, 200, 200], [64, 64, 64])).toEqual([128, 128, 128]);
    expect(blendOpaque("pin-light", [20, 20, 20], [192, 192, 192])).toEqual([129, 129, 129]);
    // 범위 안이면 base 유지
    expect(blendOpaque("pin-light", [200, 200, 200], [128, 128, 128])).toEqual([200, 200, 200]);
  });

  it("하드 믹스: 채널 이진화 — 합이 255 이상이면 255, 아니면 0", () => {
    expect(blendOpaque("hard-mix", [128, 128, 128], [128, 128, 128])).toEqual([255, 255, 255]);
    expect(blendOpaque("hard-mix", [100, 100, 100], [100, 100, 100])).toEqual([0, 0, 0]);
    expect(blendOpaque("hard-mix", [255, 200, 0], [0, 100, 0])).toEqual([255, 255, 0]);
  });

  it("어두운 색상: 광도(0.3R+0.59G+0.11B) 비교로 픽셀 통째 선택 — 채널 혼합 없음", () => {
    // 빨강 lum=0.3 vs 파랑 lum=0.11 → 파랑(top)이 어둡다
    expect(blendOpaque("darker-color", [255, 0, 0], [0, 0, 255])).toEqual([0, 0, 255]);
    // top 이 더 밝으면 base 유지
    expect(blendOpaque("darker-color", [0, 0, 255], [0, 255, 0])).toEqual([0, 0, 255]);
    // 광도를 8비트로 반올림해 견준다: (5,204,93)은 132.09, (242,78,118)은 131.60이라 같은 132이고, 같으면 top 을 쓴다
    expect(blendOpaque("darker-color", [242, 78, 118], [5, 204, 93])).toEqual([5, 204, 93]);
    expect(blendOpaque("darker-color", [5, 204, 93], [242, 78, 118])).toEqual([242, 78, 118]);
    // 가중치는 0.299·0.587·0.114가 아니다: 순수한 파랑의 광도는 28.05라서 29인 회색보다 어둡다
    expect(blendOpaque("darker-color", [0, 0, 255], [29, 29, 29])).toEqual([0, 0, 255]);
    expect(blendOpaque("darker-color", [0, 0, 255], [28, 28, 28])).toEqual([28, 28, 28]);
  });

  it("밝은 색상: 광도 비교로 더 밝은 픽셀 통째 선택", () => {
    expect(blendOpaque("lighter-color", [255, 0, 0], [0, 0, 255])).toEqual([255, 0, 0]);
    expect(blendOpaque("lighter-color", [0, 0, 255], [0, 255, 0])).toEqual([0, 255, 0]);
    expect(blendOpaque("lighter-color", [5, 204, 93], [242, 78, 118])).toEqual([242, 78, 118]);
  });

  it("빼기: cb − cs, 0 클램프", () => {
    expect(blendOpaque("subtract", [100, 100, 100], [30, 30, 30])).toEqual([70, 70, 70]);
    expect(blendOpaque("subtract", [30, 30, 30], [100, 100, 100])).toEqual([0, 0, 0]);
  });

  it("나누기: cb/cs 클램프 — 0으로 나누면 255, 검은 바탕은 무엇으로 나눠도 0", () => {
    expect(blendOpaque("divide", [50, 50, 50], [200, 200, 200])).toEqual([64, 64, 64]);
    expect(blendOpaque("divide", [120, 120, 120], [0, 0, 0])).toEqual([255, 255, 255]);
    expect(blendOpaque("divide", [0, 0, 0], [0, 0, 0])).toEqual([0, 0, 0]);
    expect(blendOpaque("divide", [0, 0, 0], [30, 30, 30])).toEqual([0, 0, 0]);
    expect(blendOpaque("divide", [128, 128, 128], [64, 64, 64])).toEqual([255, 255, 255]);
    expect(blendOpaque("divide", [77, 77, 77], [77, 77, 77])).toEqual([255, 255, 255]);
  });

  it("반전: 1 − cb. 위의 색은 보지 않고, 두 번 얹으면 처음 색이다", () => {
    const base: [number, number, number] = [0, 77, 255];
    for (const top of [[0, 0, 0], [200, 30, 128], [255, 255, 255]] as [number, number, number][]) {
      expect(blendOpaque("invert", base, top)).toEqual([255, 178, 0]);
      expect(blendOpaque("invert", blendOpaque("invert", base, top), top)).toEqual(base);
    }
  });
});

describe("blendExtendedRgb", () => {
  it("불투명한 두 색을 병합한 색과 같다", () => {
    const colors: readonly (readonly [number, number, number])[] = [[0, 0, 0], [12, 200, 90], [128, 127, 129], [255, 40, 0], [255, 255, 255]];
    for (const id of [...EXTENDED_BLEND_MODES.map((mode) => mode.id), "invert" as const]) {
      for (const base of colors) {
        for (const top of colors) expect(blendExtendedRgb(id, base, top).map(Math.round)).toEqual(blendOpaque(id, [...base], [...top]));
      }
    }
  });
});

describe("blendExtended — 알파 합성(CSS Compositing Level 1 source-over)", () => {
  it("top 완전 투명 → base 픽셀 그대로", () => {
    const out = blendExtended(pixel(10, 20, 30, 200), pixel(255, 255, 255, 0), "linear-dodge", 1);
    expect([...out.data]).toEqual([10, 20, 30, 200]);
  });

  it("base 완전 투명 → top 픽셀 그대로(알파에만 opacity 반영)", () => {
    const asIs = blendExtended(pixel(0, 0, 0, 0), pixel(10, 20, 30, 255), "subtract", 1);
    expect([...asIs.data]).toEqual([10, 20, 30, 255]);
    const half = blendExtended(pixel(0, 0, 0, 0), pixel(10, 20, 30, 255), "subtract", 0.5);
    expect([...half.data]).toEqual([10, 20, 30, 128]);
  });

  it("반전은 칠한 만큼 뒤집는다: co = as·(1−cb) + (1−as)·cb. 빈 자리에는 위의 색이 남는다", () => {
    // 200 → 55. 알파 128이면 (128·55 + 127·200)/255 = 127.2, 불투명도 0.5를 더 걸면 (64·55 + 191·200)/255 = 163.6
    expect([...blendExtended(pixel(200, 200, 200), pixel(9, 90, 250, 128), "invert", 1).data]).toEqual([127, 127, 127, 255]);
    expect([...blendExtended(pixel(200, 200, 200), pixel(9, 90, 250, 128), "invert", 0.5).data]).toEqual([164, 164, 164, 255]);
    expect([...blendExtended(pixel(0, 0, 0, 0), pixel(9, 90, 250, 128), "invert", 1).data]).toEqual([9, 90, 250, 128]);
  });

  it("opacity 0 → 결과가 base 와 완전히 동일하다", () => {
    const base = pixel(40, 50, 60, 255);
    const out = blendExtended(base, pixel(200, 200, 200, 255), "linear-dodge", 0);
    expect([...out.data]).toEqual([40, 50, 60, 255]);
  });

  it("반투명 top(α=128) over 불투명 base: co = as·B + (1−as)·cb", () => {
    // B(linear-dodge) = 200/255, co = (128·200 + 127·100)/255² → ×255 = 150.196 → 150
    const out = blendExtended(pixel(100, 100, 100, 255), pixel(100, 100, 100, 128), "linear-dodge", 1);
    expect([...out.data]).toEqual([150, 150, 150, 255]);
  });

  it("opacity 0.4 불투명×불투명: co = 0.4·B + 0.6·cb (선형 닷지 100+200 → 162)", () => {
    const out = blendExtended(pixel(100, 100, 100, 255), pixel(200, 200, 200, 255), "linear-dodge", 0.4);
    expect([...out.data]).toEqual([162, 162, 162, 255]);
  });

  it("반투명×반투명: unpremultiply 와 αo = αs + αb(1−αs) 를 함께 검증", () => {
    // base 검정 α=128, top 흰색 α=128, subtract → B=0
    // co = as(1−ab)·1 = (128·127)/255², αo = (128·255 + 128·127)/255²
    // 색 = co/αo ×255 = 84.78 → 85, 알파 = αo×255 = 191.75 → 192
    const out = blendExtended(pixel(0, 0, 0, 128), pixel(255, 255, 255, 128), "subtract", 1);
    expect([...out.data]).toEqual([85, 85, 85, 192]);
  });
});

describe("blendExtended — 결정성·불변성·방어", () => {
  it("같은 입력이면 항상 같은 출력(결정적)이고 입력을 변형하지 않는다", () => {
    const base: StudioImageDataLike = {
      data: new Uint8ClampedArray([10, 20, 30, 255, 200, 100, 50, 128]),
      width: 2,
      height: 1,
    };
    const top: StudioImageDataLike = {
      data: new Uint8ClampedArray([90, 80, 70, 200, 5, 250, 125, 0]),
      width: 2,
      height: 1,
    };
    const baseSnapshot = [...base.data];
    const topSnapshot = [...top.data];
    const first = blendExtended(base, top, "vivid-light", 0.7);
    const second = blendExtended(base, top, "vivid-light", 0.7);
    expect([...first.data]).toEqual([...second.data]);
    expect(first.data).not.toBe(base.data);
    expect([...base.data]).toEqual(baseSnapshot);
    expect([...top.data]).toEqual(topSnapshot);
    expect(first.width).toBe(2);
    expect(first.height).toBe(1);
  });

  it("모든 모드에서 출력 크기·채널 범위가 유효하다", () => {
    const base = pixel(23, 145, 250, 190);
    const top = pixel(240, 13, 99, 77);
    for (const mode of EXTENDED_BLEND_MODES) {
      const out = blendExtended(base, top, mode.id, 0.85);
      expect(out.data.length).toBe(4);
      for (const byte of out.data) {
        expect(byte).toBeGreaterThanOrEqual(0);
        expect(byte).toBeLessThanOrEqual(255);
        expect(Number.isInteger(byte)).toBe(true);
      }
    }
  });

  it("비유한 opacity 는 1로, 범위 밖 opacity 는 0..1 로 정리한다", () => {
    const base = pixel(100, 100, 100, 255);
    const top = pixel(50, 50, 50, 255);
    const nan = blendExtended(base, top, "linear-dodge", Number.NaN);
    const full = blendExtended(base, top, "linear-dodge", 1);
    expect([...nan.data]).toEqual([...full.data]);
    const over = blendExtended(base, top, "linear-dodge", 5);
    expect([...over.data]).toEqual([...full.data]);
    const under = blendExtended(base, top, "linear-dodge", -3);
    expect([...under.data]).toEqual([...base.data]);
  });

  it("마커는 색을 섞고 불투명도는 더 진한 쪽을 넘지 않는다", () => {
    const mixed = blendExtended(pixel(0, 0, 255, 128), pixel(255, 0, 0, 128), "marker", 1);
    expect(Array.from(mixed.data)).toEqual([170, 0, 85, 128]);
    const same = blendExtended(pixel(80, 80, 80, 128), pixel(80, 80, 80, 128), "marker", 1);
    expect(Array.from(same.data)).toEqual([80, 80, 80, 128]);
    const stronger = blendExtended(pixel(0, 0, 255, 200), pixel(255, 0, 0, 80), "marker", 1);
    expect(stronger.data[3]).toBe(200);
  });

  it("마커는 반복한 같은 색과 레이어 불투명도·투명 경계에서도 알파를 보존한다", () => {
    const ink = pixel(80, 80, 80, 128);
    let repeated = ink;
    for (let index = 0; index < 12; index += 1) repeated = blendExtended(repeated, ink, "marker", 1);
    expect(Array.from(repeated.data)).toEqual([80, 80, 80, 128]);
    expect(Array.from(blendExtended(pixel(0, 0, 255, 128), pixel(255, 0, 0, 128), "marker", 0.5).data))
      .toEqual([102, 0, 153, 128]);
    expect(Array.from(blendExtended(pixel(0, 0, 255, 0), pixel(255, 0, 0, 128), "marker", 0.5).data))
      .toEqual([255, 0, 0, 64]);
    expect(Array.from(blendExtended(ink, pixel(255, 0, 0, 0), "marker", 1).data)).toEqual(Array.from(ink.data));
  });

  it("크기가 다르거나 버퍼 길이가 어긋나면 throw", () => {
    const one = pixel(0, 0, 0);
    const wide: StudioImageDataLike = {
      data: new Uint8ClampedArray(8),
      width: 2,
      height: 1,
    };
    expect(() => blendExtended(one, wide, "subtract", 1)).toThrow(/크기가 같아야/);
    const broken: StudioImageDataLike = {
      data: new Uint8ClampedArray(3),
      width: 1,
      height: 1,
    };
    expect(() => blendExtended(broken, one, "subtract", 1)).toThrow(/올바르지 않아요/);
    expect(() => blendExtended(one, broken, "subtract", 1)).toThrow(/올바르지 않아요/);
  });
});
