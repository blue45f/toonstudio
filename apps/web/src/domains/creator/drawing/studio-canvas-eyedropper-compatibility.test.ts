// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";
import { captureStudioCanvasEyedropperCompatibility } from "./studio-canvas-eyedropper-compatibility";
import { eyedropperCapture } from "./studio-canvas-eyedropper-test-fixture";
import { eyedropperSurface } from "./studio-canvas-eyedropper-surface-test-fixture";
import type { StudioEyedropperSurfaceNode, StudioEyedropperSurfaceLayer, StudioEyedropperSurfaceStage } from "./studio-canvas-eyedropper-surface";

class SurfaceNode implements StudioEyedropperSurfaceNode {
  readonly attrs = new Map<string, unknown>();
  parent: SurfaceLayer | null = null;
  constructor(readonly kind: string) {}
  getAttr(name: string) { return this.attrs.get(name); }
  setAttr(name: string, value: unknown) { if (value === undefined) this.attrs.delete(name); else this.attrs.set(name, value); }
  visible(): boolean;
  visible(value: boolean): void;
  visible(value?: boolean): boolean | void { if (value === undefined) return this.getAttr("visible") !== false; this.setAttr("visible", value); }
  isVisible(): boolean { return this.visible() && (!this.parent || this.parent.isVisible()); }
  isDragging() { return this.getAttr("dragging") === true; }
  getClassName() { return this.kind; }
  getParent() { return this.parent; }
  getLayer(): SurfaceLayer | null { return this.parent; }
}
class SurfaceLayer extends SurfaceNode implements StudioEyedropperSurfaceLayer {
  readonly children: SurfaceNode[] = [];
  constructor() { super("Layer"); }
  getChildren() { return this.children; }
  getLayer() { return this; }
  add(node: SurfaceNode) { this.children.push(node); node.parent = this; }
}
function harness() {
  const frame = eyedropperCapture();
  const canvas = document.createElement("canvas");
  const background = new SurfaceLayer();
  const artwork = new SurfaceLayer();
  const controls = new SurfaceLayer();
  const paper = new SurfaceNode("Rect");
  const shadow = new SurfaceNode("Group");
  const decoration = new SurfaceNode("Rect");
  const invisible = new SurfaceNode("Rect");
  invisible.visible(false);
  background.add(paper); artwork.add(shadow); artwork.add(decoration); artwork.add(invisible);
  const layers = [background, artwork, controls];
  const nodes = [...layers, paper, shadow, decoration, invisible];
  const geometry = { width: 300, height: 180, x: -80, y: -200, rotation: 90, scaleX: -2, scaleY: 2 };
  const original = structuredClone(geometry);
  const toCanvas = vi.fn(() => {
    expect(geometry).toMatchObject({ width: frame.plan.width, height: frame.plan.height,
      x: -frame.plan.x, y: -frame.plan.y, rotation: 0, scaleX: 1, scaleY: 1 });
    expect(background.isVisible()).toBe(true);
    expect(shadow.isVisible()).toBe(true);
    expect(controls.isVisible()).toBe(false);
    expect(decoration.isVisible()).toBe(false);
    canvas.width = frame.plan.width; canvas.height = frame.plan.height;
    return canvas;
  });
  const draw = vi.fn();
  const stage: StudioEyedropperSurfaceStage = {
    width: () => geometry.width, height: () => geometry.height, x: () => geometry.x, y: () => geometry.y,
    scaleX: () => geometry.scaleX, scaleY: () => geometry.scaleY,
    rotation: (value?: number) => { if (value !== undefined) geometry.rotation = value; return geometry.rotation; },
    size: box => { geometry.width = box.width; geometry.height = box.height; },
    position: point => { geometry.x = point.x; geometry.y = point.y; },
    scale: scale => { geometry.scaleX = scale.x; geometry.scaleY = scale.y; },
    draw, toCanvas, getLayers: () => layers,
    findOne: selector => selector === ".bg" ? paper : selector === `.${STUDIO_KONVA_DOCUMENT_SHADOW_NAME}` ? shadow : undefined,
    find: predicate => nodes.filter(predicate),
  };
  const input = { surface: eyedropperSurface({ stage }), plan: frame.plan,
    signal: new AbortController().signal, isCurrent: () => true };
  const readPixels = vi.fn(() => frame.imageData);
  function assertRestored() {
    expect(geometry).toEqual(original);
    expect(decoration.attrs.has("visible")).toBe(false);
    expect(controls.attrs.has("visible")).toBe(false);
    expect(invisible.getAttr("visible")).toBe(false);
    expect(shadow.isVisible()).toBe(true);
  }
  return { input, canvas, shadow, decoration, layers, toCanvas, draw, readPixels, assertRestored };
}

