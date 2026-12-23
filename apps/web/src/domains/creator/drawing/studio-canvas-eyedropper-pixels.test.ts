// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PAGE_GRADE } from "../project/page-grade";
import { readStudioCanvasEyedropperPixels } from "./studio-canvas-eyedropper-pixels";
import { eyedropperCapture } from "./studio-canvas-eyedropper-test-fixture";

function harness() {
  const frame = eyedropperCapture();
  const source = document.createElement("canvas");
  const graded = document.createElement("canvas");
  source.width = graded.width = frame.plan.width;
  source.height = graded.height = frame.plan.height;
  return { frame, source, graded, dependencies: {
    readPixels: vi.fn(() => frame.imageData), bakeGrade: vi.fn(() => graded), filterAvailable: vi.fn(() => true),
  } };
}

const page = { width: 720, height: 30_000 };

describe("표시색의 정본 색보정과 픽셀 범위", () => {
  it("기본 보정은 복사 없이 읽고 임시 보정 표면을 만들지 않는다", () => {
    const h = harness();
    expect(readStudioCanvasEyedropperPixels(h.source, h.frame.plan, page, DEFAULT_PAGE_GRADE, h.dependencies))
      .toMatchObject({ imageData: h.frame.imageData });
    expect(h.dependencies.bakeGrade).not.toHaveBeenCalled();
    expect(h.dependencies.readPixels).toHaveBeenCalledExactlyOnceWith(h.source);
  });
  it("밝기·대비·색상 필터를 기존 bake helper에 원고 좌표로 넘기고 보정된 표면만 읽는다", () => {
    const h = harness();
    const grade = { ...DEFAULT_PAGE_GRADE, brightness: 0.8, contrast: 1.2, saturation: 0.7, hue: 20, sepia: 0.2, grayscale: 0.1 };
    readStudioCanvasEyedropperPixels(h.source, h.frame.plan, page, grade, h.dependencies);
    expect(h.dependencies.bakeGrade).toHaveBeenCalledExactlyOnceWith(h.source, grade, {
      x: 10, y: 10, width: 1, height: 1, pageWidth: 720, pageHeight: 30_000,
    });
    expect(h.dependencies.readPixels).toHaveBeenCalledExactlyOnceWith(h.graded);
    expect(h.graded).toMatchObject({ width: 1, height: 1 });
  });
  it("필터를 지원하지 않는 캔버스에서 보정 전 색으로 대체하지 않는다", () => {
    const h = harness(); h.dependencies.filterAvailable.mockReturnValue(false);
    expect(readStudioCanvasEyedropperPixels(h.source, h.frame.plan, page,
      { ...DEFAULT_PAGE_GRADE, brightness: 0.8 }, h.dependencies))
      .toEqual({ status: "unsupported", reason: "canvas-filter-unavailable" });
    expect(h.dependencies.bakeGrade).not.toHaveBeenCalled();
    expect(h.dependencies.readPixels).not.toHaveBeenCalled();
  });
  it("픽셀 동등성이 입증되지 않은 비네트는 근사 합성하지 않는다", () => {
    const h = harness();
    expect(readStudioCanvasEyedropperPixels(h.source, h.frame.plan, page,
      { ...DEFAULT_PAGE_GRADE, vignette: 0.5 }, h.dependencies))
      .toEqual({ status: "unsupported", reason: "vignette-display-projection" });
    expect(h.dependencies.bakeGrade).not.toHaveBeenCalled();
    expect(h.dependencies.readPixels).not.toHaveBeenCalled();
  });
  it("잘못된 픽셀 길이를 거부하고 보정 표면은 실패해도 해제한다", () => {
    const h = harness();
    h.graded.width = 9; h.graded.height = 9;
    h.dependencies.readPixels.mockReturnValue({ ...h.frame.imageData, data: new Uint8ClampedArray(0) });
    expect(readStudioCanvasEyedropperPixels(h.source, h.frame.plan, page,
      { ...DEFAULT_PAGE_GRADE, brightness: 0.8 }, h.dependencies))
      .toEqual({ status: "unavailable", reason: "pixel-read-unavailable" });
    expect(h.graded).toMatchObject({ width: 1, height: 1 });
  });
});
