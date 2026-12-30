import { STUDIO_CANVAS_MAX_HEIGHT } from "@toonstudio/contracts/studio-authoring-geometry";
import { describe, expect, it } from "vitest";

import { planPanelSplit } from "../canvas/panel-split";
import { createLayerGroup } from "../layer/layers";
import type { PageState } from "../project/page-state";
import type { El, FrameEl, ImageEl } from "../studio-element-model";
import { ensureStudioLinked3dRenderShot } from "../workspace/linked-3d-render-document";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { placeStudioBg3dImage } from "./studio-bg3d-cut-placement";
import { measureStudioBg3dNextFrame } from "./studio-bg3d-next-frame";
import { listStudioBg3dCutTargets } from "./studio-bg3d-cut-targets";
import { planStudioBg3dCutCopy } from "./studio-bg3d-panel-copy";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";

const src = "data:image/png;base64,Y29sb3I=";
const bundleId = "landscape";
const scene = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
const original: FrameEl = { type: "frame", id: "original", x: 24, y: 24, width: 672, height: 400 };
const other: FrameEl = { type: "frame", id: "other", x: 24, y: 448, width: 300, height: 800 };
const backdrop: ImageEl = {
  type: "image", id: "backdrop", src, x: 24, y: 24, width: 672, height: 400, rotation: 0, groupId: "scene",
  bg3dLtRole: "main-line", bg3dLtBundleId: bundleId, bg3dLtRenderMode: "combined", bg3dScene: scene,
};
const pageWith = (...elements: El[]): PageState => ({
  id: "page", bg: "#fff", bgGrad: null, canvasW: 720, canvasH: 1800, elements, groups: [createLayerGroup("scene", "배경")],
});
const targets = (page: PageState) => listStudioBg3dCutTargets({ page, bundleId })?.targets.map(({ frame }) => frame.id);
const copy = (page: PageState, frameId: string | null) => planStudioBg3dCutCopy(page, backdrop.id, {
  kind: "separated", width: 1920, height: 1080, bg3dScene: scene, perspectiveGuides: [], compositePngDataUrl: src,
  layers: [{ role: "color", pngDataUrl: src, width: 1920, height: 1080 }], sharedStageMutation: { kind: "background-only" },
  cutCopy: { source: { page, bundleId }, frameId },
});

function slantedCuts(gutterPx: number): [FrameEl, FrameEl] {
  const split = planPanelSplit({
    frame: { ...original, height: 440 }, line: { a: { x: 24, y: 209 }, b: { x: 696, y: 297 } }, gutterPx,
  });
  if (!split) throw new Error("두 사선 컷으로 나눌 수 있어야 합니다.");
  return [{ ...original, ...split.shapeB }, { ...other, ...split.shapeA }];
}

