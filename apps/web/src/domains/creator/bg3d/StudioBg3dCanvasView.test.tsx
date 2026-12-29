// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { Group, PerspectiveCamera, Raycaster, Scene, Vector2 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dCanvasView } from "./StudioBg3dCanvasView";
import { createCameraNavigationFixture } from "./studio-bg3d-camera-navigation.test-fixture";
import { installStudioBg3dFrameBackpressure } from "./studio-bg3d-frame-backpressure";
import { StudioBg3dInsertDisplayContext } from "./studio-bg3d-insert-display";
import { notifyStudioBg3dViewportLayoutChange } from "./studio-bg3d-viewport-layout-events";

const harness = vi.hoisted(() => ({
  frame: null as null | { callback: (state: unknown) => void; priority: number },
  portal: null as null | { container: unknown; options: { events: { compute: (event: unknown, state: unknown) => void; priority: number }; size?: unknown } },
  rootState: {} as Record<string, unknown>,
}));

vi.mock("@react-three/fiber", () => ({
  useFrame: (callback: (state: unknown) => void, priority: number) => { harness.frame = { callback, priority }; },
  useThree: (select?: (state: unknown) => unknown) => (select ? select(harness.rootState) : harness.rootState),
  createPortal: (children: unknown, container: unknown, options: never) => {
    harness.portal = { container, options };
    return children;
  },
}));

const resizeCallbacks: Array<() => void> = [];
class FakeResizeObserver {
  constructor(callback: () => void) { resizeCallbacks.push(callback); }
  observe() {}
  disconnect() {}
}

function createElementWithRect(initial: DOMRect, tagName: "div" | "canvas" = "div") {
  const element = document.createElement(tagName);
  let rect = initial;
  const getBoundingClientRect = vi.spyOn(element, "getBoundingClientRect").mockImplementation(() => rect);
  return { element, getBoundingClientRect, setRect: (next: DOMRect) => { rect = next; } };
}

interface Mounted {
  readonly renderer: ReturnType<typeof createRenderer>;
  readonly invalidate: ReturnType<typeof vi.fn<() => void>>;
  readonly setVisible: (visible: boolean) => void;
  readonly camera: PerspectiveCamera;
  readonly portalScene: Scene;
  readonly track: { current: HTMLElement | null };
  readonly trackRectSpy: ReturnType<typeof vi.spyOn>;
  readonly setTrackRect: (rect: DOMRect) => void;
  readonly setEvents: ReturnType<typeof vi.fn>;
  readonly frame: () => void;
  readonly rerender: ReturnType<typeof render>["rerender"];
  readonly unmount: () => void;
}

function createRenderer(canvasRect: DOMRect) {
  const { element, setRect } = createElementWithRect(canvasRect, "canvas");
  Object.assign(element, { width: canvasRect.width, height: canvasRect.height });
  return {
    autoClear: true,
    domElement: element,
    setCanvasRect: setRect,
    setViewport: vi.fn(), setScissor: vi.fn(), setScissorTest: vi.fn(),
    getClearColor: vi.fn(), getClearAlpha: vi.fn(() => 1), setClearColor: vi.fn(), clear: vi.fn(),
    render: vi.fn(),
  };
}

function mount(canvasRect: DOMRect, trackRect: DOMRect, props: { visible?: boolean; index?: number } = {}): Mounted {
  const rootScene = new Scene();
  const renderer = createRenderer(canvasRect);
  const camera = new PerspectiveCamera(50, 1, 0.1, 200);
  const portalScene = new Scene();
  const setEvents = vi.fn();
  const invalidate = vi.fn<() => void>();
  harness.rootState = {
    scene: rootScene, gl: renderer, camera, events: { connected: "previous-target" },
    get: () => harness.rootState, setEvents, invalidate, pointer: new Vector2(), raycaster: new Raycaster(),
  };
  const { element, getBoundingClientRect, setRect } = createElementWithRect(trackRect);
  const track = { current: element as HTMLElement | null };
  const view = (next: { visible?: boolean; index?: number }) => (
    <StudioBg3dCanvasView track={track} {...next}><mesh /></StudioBg3dCanvasView>
  );
  const result = render(view(props));
  return {
    renderer, camera, portalScene, track, trackRectSpy: getBoundingClientRect, setTrackRect: setRect, setEvents, invalidate,
    setVisible: (visible) => result.rerender(view({ ...props, visible })),
    frame: () => act(() => harness.frame?.callback({ gl: renderer, camera, scene: portalScene, invalidate, frameloop: "demand" })),
    rerender: (node) => result.rerender(node),
    unmount: () => result.unmount(),
  };
}

