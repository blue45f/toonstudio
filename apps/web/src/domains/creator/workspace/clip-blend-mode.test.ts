import { describe, expect, it } from "vitest";
import { clipCompositeModeId } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-model";
import { STUDIO_TO_PSD_BLEND_MODE } from "../export/studio-psd-blend-modes";
import { applyClipBlendColors, clipBlendMode, type ClipBlendImage, type ClipBlendMode } from "./clip-blend-mode";

const image = (pixels: readonly number[], partial: Partial<ClipBlendImage> = {}): ClipBlendImage => ({ pixels: Uint8Array.from(pixels), opacity: 1, isShape: false, ...partial });
const canvasOf = (mode: string | null, target?: ClipBlendImage): string | undefined => clipBlendMode(mode, target).canvas;

/** 캔버스의 합성 식(0~1). 바탕은 불투명하다. */
const onCanvas = ({ canvas }: ClipBlendMode, backdrop: number, color: number, alpha: number): number => {
  const mixed = (value: number): number => backdrop + alpha * (value - backdrop);
  if (canvas === "lighter") return Math.min(1, backdrop + alpha * color);
  if (canvas === "screen") return mixed(backdrop + color - backdrop * color);
  if (canvas === "color-dodge") return mixed(backdrop <= 0 ? 0 : color >= 1 ? 1 : Math.min(1, backdrop / (1 - color)));
  throw new Error(`시험에 없는 모드: ${canvas}`);
};
/** 그림의 첫 화소를 `mode`로 얹은 결과. 색을 바꾸고 얹는 법까지 따른다. */
const laid = (mode: string, target: ClipBlendImage, backdrop: number): number => {
  const blend = clipBlendMode(mode, target);
  const pixels = target.pixels.slice();
  applyClipBlendColors({ pixels, opacity: target.opacity }, blend.colors);
  const opacity = blend.colors === "premultiplied" ? 1 : target.opacity;
  return onCanvas(blend, backdrop, pixels[0]! / 255, (pixels[3]! / 255) * opacity);
};

describe("clipBlendMode", () => {
  it("캔버스에 있는 모드는 그대로, 더하기 두 가지는 lighter로 바꾼다", () => {
    expect(clipBlendMode(null)).toEqual({ canvas: undefined, colors: "kept", note: null });
    expect(clipBlendMode("multiply")).toEqual({ canvas: "multiply", colors: "kept", note: null });
    expect(clipBlendMode("add")).toEqual({ canvas: "lighter", colors: "kept", note: null });
    expect(clipBlendMode("glow-add", image([255, 255, 255, 90]))).toEqual({ canvas: "lighter", colors: "kept", note: null });
  });

  it("더하기는 불투명하거나 어두운 그림이면 lighter로, 밝고 반투명하면 스크린으로 옮기고 알린다", () => {
    expect(canvasOf("add", image([255, 255, 255, 255]))).toBe("lighter");
    expect(canvasOf("add", image([60, 60, 60, 128]))).toBe("lighter");
    expect(clipBlendMode("add", image([255, 240, 230, 100]))).toEqual({
      canvas: "screen",
      colors: "kept",
      note: "합성 모드(더하기)는 반투명한 곳의 계산이 Studio와 달라, 이 레이어에서 더 가까운 '스크린'으로 가져왔어요.",
    });
    // 레이어의 불투명도도 알파에 곱하고, 투명한 화소는 세지 않는다.
    expect(canvasOf("add", image([255, 255, 255, 255], { opacity: 0.4 }))).toBe("screen");
    expect(canvasOf("add", image([255, 255, 255, 100, 60, 60, 60, 0, 60, 60, 60, 0]))).toBe("screen");
    expect(canvasOf("add", image([]))).toBe("lighter");
  });

  it("큰 그림은 화소를 띄엄띄엄 보고 고른다", () => {
    const pixels = new Uint8Array(4 * 40_000);
    for (let index = 0; index < pixels.length; index += 4) pixels.set(index % 80 === 0 ? [255, 255, 255, 255] : [255, 255, 255, 60], index);
    expect(canvasOf("add", { pixels, opacity: 1, isShape: false })).toBe("screen");
  });

  it("나누기는 색을 뒤집은 색상 닷지로 똑같이 얹는다", () => {
    for (const color of [0, 40, 128, 200, 255]) {
      for (const backdrop of [0, 0.2, 0.5, 1]) {
        const divided = backdrop <= 0 ? 0 : color === 0 ? 1 : Math.min(1, backdrop / (color / 255));
        expect(laid("divide", image([color, 0, 0, 153], { opacity: 0.5 }), backdrop)).toBeCloseTo(backdrop + 0.3 * (divided - backdrop), 6);
      }
    }
  });

  it("발광 닷지는 알파와 불투명도를 색에 곱한 색상 닷지로 똑같이 얹는다", () => {
    for (const [color, alpha, opacity] of [[255, 255, 0.4], [200, 128, 1], [90, 60, 0.5]] as const) {
      for (const backdrop of [0, 0.2, 0.5, 0.9]) {
        const glow = Math.round((color * alpha * opacity) / 255) / 255;
        expect(laid("glow-dodge", image([color, 0, 0, alpha], { opacity }), backdrop)).toBeCloseTo(Math.min(1, backdrop / (1 - glow)), 6);
      }
    }
  });

  it("다른 레이어를 자르는 그림이나 그림이 아닌 레이어의 발광 닷지는 가장 가까운 것으로 둔다", () => {
    const nearest = { canvas: "color-dodge", colors: "kept", note: "합성 모드(발광 닷지)는 Studio에 없어 가장 가까운 '색상 닷지'로 가져왔어요." };
    expect(clipBlendMode("glow-dodge", image([255, 255, 255, 90], { isShape: true }))).toEqual(nearest);
    expect(clipBlendMode("glow-dodge")).toEqual(nearest);
  });

  it("없는 모드는 가까운 것으로 바꾸고 알린다. 빼기는 색을 뒤집은 곱하기다", () => {
    expect(clipBlendMode("linear-burn")).toEqual({ canvas: "multiply", colors: "kept", note: "합성 모드(리니어 번)는 Studio에 없어 가장 가까운 '곱하기'로 가져왔어요." });
    expect(clipBlendMode("subtract")).toEqual({ canvas: "multiply", colors: "inverted", note: "합성 모드(빼기)는 Studio에 없어 가장 가까운 '곱하기'로 가져왔어요." });
    expect(clipBlendMode("새 모드")).toEqual({ canvas: undefined, colors: "kept", note: "합성 모드(새 모드)는 Studio에 없어 일반 합성으로 가져왔어요." });
  });

  it("판독기가 주는 모든 모드를 Studio가 아는 합성 값으로 바꾼다", () => {
    const known = new Set(Object.keys(STUDIO_TO_PSD_BLEND_MODE));
    const modes = Array.from({ length: 64 }, (_value, raw) => clipCompositeModeId(raw)).filter((mode) => mode !== null && mode !== "normal" && mode !== "pass-through");
    expect(modes).toHaveLength(27);
    expect(modes.filter((mode) => !known.has(canvasOf(mode) ?? ""))).toEqual([]);
    // 영어 이름이 안내에 그대로 나오지 않는다.
    expect(modes.map((mode) => clipBlendMode(mode).note ?? "").filter((note) => /[a-z]/.test(note.replace("Studio", "")))).toEqual([]);
  });
});

