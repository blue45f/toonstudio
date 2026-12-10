// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dLtStylePreview } from "./StudioBg3dLtStylePreview";
import { paintStudioBg3dLtPreview } from "./studio-bg3d-lt-style-preview-canvas";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import type { StudioBg3dLtRenderResult } from "./studio-bg3d-lt-render";
import type { StudioBg3dLtStylePreviewHost } from "./studio-bg3d-lt-style-preview";

vi.mock("./studio-bg3d-lt-style-preview-canvas", () => ({ paintStudioBg3dLtPreview: vi.fn() }));
const scene = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
const result: StudioBg3dLtRenderResult = { width: 80, height: 60, layers: [] };

beforeEach(() => { vi.useFakeTimers(); vi.mocked(paintStudioBg3dLtPreview).mockClear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("실제 LT 출력 미리보기의 자동 갱신", () => {
  it("카메라 제스처가 멈춘 뒤 한 번 캡처하고 진행 중 구세대 결과를 표시하지 않는다", async () => {
    let viewKey = "a";
    let resolveFirst: (value: StudioBg3dLtRenderResult) => void = () => { throw new Error("첫 캡처 없음"); };
    const first = new Promise<StudioBg3dLtRenderResult>((resolve) => { resolveFirst = resolve; });
    const capture = vi.fn<StudioBg3dLtStylePreviewHost["render"]>().mockImplementationOnce(() => first).mockResolvedValue(result);
    const host: StudioBg3dLtStylePreviewHost = { render: capture, readViewKey: () => viewKey, readReferenceHeight: () => 600 };
    render(<StudioBg3dLtStylePreview scene={scene} host={host} hidden={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(capture).not.toHaveBeenCalled();
    viewKey = "drag";
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(capture).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(capture).toHaveBeenCalledOnce();
    viewKey = "b";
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
    const host = { render: capture, readViewKey: () => "view", readReferenceHeight: () => 600 };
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
    const host = { render: capture, readViewKey: () => "view", readReferenceHeight: () => 600 };
    const view = render(<StudioBg3dLtStylePreview scene={scene} host={host} hidden={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    view.rerender(<StudioBg3dLtStylePreview scene={scene} host={host} hidden />);
    expect(capture.mock.calls[0]?.[1].aborted).toBe(true);
    await act(async () => resolveCapture(result));
    expect(paintStudioBg3dLtPreview).not.toHaveBeenCalled();
  });
});
