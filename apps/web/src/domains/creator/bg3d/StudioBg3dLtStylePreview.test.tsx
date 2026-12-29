// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PerspectiveCamera } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dLtStylePreview } from "./StudioBg3dLtStylePreview";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dCaptureFrameViewOffset } from "./studio-bg3d-capture-frame-view-offset";
import { paintStudioBg3dLtPreview } from "./studio-bg3d-lt-style-preview-canvas";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import type { StudioBg3dLtRenderResult } from "./studio-bg3d-lt-render";
import { studioBg3dLtPreviewView, type StudioBg3dLtStylePreviewHost } from "./studio-bg3d-lt-style-preview";

vi.mock("./studio-bg3d-lt-style-preview-canvas", () => ({ paintStudioBg3dLtPreview: vi.fn() }));
const scene = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
const result: StudioBg3dLtRenderResult = { width: 80, height: 60, layers: [] };

beforeEach(() => { vi.useFakeTimers(); vi.mocked(paintStudioBg3dLtPreview).mockClear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

async function beginCroppedPreview(shifted: boolean) {
  const camera = new PerspectiveCamera(50, 4 / 3);
  if (shifted) camera.setViewOffset(800, 600, 24, -12, 800, 600);
  const readView = () => {
    const lens = camera.view;
    return studioBg3dLtPreviewView({
      ...scene.camera, position: [camera.position.x, 1, 3], zoom: camera.zoom,
      lensShift: lens?.enabled ? [lens.offsetX / lens.fullWidth, lens.offsetY / lens.fullHeight] : [0, 0],
    }, camera);
  };
  let finish: () => void = () => { throw new Error("첫 촬영 누락"); };
  const capture = vi.fn<StudioBg3dLtStylePreviewHost["render"]>().mockResolvedValue(result)
    .mockImplementationOnce(() => new Promise<StudioBg3dLtRenderResult>(resolve => { finish = () => resolve(result); }));
  const host = { render: capture, readView, readReferenceHeight: () => 600 };
  render(<StudioBg3dLtStylePreview scene={scene} host={host} hidden={false} />);
  await advance(600);
  const signal = capture.mock.calls[0]?.[1];
  const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 800, viewportHeight: 600, aspectRatio: 3 / 4 });
  if (!frame || !signal) throw new Error("촬영 구도 누락");
  const restore = applyStudioBg3dCaptureFrameViewOffset(camera, frame, { width: 800, height: 600 });
  if (!restore) throw new Error("촬영 창을 적용하지 못했어요.");
  return { camera, capture, signal, finish: () => { restore(); finish(); } };
}