describe("표시색 호환 트리의 읽기와 복원", () => {
  it("배경과 원고만 원본 픽셀 영역으로 읽고 뷰·선택 장식·숨김 속성을 모두 복원한다", () => {
    const h = harness();
    expect(captureStudioCanvasEyedropperCompatibility(h.input, h.readPixels)).toMatchObject({ sampleX: 0, sampleY: 0 });
    expect(h.toCanvas).toHaveBeenCalledExactlyOnceWith({ pixelRatio: 1 });
    h.assertRestored();
    expect(h.canvas).toMatchObject({ width: 1, height: 1 });
  });
  it.each(["gpu-document-owner", "partial-document-owner", "live-gesture-owner"])("%s 소유권에서는 Stage로 우회하지 않는다", reason => {
    const h = harness();
    expect(captureStudioCanvasEyedropperCompatibility({ ...h.input,
      surface: { ...h.input.surface, compatibilityReason: reason } }, h.readPixels))
      .toEqual({ status: "unsupported", reason });
    expect(h.toCanvas).not.toHaveBeenCalled();
    expect(h.draw).not.toHaveBeenCalled();
  });
  it("GPU handoff가 snapshot 이후 shadow를 숨긴 경우도 읽지 않는다", () => {
    const h = harness(); h.shadow.visible(false);
    expect(captureStudioCanvasEyedropperCompatibility(h.input, h.readPixels))
      .toEqual({ status: "unsupported", reason: "incomplete-compatibility-tree" });
    expect(h.toCanvas).not.toHaveBeenCalled();
  });
  it.each(["source", "ink", "transform"] as const)("미정착 %s 픽셀은 강제 확정하지 않는다", kind => {
    const h = harness();
    if (kind === "transform") h.shadow.setAttr("dragging", true);
    const surface = { ...h.input.surface, unavailableReason: kind === "source" ? "source-not-ready" : null,
      hasPendingInk: () => kind === "ink" };
    expect(captureStudioCanvasEyedropperCompatibility({ ...h.input, surface }, h.readPixels)).toMatchObject({ status: "unavailable" });
    expect(h.toCanvas).not.toHaveBeenCalled();
    expect(h.draw).not.toHaveBeenCalled();
  });
  it.each(["aborted", "stale"] as const)("%s 요청은 읽기 전에 끝낸다", kind => {
    const h = harness(); const abort = new AbortController();
    if (kind === "aborted") abort.abort();
    expect(captureStudioCanvasEyedropperCompatibility({ ...h.input, signal: abort.signal,
      isCurrent: () => kind !== "stale" }, h.readPixels)).toEqual({ status: "unavailable", reason: "aborted" });
    expect(h.toCanvas).not.toHaveBeenCalled();
    expect(h.draw).not.toHaveBeenCalled();
  });
  it.each(["capture", "pixels"] as const)("%s 실패 시에도 뷰와 임시 숨김을 복원한다", location => {
    const h = harness();
    if (location === "capture") h.toCanvas.mockImplementationOnce(() => { throw new Error("capture failed"); });
    else h.readPixels.mockImplementationOnce(() => { throw new Error("tainted source"); });
    expect(captureStudioCanvasEyedropperCompatibility(h.input, h.readPixels)).toMatchObject({ status: "unavailable" });
    h.assertRestored();
  });
  it("픽셀 읽기 직전 취소되면 복원 뒤 결과를 버린다", () => {
    const h = harness(); const abort = new AbortController();
    h.toCanvas.mockImplementationOnce(() => { abort.abort(); return h.canvas; });
    expect(captureStudioCanvasEyedropperCompatibility({ ...h.input, signal: abort.signal }, h.readPixels))
      .toEqual({ status: "unavailable", reason: "aborted" });
    expect(h.readPixels).not.toHaveBeenCalled();
    h.assertRestored();
  });
});