describe("applyClipBlendColors", () => {
  const applied = (colors: ClipBlendMode["colors"], opacity = 1): readonly number[] => {
    const pixels = Uint8Array.of(200, 100, 0, 255, 200, 100, 0, 51, 7, 8, 9, 0);
    applyClipBlendColors({ pixels, opacity }, colors);
    return [...pixels];
  };

  it("색만 바꾸고 투명한 화소는 그대로 둔다", () => {
    expect(applied("kept")).toEqual([200, 100, 0, 255, 200, 100, 0, 51, 7, 8, 9, 0]);
    expect(applied("inverted")).toEqual([55, 155, 255, 255, 55, 155, 255, 51, 7, 8, 9, 0]);
  });

  it("미리 곱할 때는 알파와 불투명도를 색에 넣고 불투명하게 만든다", () => {
    expect(applied("premultiplied", 0.5)).toEqual([100, 50, 0, 255, 20, 10, 0, 255, 7, 8, 9, 0]);
  });

  describe("바탕이 다 차 있지 않은 그림에 얹을 때", () => {
    /** 색이 (200, 100, 0)이고 알파가 `alpha`인 화소를 알파가 `ground`인 바탕에 맞춘 것. */
    const on = (ground: number, colors: ClipBlendMode["colors"], alpha = 255, opacity = 0.5): readonly number[] => {
      const pixels = Uint8Array.of(1, 1, 1, 0, 200, 100, 0, alpha);
      const asked: number[] = [];
      applyClipBlendColors({ pixels, opacity }, colors, (pixel) => {
        asked.push(pixel);
        return ground;
      });
      // 투명한 화소는 바탕을 묻지 않는다.
      expect(asked).toEqual(colors === "kept" ? [] : [1]);
      return [...pixels.subarray(4)];
    };

    it("투명한 곳에는 원래 색을 남기고 알파에만 불투명도를 넣는다", () => {
      expect(on(0, "premultiplied")).toEqual([200, 100, 0, 128]);
      expect(on(0, "premultiplied", 102)).toEqual([200, 100, 0, 51]);
      expect(on(0, "inverted")).toEqual([200, 100, 0, 255]);
      expect(on(0, "kept")).toEqual([200, 100, 0, 255]);
    });

    it("다 찬 곳에서는 바탕을 묻지 않을 때와 같다", () => {
      expect(on(255, "premultiplied")).toEqual([100, 50, 0, 255]);
      expect(on(255, "inverted")).toEqual([55, 155, 255, 255]);
    });

    it("반투명한 곳은 잇는다. 알파를 색에 넣는 몫은 바탕이 거의 찼을 때만 크다", () => {
      expect(on(102, "inverted")).toEqual([142, 122, 102, 255]);
      // 바탕의 알파 0.5의 네제곱은 1/16이다. 알파는 0.5 + 0.5/16, 색은 200 × 0.5/알파.
      const [r, , , alpha] = on(127.5, "premultiplied");
      expect(alpha).toBe(Math.round(255 * 0.53125));
      expect(r).toBe(Math.round(100 / 0.53125));
    });

    it("반투명한 바탕에서도 합친 그림의 알파는 원본에서 크게 벗어나지 않는다", () => {
      for (let ground = 0; ground <= 1; ground += 0.05) {
        const drawn = 0.4;
        const alpha = on(ground * 255, "premultiplied", 204)[3]! / 255;
        const union = (own: number): number => own + ground * (1 - own);
        expect(Math.abs(union(alpha) - union(drawn))).toBeLessThan(0.06);
      }
    });
  });
});
