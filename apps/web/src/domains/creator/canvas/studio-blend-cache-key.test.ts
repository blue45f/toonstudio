import { describe, expect, it } from "vitest";

import { studioBlendCacheKey, studioOnionSkinCacheKey, type StudioBlendCacheContext } from "./studio-blend-cache-key";

import type { El } from "../studio-element-model";

const image = { id: "i", type: "image", src: "data:,", x: 1, y: 2, width: 30, height: 40, rotation: 0, blendMode: "multiply" } as El;
const stroke = { id: "d", type: "draw", kind: "freehand", points: [0, 0, 10, 0], stroke: "#000", strokeWidth: 4, blendMode: "multiply" } as unknown as El;
const text = { id: "t", type: "text", text: "가", x: 0, y: 0, width: 50, flowShapeId: "d", blendMode: "multiply" } as unknown as El;
const bubble = { id: "b", type: "bubble", x: 0, y: 0, width: 50, height: 40, blendMode: "multiply" } as unknown as El;

const context: StudioBlendCacheContext = {
  composite: "multiply", nodeEditDraft: null, previewSequence: undefined, pose: undefined, elements: [image, stroke, text, bubble],
  paperSurface: { kind: "none", strength: 0 }, theme: "soft", page: { width: 720, height: 1000 },
};
const key = (el: El, change: Partial<StudioBlendCacheContext> = {}): string => studioBlendCacheKey(el, { ...context, ...change });
/** 이 변화가 캐시를 다시 만들게 하는 종류. */
const rebuilt = (change: Partial<StudioBlendCacheContext>): string[] =>
  [image, stroke, text, bubble].filter((el) => key(el) !== key(el, change)).map(({ type }) => type);

describe("합성 모드가 걸린 요소의 캐시 키", () => {
  it("다른 요소가 늘거나 바뀌어도 그대로다", () => {
    const added = { ...stroke, id: "새 획" } as El;
    expect(rebuilt({ elements: [...context.elements, added] })).toEqual([]);
    expect(rebuilt({ elements: [{ ...image } as El, stroke, text, { ...bubble } as El] })).toEqual([]);
  });

  it("어니언스킨의 프레임·표시 상태만 키에 반영한다", () => {
    const frame = { id: "prev", src: "data:," } as Parameters<typeof studioOnionSkinCacheKey>[0][number]["frame"];
    const layer = { frame, offset: -1, opacity: .3, tint: "prev" as const };
    const visible = studioOnionSkinCacheKey([layer]);
    expect(studioOnionSkinCacheKey([{ ...layer }])).toBe(visible);
    expect(studioOnionSkinCacheKey([])).not.toBe(visible);
    expect(studioOnionSkinCacheKey([{ ...layer, opacity: .7 }])).not.toBe(visible);
    expect(studioOnionSkinCacheKey([{ ...layer, frame: { ...frame, src: "data:,other" } }])).not.toBe(visible);
  });

  it("요소를 고치면 바뀐다", () => {
    for (const el of [image, stroke, text, bubble]) expect(key({ ...el } as El)).not.toBe(key(el));
  });

  it("합성 모드, 노드 편집, 끄는 중의 미리보기에 따라 바뀐다", () => {
    const all = ["image", "draw", "text", "bubble"];
    expect(rebuilt({ composite: "source-in" })).toEqual(all);
    expect(rebuilt({ nodeEditDraft: {} })).toEqual(all);
    expect(rebuilt({ previewSequence: 1 })).toEqual(all);
    expect(key(image, { previewSequence: 1 })).not.toBe(key(image, { previewSequence: 2 }));
  });

  it("요소 밖의 것은 그 종류의 그림을 바꿀 때만 따른다", () => {
    expect(rebuilt({ paperSurface: { kind: "washi", strength: 0.5 } })).toEqual(["draw"]);
    expect(rebuilt({ paperSurface: { ...context.paperSurface } })).toEqual([]);
    expect(rebuilt({ page: { width: 720, height: 1200 } })).toEqual(["draw"]);
    expect(rebuilt({ page: { width: 800, height: 1000 } })).toEqual(["draw"]);
    expect(rebuilt({ theme: "vivid" })).toEqual(["bubble"]);
    expect(rebuilt({ pose: { x: 3, y: 0, rotation: 0, scaleX: 1, scaleY: 1 } })).toEqual(["image"]);
    expect(rebuilt({ imagePresentationKey: "frame:0.3:prev" })).toEqual(["image"]);
    expect(key(image, { imagePresentationKey: "frame:0.3:prev" })).not.toBe(key(image, { imagePresentationKey: "frame:0.7:prev" }));
    // 글이 흐르는 도형을 고치거나 지우면 줄이 달라진다.
    expect(rebuilt({ elements: [image, { ...stroke } as El, text, bubble] })).toEqual(["text"]);
    expect(rebuilt({ elements: [image, text, bubble] })).toEqual(["text"]);
    expect(key({ ...text, flowShapeId: undefined } as El)).toMatch(/\|$/u);
  });
});
