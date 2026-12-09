// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { StudioSkiaDocumentExportInput } from "../render/studio-skia-document-export";
import { captureStudioCanvasEyedropperRegion } from "./studio-canvas-eyedropper-source";
import { eyedropperCapture, eyedropperImage, eyedropperPage } from "./studio-canvas-eyedropper-test-fixture";

function harness() {
  const frame = eyedropperCapture();
  const canvas = document.createElement("canvas");
  canvas.width = frame.plan.width;
  canvas.height = frame.plan.height;
  const release = vi.fn();
  const acquire = vi.fn(async () => ({ src: "blob:readable-source", release }));
  const capture = vi.fn(async (_input: StudioSkiaDocumentExportInput) =>
    ({ status: "captured" as const, canvas, ownedDocumentIds: ["source"] }));
  const readPixels = vi.fn(() => frame.imageData);
  const source = eyedropperImage("source", { src: "work-asset:source" });
  const input = {
    page: eyedropperPage({ elements: [source] }), masterElements: [], frameClipElements: [source],
    plan: frame.plan, transparent: true, frameTheme: "classic" as const,
    sourceWorkId: "work-a", signal: new AbortController().signal,
  };
  return { input, canvas, release, acquire, capture, readPixels };
}

describe("eyedropper canonical source lifetime", () => {
  it("leases the original work asset, reads only the crop, and releases every temporary resource", async () => {
    const h = harness();
    const original = JSON.stringify(h.input.page);
    const result = await captureStudioCanvasEyedropperRegion(h.input, h);
    expect("imageData" in result).toBe(true);
    expect(h.acquire).toHaveBeenCalledWith(h.input.page.elements[0], "work-a", h.input.signal);
    expect(h.capture.mock.calls[0]?.[0]).toMatchObject({
      page: { elements: [{ id: "source", src: "blob:readable-source" }], canvasH: 30_000 },
      exportScale: 1, transparent: true,
      captureRect: { x: 10, y: 10, width: 1, height: 1 },
      frameClipElements: h.input.frameClipElements,
    });
    expect(h.readPixels).toHaveBeenCalledOnce();
    expect(h.release).toHaveBeenCalledOnce();
    expect(h.canvas).toMatchObject({ width: 1, height: 1 });
    expect(JSON.stringify(h.input.page)).toBe(original);
  });

  it("releases acquired sources even when a later asset is unavailable", async () => {
    const h = harness();
    h.input.page.elements.push(eyedropperImage("second"));
    h.acquire.mockImplementationOnce(async () => ({ src: "blob:first", release: h.release }))
      .mockRejectedValueOnce(new Error("asset unavailable"));
    expect(await captureStudioCanvasEyedropperRegion(h.input, h)).toEqual({ status: "unavailable", reason: "capture-failed" });
    expect(h.release).toHaveBeenCalledOnce();
    expect(h.capture).not.toHaveBeenCalled();
  });

  it("rejects a renderer that ignored the crop rather than reading the full canvas", async () => {
    const h = harness();
    h.canvas.width = 720;
    h.canvas.height = 30_000;
    expect(await captureStudioCanvasEyedropperRegion(h.input, h)).toEqual({ status: "unavailable", reason: "capture-size-mismatch" });
    expect(h.readPixels).not.toHaveBeenCalled();
    expect(h.release).toHaveBeenCalledOnce();
    expect(h.canvas).toMatchObject({ width: 1, height: 1 });
  });

  it("releases a captured surface if cancellation arrives during the renderer", async () => {
    const h = harness();
    const abort = new AbortController();
    h.capture.mockImplementationOnce(async () => {
      abort.abort();
      return { status: "captured", canvas: h.canvas, ownedDocumentIds: ["source"] };
    });
    expect(await captureStudioCanvasEyedropperRegion({ ...h.input, signal: abort.signal }, h))
      .toEqual({ status: "unavailable", reason: "aborted" });
    expect(h.readPixels).not.toHaveBeenCalled();
    expect(h.release).toHaveBeenCalledOnce();
  });

  it("does not acquire images for a cancelled request", async () => {
    const h = harness();
    const abort = new AbortController();
    abort.abort();
    expect(await captureStudioCanvasEyedropperRegion({ ...h.input, signal: abort.signal }, h))
      .toEqual({ status: "unavailable", reason: "aborted" });
    expect(h.acquire).not.toHaveBeenCalled();
    expect(h.capture).not.toHaveBeenCalled();
  });
});
