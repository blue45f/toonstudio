// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { PerspectiveCamera, Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dCanvasView } from "./StudioBg3dCanvasView";
import { StudioBg3dViewFrameClear } from "./StudioBg3dViewFrameClear";
import { StudioBg3dInsertDisplayContext } from "./studio-bg3d-insert-display";
import { applyStudioBg3dCaptureFrameViewOffset } from "./studio-bg3d-capture-frame-view-offset";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import type { StudioStageFrameCopy } from "./useStudioStageFramingPreviews";

const fiber = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  callbacks: new Map<number, (state: unknown) => void>(),
}));
vi.mock("@react-three/fiber", () => ({
  useFrame: (callback: (state: unknown) => void, priority: number) => fiber.callbacks.set(priority, callback),
  useThree: (select?: (state: unknown) => unknown) => select ? select(fiber.state) : fiber.state,
  createPortal: (children: unknown) => children,
}));

function createRenderer(webgl = true) {
  const domElement = document.createElement("canvas");
  domElement.width = 375;
  domElement.height = 250;
  vi.spyOn(domElement, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 375, 250));
  return {
    domElement, isWebGLRenderer: webgl, autoClear: true,
    clear: vi.fn(), render: vi.fn(), setScissor: vi.fn(), setScissorTest: vi.fn(), setViewport: vi.fn(),
    getRenderTarget: vi.fn<() => object | null>(() => null),
    getClearColor: vi.fn(), setClearColor: vi.fn(), getClearAlpha: () => 1,
  };
}

function display(webgl = true) {
  const gl = createRenderer(webgl);
  const track = { current: document.createElement("div") };
  const measure = vi.spyOn(track.current, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 375, 250));
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  const invalidate = vi.fn();
  fiber.state = {
    gl, camera, scene: new Scene(), invalidate, setSize: vi.fn(),
    size: { width: 375, height: 250, top: 0, left: 0 },
    get: () => fiber.state, setEvents: vi.fn(), events: {},
  };
  const tree = (signal: AbortSignal | null, copyFrame?: StudioStageFrameCopy) => (
    <StudioBg3dInsertDisplayContext.Provider value={signal}>
      <StudioBg3dViewFrameClear />
      <StudioBg3dCanvasView track={track} copyFrame={copyFrame} />
    </StudioBg3dInsertDisplayContext.Provider>
  );
  const mounted = render(tree(null));
  const run = () => act(() => {
    for (const [, callback] of [...fiber.callbacks].sort(([left], [right]) => left - right)) callback(fiber.state);
  });
  const update = (signal: AbortSignal | null, copy?: StudioStageFrameCopy) => mounted.rerender(tree(signal, copy));
  return { gl, camera, invalidate, run, update, measure, unmount: mounted.unmount };
}

beforeEach(() => {
  fiber.callbacks.clear();
  vi.stubGlobal("ResizeObserver", undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("원고 합성 중 WebGL2 화면 유지", () => {
  it("마지막 프레임을 지우지 않고 촬영용 크롭과 별도 타깃의 렌더를 보존한다", () => {
    const { gl, camera, run, update, invalidate } = display();
    const { signal } = new AbortController();
    run();
    expect(camera.aspect).toBe(1.5);
    update(signal);
    camera.aspect = 1;
    run();
    expect(camera.aspect).toBe(1.5);
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 375, viewportHeight: 250, aspectRatio: 9 / 16 });
    if (!frame) throw new Error("세로 컷을 준비하지 못했어요.");
    const release = applyStudioBg3dCaptureFrameViewOffset(camera, frame, { width: 375, height: 250 });
    if (!release) throw new Error("세로 컷의 크롭을 적용하지 못했어요.");
    const crop = camera.projectionMatrix.clone();
    for (let i = 0; i < 8; i += 1) run();
    expect(camera.projectionMatrix.equals(crop)).toBe(true);
    expect(gl.render).toHaveBeenCalledOnce();
    expect(gl.clear).toHaveBeenCalledOnce();
    const target = { width: 1215, height: 2160 };
    gl.getRenderTarget.mockReturnValue(target);
    run();
    expect(gl.render).toHaveBeenCalledTimes(2);
    expect(gl.clear).toHaveBeenCalledTimes(2);
    expect(gl.getRenderTarget()).toEqual({ width: 1215, height: 2160 });
    gl.getRenderTarget.mockReturnValue(null);
    release();
    invalidate.mockClear();
    update(null);
    expect(invalidate).toHaveBeenCalled();
    run();
    expect(gl.render).toHaveBeenCalledTimes(3);
    expect(gl.clear).toHaveBeenCalledTimes(3);
  });

  it("첫 화면·크기·WebGL 복원·렌더러 교체마다 새 화면을 그린다", async () => {
    const { gl, update, run, measure, camera, invalidate, unmount } = display();
    const controller = new AbortController();
    update(controller.signal);
    run(); run();
    expect(gl.render).toHaveBeenCalledOnce();
    measure.mockReturnValue(new DOMRect(0, 0, 300, 250));
    run(); run();
    expect(camera.aspect).toBeCloseTo(1.2);
    expect(gl.render).toHaveBeenCalledTimes(2);
    await act(async () => { gl.domElement.width = 750; });
    run(); run();
    expect(gl.render).toHaveBeenCalledTimes(3);
    await act(async () => { gl.domElement.width = 750; });
    run(); run();
    expect(gl.render).toHaveBeenCalledTimes(4);
    gl.domElement.dispatchEvent(new Event("webglcontextrestored"));
    run(); run();
    expect(gl.render).toHaveBeenCalledTimes(5);
    expect(gl.clear).toHaveBeenCalledTimes(5);
    const replacement = createRenderer();
    fiber.state.gl = replacement;
    update(controller.signal);
    run(); run();
    expect(replacement.render).toHaveBeenCalledOnce();
    expect(replacement.clear).toHaveBeenCalledOnce();
    unmount();
    invalidate.mockClear();
    replacement.domElement.dispatchEvent(new Event("webglcontextrestored"));
    controller.abort();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("취소하면 즉시 다시 그리며 실패한 draw의 화면은 재사용하지 않는다", () => {
    const { gl, run, update, invalidate } = display();
    const controller = new AbortController();
    update(controller.signal);
    gl.render.mockImplementationOnce(() => { throw new Error("draw failed"); });
    expect(run).toThrow("draw failed");
    expect(gl.autoClear).toBe(true);
    expect(gl.setScissorTest).toHaveBeenLastCalledWith(false);
    run(); run();
    expect(gl.render).toHaveBeenCalledTimes(2);
    invalidate.mockClear();
    controller.abort();
    expect(invalidate).toHaveBeenCalledOnce();
    run(); run();
    expect(gl.clear).toHaveBeenCalledTimes(4);
    expect(gl.render).toHaveBeenCalledTimes(4);
  });

  it.each([true, false])("화면 복사 요청은 새로 그린 프레임을 받는다 (WebGL2=%s)", webgl => {
    const { gl, run, update } = display(webgl);
    const { signal } = new AbortController();
    const copy = vi.fn();
    run();
    update(signal);
    run();
    const frames = webgl ? 1 : 2;
    expect(gl.render).toHaveBeenCalledTimes(frames);
    gl.render.mockClear();
    update(signal, copy);
    run();
    expect(gl.clear).toHaveBeenCalledTimes(frames + 1);
    expect(gl.render).toHaveBeenCalledOnce();
    expect(copy).toHaveBeenCalledOnce();
    expect(gl.render).toHaveBeenCalledBefore(copy);
  });
});
