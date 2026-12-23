import { describe, expect, it } from "vitest";
import { clipCompositeModeId } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-model";
import { isStudioBlendPlaneMode } from "../canvas/studio-blend-planes";
import { STUDIO_LAYER_BLEND_MODE_OPTIONS } from "../studio-blend-preview";
import { blendExtendedRgb, isStudioExtendedLayerBlendModeId } from "../studio-extended-blend";
import { bakeClipAlpha, clipBlendMode } from "./clip-blend-mode";
import { blendStudioStandardRgb } from "./standard-blend";
import { isStudioStandardBlendMode } from "./standard-blend-modes";

/** 판독기가 주는 합성 모드. 일반과 통과는 뺀다. */
const CSP_MODES = Array.from({ length: 64 }, (_value, raw) => clipCompositeModeId(raw)).filter((mode) => mode !== null && mode !== "normal" && mode !== "pass-through");

const clamp = (value: number): number => Math.min(1, Math.max(0, value));
const dodge = (b: number, c: number): number => (b <= 0 ? 0 : c >= 1 ? 1 : clamp(b / (1 - c)));
const burn = (b: number, c: number): number => (b >= 1 ? 1 : c <= 0 ? 0 : clamp(1 - (1 - b) / c));
/** 설계 문서 3.17절에 적은 CSP의 식(0~1) 가운데 채널마다 따로 섞는 것. 바탕 `b`와 레이어 `c`는 불투명하다. */
const CSP_FORMULAS: Readonly<Record<string, (b: number, c: number) => number>> = {
  multiply: (b, c) => b * c,
  screen: (b, c) => b + c - b * c,
  darken: Math.min,
  lighten: Math.max,
  "color-dodge": dodge,
  "color-burn": burn,
  difference: (b, c) => Math.abs(b - c),
  exclusion: (b, c) => b + c - 2 * b * c,
  "linear-burn": (b, c) => clamp(b + c - 1),
  add: (b, c) => clamp(b + c),
  subtract: (b, c) => clamp(b - c),
  divide: (b, c) => (b <= 0 ? 0 : c <= 0 ? 1 : clamp(b / c)),
  "linear-light": (b, c) => clamp(b + 2 * c - 1),
  "pin-light": (b, c) => (c < 0.5 ? Math.min(b, 2 * c) : Math.max(b, 2 * c - 1)),
  "vivid-light": (b, c) => (c <= 0 ? 0 : c >= 1 ? 1 : c < 0.5 ? burn(b, 2 * c) : dodge(b, 2 * c - 1)),
};
/** Studio가 불투명한 두 회색(0~1)을 섞은 결과. */
const onStudio = (mode: string, b: number, c: number): number => {
  const [base, top] = [[b * 255, b * 255, b * 255], [c * 255, c * 255, c * 255]] as const;
  if (isStudioExtendedLayerBlendModeId(mode)) return blendExtendedRgb(mode, base, top)[0] / 255;
  if (isStudioStandardBlendMode(mode)) return blendStudioStandardRgb(mode, base, top)[0] / 255;
  throw new Error(`Studio에 없는 모드: ${mode}`);
};

describe("clipBlendMode", () => {
  it("섞는 식이 같은 Studio 합성 모드로 바꾸고, 바꿨다고 알리지 않는다", () => {
    const inner = [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9];
    for (const [name, formula] of Object.entries(CSP_FORMULAS)) {
      const { mode, isBaked, note } = clipBlendMode(name, true);
      expect({ isBaked, note }).toEqual({ isBaked: false, note: null });
      // 캔버스에 있는 모드는 화면에서 브라우저가 섞는다. 여기서 견주는 필터 엔진은 검정과 흰색에서 닷지와 번의 값이 브라우저와 다르다.
      const levels = isStudioBlendPlaneMode(mode ?? "") ? [0, ...inner, 1] : inner;
      for (const b of levels) {
        for (const c of levels) expect(onStudio(mode ?? "", b, c), `${name} ${b} ${c}`).toBeCloseTo(formula(b, c), 6);
      }
    }
  });

  it("일반 합성은 모드를 적지 않고, 더하기(발광)은 색에 알파를 먼저 곱하는 lighter로 바꾼다", () => {
    expect(clipBlendMode(null, true)).toEqual({ mode: undefined, isBaked: false, note: null });
    expect(clipBlendMode("glow-add", true)).toEqual({ mode: "lighter", isBaked: false, note: null });
  });

  it("발광 닷지만 다른 모드로 바꾸고 알린다. 그림이면 알파를 색에 넣는다", () => {
    expect(clipBlendMode("glow-dodge", true)).toEqual({ mode: "color-dodge", isBaked: true, note: "합성 모드(발광 닷지)는 Studio에 없어, 투명도와 불투명도를 색에 넣으면 결과가 같은 '색상 닷지'로 가져왔어요." });
    expect(clipBlendMode("glow-dodge")).toEqual({ mode: "color-dodge", isBaked: false, note: "합성 모드(발광 닷지)는 Studio에 없어 가장 가까운 '색상 닷지'로 가져왔어요." });
    expect(CSP_MODES.filter((mode) => clipBlendMode(mode).note !== null)).toEqual(["glow-dodge"]);
  });

  it("판독기가 주는 모든 모드를 Studio의 혼합 모드 목록에 있는 값으로 바꾼다", () => {
    const listed = new Set(STUDIO_LAYER_BLEND_MODE_OPTIONS.map(({ id }) => id));
    expect(CSP_MODES).toHaveLength(27);
    expect(CSP_MODES.filter((mode) => !listed.has(clipBlendMode(mode).mode ?? ""))).toEqual([]);
    // 화면이 직접 섞는 모드도 빠짐없이 쓰인다.
    expect(CSP_MODES.filter((mode) => isStudioBlendPlaneMode(clipBlendMode(mode).mode ?? ""))).toHaveLength(10);
    expect(clipBlendMode("새 모드", true)).toEqual({ mode: undefined, isBaked: false, note: "합성 모드(새 모드)는 Studio에 없어 일반 합성으로 가져왔어요." });
  });
});

