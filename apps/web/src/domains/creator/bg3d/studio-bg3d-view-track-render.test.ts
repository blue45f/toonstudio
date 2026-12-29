// @vitest-environment jsdom

import { MToonMaterial } from "@pixiv/three-vrm";
import { Bone, BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, Scene, type Camera } from "three";
import { describe, expect, it, vi } from "vitest";

import {
  canCopyStudioBg3dView,
  clearStudioBg3dView,
  createStudioBg3dElementRectCache,
  drawStudioBg3dView,
  placeStudioBg3dViewOnRenderer,
} from "./studio-bg3d-view-track-render";

import type { StudioBg3dViewRenderer } from "./studio-bg3d-view-track-render";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dCaptureFrameViewOffset, studioBg3dDisplayLensDuringCapture } from "./studio-bg3d-capture-frame-view-offset";
import {
  hideStudioBg3dCaptureHelpers,
  registerStudioBg3dCaptureExcludedObject,
  registerStudioBg3dPreviewCharacterGroup,
} from "./studio-bg3d-capture-exclusion";
import { DEFAULT_STUDIO_BG3D_RENDER_EFFECTS } from "../contracts/studio-bg3d-render-effects";
import { registerStudioBg3dManuscriptActor } from "./studio-bg3d-manuscript-ink";
import { registerStudioBg3dRenderEffects } from "./studio-bg3d-render-effects-registry";
import { recordStudioBg3dCameraOrthographicHeight } from "./studio-bg3d-orthographic-frustum";

function domRect(left: number, top: number, width: number, height: number): DOMRect {
  return new DOMRect(left, top, width, height);
}

function createRenderer(canvasRect: DOMRect) {
  const calls: string[] = [];
  const renderer: StudioBg3dViewRenderer = {
    autoClear: true,
    domElement: { getBoundingClientRect: () => canvasRect },
    setViewport: vi.fn((...args: number[]) => { calls.push(`viewport ${args.join(",")}`); }),
    setScissor: vi.fn((...args: number[]) => { calls.push(`scissor ${args.join(",")}`); }),
    setScissorTest: vi.fn((enabled: boolean) => { calls.push(`scissorTest ${enabled}`); }),
    getClearColor: vi.fn((target: Color) => target.set("#336699")),
    getClearAlpha: vi.fn(() => 0.5),
    setClearColor: vi.fn((color: Color, alpha?: number) => { calls.push(`clearColor ${color.getHexString()} ${alpha}`); }),
    clear: vi.fn((...args: boolean[]) => { calls.push(`clear ${args.join(",")} autoClear=${renderer.autoClear}`); }),
    render: vi.fn(() => { calls.push(`render autoClear=${renderer.autoClear}`); }),
  };
  return { renderer, calls };
}

