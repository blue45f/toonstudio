import type { El } from "../studio-element-model";
import { planStudioEyedropperCapture, type StudioEyedropperCapture, type StudioEyedropperCapturePlan } from "../studio-eyedropper-capture";
import type { PageState } from "../studio-page-state";
import type { StudioCanvasEyedropperResult } from "./studio-canvas-eyedropper";
import type { StudioCanvasEyedropperScope } from "./studio-canvas-eyedropper-scope";

export function eyedropperImage(id: string, patch: Partial<Extract<El, { type: "image" }>> = {}): Extract<El, { type: "image" }> {
  return { id, type: "image", name: id, src: "data:image/png;base64,AA==", x: 0, y: 0, width: 100, height: 100, rotation: 0, ...patch };
}

export function eyedropperPage(patch: Partial<PageState> = {}): PageState {
  return { id: "page-a", elements: [eyedropperImage("bottom"), eyedropperImage("top")],
    canvasH: 30_000, bg: "#ffffff", bgGrad: null, ...patch };
}

export function eyedropperScope(patch: Partial<StudioCanvasEyedropperScope> = {}): StudioCanvasEyedropperScope {
  return {
    page: eyedropperPage(), master: { elements: [] }, selectedId: "top", hiddenIds: new Set(),
    generation: 1, scopeKey: "actor/document-a", sourceWorkId: "work-a", masterEditMode: false,
    frameTheme: "classic", blocked: false, tool: "draw.pen",
    primaryColor: "#112233", secondaryColor: "#ffffff", inspectorTarget: null, ...patch,
  };
}

export function eyedropperCapture(
  rgba: readonly [number, number, number, number] = [0, 68, 204, 128],
  capturePlan?: StudioEyedropperCapturePlan,
): StudioEyedropperCapture {
  const plan = capturePlan ?? planStudioEyedropperCapture({
    point: { x: 10, y: 10 }, bounds: { width: 720, height: 30_000 }, averageRadius: 0, loupeRadius: 0,
  });
  if (!plan) throw new Error("A valid test capture plan is required.");
  const data = new Uint8ClampedArray(plan.pixelCount * 4);
  for (let offset = 0; offset < data.length; offset += 4) data.set(rgba, offset);
  return {
    imageData: { data, width: plan.width, height: plan.height }, sampleX: plan.sampleX,
    sampleY: plan.sampleY, averageRadius: plan.averageRadius, plan,
  };
}

export function eyedropperSampled(): Extract<StudioCanvasEyedropperResult, { status: "sampled" }> {
  return {
    status: "sampled", capture: eyedropperCapture(),
    sample: { hex: "#0044cc", rgba: [0, 68, 204, 128], averageRadius: 0, sampleCount: 1, candidateCount: 1 },
    layerId: "top", layerName: "top",
  };
}