describe("실제 LT 출력 미리보기의 자동 갱신", () => {
  it.each([false, true])("렌즈 이동 %s에서 여러 타이머에 걸친 세로 크롭과 좌표 오차는 무시하고 누적 이동은 갱신한다", async shifted => {
    const f = await beginCroppedPreview(shifted);
    f.camera.position.x = 4e-10;
    await advance(600);
    expect(f.signal.aborted).toBe(false);
    f.camera.position.x = 8e-10;
    await act(async () => f.finish());
    await advance(800);
    expect(f.capture).toHaveBeenCalledOnce();
    expect(paintStudioBg3dLtPreview).toHaveBeenCalledExactlyOnceWith(expect.any(HTMLCanvasElement), result);
    f.camera.position.x = 1.2e-9;
    await advance(800);
    expect(f.capture).toHaveBeenCalledTimes(2);
  });

  it.each(["렌즈 이동", "줌", "위치"] as const)("크롭 도중 실제 %s 변경은 취소하고 새 구도로 한 번만 다시 촬영한다", async change => {
    const f = await beginCroppedPreview(true);
    if (change === "렌즈 이동") f.camera.setViewOffset(800, 600, 72, 0, 800, 600);
    if (change === "줌") f.camera.zoom += 1e-12;
    if (change === "위치") f.camera.position.x = 0.2;
    await advance(200);
    expect(f.signal.aborted).toBe(true);
    await act(async () => f.finish());
    expect(paintStudioBg3dLtPreview).not.toHaveBeenCalled();
    await advance(800);
    expect(f.capture).toHaveBeenCalledTimes(2);
    expect(paintStudioBg3dLtPreview).toHaveBeenCalledOnce();
  });

  it("다음 타이머 전에 촬영이 끝나도 그사이 바뀐 구도를 확인한 뒤 새 결과만 표시한다", async () => {
    const f = await beginCroppedPreview(false);
    f.camera.position.x = 0.2;
    await act(async () => f.finish());
    expect(f.signal.aborted).toBe(true);
    expect(paintStudioBg3dLtPreview).not.toHaveBeenCalled();
    await advance(600);
    expect(f.capture).toHaveBeenCalledTimes(2);
    expect(paintStudioBg3dLtPreview).toHaveBeenCalledOnce();
  });

  it("카메라 제스처가 멈춘 뒤 한 번 캡처하고 진행 중 구세대 결과를 표시하지 않는다", async () => {
    let targetX = 0;
    let resolveFirst: (value: StudioBg3dLtRenderResult) => void = () => { throw new Error("첫 캡처 없음"); };
    const first = new Promise<StudioBg3dLtRenderResult>((resolve) => { resolveFirst = resolve; });
    const capture = vi.fn<StudioBg3dLtStylePreviewHost["render"]>().mockImplementationOnce(() => first).mockResolvedValue(result);
    const host: StudioBg3dLtStylePreviewHost = { render: capture,
      readView: () => ({ ...scene.camera, target: [targetX, 0, 0] }), readReferenceHeight: () => 600 };
    render(<StudioBg3dLtStylePreview scene={scene} host={host} hidden={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(capture).not.toHaveBeenCalled();
    targetX = 0.5;
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(capture).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(capture).toHaveBeenCalledOnce();
    targetX = 1;
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(capture.mock.calls[0]?.[1].aborted).toBe(true);
    await act(async () => resolveFirst({ ...result, width: 81 }));
    expect(paintStudioBg3dLtPreview).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(capture).toHaveBeenCalledTimes(2);
    expect(paintStudioBg3dLtPreview).toHaveBeenCalledExactlyOnceWith(expect.any(HTMLCanvasElement), result);
  });

  it("수동 갱신 후 자동을 끈 상태에서는 다음 문서 변경을 자동으로 캡처하지 않는다", async () => {
    const capture = vi.fn<StudioBg3dLtStylePreviewHost["render"]>().mockResolvedValue(result);
    const host = { render: capture, readView: () => scene.camera, readReferenceHeight: () => 600 };
    const view = render(<StudioBg3dLtStylePreview scene={scene} host={host} hidden={false} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "자동 갱신" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(capture).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "지금 갱신" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(capture).toHaveBeenCalledOnce();
    view.rerender(<StudioBg3dLtStylePreview scene={{ ...scene, output: { ...scene.output, line: { ...scene.output.line, widthPx: 2 } } }} host={host} hidden={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(capture).toHaveBeenCalledOnce();
  });

  it("패널을 닫으면 캡처를 취소하고 늦게 도착한 픽셀을 버린다", async () => {
    let resolveCapture: (value: StudioBg3dLtRenderResult) => void = () => { throw new Error("캡처 없음"); };
    const capture = vi.fn<StudioBg3dLtStylePreviewHost["render"]>(() => new Promise((resolve) => { resolveCapture = resolve; }));
    const host = { render: capture, readView: () => scene.camera, readReferenceHeight: () => 600 };
    const view = render(<StudioBg3dLtStylePreview scene={scene} host={host} hidden={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    view.rerender(<StudioBg3dLtStylePreview scene={scene} host={host} hidden />);
    expect(capture.mock.calls[0]?.[1].aborted).toBe(true);
    await act(async () => resolveCapture(result));
    expect(paintStudioBg3dLtPreview).not.toHaveBeenCalled();
  });
});