describe("Studio BG3D View 그리기", () => {
  it.each([false, true])("얼굴을 확인하는 화면에만 손 소품을 숨기고 렌더 오류 뒤에도 복원한다 (WebGPU %s)", gpu => {
    const rect = domRect(0, 0, 339, 205);
    const { renderer } = createRenderer(rect);
    const placement = placeStudioBg3dViewOnRenderer(renderer, rect);
    const camera = new PerspectiveCamera(45), scene = new Scene(), actor = new Group(), other = new Group();
    const flower = new Group(), hidden = new Group(), loose = new Group(), bag = new Group();
    const portrait = { actorId: "actor", propIds: ["flower", "hidden", "loose"], objects: {
      current: new Map(Object.entries({ actor, flower, hidden, loose, bag })),
    } };
    hidden.visible = false;
    scene.add(actor, other);
    actor.add(flower, hidden, bag);
    other.add(loose);
    Object.assign(renderer, { isWebGPURenderer: gpu, getRenderTarget: () => null });
    const render = vi.mocked(renderer.render);
    const draw = () => drawStudioBg3dView(renderer, camera, scene, placement, false, undefined, portrait);
    const checkFrame = () => {
      expect([flower.visible, hidden.visible, loose.visible, bag.visible]).toEqual([false, false, true, true]);
    };
    render.mockImplementationOnce(checkFrame);
    expect(draw()).toBe(true);
    expect(flower.visible).toBe(true);
    render.mockImplementationOnce(() => { checkFrame(); throw new Error("frame"); });
    expect(draw).toThrow("frame");
    expect([flower.visible, hidden.visible]).toEqual([true, false]);
    render.mockImplementation(() => { expect(flower.visible).toBe(true); });
    actor.removeFromParent();
    expect(draw()).toBe(false);
    scene.add(actor);
    Object.assign(renderer, { getRenderTarget: () => ({}) });
    expect(draw()).toBe(false);
  });

  it.each([false, true])("트랙 크기를 맞춘 후 사본만 확대하고 원고 인물과 정지 화면 선은 유지한다 (WebGPU %s)", gpu => {
    const rect = domRect(0, 0, 339, 205);
    const { renderer } = createRenderer(rect);
    Object.assign(renderer, { isWebGPURenderer: gpu, getRenderTarget: () => null });
    const placement = placeStudioBg3dViewOnRenderer(renderer, rect);
    const scene = new Scene(), camera = new PerspectiveCamera(45), copy = camera.clone();
    const helper = new Group(), hidden = new Group(), actor = new Group(), ordinary = new Group();
    registerStudioBg3dCaptureExcludedObject(helper);
    registerStudioBg3dCaptureExcludedObject(hidden);
    hidden.visible = false;
    const release = registerStudioBg3dPreviewCharacterGroup(actor);
    scene.add(actor, helper, hidden, ordinary);
    const preview = vi.fn((source: Camera) => {
      expect(source).toBe(camera);
      expect(camera.aspect).toBeCloseTo(339 / 205);
      copy.copy(camera, false);
      copy.zoom = 3;
      copy.updateProjectionMatrix();
      return copy;
    });
    const scan = vi.spyOn(scene, "traverse");
    const viewportScan = vi.spyOn(scene, "traverseVisible");
    const render = vi.mocked(renderer.render);
    render.mockImplementationOnce((drawn, view) => {
      expect(drawn).toBe(scene);
      expect(view).toBe(copy);
      expect(helper.visible).toBe(false);
      expect(hidden.visible).toBe(false);
      expect(actor.visible && ordinary.visible).toBe(true);
    });
    try {
      expect(drawStudioBg3dView(renderer, camera, scene, placement, true, preview)).toBe(true);
      expect(preview).toHaveBeenCalledOnce();
      expect(render).toHaveBeenCalledOnce();
      expect(scan).toHaveBeenCalledOnce();
      expect(viewportScan).toHaveBeenCalledOnce();
      expect(camera.zoom).toBe(1);
      expect(helper.visible).toBe(true);
      expect(hidden.visible).toBe(false);
      // 선택이 화면 밖이거나 원래 카메라를 그대로 돌려주면 편집 표시도 유지한다.
      for (const result of [null, camera]) {
        expect(drawStudioBg3dView(renderer, camera, scene, placement, false, () => result)).toBe(false);
        expect(render).toHaveBeenLastCalledWith(scene, camera);
      }
      expect(viewportScan).toHaveBeenCalledOnce();
      const restore = hideStudioBg3dCaptureHelpers(scene);
      expect(helper.visible || actor.visible).toBe(false);
      restore();
      expect(helper.visible && actor.visible).toBe(true);
    } finally { release?.(); }
  });

  it("렌더 타깃·XR·특수 재질·화면 밖·촬영 중인 렌즈에는 확대를 요청하지 않는다", () => {
    const rect = domRect(0, 0, 375, 205);
    const { renderer } = createRenderer(rect);
    const placement = placeStudioBg3dViewOnRenderer(renderer, rect);
    const camera = new PerspectiveCamera(45, 375 / 205), scene = new Scene();
    const preview = vi.fn(() => camera.clone());
    const draw = () => drawStudioBg3dView(renderer, camera, scene, placement, false, preview);
    // 기본 타깃임을 확인할 수 없는 렌더러도 확대하지 않는다.
    draw();
    renderer.getRenderTarget = () => ({});
    draw();
    renderer.getRenderTarget = () => null;
    const xr = { isPresenting: true };
    Object.assign(renderer, { xr });
    draw();
    xr.isPresenting = false;
    scene.overrideMaterial = new MeshBasicMaterial();
    draw();
    scene.overrideMaterial.dispose();
    scene.overrideMaterial = null;
    drawStudioBg3dView(renderer, camera, scene, { ...placement, isOffscreen: true }, false, preview);
    expect(renderer.render).toHaveBeenCalledTimes(4);
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 375, viewportHeight: 205, aspectRatio: 9 / 16 });
    if (!frame) throw new Error("촬영 구도가 필요합니다.");
    const release = applyStudioBg3dCaptureFrameViewOffset(camera, frame, { width: 375, height: 205 });
    if (!release) throw new Error("출력용 렌즈가 필요합니다.");
    const projection = camera.projectionMatrix.clone();
    try {
      draw();
      expect(vi.mocked(renderer.render).mock.calls.at(-1)?.[1]).not.toBe(camera);
      expect(camera.projectionMatrix.equals(projection)).toBe(true);
      expect(preview).not.toHaveBeenCalled();
    } finally { release(); }
    draw();
    expect(preview).toHaveBeenCalledOnce();
  });

  it("확대 화면을 그리다 실패해도 격자·선택선과 렌더러 상태를 복구한다", () => {
    const rect = domRect(0, 0, 375, 205);
    const { renderer } = createRenderer(rect);
    renderer.getRenderTarget = () => null;
    const placement = placeStudioBg3dViewOnRenderer(renderer, rect);
    const camera = new OrthographicCamera(), scene = new Scene(), helper = new Group();
    scene.add(helper);
    registerStudioBg3dCaptureExcludedObject(helper);
    vi.mocked(renderer.render).mockImplementationOnce(() => {
      expect(helper.visible).toBe(false);
      throw new Error("render interrupted");
    });
    expect(() => drawStudioBg3dView(renderer, camera, scene, placement, true, () => camera.clone()))
      .toThrow("render interrupted");
    expect(helper.visible).toBe(true);
    expect(renderer.autoClear).toBe(true);
    expect(renderer.setScissorTest).toHaveBeenLastCalledWith(false);
    drawStudioBg3dView(renderer, camera, scene, placement);
    expect(renderer.render).toHaveBeenLastCalledWith(scene, camera);
  });

  it.each(["perspective", "orthographic"] as const)("%s의 세로 컷 촬영 중 같은 카메라를 화면 비율로 덮지 않는다", kind => {
    const { renderer } = createRenderer(domRect(1, 1, 339, 255.953125));
    const placement = placeStudioBg3dViewOnRenderer(renderer, domRect(0, 0, 341, 257.953125));
    const camera = kind === "perspective" ? new PerspectiveCamera(40, 1, 0.1, 100) : new OrthographicCamera(-1, 1, 1, -1);
    const scene = new Scene();
    // 기존 렌즈 이동이 있는 화면에서 시작한다. 소수점 CSS 크기와 실제 촬영 버퍼 크기는 다르다.
    camera.setViewOffset(341, 258, 13, -4, 341, 258);
    drawStudioBg3dView(renderer, camera, scene, placement);
    const original = camera.projectionMatrix.clone();
    const originalView = { ...camera.view };
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 339, viewportHeight: 255, aspectRatio: 9 / 16 });
    if (!frame) throw new Error("세로 구도를 만들지 못했어요.");
    const release = applyStudioBg3dCaptureFrameViewOffset(camera, frame, { width: 339, height: 255 });
    if (!release) throw new Error("촬영용 렌즈를 적용하지 못했어요.");
    const crop = camera.projectionMatrix.clone();
    expect(crop.equals(original)).toBe(false);
    clearStudioBg3dView(renderer, camera, placement);
    renderer.getRenderTarget = () => null;
    const scan = vi.spyOn(scene, "traverse");
    drawStudioBg3dView(renderer, camera, scene, placement, true);
    expect(scan).not.toHaveBeenCalled();
    const display = vi.mocked(renderer.render).mock.calls.at(-1)?.[1];
    expect(display).not.toBe(camera);
    expect(display?.projectionMatrix.equals(original)).toBe(true);
    drawStudioBg3dView(renderer, camera, scene, placement);
    expect(vi.mocked(renderer.render).mock.calls.at(-1)?.[1]).toBe(display);
    expect(camera.projectionMatrix.equals(crop)).toBe(true);
    release();
    expect(camera.projectionMatrix.equals(original)).toBe(true);
    expect(camera.view).toEqual(originalView);
    expect(studioBg3dDisplayLensDuringCapture(camera)).toBeNull();
    drawStudioBg3dView(renderer, camera, scene, placement);
    expect(vi.mocked(renderer.render).mock.calls.at(-1)?.[1]).toBe(camera);
  });

  it.each([false, true])("정지 화면은 트랙의 실제 픽셀만 쓰고 촬영·후처리는 원래 선을 쓴다 (WebGPU %s)", gpu => {
    const { renderer } = createRenderer(domRect(0, 0, 800, 800));
    const view = Object.assign(renderer, { isWebGPURenderer: gpu, getPixelRatio: () => 2 });
    const placement = placeStudioBg3dViewOnRenderer(view, domRect(0, 0, 800, 500.375));
    const scene = new Scene(), camera = new PerspectiveCamera(90);
    const actor = new Group(), head = new Bone(), geometry = new BoxGeometry();
    const ink = new MToonMaterial({ isOutline: true, outlineWidthMode: "worldCoordinates", outlineWidthFactor: 0.0015 });
    head.position.z = -1;
    actor.add(head, new Mesh(geometry, ink));
    scene.add(actor);
    const remove = registerStudioBg3dManuscriptActor({
      scene: actor, materials: [ink], humanoid: { getRawBoneNode: () => head },
    }, "bundled");
    const widths: number[] = [];
    view.render = () => { widths.push(ink.outlineWidthFactor); };
    try {
      view.getRenderTarget = () => null;
      drawStudioBg3dView(view, camera, scene, placement, true);
      expect(widths[0]).toBeCloseTo((0.0015 + 4 / (gpu ? 1000 : 1001)) / 2, 8);
      expect(ink.outlineWidthFactor).toBe(0.0015);
      view.getRenderTarget = () => ({});
      drawStudioBg3dView(view, camera, scene, placement, true);
      view.getRenderTarget = () => null;
      scene.overrideMaterial = ink;
      drawStudioBg3dView(view, camera, scene, placement, true);
      scene.overrideMaterial = null;
      const defaults = DEFAULT_STUDIO_BG3D_RENDER_EFFECTS;
      const effects = registerStudioBg3dRenderEffects(scene, {
        ...defaults, dof: { ...defaults.dof, enabled: true },
      });
      try {
        drawStudioBg3dView(view, camera, scene, placement, true);
      } finally { effects.dispose(); }
      drawStudioBg3dView(view, camera, scene, placement);
      expect(widths.slice(1)).toEqual([0.0015, 0.0015, 0.0015, 0.0015]);
    } finally {
      remove?.();
      ink.dispose();
      geometry.dispose();
    }
  });

  it("촬영 도중 외부에서 새 렌즈를 적용하면 그 구도를 화면에 표시하고 이전 복원을 무시한다", () => {
    const { renderer } = createRenderer(domRect(0, 0, 339, 255));
    const placement = placeStudioBg3dViewOnRenderer(renderer, domRect(0, 0, 339, 255));
    const camera = new PerspectiveCamera(40, 339 / 255, 0.1, 100);
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 339, viewportHeight: 255, aspectRatio: 9 / 16 });
    if (!frame) throw new Error("세로 구도를 만들지 못했어요.");
    const release = applyStudioBg3dCaptureFrameViewOffset(camera, frame, { width: 339, height: 255 });
    if (!release) throw new Error("촬영용 렌즈를 적용하지 못했어요.");
    camera.fov = 54;
    camera.clearViewOffset();
    const changed = camera.projectionMatrix.clone();
    drawStudioBg3dView(renderer, camera, new Scene(), placement);
    expect(vi.mocked(renderer.render).mock.calls.at(-1)?.[1]).toBe(camera);
    release();
    expect(camera.projectionMatrix.equals(changed)).toBe(true);
    expect(studioBg3dDisplayLensDuringCapture(camera)).toBeNull();
  });

  it("명시한 높이는 실제 트랙 렌더에서도 zoom 전 세로 범위를 유지한다", () => {
    const { renderer } = createRenderer(domRect(0, 0, 1200, 900));
    const camera = new OrthographicCamera(-400, 400, 200, -200);
    camera.zoom = 2;
    recordStudioBg3dCameraOrthographicHeight(camera, 8);
    for (const [width, height, expectedWidth] of [[800, 400, 16], [400, 800, 4], [1200, 900, 32 / 3]]) {
      drawStudioBg3dView(renderer, camera, new Scene(), { left: 0, bottom: 0, width, height, isOffscreen: false });
      expect(camera.right - camera.left).toBeCloseTo(expectedWidth);
      expect(camera.top - camera.bottom).toBe(8);
      expect((camera.top - camera.bottom) / camera.zoom).toBe(4);
      expect(camera.projectionMatrix.elements[5]).toBeCloseTo(0.5);
    }
  });
  it.each([1, 1.5, 2])("모바일 원고 복원 중 실제 WebGPU 버퍼와 겹치지 않으면 그리기와 지우기를 보류한다 (DPR %s)", ratio => {
    const canvas = domRect(8, 16, 339, 569);
    const track = domRect(8, 16, 339, 255);
    const { renderer, calls } = createRenderer(canvas);
    let height = 255;
    const gpu: StudioBg3dViewRenderer = {
      ...renderer, isWebGPURenderer: true, getPixelRatio: () => ratio,
      getDrawingBufferSize: target => target.set(Math.floor(339 * ratio), Math.floor(height * ratio)),
    };
    const camera = new PerspectiveCamera();
    const off = placeStudioBg3dViewOnRenderer(gpu, track);
    expect(off).toMatchObject({ bottom: 314, isOffscreen: true });
    drawStudioBg3dView(gpu, camera, new Scene(), off);
    clearStudioBg3dView(gpu, camera, off);
    expect(calls).toEqual([]);
    height = 569;
    const back = placeStudioBg3dViewOnRenderer(gpu, track);
    expect(back.isOffscreen).toBe(false);
    drawStudioBg3dView(gpu, camera, new Scene(), back);
    expect(gpu.render).toHaveBeenCalledOnce();
    expect(camera.aspect).toBeCloseTo(339 / 255);
  });

  it("WebGPU 버퍼 가장자리 한 픽셀은 유지하고 시작점이 옆 칸 밖이면 그리지 않는다", () => {
    const { renderer } = createRenderer(domRect(0, 0, 680, 255));
    const gpu: StudioBg3dViewRenderer = {
      ...renderer, isWebGPURenderer: true, getDrawingBufferSize: target => target.set(339, 255),
    };
    const visible = (left: number, width: number) =>
      !placeStudioBg3dViewOnRenderer(gpu, domRect(left, 0, width, 255)).isOffscreen;
    expect(visible(338, 341)).toBe(true);
    expect(visible(339, 341)).toBe(false);
    expect(visible(-10, 10)).toBe(false);
    expect(visible(0, 0.5)).toBe(false);
  });

  it.each([0.875, 1, 1.25, 1.5, 1.75, 2])("주 뷰의 테두리와 한 픽셀 이내의 반올림은 사진에 허용한다 (DPR %s)", ratio => {
    const canvas = domRect(8, 16, 339.390625, 255.953125);
    const { renderer } = createRenderer(canvas);
    const width = Math.floor(canvas.width * ratio), height = Math.floor(canvas.height * ratio);
    const gpu: StudioBg3dViewRenderer = {
      ...renderer, isWebGPURenderer: true, getPixelRatio: () => ratio,
      getDrawingBufferSize: target => target.set(width, height),
    };
    const copyable = (track: DOMRect) => canCopyStudioBg3dView(gpu, placeStudioBg3dViewOnRenderer(gpu, track), canvas);
    expect(copyable(canvas)).toBe(true);
    expect(copyable(domRect(7, 15, canvas.width + 2, canvas.height + 2))).toBe(true);
    expect(copyable(domRect(8 + 1 / ratio, 16, canvas.width - 1 / ratio, canvas.height))).toBe(true);
    expect(copyable(domRect(8 + 1.1 / ratio, 16, canvas.width - 1.1 / ratio, canvas.height))).toBe(false);
    expect(copyable(domRect(8, 16, (width - 1) / ratio, canvas.height))).toBe(true);
    expect(copyable(domRect(8, 16, (width - 2) / ratio, canvas.height))).toBe(false);
    expect(copyable(domRect(8, 16, canvas.width, canvas.height / 2))).toBe(false);
    expect(copyable(domRect(8, 16, canvas.width * 2, canvas.height))).toBe(false);
    expect(copyable(domRect(8, 16, canvas.width, canvas.height - 2 / ratio))).toBe(false);
  });

  it("화면 전체를 덮어도 다른 크기의 렌더 타깃이나 이전 버퍼에서 구도 사진을 읽지 않는다", () => {
    const canvas = domRect(0, 0, 339, 509);
    const { renderer } = createRenderer(canvas);
    const placement = placeStudioBg3dViewOnRenderer(renderer, canvas);
    expect(canCopyStudioBg3dView({ ...renderer, getRenderTarget: () => ({}) }, placement, canvas)).toBe(false);
    expect(canCopyStudioBg3dView({ ...renderer, getDrawingBufferSize: target => target.set(339, 255) },
      placement, canvas)).toBe(false);
    expect(canCopyStudioBg3dView(renderer, placement, canvas)).toBe(true);
  });

  it("정밀 편집 배치의 트랙을 그린다: 캔버스 상대 viewport·scissor, 카메라 비율, 상태 복구", () => {
    const canvas = domRect(316, 590, 677.109375, 380);
    const track = domRect(315, 589, 679.109375, 382);
    const { renderer, calls } = createRenderer(canvas);
    const camera = new PerspectiveCamera(50, 1, 0.1, 200);
    const scene = new Scene();

    const placement = placeStudioBg3dViewOnRenderer(renderer, track);
    expect(placement.isOffscreen).toBe(false);
    drawStudioBg3dView(renderer, camera, scene, placement);

    expect(calls).toEqual([
      "viewport -1,-1,679.109375,382",
      "scissor -1,-1,679.109375,382",
      "scissorTest true",
      "render autoClear=false",
      "scissorTest false",
    ]);
    expect(renderer.render).toHaveBeenCalledWith(scene, camera);
    expect(camera.aspect).toBeCloseTo(679.109375 / 382, 10);
    expect(renderer.autoClear).toBe(true);
  });

  it("캔버스가 움직이면 같은 트랙 칸의 viewport 도 따라 움직인다(캔버스 사각형을 그때그때 잰다)", () => {
    const track = domRect(400, 300, 400, 300);
    const first = placeStudioBg3dViewOnRenderer(createRenderer(domRect(0, 0, 800, 600)).renderer, track);
    const moved = placeStudioBg3dViewOnRenderer(createRenderer(domRect(100, 50, 800, 600)).renderer, track);
    expect(first).toMatchObject({ left: 400, bottom: 0, isOffscreen: false });
    expect(moved).toMatchObject({ left: 300, bottom: 50, isOffscreen: false });
  });

  it("직교 카메라는 트랙 크기로 절두체를 맞추고, manual 카메라는 투영 행렬만 다시 만든다", () => {
    const { renderer } = createRenderer(domRect(0, 0, 800, 600));
    const automatic = new OrthographicCamera(-1, 1, 1, -1, -100, 100);
    const update = vi.spyOn(automatic, "updateProjectionMatrix");
    drawStudioBg3dView(renderer, automatic, new Scene(), {
      left: 0, bottom: 0, width: 400, height: 300, isOffscreen: false,
    });
    expect([automatic.left, automatic.right, automatic.top, automatic.bottom]).toEqual([-200, 200, 150, -150]);
    expect(update).toHaveBeenCalledOnce();

    const manual = Object.assign(new OrthographicCamera(-5, 5, 5, -5, -100, 100), { manual: true });
    const manualUpdate = vi.spyOn(manual, "updateProjectionMatrix");
    drawStudioBg3dView(renderer, manual, new Scene(), {
      left: 0, bottom: 0, width: 400, height: 300, isOffscreen: false,
    });
    expect([manual.left, manual.right, manual.top, manual.bottom]).toEqual([-5, 5, 5, -5]);
    expect(manualUpdate).toHaveBeenCalledOnce();
  });

  it("트랙 칸만 지우고 지우기 색과 autoClear 를 그대로 둔다", () => {
    const { renderer, calls } = createRenderer(domRect(0, 0, 800, 600));
    clearStudioBg3dView(renderer, new PerspectiveCamera(), {
      left: 10, bottom: 20, width: 300, height: 200, isOffscreen: false,
    });
    expect(calls).toEqual([
      "viewport 10,20,300,200",
      "scissor 10,20,300,200",
      "scissorTest true",
      "clearColor 336699 0.5",
      "clear true,true autoClear=false",
      "scissorTest false",
    ]);
    expect(renderer.autoClear).toBe(true);
  });

  it("canvasRect 를 전달하면 domElement.getBoundingClientRect() 를 다시 호출하지 않는다", () => {
    const getBoundingClientRect = vi.fn(() => domRect(0, 0, 800, 600));
    const renderer: StudioBg3dViewRenderer = {
      ...createRenderer(domRect(0, 0, 800, 600)).renderer,
      domElement: { getBoundingClientRect },
    };
    const placement = placeStudioBg3dViewOnRenderer(
      renderer,
      domRect(100, 50, 400, 300),
      domRect(10, 20, 800, 600),
    );
    expect(getBoundingClientRect).not.toHaveBeenCalled();
    expect(placement).toEqual({ left: 90, bottom: 270, width: 400, height: 300, isOffscreen: false });
  });

  it("요소 사각형 캐시는 ResizeObserver 와 scroll/resize 무효화 사이에서 1회만 측정한다", () => {
    const callbacks: Array<() => void> = [];
    class StubResizeObserver {
      constructor(cb: () => void) { callbacks.push(cb); }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    try {
      const element = document.createElement("div");
      let current = domRect(0, 0, 400, 300);
      const spy = vi.spyOn(element, "getBoundingClientRect").mockImplementation(() => current);
      const cache = createStudioBg3dElementRectCache();
      cache.observe(element);
      expect(cache.read()).toBe(current);
      expect(cache.read()).toBe(current);
      expect(spy).toHaveBeenCalledTimes(1);

      current = domRect(20, 40, 500, 350);
      window.dispatchEvent(new Event("resize"));
      expect(spy).toHaveBeenCalledTimes(1);
      expect(cache.read()).toBe(current);
      expect(spy).toHaveBeenCalledTimes(2);

      current = domRect(20, 80, 600, 400);
      for (const cb of callbacks) cb();
      expect(cache.read()).toBe(current);
      expect(spy).toHaveBeenCalledTimes(3);
      cache.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
