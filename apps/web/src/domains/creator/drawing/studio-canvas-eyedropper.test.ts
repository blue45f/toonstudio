import { describe, expect, it, vi } from "vitest";
import { normalizeStudioEyedropperSettings } from "../studio-eyedropper";
import type { El } from "../studio-element-model";
import { sampleStudioCanvasEyedropper } from "./studio-canvas-eyedropper";
import type { StudioCanvasEyedropperCaptureInput } from "./studio-canvas-eyedropper-source";
import { isStudioCanvasEyedropperScopeCurrent } from "./studio-canvas-eyedropper-scope";
import { eyedropperCapture, eyedropperImage, eyedropperPage, eyedropperScope } from "./studio-canvas-eyedropper-test-fixture";

const point = { x: 20, y: 20 };
function request(scope = eyedropperScope(), settings = normalizeStudioEyedropperSettings()) {
  return { scope, settings, point, signal: new AbortController().signal };
}
const captureBlue = (input: StudioCanvasEyedropperCaptureInput) => Promise.resolve(eyedropperCapture([0, 68, 204, 128], input.plan));

describe("canonical canvas eyedropper wiring", () => {
  it("preserves displayed background, z-order and authored metadata while excluding hidden layers", async () => {
    const page = eyedropperPage({ elements: [
      eyedropperImage("bottom", { opacity: 0.4, rotation: 25 }), eyedropperImage("hidden", { hidden: true }),
      eyedropperImage("group-hidden", { groupId: "folder" }), eyedropperImage("local-hidden"),
    ], groups: [{ id: "folder", name: "Folder", hidden: true }] });
    const scope = eyedropperScope({ page, hiddenIds: new Set(["local-hidden"]),
      master: { elements: [eyedropperImage("master")] } });
    const before = JSON.stringify(scope);
    const capture = vi.fn(captureBlue);
    const result = await sampleStudioCanvasEyedropper(request(scope, normalizeStudioEyedropperSettings({ excludeLocked: true })), capture);
    expect(result.status).toBe("sampled");
    expect(capture).toHaveBeenCalledOnce();
    const input = capture.mock.calls[0]?.[0];
    expect(input?.transparent).toBe(false);
    expect(input?.page.bg).toBe("#ffffff");
    expect(input?.page.elements.map(element => element.id)).toEqual(["bottom"]);
    expect(input?.masterElements.map(element => element.id)).toEqual(["master"]);
    expect(input?.page.elements[0]).toBe(page.elements[0]);
    expect(input?.plan.pixelCount).toBe(121);
    expect(input?.page.canvasH).toBe(30_000);
    expect(JSON.stringify(scope)).toBe(before);
  });

  it("isolates the selected layer and retains the actual visible frame clipping context", async () => {
    const frame: El = { id: "frame", type: "frame", x: 0, y: 0, width: 100, height: 100,
      rotation: 0, stroke: "#000000", strokeWidth: 1, bgColor: "#ffffff" };
    const source = eyedropperImage("top", { frameClipId: "frame", locked: true, opacity: 0.5, flipped: true });
    const scope = eyedropperScope({ page: eyedropperPage({ elements: [frame, source] }) });
    const capture = vi.fn(captureBlue);
    await sampleStudioCanvasEyedropper(request(scope, normalizeStudioEyedropperSettings({ reference: "active-layer" })), capture);
    expect(capture.mock.calls[0]?.[0]).toMatchObject({
      transparent: true, masterElements: [], sourceWorkId: "work-a",
      page: { elements: [source], hideMaster: true }, frameClipElements: [frame, source],
    });
    expect(capture.mock.calls[0]?.[0].page.elements[0]).toBe(source);
  });

  it.each([
    ["missing", eyedropperScope({ selectedId: null }), "no-active-layer"],
    ["hidden", eyedropperScope({ page: eyedropperPage({ elements: [eyedropperImage("top", { hidden: true })] }) }), "active-layer-hidden"],
    ["excluded", eyedropperScope({ page: eyedropperPage({ elements: [eyedropperImage("top", { locked: true })] }) }), "active-layer-excluded"],
  ] as const)("returns an explicit empty result for an active %s layer", async (_name, scope, reason) => {
    const capture = vi.fn(captureBlue);
    const result = await sampleStudioCanvasEyedropper(request(scope,
      normalizeStudioEyedropperSettings({ reference: "active-layer", excludeLocked: true })), capture);
    expect(result).toEqual({ status: "empty", reason });
    expect(capture).not.toHaveBeenCalled();
  });

  it("top-layer sampling falls through a transparent center even when its nearby average has color", async () => {
    const capture = vi.fn(async (input: StudioCanvasEyedropperCaptureInput) => {
      const frame = eyedropperCapture([204, 34, 0, 255], input.plan);
      if (input.page.elements[0]?.id === "top") {
        frame.imageData.data.set([0, 0, 255, 0], (frame.sampleY * frame.imageData.width + frame.sampleX) * 4);
      }
      return frame;
    });
    const result = await sampleStudioCanvasEyedropper(request(undefined,
      normalizeStudioEyedropperSettings({ reference: "top-layer", averageRadius: 1 })), capture);
    expect(capture.mock.calls.map(([input]) => input.page.elements[0]?.id)).toEqual(["top", "bottom"]);
    expect(result).toMatchObject({ status: "sampled", layerId: "bottom", sample: { hex: "#cc2200" } });
  });

  it("does not fall through an unsupported top layer and falsely sample beneath it", async () => {
    const capture = vi.fn(async (_input: StudioCanvasEyedropperCaptureInput) =>
      ({ status: "unsupported" as const, reason: "effect-not-projected" }));
    const result = await sampleStudioCanvasEyedropper(request(undefined,
      normalizeStudioEyedropperSettings({ reference: "top-layer" })), capture);
    expect(result.status).toBe("unsupported");
    expect(capture).toHaveBeenCalledOnce();
  });

  it("applies exclusion roles and group locks only to layer references", async () => {
    const scope = eyedropperScope({ page: eyedropperPage({ elements: [
      eyedropperImage("bottom"), eyedropperImage("rough", { layerRole: "rough" }),
      eyedropperImage("reference", { layerRole: "reference" }), eyedropperImage("lettering", { layerRole: "lettering" }),
      eyedropperImage("locked", { groupId: "locked-group" }), eyedropperImage("hidden", { hidden: true }),
    ], groups: [{ id: "locked-group", name: "Locked", locked: true }] }) });
    const capture = vi.fn(captureBlue);
    const result = await sampleStudioCanvasEyedropper(request(scope, normalizeStudioEyedropperSettings({
      reference: "top-layer", excludeDraft: true, excludeReference: true, excludeText: true, excludeLocked: true,
    })), capture);
    expect(result).toMatchObject({ status: "sampled", layerId: "bottom" });
    expect(capture).toHaveBeenCalledOnce();
  });

  it.each([[0, "#0044cc", 1], [1, "#00b129", 5], [5, "#00ca03", 81]] as const)(
    "passes the configured radius %s into the original alpha-weighted circular sampler",
    async (averageRadius, hex, sampleCount) => {
      const capture = async (input: StudioCanvasEyedropperCaptureInput) => {
        const frame = eyedropperCapture([0, 204, 0, 255], input.plan);
        frame.imageData.data.set([0, 68, 204, 255], (frame.sampleY * frame.imageData.width + frame.sampleX) * 4);
        return frame;
      };
      const result = await sampleStudioCanvasEyedropper(request(undefined,
        normalizeStudioEyedropperSettings({ reference: "active-layer", averageRadius })), capture);
      expect(result).toMatchObject({ status: "sampled", sample: { hex, sampleCount, averageRadius } });
    },
  );

  it("does not substitute the paper background for an empty top-layer stack", async () => {
    const capture = vi.fn(captureBlue);
    const result = await sampleStudioCanvasEyedropper(request(eyedropperScope({ page: eyedropperPage({ elements: [] }) }),
      normalizeStudioEyedropperSettings({ reference: "top-layer" })), capture);
    expect(result.status).toBe("empty");
    expect(capture).not.toHaveBeenCalled();
  });

  it("fails closed for a display grade instead of returning an ungraded displayed color", async () => {
    const capture = vi.fn(captureBlue);
    const result = await sampleStudioCanvasEyedropper(request(eyedropperScope({
      page: eyedropperPage({ grade: { brightness: 0.5, contrast: 1, saturation: 1, hue: 0, sepia: 0, grayscale: 0, vignette: 0 } }),
    })), capture);
    expect(result).toEqual({ status: "unsupported", reason: "graded-display-projection" });
    expect(capture).not.toHaveBeenCalled();
  });

  it("rejects late samples after a same-id page replacement, selection, access or destination change", () => {
    const source = eyedropperScope();
    expect(isStudioCanvasEyedropperScopeCurrent(source, { ...source })).toBe(true);
    for (const patch of [
      { page: source.page ? { ...source.page } : undefined }, { selectedId: "bottom" },
      { generation: 2 }, { blocked: true }, { scopeKey: "other-document" }, { sourceWorkId: "other-work" },
      { master: { elements: [] } }, { hiddenIds: new Set<string>() }, { primaryColor: "#abcdef" },
      { secondaryColor: "#abcdef" }, { inspectorTarget: (_hex: string) => undefined }, { tool: "draw.eraser" },
    ]) expect(isStudioCanvasEyedropperScopeCurrent(source, { ...source, ...patch })).toBe(false);
  });
});