beforeEach(() => {
  harness.frame = null;
  harness.portal = null;
  resizeCallbacks.length = 0;
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  // jsdom 은 R3F 의 <group>/<mesh> 를 모르는 태그로 보고 경고한다. 이 시험은 R3F 를 대신 흉내 낸다.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Studio BG3D CanvasView", () => {
  it("얼굴 앞 소품이 구도 사진 복사 직전에 다시 나타나고 복사 대기 중에도 남는다", () => {
    const rect = new DOMRect(0, 0, 339, 205), v = mount(rect, rect);
    Object.assign(v.renderer, { getRenderTarget: () => null });
    const actor = new Group(), flower = new Group();
    v.portalScene.add(actor);
    actor.add(flower);
    const portrait = { actorId: "actor", propIds: ["flower"], objects: { current: new Map(Object.entries({ actor, flower })) } };
    const visible: boolean[] = [];
    vi.mocked(v.renderer.render).mockImplementation(() => { visible.push(flower.visible); });
    const copy = vi.fn().mockReturnValueOnce("retry");
    v.rerender(<StudioBg3dCanvasView track={v.track} portrait={portrait}><mesh /></StudioBg3dCanvasView>);
    v.frame();
    expect(flower.visible).toBe(true);
    v.rerender(<StudioBg3dCanvasView track={v.track} portrait={portrait} copyFrame={copy}><mesh /></StudioBg3dCanvasView>);
    v.frame(); v.frame();
    expect(copy).toHaveBeenCalledTimes(2);
    v.rerender(<StudioBg3dCanvasView track={v.track} portrait={portrait}><mesh /></StudioBg3dCanvasView>);
    v.frame();
    expect(visible).toEqual([false, true, true, false]);
  });

  it("선택 확대 전환만으로 demand 화면을 깨우며 구도 사진 복사와 재시도에는 원본만 쓴다", () => {
    const rect = new DOMRect(0, 0, 339, 205);
    const v = mount(rect, rect);
    Object.assign(v.renderer, { getRenderTarget: () => null });
    const lens = v.camera.clone();
    lens.zoom = 3;
    lens.updateProjectionMatrix();
    const preview = vi.fn(() => lens);
    const copy = vi.fn().mockReturnValueOnce("retry");
    const view = (enabled: boolean, copying = false) => (
      <StudioBg3dCanvasView track={v.track} selectionPreview={enabled ? preview : undefined}
        copyFrame={copying ? copy : undefined}><mesh /></StudioBg3dCanvasView>
    );
    v.invalidate.mockClear();
    v.rerender(view(true));
    expect(v.invalidate).toHaveBeenCalledOnce();
    v.frame();
    expect(preview).toHaveBeenCalledExactlyOnceWith(v.camera);
    expect(v.renderer.render).toHaveBeenLastCalledWith(v.portalScene, lens);
    expect(v.camera.zoom).toBe(1);
    v.rerender(view(true, true));
    v.invalidate.mockClear();
    v.frame(); v.frame();
    expect(v.invalidate).toHaveBeenCalledOnce();
    expect(preview).toHaveBeenCalledOnce();
    expect(copy).toHaveBeenCalledTimes(2);
    for (const index of [1, 2]) {
      expect(v.renderer.render).toHaveBeenNthCalledWith(index + 1, v.portalScene, v.camera);
      expect(copy).toHaveBeenNthCalledWith(index, v.renderer.domElement, v.camera);
    }
    v.rerender(view(true));
    v.frame();
    expect(v.renderer.render).toHaveBeenLastCalledWith(v.portalScene, lens);
    v.invalidate.mockClear();
    v.rerender(view(false));
    expect(v.invalidate).toHaveBeenCalledOnce();
    v.frame();
    expect(v.renderer.render).toHaveBeenLastCalledWith(v.portalScene, v.camera);
    expect(preview).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])("삽입을 시작하면 확대한 직전 프레임을 버리고 대기를 마친 뒤 확대를 재개한다 (WebGPU %s)", gpu => {
    const rect = new DOMRect(0, 0, 375, 205);
    const v = mount(rect, rect);
    Object.assign(v.renderer, { isWebGLRenderer: !gpu, isWebGPURenderer: gpu, getRenderTarget: () => null });
    const lens = v.camera.clone();
    const preview = vi.fn(() => lens);
    const controller = new AbortController();
    const update = (signal: AbortSignal | null) => v.rerender(
      <StudioBg3dInsertDisplayContext.Provider value={signal}>
        <StudioBg3dCanvasView track={v.track} selectionPreview={preview}><mesh /></StudioBg3dCanvasView>
      </StudioBg3dInsertDisplayContext.Provider>,
    );
    update(null);
    v.frame();
    expect(v.renderer.render).toHaveBeenLastCalledWith(v.portalScene, lens);
    update(controller.signal);
    v.frame(); v.frame();
    expect(preview).toHaveBeenCalledOnce();
    // WebGL은 원본을 한 번 그리면 같은 트랙의 다음 대기 프레임에서 재사용한다.
    expect(v.renderer.render).toHaveBeenCalledTimes(gpu ? 3 : 2);
    expect(v.renderer.render).toHaveBeenLastCalledWith(v.portalScene, v.camera);
    v.invalidate.mockClear();
    act(() => controller.abort());
    expect(v.invalidate).toHaveBeenCalledOnce();
    v.frame();
    expect(preview).toHaveBeenCalledTimes(2);
    expect(v.renderer.render).toHaveBeenLastCalledWith(v.portalScene, lens);
  });

  it("정밀 편집 배치(트랙 top 589 > 캔버스 높이 380)에서도 프레임마다 그린다", () => {
    const { renderer, camera, portalScene, frame } = mount(
      new DOMRect(316, 590, 677.109375, 380),
      new DOMRect(315, 589, 679.109375, 382),
    );
    frame();
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(renderer.render).toHaveBeenLastCalledWith(portalScene, camera);
    expect(renderer.setViewport).toHaveBeenLastCalledWith(-1, -1, 679.109375, 382);
    expect(renderer.setScissor).toHaveBeenLastCalledWith(-1, -1, 679.109375, 382);
  });

  it("관성이 끝난 주 화면에서만 배우의 선을 확인하고 별도 그리기나 프레임을 요청하지 않는다", () => {
    const v = mount(new DOMRect(0, 0, 800, 600), new DOMRect(0, 0, 800, 600));
    const f = createCameraNavigationFixture(), disconnect = f.controller.connect(f.owner);
    const renderer = Object.assign(v.renderer, { getRenderTarget: () => null, xr: { isPresenting: false } });
    const scan = vi.spyOn(v.portalScene, "traverse");
    try {
      v.rerender(<StudioBg3dCanvasView track={v.track} stillInkCamera={f.controller}><mesh /></StudioBg3dCanvasView>);
      v.invalidate.mockClear();
      f.frames(0, 3);
      v.frame();
      expect(scan).not.toHaveBeenCalled();
      f.frames(48, 1);
      v.frame();
      expect(scan).toHaveBeenCalledOnce();
      expect(f.controller.beginGesture()).toBe(true);
      f.frames(80, 4);
      v.frame();
      f.controller.endGesture();
      f.frames(160, 2);
      v.frame();
      expect(scan).toHaveBeenCalledOnce();
      f.frames(192, 1);
      v.frame();
      expect(scan).toHaveBeenCalledTimes(2);
      renderer.xr.isPresenting = true;
      v.frame();
      renderer.xr.isPresenting = false;
      expect(v.invalidate).not.toHaveBeenCalled();
      const copy = vi.fn();
      v.rerender(<StudioBg3dCanvasView track={v.track} stillInkCamera={f.controller} copyFrame={copy}><mesh /></StudioBg3dCanvasView>);
      v.frame();
      expect(copy).toHaveBeenCalledOnce();
      expect(scan).toHaveBeenCalledTimes(2);
      expect(renderer.render).toHaveBeenCalledTimes(7);
    } finally {
      disconnect();
      f.dispose();
    }
  });

  it("주 뷰에 복사 요청이 생기면 새 프레임을 요청하고 렌더 직후에만 전달한다", () => {
    const v = mount(new DOMRect(0, 0, 800, 600), new DOMRect(0, 0, 800, 600));
    const copy = vi.fn();
    v.invalidate.mockClear();
    v.rerender(<StudioBg3dCanvasView track={v.track} copyFrame={copy}><mesh /></StudioBg3dCanvasView>);
    expect(v.invalidate).toHaveBeenCalledOnce();
    expect(copy).not.toHaveBeenCalled();
    v.frame();
    expect(copy).toHaveBeenCalledExactlyOnceWith(v.renderer.domElement, v.camera);
    expect(v.renderer.render).toHaveBeenCalledBefore(copy);
    v.setTrackRect(new DOMRect(0, 800, 800, 600));
    window.dispatchEvent(new Event("scroll"));
    v.frame();
    expect(copy).toHaveBeenCalledOnce();
  });

  it("한 줄만 겹친 WebGPU 화면은 그리되 대기열을 비운 뒤 다시 그린 전체 화면만 복사한다", async () => {
    const track = new DOMRect(8, 16, 339, 255);
    const v = mount(new DOMRect(8, 16, 339, 509), track);
    Object.assign(v.renderer.domElement, { height: 255 });
    const copy = vi.fn(), render = v.renderer.render;
    let complete: (() => void) | undefined;
    const queue = { onSubmittedWorkDone: () => new Promise<void>(resolve => { complete = resolve; }) };
    const gpu = Object.assign(v.renderer, {
      isWebGPURenderer: true, backend: { isWebGPUBackend: true, device: { queue } },
      getRenderTarget: () => null, getDrawingBufferSize: (target: Vector2) => target.set(339, 255),
    });
    const release = installStudioBg3dFrameBackpressure(gpu, v.invalidate);
    try {
      v.rerender(<StudioBg3dCanvasView track={v.track} copyFrame={copy}><mesh /></StudioBg3dCanvasView>);
      v.invalidate.mockClear();
      v.frame();
      expect(render).toHaveBeenCalledOnce();
      expect(gpu.setScissor).toHaveBeenLastCalledWith(0, 254, 339, 255);
      expect(copy).not.toHaveBeenCalled();
      expect(v.invalidate).toHaveBeenCalledOnce();
      await Promise.resolve();
      gpu.setCanvasRect(track);
      v.frame();
      expect(render).toHaveBeenCalledOnce();
      expect(copy).not.toHaveBeenCalled();
      expect(v.invalidate).toHaveBeenCalledOnce();
      await Promise.resolve();
      complete?.();
      await Promise.resolve();
      expect(v.invalidate).toHaveBeenCalledTimes(2);
      v.frame();
      expect(render).toHaveBeenCalledTimes(2);
      expect(copy).toHaveBeenCalledExactlyOnceWith(gpu.domElement, v.camera);
    } finally { release(); }
  });

  it.each([true, false])("여러 칸을 그릴 때는 복사를 세 번만 재시도하고 단일 뷰로 돌아오면 다시 복사한다 (WebGL=%s)", webgl => {
    const canvas = new DOMRect(1, 1, 339, 255.953125);
    const v = mount(canvas, new DOMRect(170.5, 1, 169.5, 128));
    Object.assign(v.renderer.domElement, { width: 508, height: 383 });
    Object.assign(v.renderer, {
      isWebGLRenderer: webgl, isWebGPURenderer: !webgl, getRenderTarget: () => null, getPixelRatio: () => 1.5,
      getDrawingBufferSize: (target: Vector2) => target.set(508, 383),
    });
    const copy = vi.fn();
    v.rerender(<StudioBg3dCanvasView track={v.track} copyFrame={copy}><mesh /></StudioBg3dCanvasView>);
    v.invalidate.mockClear();
    for (let i = 0; i < 6; i += 1) v.frame();
    expect(v.renderer.render).toHaveBeenCalledTimes(6);
    expect(v.invalidate).toHaveBeenCalledTimes(3);
    expect(copy).not.toHaveBeenCalled();
    v.setTrackRect(new DOMRect(0, 0, 341, 257.953125));
    window.dispatchEvent(new Event("resize"));
    v.frame();
    expect(copy).toHaveBeenCalledExactlyOnceWith(v.renderer.domElement, v.camera);
  });

  it("WebGL로 장소를 바꾼 뒤 패널을 펼쳐 표시 버퍼가 줄면 마지막 화면을 복구한다", async () => {
    const full = new DOMRect(0, 0, 339, 523);
    const half = new DOMRect(0, 0, 339, 256);
    const v = mount(full, full);
    const source = Object.assign(v.renderer.domElement, { width: 508, height: 784 });
    Object.assign(v.renderer, { isWebGLRenderer: true, getRenderTarget: () => null, getPixelRatio: () => 2 });
    v.rerender(<StudioBg3dCanvasView track={v.track}><mesh /></StudioBg3dCanvasView>);
    v.frame();
    v.setTrackRect(half);
    v.renderer.setCanvasRect(half);
    act(() => { resizeCallbacks[0](); });
    v.invalidate.mockClear();
    await act(async () => {
      source.width = 678;
      source.height = 511;
      v.frame();
    });
    expect(v.invalidate).toHaveBeenCalledOnce();
    v.frame();
    expect(v.renderer.setScissor).toHaveBeenLastCalledWith(0, 0, 339, 256);
    await act(async () => { source.width = 678; source.height = 511; });
    expect(v.invalidate).toHaveBeenCalledOnce();
    v.unmount();
    await act(async () => { source.width = 508; });
    expect(v.invalidate).toHaveBeenCalledOnce();
  });

  it("표시 버퍼보다 CSS 크기가 늦게 바뀌어도 마지막 WebGL 프레임을 새 영역에 채운다", async () => {
    const full = new DOMRect(0, 0, 339, 523);
    const half = new DOMRect(0, 0, 339, 256);
    const v = mount(full, full);
    const source = Object.assign(v.renderer.domElement, { width: 508, height: 784 });
    Object.assign(v.renderer, { isWebGLRenderer: true, getRenderTarget: () => null, getPixelRatio: () => 2 });
    v.rerender(<StudioBg3dCanvasView track={v.track}><mesh /></StudioBg3dCanvasView>);
    v.frame();
    v.setTrackRect(half);
    act(() => { resizeCallbacks[0](); });
    await act(async () => { source.width = 678; source.height = 511; });
    v.frame();
    v.invalidate.mockClear();
    // 마지막 프레임 이후 캔버스가 트랙 높이에 맞춰진다. 터치나 창 크기 변경에 의존하지 않는다.
    v.renderer.setCanvasRect(half);
    act(() => { resizeCallbacks[1](); });
    expect(v.invalidate).toHaveBeenCalledOnce();
    v.frame();
    expect(v.renderer.setScissor).toHaveBeenLastCalledWith(0, 0, 339, 256);
    expect(resizeCallbacks).toHaveLength(2);
  });

  it("모바일 도구 패널을 펼친 뒤 WebGPU 표시 버퍼가 늦게 줄면 사진 요청 없이도 새 크기로 다시 그린다", async () => {
    const full = new DOMRect(0, 0, 339, 523);
    const half = new DOMRect(0, 0, 339, 256);
    const v = mount(full, full);
    const source = Object.assign(v.renderer.domElement, { width: 508, height: 784 });
    Object.assign(v.renderer, {
      isWebGPURenderer: true,
      getPixelRatio: () => 2,
      getDrawingBufferSize: (size: Vector2) => size.set(source.width, source.height),
    });
    v.rerender(<StudioBg3dCanvasView track={v.track}><mesh /></StudioBg3dCanvasView>);
    v.frame();
    expect(v.renderer.render).toHaveBeenCalledOnce();
    v.setTrackRect(half);
    v.renderer.setCanvasRect(half);
    // 트랙만 먼저 갱신되면 이전 캔버스에서 계산한 시작점은 534px로 새 버퍼 높이 511px를 벗어난다.
    act(() => { resizeCallbacks[0](); });
    v.invalidate.mockClear();
    await act(async () => {
      source.width = 678;
      source.height = 511;
      v.frame();
      expect(v.renderer.render).toHaveBeenCalledOnce();
    });
    expect(v.invalidate).toHaveBeenCalledOnce();
    v.frame();
    expect(v.renderer.render).toHaveBeenCalledTimes(2);
    expect(v.renderer.setScissor).toHaveBeenLastCalledWith(0, 0, 339, 256);
    await act(async () => { source.width = 678; source.height = 511; });
    expect(v.invalidate).toHaveBeenCalledOnce();
    v.unmount();
    await act(async () => { source.height = 784; });
    expect(v.invalidate).toHaveBeenCalledOnce();
  });

  it("직접 재시도가 끝나도 복사할 캔버스의 물리 크기가 뒤늦게 맞으면 한 번 더 그린다", async () => {
    const rect = new DOMRect(0, 0, 339, 255);
    const v = mount(rect, rect), copy = vi.fn();
    Object.assign(v.renderer, { isWebGPURenderer: true, getDrawingBufferSize: (size: Vector2) => size.set(339, 255) });
    const source = Object.assign(v.renderer.domElement, { height: 509 });
    v.rerender(<StudioBg3dCanvasView track={v.track} copyFrame={copy}><mesh /></StudioBg3dCanvasView>);
    v.invalidate.mockClear();
    for (let i = 0; i < 6; i += 1) v.frame();
    await act(async () => { source.height = 509; });
    expect(v.invalidate).toHaveBeenCalledTimes(3);
    expect(copy).not.toHaveBeenCalled();
    await act(async () => { source.height = 255; });
    expect(v.invalidate).toHaveBeenCalledTimes(4);
    v.frame();
    expect(copy).toHaveBeenCalledExactlyOnceWith(source, v.camera);
    v.unmount();
    await act(async () => { source.height = 256; });
    expect(v.invalidate).toHaveBeenCalledTimes(4);
  });

  it("카메라가 늦게 준비돼도 복사 요청마다 세 번까지만 demand 루프를 다시 깨운다", () => {
    const v = mount(new DOMRect(0, 0, 800, 600), new DOMRect(0, 0, 800, 600));
    const waiting = vi.fn(() => "retry" as const);
    v.rerender(<StudioBg3dCanvasView track={v.track} copyFrame={waiting}><mesh /></StudioBg3dCanvasView>);
    v.invalidate.mockClear();
    for (let i = 0; i < 6; i += 1) v.frame();
    expect(v.invalidate).toHaveBeenCalledTimes(3);
    expect(waiting).toHaveBeenCalledTimes(6);
    const next = vi.fn().mockReturnValueOnce("retry");
    v.rerender(<StudioBg3dCanvasView track={v.track} copyFrame={next}><mesh /></StudioBg3dCanvasView>);
    v.invalidate.mockClear();
    v.frame(); v.frame();
    expect(v.invalidate).toHaveBeenCalledOnce();
  });

  it("트랙이 캔버스 밖으로 나가면 그 프레임부터 그리지 않고, 돌아오면 바로 다시 그린다", () => {
    const { renderer, frame, setTrackRect } = mount(new DOMRect(0, 0, 800, 600), new DOMRect(0, 0, 800, 600));
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    setTrackRect(new DOMRect(0, 2000, 800, 600));
    window.dispatchEvent(new Event("scroll"));
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    setTrackRect(new DOMRect(0, 0, 800, 600));
    window.dispatchEvent(new Event("scroll"));
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(2);
    // 다시 그릴 수 있게 된 프레임에서 자기 칸을 지워 그림을 날리지 않는다.
    expect(renderer.clear).not.toHaveBeenCalled();
  });

  it("숨기면 자기 칸을 한 번 지우고, 다시 보이면 그릴 프레임을 요청한다", () => {
    const { renderer, frame, invalidate, setVisible } = mount(new DOMRect(0, 0, 800, 600), new DOMRect(0, 0, 800, 600));
    frame();
    invalidate.mockClear();
    setVisible(false);
    expect(renderer.clear).toHaveBeenCalledExactlyOnceWith(true, true);
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    setVisible(true);
    expect(invalidate).toHaveBeenCalledOnce();
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(2);
  });

  it("보이지 않는 View 는 그리지 않고, 프레임 우선순위는 index 를 따른다", () => {
    const { renderer, frame } = mount(new DOMRect(0, 0, 800, 600), new DOMRect(0, 0, 800, 600), { visible: false, index: 3 });
    frame();
    expect(harness.frame?.priority).toBe(3);
    expect(renderer.render).not.toHaveBeenCalled();
  });

  it("트랙 요소에 이벤트 층을 잇고 내려갈 때 이전 연결을 되돌린다", () => {
    const { track, setEvents, unmount } = mount(new DOMRect(0, 0, 800, 600), new DOMRect(0, 0, 800, 600));
    expect(setEvents).toHaveBeenCalledWith({ connected: track.current });
    unmount();
    expect(setEvents).toHaveBeenLastCalledWith({ connected: "previous-target" });
  });

  it("포털에 트랙 크기와 이벤트 설정을 넘기고, 트랙이 커지거나 줄면 크기를 새로 넘긴다", () => {
    const { setTrackRect } = mount(new DOMRect(316, 590, 677, 380), new DOMRect(315, 589, 679, 382), { index: 2 });
    expect(harness.portal?.options.events.priority).toBe(2);
    expect(harness.portal?.options.size).toEqual({ width: 679, height: 382, top: 589, left: 315 });
    setTrackRect(new DOMRect(315, 209, 730, 762));
    act(() => { for (const callback of resizeCallbacks) callback(); });
    expect(harness.portal?.options.size).toEqual({ width: 730, height: 762, top: 209, left: 315 });
  });

  it("포인터 좌표는 이벤트 대상이 트랙 요소일 때만 트랙 칸 기준으로 바꾼다", () => {
    const { track } = mount(new DOMRect(316, 590, 677, 380), new DOMRect(315, 589, 679, 382));
    const state = { pointer: new Vector2(), raycaster: { setFromCamera: vi.fn() }, camera: new PerspectiveCamera() };
    const compute = harness.portal!.options.events.compute;
    compute({ target: document.body, clientX: 0, clientY: 0 }, state);
    expect(state.raycaster.setFromCamera).not.toHaveBeenCalled();
    compute({ target: track.current, clientX: 315 + 679 / 2, clientY: 589 + 382 / 2 }, state);
    expect(state.pointer.x).toBeCloseTo(0, 10);
    expect(state.pointer.y).toBeCloseTo(0, 10);
    expect(state.raycaster.setFromCamera).toHaveBeenCalledOnce();
  });

  it("연속 프레임과 포인터 이동에서 getBoundingClientRect 를 캐시하고 무효화 이벤트 때만 지연 재측정한다", () => {
    const { renderer, frame, track, trackRectSpy, setTrackRect } = mount(
      new DOMRect(0, 0, 800, 600),
      new DOMRect(100, 50, 400, 300),
    );
    const state = { pointer: new Vector2(), raycaster: { setFromCamera: vi.fn() }, camera: new PerspectiveCamera() };
    const compute = harness.portal!.options.events.compute;

    // 마운트 시 1회 측정 후 연속 프레임·포인터 이동은 추가 getBoundingClientRect 를 호출하지 않는다.
    expect(trackRectSpy).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 6; i += 1) {
      frame();
      compute({ target: track.current, clientX: 300 + i, clientY: 200 + i }, state);
    }
    expect(trackRectSpy).toHaveBeenCalledTimes(1);
    expect(renderer.domElement.getBoundingClientRect).toHaveBeenCalledTimes(1);

    // resize / pointerdown 무효화 뒤 다음 사용 시점에 딱 1회 지연 재측정한다.
    setTrackRect(new DOMRect(200, 100, 400, 300));
    window.dispatchEvent(new Event("pointerdown"));
    expect(trackRectSpy).toHaveBeenCalledTimes(1);
    compute({ target: track.current, clientX: 400, clientY: 250 }, state);
    expect(trackRectSpy).toHaveBeenCalledTimes(2);
    expect(state.pointer.x).toBeCloseTo(0, 10);
    expect(state.pointer.y).toBeCloseTo(0, 10);
  });

  it("휴대폰에서 패널을 접어 촬영 칸만 이동해도 전신이 원래 위치에 남는다", () => {
    const v = mount(new DOMRect(17, 169, 341, 192), new DOMRect(17, 169, 341, 192));
    v.frame();
    v.invalidate.mockClear();

    // 같은 비율의 캔버스와 바로 위 래퍼는 그대로여서 바깥 트랙에서만 변경 알림이 온다.
    v.setTrackRect(new DOMRect(17, 316, 341, 192));
    v.renderer.setCanvasRect(new DOMRect(17, 316, 341, 192));
    act(() => resizeCallbacks[0]!());
    expect(v.invalidate).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i++) v.frame();
    expect(v.renderer.setScissor).toHaveBeenLastCalledWith(0, 0, 341, 192);
    expect(v.renderer.setViewport).toHaveBeenLastCalledWith(0, 0, 341, 192);
    expect(v.renderer.domElement.getBoundingClientRect).toHaveBeenCalledTimes(2);
  });

  it("같은 크기의 배치 이동은 해당 범위의 좌표만 갱신하고 캐시와 구독 수명을 보존한다", () => {
    const addListener = vi.spyOn(document, "addEventListener");
    const removeListener = vi.spyOn(document, "removeEventListener");
    const scope = document.createElement("section");
    const otherScope = document.createElement("section");
    document.body.append(scope, otherScope);
    const v = mount(new DOMRect(0, 0, 800, 600), new DOMRect(100, 50, 400, 300));
    const track = v.track.current;
    const compute = harness.portal?.options.events.compute;
    if (!track || !compute) throw new Error("뷰포트 좌표 계산이 준비되지 않았어요.");
    scope.append(track, v.renderer.domElement);
    const state = { pointer: new Vector2(), raycaster: { setFromCamera: vi.fn() }, camera: new PerspectiveCamera() };

    try {
      v.frame();
      v.invalidate.mockClear();
      v.setTrackRect(new DOMRect(180, 50, 400, 300));
      v.renderer.setCanvasRect(new DOMRect(80, 0, 800, 600));

      act(() => notifyStudioBg3dViewportLayoutChange(otherScope));
      v.frame();
      expect(v.invalidate).not.toHaveBeenCalled();
      expect(v.trackRectSpy).toHaveBeenCalledTimes(1);
      expect(v.renderer.domElement.getBoundingClientRect).toHaveBeenCalledTimes(1);

      // 크기·스크롤·포인터 누름 없이 레이아웃 위치만 옮긴다.
      act(() => notifyStudioBg3dViewportLayoutChange(scope));
      expect(v.invalidate).toHaveBeenCalledTimes(1);
      expect(harness.portal?.options.size).toEqual({ width: 400, height: 300, left: 180, top: 50 });
      for (let i = 0; i < 3; i += 1) {
        v.frame();
        compute({ target: track, clientX: 380, clientY: 200 }, state);
        expect(state.pointer.x).toBeCloseTo(0, 10);
        expect(state.pointer.y).toBeCloseTo(0, 10);
      }
      expect(v.renderer.setViewport).toHaveBeenLastCalledWith(100, 250, 400, 300);
      expect(v.trackRectSpy).toHaveBeenCalledTimes(2);
      expect(v.renderer.domElement.getBoundingClientRect).toHaveBeenCalledTimes(2);

      const subscriptions = addListener.mock.calls.filter(([name]) => name === "toonstudio:bg3d-viewport-layout-change");
      expect(subscriptions).toHaveLength(2);
      v.unmount();
      for (const [name, listener, options] of subscriptions) {
        expect(removeListener).toHaveBeenCalledWith(name, listener, options);
      }
      act(() => notifyStudioBg3dViewportLayoutChange(scope));
      expect(v.trackRectSpy).toHaveBeenCalledTimes(2);
      expect(v.renderer.domElement.getBoundingClientRect).toHaveBeenCalledTimes(2);
    } finally {
      scope.remove();
      otherScope.remove();
    }
  });

  it("ResizeObserver 가 없는 환경에서도 안전하게 폴백해 렌더와 포인터 좌표를 계산한다", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const { renderer, frame, track, setTrackRect } = mount(
      new DOMRect(0, 0, 800, 600),
      new DOMRect(0, 0, 400, 300),
    );
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    setTrackRect(new DOMRect(0, 1000, 400, 300));
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    setTrackRect(new DOMRect(100, 50, 400, 300));
    const state = { pointer: new Vector2(), raycaster: { setFromCamera: vi.fn() }, camera: new PerspectiveCamera() };
    harness.portal!.options.events.compute({ target: track.current, clientX: 300, clientY: 200 }, state);
    expect(state.pointer.x).toBeCloseTo(0, 10);
    expect(state.pointer.y).toBeCloseTo(0, 10);
  });
});