describe("bakeClipAlpha", () => {
  it("알파와 불투명도를 색에 넣고 불투명하게 만든다. 투명한 화소는 그대로 둔다", () => {
    const pixels = Uint8Array.of(200, 100, 0, 255, 200, 100, 0, 51, 7, 8, 9, 0);
    bakeClipAlpha(pixels, 0.5);
    expect([...pixels]).toEqual([100, 50, 0, 255, 20, 10, 0, 255, 7, 8, 9, 0]);
  });

  it("그렇게 만든 그림을 색상 닷지로 얹으면 발광 닷지와 같다", () => {
    for (const [color, alpha, opacity] of [[255, 255, 0.4], [200, 128, 1], [90, 60, 0.5]] as const) {
      const pixels = Uint8Array.of(color, 0, 0, alpha);
      bakeClipAlpha(pixels, opacity);
      const glow = Math.round((color * alpha * opacity) / 255) / 255;
      for (const backdrop of [0.1, 0.2, 0.5, 0.9]) expect(onStudio("color-dodge", backdrop, (pixels[0] ?? 0) / 255)).toBeCloseTo(dodge(backdrop, glow), 6);
    }
  });

  describe("바탕이 다 차 있지 않은 그림에 얹을 때", () => {
    /** 색이 (200, 100, 0)이고 알파가 `alpha`인 화소를 알파가 `ground`인 바탕에 맞춘 것. */
    const on = (ground: number, alpha = 255, opacity = 0.5): readonly number[] => {
      const pixels = Uint8Array.of(1, 1, 1, 0, 200, 100, 0, alpha);
      const asked: number[] = [];
      bakeClipAlpha(pixels, opacity, (pixel) => {
        asked.push(pixel);
        return ground;
      });
      // 투명한 화소는 바탕을 묻지 않는다.
      expect(asked).toEqual([1]);
      return [...pixels.subarray(4)];
    };

    it("투명한 곳에는 원래 색을 남기고 알파에만 불투명도를 넣는다", () => {
      expect(on(0)).toEqual([200, 100, 0, 128]);
      expect(on(0, 102)).toEqual([200, 100, 0, 51]);
    });

    it("다 찬 곳에서는 바탕을 묻지 않을 때와 같다", () => {
      expect(on(255)).toEqual([100, 50, 0, 255]);
    });

    it("반투명한 곳은 잇는다. 알파를 색에 넣는 몫은 바탕이 거의 찼을 때만 크다", () => {
      // 바탕의 알파 0.5의 네제곱은 1/16이다. 알파는 0.5 + 0.5/16, 색은 200 × 0.5/알파.
      const [r, , , alpha] = on(127.5);
      expect(alpha).toBe(Math.round(255 * 0.53125));
      expect(r).toBe(Math.round(100 / 0.53125));
    });

    it("반투명한 바탕에서도 합친 그림의 알파는 원본에서 크게 벗어나지 않는다", () => {
      for (let ground = 0; ground <= 1; ground += 0.05) {
        const drawn = 0.4;
        const alpha = on(ground * 255, 204)[3]! / 255;
        const union = (own: number): number => own + ground * (1 - own);
        expect(Math.abs(union(alpha) - union(drawn))).toBeLessThan(0.06);
      }
    });
  });
});
