import { CANVAS_W } from "../studio-assets";
import type { El } from "../studio-element-model";
import type { StudioEyedropperSettings, StudioEyedropperSample } from "../studio-eyedropper";
import {
  planStudioEyedropperCapture,
  planStudioEyedropperReference,
  sampleStudioEyedropperCapture,
  studioEyedropperCaptureHasOpaqueCenter,
  type StudioEyedropperCapture,
  type StudioEyedropperLayerCandidate,
  type StudioEyedropperPoint,
} from "../studio-eyedropper-capture";
import { isEffectivelyHidden, isEffectivelyLocked } from "../studio-layers";
import { composeMasterRenderElements } from "../studio-master-page";
import { isDefaultPageGrade, normalizePageGrade } from "../studio-page-grade";
import type { PageState } from "../studio-page-state";
import type { StudioCanvasEyedropperScope } from "./studio-canvas-eyedropper-scope";
import { captureStudioCanvasEyedropperRegion } from "./studio-canvas-eyedropper-source";

export type StudioCanvasEyedropperResult =
  | { readonly status: "sampled"; readonly capture: StudioEyedropperCapture;
      readonly sample: StudioEyedropperSample; readonly layerId: string | null; readonly layerName: string | null }
  | { readonly status: "empty"; readonly reason: string; readonly capture?: StudioEyedropperCapture }
  | { readonly status: "unsupported" | "unavailable"; readonly reason: string };

function layerCandidate(element: El, scope: StudioCanvasEyedropperScope): StudioEyedropperLayerCandidate {
  const groups = scope.page?.groups ?? [];
  return {
    id: element.id,
    visible: !isEffectivelyHidden(element, groups) && !scope.hiddenIds.has(element.id),
    locked: isEffectivelyLocked(element, groups),
    textual: element.type === "text" || element.type === "bubble" || element.layerRole === "lettering",
    background: element.type === "frame" || element.type === "bg3d",
    draft: element.layerRole === "rough" || element.layerRole === "storyboard" || Boolean(element.emeresSourceId),
    reference: element.layerRole === "reference",
    // Alpha from the canonical renderer decides the hit. Approximate boxes can drop rotated ink,
    // shadows, text and frame-clipped artwork that really owns the pointer pixel.
    hit: true,
  };
}

/** Detached, bounded canonical Skia capture. No Stage visibility, selection or document mutation. */
export async function sampleStudioCanvasEyedropper(input: {
  readonly scope: StudioCanvasEyedropperScope;
  readonly point: StudioEyedropperPoint;
  readonly settings: StudioEyedropperSettings;
  readonly signal: AbortSignal;
}, captureRegion = captureStudioCanvasEyedropperRegion): Promise<StudioCanvasEyedropperResult> {
  const { scope, settings, signal } = input;
  const page = scope.page;
  if (!page || scope.blocked || signal.aborted) return { status: "unavailable", reason: "scope-unavailable" };
  if (scope.masterEditMode || page.animTimeline) return { status: "unsupported", reason: "live-surface-projection" };
  if (settings.reference === "merged" && !isDefaultPageGrade(normalizePageGrade(page.grade))) {
    return { status: "unsupported", reason: "graded-display-projection" };
  }
  const plan = planStudioEyedropperCapture({
    point: input.point, bounds: { width: CANVAS_W, height: page.canvasH },
    averageRadius: settings.averageRadius, loupeRadius: settings.showLoupe ? 5 : 0,
  });
  if (!plan) return { status: "empty", reason: "outside-document" };
  const masters = page.hideMaster ? [] : composeMasterRenderElements(scope.master);
  const all = [...masters, ...page.elements];
  if (new Set(all.map(element => element.id)).size !== all.length) {
    return { status: "unsupported", reason: "duplicate-layer-identity" };
  }
  const candidates = all.map(element => layerCandidate(element, scope));
  const reference = planStudioEyedropperReference({
    settings, layers: candidates, activeLayerId: scope.selectedId,
  });
  if (reference.kind === "unavailable") return { status: "empty", reason: reference.reason };
  const visibleIds = new Set(candidates.filter(candidate => candidate.visible).map(candidate => candidate.id));
  const visible = all.filter(element => visibleIds.has(element.id));
  async function captureSource(element?: El) {
    const isolatedPage: PageState = element
      ? { ...page, elements: [element], hideMaster: true, paperGrainVisible: false, colorProof: undefined }
      : { ...page, elements: page.elements.filter(item => visibleIds.has(item.id)) };
    return captureRegion({
      page: isolatedPage,
      masterElements: element ? [] : scope.master.elements.filter(item => visibleIds.has(item.id)),
      frameClipElements: element ? visible : undefined,
      transparent: Boolean(element), frameTheme: scope.frameTheme,
      sourceWorkId: scope.sourceWorkId, plan, signal,
    });
  }

  const layerIds = reference.kind === "layer-stack" ? reference.layerIds
    : reference.kind === "layer" ? [reference.layerId] : [null];
  for (const layerId of layerIds) {
    const element = layerId === null ? undefined : all.find(item => item.id === layerId);
    if (layerId !== null && !element) return { status: "unavailable", reason: "layer-disappeared" };
    const captured = await captureSource(element);
    // A failed/unsupported top source must not silently pick the layer beneath it.
    if ("status" in captured) return captured;
    if (reference.kind === "layer-stack" && !studioEyedropperCaptureHasOpaqueCenter(captured)) continue;
    const sample = sampleStudioEyedropperCapture(captured);
    if (sample) return { status: "sampled", capture: captured, sample, layerId, layerName: element?.name ?? null };
    if (reference.kind !== "layer-stack") return { status: "empty", reason: "transparent", capture: captured };
  }
  return { status: "empty", reason: "transparent-stack" };
}