describe("배경을 복사할 빈 컷", () => {
  it("컷에 직접 들어간 배경은 후보에서 빼고 선택 후 추가된 배경도 덮지 않는다", async () => {
    const page = pageWith(original, backdrop, { ...other, bgColor: "#efe9ef" });
    expect(targets(page)).toEqual([other.id]);
    const painted = { ...other, bg: src };
    page.elements[2] = painted;
    expect(await copy(page, other.id)).toBeNull();
    expect(targets(page)).toEqual([]);
    expect(targets(pageWith(original, backdrop, painted, { ...other, id: "overlap", x: 100 }))).toEqual([]);
    expect(page.elements[2]).toBe(painted);
  });

  it.each([18, 0])("사선으로 나눈 위아래 컷은 사각형이 겹쳐도 잘린 그림을 공유하지 않는다 (간격 %ipx)", async gutter => {
    const [upper, lower] = slantedCuts(gutter);
    expect(upper.y + upper.height).toBeGreaterThan(lower.y);
    const above = pageWith(upper, { ...backdrop, height: upper.height }, lower);
    expect(targets(above)).toEqual([lower.id]);
    const placement = (await copy(above, lower.id))?.insertion;
    expect(placement).toEqual({ cut: lower, at: 3, bindToCut: true });
    const layer = placeStudioBg3dImage({ id: "lower-shot", src, canvasWidth: 720, canvasHeight: above.canvasH },
      { width: 1920, height: 1080 }, placement, above.elements);
    expect(layer.frameClipId).toBe(lower.id);
    const below = pageWith(upper, lower, { ...backdrop, y: -50, height: 700, frameClipId: lower.id });
    expect(targets(below)).toEqual([upper.id]);
    expect((await copy(below, upper.id))?.insertion).toEqual({ cut: upper, at: 1, bindToCut: true });
  });

  it("자르기를 풀거나 사선 컷을 옮겨 겹치면 복사 직전에 다시 막는다", async () => {
    const [upper, lower] = slantedCuts(18);
    const page = pageWith(upper, { ...backdrop, height: upper.height }, lower);
    expect(targets(page)).toEqual([lower.id]);
    page.elements[1] = { ...backdrop, height: upper.height, noClip: true };
    expect(await copy(page, lower.id)).toBeNull();
    expect(targets(pageWith(upper, { ...backdrop, height: upper.height }, { ...lower, y: lower.y - 20 }))).toEqual([]);
  });

  it("사선의 양 끝이 떨어져 있어도 중간에서 교차하면 이미 쓰는 자리다", () => {
    const a = { ...other, points: [0, 0, 40, 0, 300, 200, 260, 200] };
    const b = { ...other, id: "cross", points: [260, 0, 300, 0, 40, 200, 0, 200] };
    expect(targets(pageWith(original, backdrop, a, b))).toEqual([]);
  });

  it("오목하게 파인 자리에만 놓인 그림과 안쪽으로 걸친 그림을 구분한다", () => {
    const cut = { ...other, points: [0, 0, 300, 0, 300, 300, 240, 300, 240, 60, 60, 60, 60, 300, 0, 300] };
    const ink: ImageEl = { id: "ink", type: "image", src, x: 120, y: 550, width: 100, height: 90, rotation: 0, noClip: true };
    expect(targets(pageWith(original, backdrop, cut, ink))).toEqual([cut.id]);
    expect(targets(pageWith(original, backdrop, cut, { ...ink, x: 170 }))).toEqual([]);
  });

  it("숨겨 둔 컷의 꼭짓점이 저장된 높이를 넘어가도 그 아래를 덮지 않는다", async () => {
    const hidden = { ...original, hidden: true, points: [0, 0, 672, 0, 672, 500, 0, 500] };
    const page = pageWith(hidden, { ...backdrop, frameClipId: original.id }, other);
    expect(targets(page)).toEqual([]);
    expect(await copy(page, other.id)).toBeNull();
  });

  it("돌려서 보이지 않게 된 원본의 자동 소속 컷은 비었다고 보지 않는다", async () => {
    const page = pageWith(original, { ...backdrop, x: 0, y: 0, rotation: 180 }, other);
    expect(targets(page)).toEqual([other.id]);
    expect(await copy(page, original.id)).toBeNull();
  });

  const marks: El[] = [
    { id: "speech", type: "bubble", variant: "speech", text: "안녕", x: 50, y: 338, width: 200, height: 100, rotation: 0,
      tailDirection: "bottom", tailHeight: 40, noClip: true, fill: "#fff", textFill: "#111" },
    { id: "shadow", type: "image", src, x: 350, y: 460, width: 50, height: 60, rotation: 0,
      shadowOffsetX: -40, shadowColor: "#000", noClip: true, hidden: true },
    { id: "memo", type: "text", x: 80, y: 380, width: 160, fontSize: 15, fill: "#222", rotation: 0,
      text: "확인", stickyNoteFill: "#faf000", noClip: true },
  ];
  it.each(marks)("컷 위로 뻗은 꼬리·그림자·메모 카드도 덮지 않는다 ($id)", async mark => {
    const page = pageWith(original, backdrop, mark, other);
    expect(targets(page)).toEqual([]);
    expect(await copy(page, other.id)).toBeNull();
    expect(targets(pageWith(original, backdrop, { ...mark, frameClipId: original.id, noClip: false }, other))).toEqual([other.id]);
  });
});

