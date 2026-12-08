// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioOnnxUpscalePanel } from "../StudioOnnxUpscalePanel";

const nanopixelMock = vi.hoisted(() => ({
  upscaleImageUrlWithNanopixel: vi.fn(),
}));

vi.mock("./studio-nanopixel-browser-runner", () => nanopixelMock);

describe("StudioOnnxUpscalePanel 나노픽셀 모드", () => {
  afterEach(() => {
    cleanup();
    nanopixelMock.upscaleImageUrlWithNanopixel.mockReset();
  });

  it("Rebelle 8 나노픽셀 즉시 확대(2×/3×/4×)와 종이 질감 보존 옵션을 지연 실행한다", async () => {
    nanopixelMock.upscaleImageUrlWithNanopixel.mockResolvedValueOnce({
      width: 512,
      height: 768,
      scale: 3,
      tileCount: 6,
      dataUrl: "data:image/png;base64,NANOPIXEL_3X",
      blob: new Blob(["ok"], { type: "image/png" }),
    });

    const onResult = vi.fn();
    render(<StudioOnnxUpscalePanel src="data:image/png;base64,INPUT" onResult={onResult} />);

    fireEvent.click(screen.getByRole("button", { name: "나노픽셀" }));
    fireEvent.click(screen.getByRole("button", { name: "3×" }));
    fireEvent.click(screen.getByRole("button", { name: "나노픽셀 3× 즉시 확대" }));

    await waitFor(() => {
      expect(nanopixelMock.upscaleImageUrlWithNanopixel).toHaveBeenCalledWith(
        "data:image/png;base64,INPUT",
        expect.objectContaining({
          scale: 3,
          paperReliefStrength: 0.35,
          granulationStrength: 0.25,
        }),
      );
      expect(onResult).toHaveBeenCalledWith("data:image/png;base64,NANOPIXEL_3X");
    });

    expect(screen.getByText(/512×768px로 확대했어요/)).toBeTruthy();
  });
});
