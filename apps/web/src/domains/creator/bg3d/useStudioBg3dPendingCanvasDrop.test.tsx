// @vitest-environment jsdom

import { StrictMode } from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearStudioCanvasPending3dDrops,
  peekStudioCanvasPending3dDrop,
  stageStudioCanvasPending3dDrop,
} from "../canvas/studio-canvas-drop-import";

import {
  useStudioBg3dPendingCanvasDrop,
  type StudioBg3dPendingCanvasDropOptions,
} from "./useStudioBg3dPendingCanvasDrop";

function Harness(props: StudioBg3dPendingCanvasDropOptions) {
  useStudioBg3dPendingCanvasDrop(props);
  return null;
}

afterEach(() => {
  cleanup();
  clearStudioCanvasPending3dDrops();
});

describe("useStudioBg3dPendingCanvasDrop", () => {
  it("3D 작업대가 준비될 때까지 대기했다가 .glb/.gltf/.obj/.skp 드롭 파일을 자동 소비해 importModelFiles로 넘긴다", async () => {
    const skpFile = new File(["skp-bytes"], "classroom.skp", { type: "application/vnd.sketchup.skp" });
    stageStudioCanvasPending3dDrop("3d-scene", skpFile);

    const importModelFiles = vi.fn().mockResolvedValue(true);
    const setError = vi.fn();

    const { rerender } = render(
      <Harness open ready={false} importModelFiles={importModelFiles} setError={setError} />,
    );
    expect(importModelFiles).not.toHaveBeenCalled();
    expect(peekStudioCanvasPending3dDrop("3d-scene")?.file).toBe(skpFile);

    rerender(<Harness open ready importModelFiles={importModelFiles} setError={setError} />);

    await waitFor(() => {
      expect(importModelFiles).toHaveBeenCalledTimes(1);
    });
    expect(importModelFiles).toHaveBeenCalledWith(
      [skpFile],
      { status: "unknown", commercialUse: false, attributionRequired: false },
      expect.any(AbortSignal),
    );
    expect(peekStudioCanvasPending3dDrop("3d-scene")).toBeNull();
    expect(setError).not.toHaveBeenCalled();
  });

  it("React StrictMode 이중 마운트에서도 대기 드롭 파일을 잃어버리지 않고 정상 불러온다", async () => {
    const glbFile = new File(["glb-bytes"], "alley.glb", { type: "model/gltf-binary" });
    stageStudioCanvasPending3dDrop("3d-scene", glbFile);

    const importModelFiles = vi.fn().mockImplementation(async (_files, _rights, signal?: AbortSignal) => {
      if (signal?.aborted) return false;
      return true;
    });
    const setError = vi.fn();

    render(
      <StrictMode>
        <Harness open ready importModelFiles={importModelFiles} setError={setError} />
      </StrictMode>,
    );

    await waitFor(() => {
      expect(importModelFiles).toHaveBeenCalled();
    });
    const lastCall = importModelFiles.mock.calls.at(-1);
    expect(lastCall?.[0]).toEqual([glbFile]);
    expect(peekStudioCanvasPending3dDrop("3d-scene")).toBeNull();
  });

  it("가져오기가 false를 반환하거나 예외를 던지면 안전한 한글 오류 폴백을 알린다", async () => {
    const objFile = new File(["v 0 0 0"], "broken.obj", { type: "text/plain" });
    stageStudioCanvasPending3dDrop("3d-scene", objFile);

    const importFalse = vi.fn().mockResolvedValue(false);
    const setError = vi.fn();
    render(<Harness open ready importModelFiles={importFalse} setError={setError} />);

    await waitFor(() => {
      expect(setError).toHaveBeenCalledTimes(1);
    });
    const updater = setError.mock.calls[0]?.[0] as (prev: string | null) => string | null;
    expect(updater(null)).toContain("끌어 놓은 3D 배경 파일을 불러오지 못했어요");

    cleanup();
    const gltfFile = new File(["{}"], "bad.gltf", { type: "model/gltf+json" });
    stageStudioCanvasPending3dDrop("3d-scene", gltfFile);
    const importThrows = vi.fn().mockRejectedValue(new Error("GLTF 파싱 실패"));
    const setError2 = vi.fn();
    render(<Harness open ready importModelFiles={importThrows} setError={setError2} />);

    await waitFor(() => {
      expect(setError2).toHaveBeenCalledWith("GLTF 파싱 실패");
    });
  });
});
