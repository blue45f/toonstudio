import { describe, expect, it } from "vitest";

import { isStudioBlendPlaneMode } from "./canvas/studio-blend-planes";
import {
  STUDIO_LAYER_BLEND_MODE_OPTIONS,
  applyStudioBlendPreview,
  studioLayerBlendModeLabel,
  type StudioBlendPreview,
} from "./studio-blend-preview";
import { EXTENDED_BLEND_MODES } from "./studio-extended-blend";

import type { El } from "./studio-element-model";

function element(id: string, blendMode?: string): El {
  return { id, type: "image", src: "test.png", x: 0, y: 0, width: 10, height: 10, ...(blendMode ? { blendMode } : {}) } as El;
}

describe("STUDIO_LAYER_BLEND_MODE_OPTIONS", () => {
  it("기존 인스펙터 select의 17개 모드를 같은 순서로 담고, 화면이 직접 섞는 10개를 뒤에 잇는다", () => {
    expect(STUDIO_LAYER_BLEND_MODE_OPTIONS.map((option) => option.id)).toEqual([
      "source-over",
      "multiply",
      "screen",
      "overlay",
      "darken",
      "lighten",
      "color-dodge",
      "lighter",
      "color-burn",
      "hard-light",
      "soft-light",
      "difference",
      "exclusion",
      "hue",
      "saturation",
      "color",
      "luminosity",
      "linear-dodge",
      "linear-burn",
      "vivid-light",
      "linear-light",
      "pin-light",
      "hard-mix",
      "darker-color",
      "lighter-color",
      "subtract",
      "divide",
    ]);
    const ids = STUDIO_LAYER_BLEND_MODE_OPTIONS.map((option) => option.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const option of STUDIO_LAYER_BLEND_MODE_OPTIONS) {
      expect(option.label.length).toBeGreaterThan(0);
    }
  });

  it("화면이 직접 섞는 모드도 결과가 어두워지는지, 밝아지는지, 대비가 세지는지에 따라 묶는다", () => {
    const groupOf = new Map(STUDIO_LAYER_BLEND_MODE_OPTIONS.map(({ id, group }) => [id, group]));
    const inGroup = (group: string) => [...groupOf].filter(([id, own]) => own === group && isStudioBlendPlaneMode(id)).map(([id]) => id);
    expect(inGroup("darken")).toEqual(["linear-burn", "darker-color", "subtract"]);
    expect(inGroup("lighten")).toEqual(["linear-dodge", "lighter-color", "divide"]);
    expect(inGroup("contrast")).toEqual(["vivid-light", "linear-light", "pin-light", "hard-mix"]);
  });

  it("라벨은 기존 select 문구와 같다", () => {
    expect(studioLayerBlendModeLabel("source-over")).toBe("보통 (Normal)");
    expect(studioLayerBlendModeLabel("multiply")).toBe("곱하기 (Multiply)");
    expect(studioLayerBlendModeLabel("lighter")).toBe("더하기(발광) (Add (Glow))");
    expect(studioLayerBlendModeLabel("luminosity")).toBe("광도 (Luminosity)");
    expect(studioLayerBlendModeLabel("unknown-mode")).toBe("unknown-mode");
  });

  it("확장 블렌드 병합 패널과 같은 모드는 이름과 설명도 같다. 병합 패널에만 있는 것은 마커다", () => {
    const listed = STUDIO_LAYER_BLEND_MODE_OPTIONS.filter(({ id }) => isStudioBlendPlaneMode(id));
    expect(listed.map(({ id, label, tip }) => ({ id, label: label.split(" (")[0], tip })))
      .toEqual(EXTENDED_BLEND_MODES.filter(({ id }) => id !== "marker"));
    expect(listed).toHaveLength(EXTENDED_BLEND_MODES.length - 1);
  });
});

describe("applyStudioBlendPreview", () => {
  const preview: StudioBlendPreview = { elementId: "b", mode: "multiply" };

  it("미리보기가 없으면 같은 배열을 그대로 돌려준다", () => {
    const elements = [element("a"), element("b")];
    expect(applyStudioBlendPreview(elements, null)).toBe(elements);
  });

  it("대상 요소가 없으면 같은 배열을 그대로 돌려준다", () => {
    const elements = [element("a"), element("c")];
    expect(applyStudioBlendPreview(elements, preview)).toBe(elements);
  });

  it("대상 요소의 blendMode만 갈아끼우고 입력 배열은 변형하지 않는다", () => {
    const elements = [element("a", "screen"), element("b", "source-over"), element("c")];
    const next = applyStudioBlendPreview(elements, preview);
    expect(next).not.toBe(elements);
    expect(next[0]).toBe(elements[0]);
    expect(next[2]).toBe(elements[2]);
    expect(next[1]).not.toBe(elements[1]);
    expect(next[1]?.blendMode).toBe("multiply");
    // 입력은 그대로 — 문서는 바뀌지 않는다.
    expect(elements[1]?.blendMode).toBe("source-over");
    expect(next.map((el) => el.id)).toEqual(["a", "b", "c"]);
  });

  it("이미 같은 모드면 같은 배열을 그대로 돌려준다", () => {
    const elements = [element("a"), element("b", "multiply")];
    expect(applyStudioBlendPreview(elements, preview)).toBe(elements);
  });

  it("미리보기를 걷으면( null ) 원래 배열이 그대로 보인다 — 복원", () => {
    const elements = [element("a"), element("b", "source-over")];
    const previewed = applyStudioBlendPreview(elements, preview);
    expect(previewed[1]?.blendMode).toBe("multiply");
    expect(applyStudioBlendPreview(elements, null)).toBe(elements);
    expect(elements[1]?.blendMode).toBe("source-over");
  });
});
