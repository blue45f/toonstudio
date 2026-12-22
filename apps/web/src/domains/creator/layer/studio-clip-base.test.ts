import { describe, expect, it } from "vitest";

import { createStudioLiveAdjustment } from "../live/live-adjustment";
import { createStudioClipBaseResolver, studioElementClipBases } from "./studio-clip-base";
import { shouldApplyLayerMask } from "./studio-layer-mask";
import { studioLayerMaskElement } from "./studio-layer-mask-element";

import type { El } from "../studio-element-model";

type ImageElement = Extract<El, { type: "image" }>;

const image = (id: string, extra: Partial<ImageElement> = {}): ImageElement => ({
  id, type: "image", src: `data:${id}`, x: 0, y: 0, width: 10, height: 10, rotation: 0, ...extra,
});
const clipped = (id: string, extra: Partial<ImageElement> = {}) => image(id, { clipBelow: true, ...extra });
const adjustment = (id: string, clipToBelow: boolean): El => ({
  id, type: "adjustment", kind: "invert", params: {}, clipToBelow,
} as unknown as El);

describe("studioElementClipBases", () => {
  it("묶음의 둘째 요소부터도 묶음 바로 아래 요소를 기준으로 삼는다", () => {
    expect(studioElementClipBases([image("바탕"), image("인물"), clipped("그림자"), clipped("빛"), image("글자")]))
      .toEqual([null, null, 1, 1, null]);
  });

  it("아래 하나에만 거는 보정 레이어도 묶음에 든다", () => {
    const live = createStudioLiveAdjustment("보정", 10, 10);
    const previousOnly = { ...live, adjustmentLayer: { version: 1 as const, scope: "clip-previous" as const } };
    expect(studioElementClipBases([image("인물"), adjustment("색", true), clipped("그림자")])).toEqual([null, 0, 0]);
    expect(studioElementClipBases([image("인물"), previousOnly, clipped("그림자")])).toEqual([null, 0, 0]);
    // 클리핑을 켜고 끄는 명령은 `clipBelow`를 적는다. 적힌 값이 처음 정한 범위보다 앞선다.
    expect(studioElementClipBases([image("인물"), { ...previousOnly, clipBelow: false }, clipped("그림자")])).toEqual([null, null, 1]);
  });

  it("묶음은 그룹 경계를 넘지 않는다", () => {
    expect(studioElementClipBases([image("바탕"), clipped("가", { groupId: "한" }), clipped("나", { groupId: "두" }), clipped("다", { groupId: "두" })]))
      .toEqual([null, 0, 1, 1]);
  });
});

describe("createStudioClipBaseResolver", () => {
  const visible = (element: El) => element.hidden !== true;

  it("기준 요소와 위치를 돌려준다", () => {
    const elements = [image("인물"), clipped("그림자"), clipped("빛")];
    expect(createStudioClipBaseResolver(elements, visible)(2)).toEqual({ element: elements[0], index: 0 });
    expect(createStudioClipBaseResolver(elements, visible)(0)).toBeNull();
  });

  it("숨긴 기준은 쓰지 않고, 묶음 안의 숨긴 요소는 건너뛴다", () => {
    expect(createStudioClipBaseResolver([image("인물", { hidden: true }), clipped("그림자"), clipped("빛")], visible)(2)).toBeNull();
    expect(createStudioClipBaseResolver([image("인물"), clipped("그림자", { hidden: true }), clipped("빛")], visible)(2)?.index).toBe(0);
  });

  it("자기 그림이 없는 보정 레이어는 기준이 되지 않는다", () => {
    expect(createStudioClipBaseResolver([image("인물"), adjustment("색", false), clipped("그림자")], visible)(2)).toBeNull();
    expect(createStudioClipBaseResolver([image("인물"), createStudioLiveAdjustment("보정", 10, 10), clipped("그림자")], visible)(2)).toBeNull();
  });
});

describe("studioLayerMaskElement", () => {
  it("자리와 컷은 이미지를 따르고 필터·합성·마스크 칸은 옮기지 않는다", () => {
    const source = image("그림", {
      x: 3, y: 4, width: 50, height: 60, rotation: 30, flipped: true, flippedY: true, noClip: false, frameClipId: "컷",
      brightness: 0.4, opacity: 0.5, blendMode: "multiply", clipBelow: true, maskSrc: "data:mask", maskEnabled: true,
    });
    const mask = studioLayerMaskElement(source, "data:mask");
    expect(mask).toEqual({
      id: "그림__mask", type: "image", src: "data:mask", x: 3, y: 4, width: 50, height: 60, rotation: 30,
      flipped: true, flippedY: true, noClip: false, frameClipId: "컷",
    });
    expect(shouldApplyLayerMask(mask)).toBe(false);
  });

  it("컷 밖에 두기로 한 이미지는 마스크도 컷 밖에 둔다", () => {
    expect(studioLayerMaskElement(image("그림", { noClip: true }), "data:mask").noClip).toBe(true);
  });
});
