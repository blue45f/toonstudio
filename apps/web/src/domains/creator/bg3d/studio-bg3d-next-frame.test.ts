import { STUDIO_CANVAS_MAX_HEIGHT } from "@toonstudio/contracts/studio-authoring-geometry";
import { describe, expect, it } from "vitest";

import { isFrameFolderGroupName } from "../comic/studio-frame-folder-name";
import { createLayerGroup } from "../layer/layers";
import { containingPanel } from "../workspace/element-geometry";
import { placeStudioBg3dImage, planStudioBg3dInsertion } from "./studio-bg3d-cut-placement";
import { planStudioBg3dNextFrame } from "./studio-bg3d-next-frame";

import type { El, FrameEl, ImageEl } from "../studio-element-model";

const first: FrameEl = { id: "first", type: "frame", x: 24, y: 24, width: 672, height: 360 };
const image = (id: string, y: number, patch: Partial<ImageEl> = {}): ImageEl => ({
  id, type: "image", src: "/scene.png", x: 100, y, width: 160, height: 100, rotation: 0, ...patch,
});
const page = { canvasW: 720, canvasH: 900, width: 1920, height: 1080, elements: [first], groups: [] };
type Input = Parameters<typeof planStudioBg3dNextFrame>[0];
function place(patch: Partial<Input> = {}) {
  const result = planStudioBg3dNextFrame({ ...page, ...patch });
  if (!result) throw new Error("다음 컷을 놓을 수 있어야 합니다.");
  return result;
}