describe("프레임이 없는 장면 다음에 놓을 컷", () => {
  it.each([null, other.id])("화면 맞춤으로 복사한 뒤 가로 화면에서 다시 열어도 세로 구도를 유지한다 (%s)", async frameId => {
    const originalScene = ensureStudioLinked3dRenderShot(scene, { allowCreate: true });
    if (!originalScene) throw new Error("원본 장면의 구도가 필요해요.");
    const page = pageWith(original, { ...backdrop, bg3dScene: originalScene }, other);
    const before = structuredClone(page);
    const render = (bg3dScene: typeof scene) => planStudioBg3dCutCopy(page, backdrop.id, {
      kind: "separated", width: 720, height: 960, bg3dScene, perspectiveGuides: [], compositePngDataUrl: src,
      layers: [{ role: "color", pngDataUrl: src, width: 720, height: 960 }],
      cutCopy: { source: { page, bundleId }, frameId },
    });
    const plan = await render(originalScene);
    const saved = plan?.render.bg3dScene;
    if (!saved) throw new Error("복제본에 장면이 없어요.");
    if (frameId === null) expect(plan?.cut).toMatchObject({ width: 672, height: 896 });
    expect(saved.output.exportAspectRatio).toBe(3 / 4);
    expect(saved.shots?.find(shot => shot.id === saved.activeShotId)?.output?.exportAspectRatio).toBe(3 / 4);
    const reopened = ensureStudioLinked3dRenderShot(saved, { allowCreate: false });
    expect(reopened).toBe(saved);
    expect(resolveStudioBg3dCaptureFrame({
      viewportWidth: 1920, viewportHeight: 1080, aspectRatio: reopened?.output.exportAspectRatio ?? null,
    })?.aspectRatio).toBe(3 / 4);
    // 프리셋은 출력 해상도 반올림으로 생긴 근삿값으로 바꾸지 않는다.
    const manual = { ...originalScene, output: { ...originalScene.output, exportAspectRatio: 0.7502 } };
    expect((await render(manual))?.render.bg3dScene).toBe(manual);
    expect(page).toEqual(before);
  });

  it("원본 위쪽에 충분한 여백이 있어도 원본 아래를 먼저 쓰고, 촬영 전후에 같은 대지 높이를 계산한다", async () => {
    const anchor = { ...backdrop, y: 1100 };
    const page = pageWith(anchor);
    const source = listStudioBg3dCutTargets({ page, bundleId });
    expect(source?.anchor).toBe(anchor);
    const size = measureStudioBg3dNextFrame({
      elements: page.elements, groups: page.groups ?? [], canvasW: 720, canvasH: 1800, width: 16, height: 9, anchor,
    });
    expect(size).toEqual({ x: 24, y: 1524, width: 672, height: 378, canvasH: 1926 });
    expect(await copy(page, null)).toMatchObject({ cut: { x: 24, y: 1524, width: 672, height: 378 }, canvasH: 1926 });
    expect(page.elements).toEqual([anchor]);
  });

  it("한도를 넘을 때 미리 계산한 높이만 알려 주고 실제로는 추가하지 않는다", async () => {
    const anchor = { ...backdrop, y: STUDIO_CANVAS_MAX_HEIGHT - backdrop.height };
    const page = { ...pageWith(anchor), canvasH: STUDIO_CANVAS_MAX_HEIGHT };
    const size = measureStudioBg3dNextFrame({
      elements: page.elements, groups: page.groups ?? [], canvasW: 720, canvasH: page.canvasH, width: 16, height: 9, anchor,
    });
    expect(size?.canvasH).toBe(STUDIO_CANVAS_MAX_HEIGHT + 426);
    expect(await copy(page, null)).toBeNull();
    expect(page.elements).toEqual([anchor]);
  });
});
