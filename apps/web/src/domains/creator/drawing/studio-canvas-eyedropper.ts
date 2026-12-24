import { studioPageCanvasSize } from "../canvas/studio-page-canvas-size";
import type { El } from "../studio-element-model";
import type { StudioEyedropperSettings } from "../color/eyedropper";
import type { StudioEyedropperSample } from "../color/eyedropper-sampling";
import {
  planStudioEyedropperCapture,
  planStudioEyedropperReference,
  sampleStudioEyedropperCapture,
  studioEyedropperCaptureHasOpaqueCenter,
  type StudioEyedropperCapture,
  type StudioEyedropperLayerCandidate,
  type StudioEyedropperPoint,
} from "../color/eyedropper-capture";
import { isEffectivelyHidden, isEffectivelyLocked } from "../layer/layers";
import { isStudioDraftElement } from "../layer/studio-draft-layers";
import { composeMasterRenderElements } from "../workspace/master-page";
import { normalizePageGrade } from "../project/page-grade";
import type { PageState } from "../project/page-state";
import type { StudioCanvasEyedropperScope } from "./studio-canvas-eyedropper-scope";
import { captureStudioCanvasEyedropperRegion, type StudioCanvasEyedropperCaptureResult } from "./studio-canvas-eyedropper-source";
import type { StudioCanvasEyedropperCompatibilityInput } from "./studio-canvas-eyedropper-compatibility";
import type { StudioCanvasEyedropperSurface } from "./studio-canvas-eyedropper-surface";

export type StudioCanvasEyedropperResult =
  | { readonly status: "sampled"; readonly capture: StudioEyedropperCapture;
      readonly sample: StudioEyedropperSample; readonly layerId: string | null; readonly layerName: string | null }
  | { readonly status: "empty"; readonly reason: string; readonly capture?: StudioEyedropperCapture }
  | { readonly status: "unsupported" | "unavailable"; readonly reason: string };

type CaptureCompatibility = (input: StudioCanvasEyedropperCompatibilityInput) =>
  StudioCanvasEyedropperCaptureResult | Promise<StudioCanvasEyedropperCaptureResult>;
const captureCompatibilityOnDemand: CaptureCompatibility = async input =>
  (await import("./studio-canvas-eyedropper-compatibility")).captureStudioCanvasEyedropperCompatibility(input);

function layerCandidate(element: El, scope: StudioCanvasEyedropperScope): StudioEyedropperLayerCandidate {
  const groups = scope.page?.groups ?? [];
  return {
    id: element.id,
    visible: !isEffectivelyHidden(element, groups) && !scope.hiddenIds.has(element.id),
    locked: isEffectivelyLocked(element, groups),
    textual: element.type === "text" || element.type === "bubble" || element.layerRole === "lettering",
    background: element.type === "frame",
    draft: isStudioDraftElement(element, groups),
    reference: element.layerRole === "reference",
    // Alpha from the canonical renderer decides the hit. Approximate boxes can drop rotated ink,
    // shadows, text and frame-clipped artwork that really owns the pointer pixel.
    hit: true,
  };
}

/** 분리된 정본 Skia 투영과 완전한 현재 호환 트리만 읽으며 문서·선택·기록을 갱신하지 않는다. */
export async function sampleStudioCanvasEyedropper(input: {
  readonly scope: StudioCanvasEyedropperScope;
  readonly point: StudioEyedropperPoint;
  readonly settings: StudioEyedropperSettings;
  readonly signal: AbortSignal;
  readonly surface?: StudioCanvasEyedropperSurface | null;
  readonly isCurrent?: () => boolean;
}, captureRegion = captureStudioCanvasEyedropperRegion,
captureCompatibility: CaptureCompatibility = captureCompatibilityOnDemand): Promise<StudioCanvasEyedropperResult> {
  const { scope, settings, signal, surface } = input;
  const isCurrent = input.isCurrent ?? (() => true);
  const page = scope.page;
  if (!page || scope.blocked || signal.aborted || !isCurrent()) return { status: "unavailable", reason: "scope-unavailable" };
  if (surface === null) return { status: "unavailable", reason: "surface-unavailable" };
  if (surface && (surface.pageId !== page.id || surface.generation !== scope.generation)) {
    return { status: "unavailable", reason: "stale-surface" };
  }
  if (surface && (surface.unavailableReason || surface.hasPendingInk())) {
    return { status: "unavailable", reason: surface.unavailableReason ?? "pending-ink" };
  }
  const requiresCompatibility = scope.masterEditMode || surface?.requiresCompatibility === true;
  if (settings.reference !== "merged" && requiresCompatibility) {
    return { status: "unsupported", reason: "live-layer-projection" };
  }
  const grade = surface?.grade ?? normalizePageGrade(page.grade);
  if (settings.reference === "merged" && (surface?.unsupportedReason || grade.vignette > 0)) {
    return { status: "unsupported", reason: surface?.unsupportedReason ?? "vignette-display-projection" };
  }
  const plan = planStudioEyedropperCapture({
    point: input.point, bounds: studioPageCanvasSize(page),
    averageRadius: settings.averageRadius, loupeRadius: settings.showLoupe ? 5 : 0,
  });
  if (!plan) return { status: "empty", reason: "outside-document" };
  if (requiresCompatibility) {
    if (!surface) return { status: "unsupported", reason: "live-surface-unavailable" };
    const captured = await captureCompatibility({ surface, plan, signal, isCurrent });
    if ("status" in captured) return captured;
    const sample = sampleStudioEyedropperCapture(captured);
    return sample ? { status: "sampled", capture: captured, sample, layerId: null, layerName: null }
      : { status: "empty", reason: "transparent", capture: captured };
  }
  const masters = page.hideMaster ? [] : composeMasterRenderElements(scope.master);
  const all = [...masters, ...page.elements];
  if (new Set(all.map(element => element.id)).size !== all.length) {
    return { status: "unsupported", reason: "duplicate-layer-identity" };
  }
  const candidates = all.map(element => layerCandidate(element, scope));
  const reference = planStudioEyedropperReference({ settings, layers: candidates, activeLayerId: scope.selectedId });
  if (reference.kind === "unavailable") return { status: "empty", reason: reference.reason };
  const visibleIds = new Set(candidates.filter(candidate => candidate.visible).map(candidate => candidate.id));
  const visible = all.filter(element => visibleIds.has(element.id));
  const captureSource = async (element?: El) => {
    // 저장된 설정의 존재는 화면 효과의 활성 여부가 아니다. 정본 문서는 그대로 두고 읽기 투영만 정리한다.
    const isolatedPage: PageState = element
      ? { ...page, elements: [element], hideMaster: true, paperGrainVisible: false, colorProof: undefined, animTimeline: undefined }
      : { ...page, elements: page.elements.filter(item => visibleIds.has(item.id)), colorProof: undefined, animTimeline: undefined };
    const captured = await captureRegion({
      page: isolatedPage,
      masterElements: element ? [] : scope.master.elements.filter(item => visibleIds.has(item.id)),
      frameClipElements: element ? visible : undefined,
      transparent: Boolean(element), frameTheme: scope.frameTheme, grade: element ? undefined : grade,
      sourceWorkId: scope.sourceWorkId, plan, signal,
    });
    return !element && "status" in captured && surface
      ? captureCompatibility({ surface, plan, signal, isCurrent }) : captured;
  };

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