describe("3D 장면을 이어 찍을 다음 컷", () => {
  it("원래 컷과 폴더를 건드리지 않고 그 아래 같은 여백으로 새 컷과 폴더만 더한다", () => {
    const elements = Object.freeze([Object.freeze({ ...first })]);
    const groups = Object.freeze([Object.freeze(createLayerGroup("folder", "첫 장면"))]);
    const next = place({ elements, groups });
    expect(next.elements).toEqual([...elements, next.cut]);
    expect(next.elements[0]).toBe(elements[0]);
    expect(next.cut).toMatchObject({ type: "frame", x: 24, y: 408, width: 672, height: 378 });
    expect(next.cut.id).not.toBe(first.id);
    expect(next.canvasH).toBe(900);
    expect(next.groups).toHaveLength(2);
    expect(next.groups[0]).toBe(groups[0]);
    expect(isFrameFolderGroupName(next.groups[1]?.name ?? "")).toBe(true);
    expect(next.groups[1]?.id).not.toBe(groups[0]?.id);
    expect(next.groups[1]?.id).not.toBe(next.cut.id);
  });

  it.each([{ width: 1080, height: 1920 }, { width: 1021, height: 397 }])(
    "촬영한 $width × $height 장면을 가로 여백 안에 맞추고 컷 높이는 반올림하지 않는다",
    (source) => {
      const canvasW = 1024;
      const next = place({ ...source, canvasW, canvasH: 400, elements: [{ ...first, y: 24.5 }] });
      expect(next.cut).toMatchObject({ x: 24, y: 408.5, width: 976 });
      expect(next.cut.height).toBeCloseTo(976 * source.height / source.width, 10);
      expect(next.canvasH).toBe(Math.ceil(next.cut.y + next.cut.height + 24));
      const insertion = planStudioBg3dInsertion(next.cut, next.elements, next.groups, () => {
        throw new Error("새 컷 밖에 놓으면 안 됩니다.");
      });
      expect(insertion.at).toBe(next.elements.length);
      const placed = placeStudioBg3dImage(
        { id: "picture", src: "/scene.png", canvasWidth: canvasW, canvasHeight: next.canvasH },
        source, insertion, next.elements,
      );
      expect(placed.width).toBe(next.cut.width);
      expect(Math.abs(placed.height - next.cut.height)).toBeLessThan(1);
      expect(containingPanel(placed, next.elements)?.id).toBe(next.cut.id);
    },
  );

  it("사선 컷의 가장 낮은 꼭짓점과 숨겨 둔 컷도 지나서 넣는다", () => {
    const slanted: El = { ...first, points: [0, 0, 672, 0, 672, 460, 0, 360] };
    expect(place({ elements: [slanted] }).cut.y).toBe(508);
    expect(place({ elements: [{ ...first, id: "hidden", y: 500, hidden: true }, slanted] }).cut.y).toBe(884);
  });

  it("원본의 큰 배경은 연결된 컷까지만 자리를 잡고 자르기를 끈 배경은 끝까지 비워 둔다", () => {
    const cover = image("cover", -400, { height: 1500, frameClipId: first.id });
    const auto = image("auto", 80, { height: 480 });
    const next = place({ elements: [first, cover, auto] });
    expect(next.cut.y).toBe(408);
    expect(containingPanel(cover, next.elements)?.id).toBe(first.id);
    expect(containingPanel(auto, next.elements)?.id).toBe(first.id);
    expect(place({ elements: [first, { ...cover, noClip: true }] }).cut.y).toBe(1124);
  });

  it("거꾸로 쌓인 비소속 그림과 숨긴 획을 지나고 멀리 떨어진 그림 앞의 빈자리를 쓴다", () => {
    const ink: El = { id: "ink", type: "draw", points: [30, 800, 140, 1100], stroke: "#111", strokeWidth: 20, hidden: true };
    const elements = [first, image("later", 2500), ink, image("hidden", 710, { groupId: "hidden" }), image("top", 420)];
    const next = place({ elements, canvasH: 3000, groups: [{ id: "hidden", name: "숨김", hidden: true }] });
    expect(next.cut.y).toBeGreaterThanOrEqual(1134);
    expect(next.cut.y + next.cut.height + 24).toBeLessThanOrEqual(2500);
    expect(next.canvasH).toBe(3000);
    for (const el of elements) expect(containingPanel(el, next.elements)).toBe(containingPanel(el, elements));
  });

  it("돌린 그림의 모서리와 자동 자르기 기준점 중 더 아래에 있는 곳까지 비운다", () => {
    const corner = image("corner", 430, { rotation: 90, width: 400 });
    expect(place({ elements: [first, corner] }).cut.y).toBeCloseTo(854);
    const turned = image("turned", 400, { rotation: 180, height: 400 });
    const next = place({ elements: [first, turned] });
    expect(next.cut.y).toBe(624);
    expect(containingPanel(turned, next.elements)).toBeNull();
  });

  it("말풍선 꼬리와 직접 그린 윤곽도 덮지 않는다", () => {
    const words: El = {
      id: "speech", type: "bubble", variant: "speech", text: "안녕", x: 24, y: 410, width: 200, height: 100,
      tailHeight: 30, tailDirection: "bottom", fill: "#fff", textFill: "#111", rotation: 0,
    };
    expect(place({ elements: [first, words] }).cut.y).toBeGreaterThanOrEqual(564);
    const outline = { ...words, customShapePoints: [0, 0, 200, 0, 120, 260, 0, 100] };
    expect(place({ elements: [first, outline] }).cut.y).toBeGreaterThanOrEqual(694);
  });

  it("마지막 여백까지 페이지 상한에 맞는 컷은 넣고 조금이라도 넘치면 원고를 그대로 둔다", () => {
    const y = STUDIO_CANVAS_MAX_HEIGHT - 360 - 24 - 378 - 24;
    const elements = [{ ...first, y }];
    expect(place({ elements, canvasH: STUDIO_CANVAS_MAX_HEIGHT }).canvasH).toBe(STUDIO_CANVAS_MAX_HEIGHT);
    expect(planStudioBg3dNextFrame({ ...page, elements: [{ ...first, y: y + 0.1 }] })).toBeNull();
    expect(planStudioBg3dNextFrame({ ...page, elements: [image("large", 0, { height: STUDIO_CANVAS_MAX_HEIGHT })] })).toBeNull();
  });

  it.each([
    { width: 0 }, { height: -1 }, { width: Infinity }, { height: NaN }, { canvasW: 0 }, { canvasH: STUDIO_CANVAS_MAX_HEIGHT + 1 },
    { elements: [first, first] }, { elements: [{ ...first, points: [0, 1, 2] }] }, { elements: [first, image("bad", NaN)] },
  ])("자리를 계산할 수 없으면 잘못된 컷을 만들지 않는다 (%o)", (patch) => {
    expect(planStudioBg3dNextFrame({ ...page, ...patch })).toBeNull();
  });
});
