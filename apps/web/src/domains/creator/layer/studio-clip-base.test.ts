import { describe, expect, it } from "vitest";

import { createStudioLiveAdjustment } from "../live/live-adjustment";
import { hasStudioCompositeFolder, studioClipNodeElements, studioClipOrphanIndexes, studioElementClipTree } from "./studio-clip-base";
import { shouldApplyLayerMask } from "./studio-layer-mask";
import { studioLayerMaskElement } from "./studio-layer-mask-element";

import type { El } from "../studio-element-model";
import type { LayerGroup } from "./layers";

type ImageElement = Extract<El, { type: "image" }>;

const image = (id: string, extra: Partial<ImageElement> = {}): ImageElement => ({
  id, type: "image", src: `data:${id}`, x: 0, y: 0, width: 10, height: 10, rotation: 0, ...extra,
});
const clipped = (id: string, extra: Partial<ImageElement> = {}) => image(id, { clipBelow: true, ...extra });
const adjustment = (id: string, clipToBelow: boolean): El => ({
  id, type: "adjustment", kind: "invert", params: {}, clipToBelow,
} as unknown as El);

const folderGroup = (id: string, ...compositePath: NonNullable<LayerGroup["compositePath"]>[number][]): LayerGroup => ({ id, name: id, compositePath });
/** 요소마다 자를 기준에 든 요소의 이름. 자르지 않으면 null이다. */
const bases = (elements: readonly El[], groups: readonly LayerGroup[] = []) =>
  studioElementClipTree(elements, groups).items.map(({ base }) => base && studioClipNodeElements(base, elements).map(({ id }) => id).join("+"));

describe("studioElementClipTree", () => {
  it("묶음의 둘째 요소부터도 묶음 바로 아래 요소를 기준으로 삼는다", () => {
    expect(bases([image("바탕"), image("인물"), clipped("그림자"), clipped("빛"), image("글자")])).toEqual([null, null, "인물", "인물", null]);
  });

  it("아래 하나에만 거는 보정 레이어도 묶음에 든다", () => {
    const live = createStudioLiveAdjustment("보정", 10, 10);
    const previousOnly = { ...live, adjustmentLayer: { version: 1 as const, scope: "clip-previous" as const } };
    expect(bases([image("인물"), adjustment("색", true), clipped("그림자")])).toEqual([null, "인물", "인물"]);
    expect(bases([image("인물"), previousOnly, clipped("그림자")])).toEqual([null, "인물", "인물"]);
    // 클리핑을 켜고 끄는 명령은 `clipBelow`를 적는다. 적힌 값이 처음 정한 범위보다 앞선다.
    expect(bases([image("인물"), { ...previousOnly, clipBelow: false }, clipped("그림자")])).toEqual([null, null, "보정"]);
  });

  it("묶음은 그룹 경계를 넘지 않는다", () => {
    expect(bases([image("바탕"), clipped("가", { groupId: "한" }), clipped("나", { groupId: "두" }), clipped("다", { groupId: "두" })]))
      .toEqual([null, "바탕", "가", "가"]);
  });

  it("그룹이 적은 합성 폴더로 요소를 묶고, 폴더가 없는 그룹과 모르는 그룹은 묶지 않는다", () => {
    const elements = [image("선", { groupId: "그림" }), image("색", { groupId: "그림" }), clipped("빛"), image("칸", { groupId: "틀" }), clipped("무늬"), image("점", { groupId: "없음" }), clipped("결")];
    expect(bases(elements, [folderGroup("그림", { id: "sheet" }), { id: "틀", name: "틀" }])).toEqual([null, null, "선+색", null, "칸", null, "점"]);
  });

  it("저장본에 적힌 틀린 폴더 목록은 없는 것으로 본다", () => {
    const elements = [image("선", { groupId: "그림" }), image("색", { groupId: "그림" }), clipped("빛")];
    expect(bases(elements, [folderGroup("그림", { id: "sheet", opacity: 2 })])).toEqual([null, null, "색"]);
  });
});

describe("hasStudioCompositeFolder", () => {
  it("바른 폴더 목록이 적힌 그룹에 요소가 들어 있을 때만 참이다", () => {
    const groups = [folderGroup("그림", { id: "sheet" }), folderGroup("틀린 목록", { id: "sheet", opacity: 2 }), { id: "틀", name: "틀" }];
    const isComposite = (extra: Partial<ImageElement>) => hasStudioCompositeFolder([image("종이"), image("선", extra)], groups);
    expect(isComposite({ groupId: "그림" })).toBe(true);
    for (const extra of [{ groupId: "틀린 목록" }, { groupId: "틀" }, { groupId: "없음" }, {}]) expect(isComposite(extra), JSON.stringify(extra)).toBe(false);
  });
});

describe("studioClipOrphanIndexes", () => {
  const orphans = (elements: readonly El[], groups: readonly LayerGroup[] = []) =>
    [...studioClipOrphanIndexes(elements, groups, (element) => element.hidden === true)].map((index) => elements[index]?.id);

  it("기준이 없거나 숨은 클리핑 요소를 모두 알린다", () => {
    expect(orphans([image("인물"), clipped("그림자"), clipped("빛")])).toEqual([]);
    expect(orphans([clipped("그림자"), clipped("빛")])).toEqual(["그림자", "빛"]);
    // 둘째 요소의 바로 아래에는 보이는 요소가 있다. 그래도 자를 기준은 숨긴 요소다.
    expect(orphans([image("인물", { hidden: true }), clipped("그림자"), clipped("빛")])).toEqual(["그림자", "빛"]);
  });

  it("합성 폴더 밖에서는 다른 그룹의 요소를 기준으로 삼은 것도 알린다", () => {
    expect(orphans([image("인물", { groupId: "한" }), clipped("그림자", { groupId: "두" })])).toEqual(["그림자"]);
    const path = [{ id: "sheet" }];
    expect(orphans([image("인물", { groupId: "한" }), clipped("그림자", { groupId: "두" })], [folderGroup("한", ...path), folderGroup("두", ...path)])).toEqual([]);
  });

  it("폴더가 기준이면 그 안에 보이는 요소가 하나라도 있어야 한다", () => {
    const groups = [folderGroup("그림", { id: "sheet" })];
    const lines = (hidden: boolean) => image("선", { groupId: "그림", hidden });
    expect(orphans([lines(true), image("색", { groupId: "그림" }), clipped("빛")], groups)).toEqual([]);
    expect(orphans([lines(true), image("색", { groupId: "그림", hidden: true }), clipped("빛")], groups)).toEqual(["빛"]);
  });

  it("기준을 잃은 클리핑 폴더는 폴더의 맨 아래 요소로 한 번 알린다", () => {
    const groups = [folderGroup("그림", { id: "outer" }, { id: "sheet", clipBelow: true })];
    const drawing = [image("선", { groupId: "그림" }), image("색", { groupId: "그림" })];
    expect(orphans(drawing, groups)).toEqual(["선"]);
    const clippedSheet = [folderGroup("그림", { id: "sheet", clipBelow: true })];
    expect(orphans([image("종이"), ...drawing], clippedSheet)).toEqual([]);
    expect(orphans([image("종이", { hidden: true }), ...drawing], clippedSheet)).toEqual(["선"]);
  });

  it("보정 레이어의 범위는 클리핑으로 세지 않는다", () => {
    expect(orphans([adjustment("색", true)])).toEqual([]);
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
