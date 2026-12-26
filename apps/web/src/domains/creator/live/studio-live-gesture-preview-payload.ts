import {
  STUDIO_LIVE_GESTURE_PREVIEW_BLEND_MODES,
  STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_GESTURE,
  STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_MESSAGE,
  STUDIO_LIVE_GESTURE_PREVIEW_SAMPLE_CHANNEL_KEYS,
  STUDIO_LIVE_GESTURE_PREVIEW_VERSION,
  parseStudioLiveGesturePreviewPayload,
  type StudioLiveGesturePreviewBrushDynamics,
  type StudioLiveGesturePreviewOperation,
  type StudioLiveGesturePreviewPayload,
  type StudioLiveGesturePreviewRendererSnapshot,
  type StudioLiveGesturePreviewSampleChannelKey,
  type StudioLiveGesturePreviewSamples,
  type StudioLiveGesturePreviewShape,
} from "./studio-live-gesture-preview";

import type { DrawEl } from "../studio-element-model";

const PREVIEW_BLEND_MODE_SET: ReadonlySet<string> = new Set(
  STUDIO_LIVE_GESTURE_PREVIEW_BLEND_MODES,
);
const PREVIEW_DYNAMICS_PRESET_SET: ReadonlySet<string> = new Set([
  "ink-particle",
  "airbrush",
  "dry-media",
]);

export interface StudioLiveGesturePreviewBeginInput {
  readonly pageId: string;
  readonly documentGeneration: number;
  readonly element: DrawEl;
}

export interface StudioLiveGesturePreviewBeginPlan {
  readonly payload: StudioLiveGesturePreviewPayload;
  readonly rendererFingerprint: string;
  readonly sampleChannelKeys: readonly StudioLiveGesturePreviewSampleChannelKey[];
  readonly sampleCount: number;
  readonly shapeFingerprint: string | null;
}

export function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function previewOperationOf(element: DrawEl): StudioLiveGesturePreviewOperation | null {
  const kind = element.kind ?? "freehand";
  if (kind !== "freehand") return element.mode === "eraser" ? null : "shape";
  if (element.mode === "eraser") return "erase";
  return element.fill === undefined ? "draw" : "lasso-fill";
}

function previewBrushDynamicsOf(
  element: DrawEl,
): StudioLiveGesturePreviewBrushDynamics | undefined {
  const source = element.brushDynamics;
  if (
    !source
    || source.version !== 1
    || typeof source.presetId !== "string"
    || !PREVIEW_DYNAMICS_PRESET_SET.has(source.presetId)
    || !Number.isSafeInteger(source.seed)
    || !finite(source.fallbackPressure)
  ) return undefined;

  return {
    version: 1,
    presetId: source.presetId as StudioLiveGesturePreviewBrushDynamics["presetId"],
    seed: source.seed,
    fallbackPressure: source.fallbackPressure,
    ...(source.minimumDiameterRatio === undefined
      ? {}
      : { minimumDiameterRatio: source.minimumDiameterRatio }),
    ...(source.spacingRatio === undefined ? {} : { spacingRatio: source.spacingRatio }),
    ...(source.scatterRatio === undefined ? {} : { scatterRatio: source.scatterRatio }),
  };
}

/**
 * Captures only renderer inputs covered by the strict v1 preview contract. Unsupported custom
 * assets and arbitrary engine extensions deliberately stay out of the ephemeral channel.
 */
export function studioLiveGesturePreviewRendererOf(
  element: DrawEl,
): StudioLiveGesturePreviewRendererSnapshot {
  const kind = element.kind ?? "freehand";
  const brushDynamics = previewBrushDynamicsOf(element);
  return {
    kind,
    mode: element.mode ?? "pen",
    stroke: element.stroke,
    strokeWidth: element.strokeWidth,
    ...(element.opacity === undefined ? {} : { opacity: element.opacity }),
    ...(element.fill === undefined ? {} : { fill: element.fill }),
    ...(element.brush === undefined ? {} : { brush: element.brush }),
    ...(element.brushCatalogId === undefined
      ? {}
      : { brushCatalogId: element.brushCatalogId }),
    ...(element.brushCatalogName === undefined
      ? {}
      : { brushCatalogName: element.brushCatalogName }),
    ...(element.sampleSpacing === undefined ? {} : { sampleSpacing: element.sampleSpacing }),
    ...(typeof element.blendMode === "string" && PREVIEW_BLEND_MODE_SET.has(element.blendMode)
      ? { blendMode: element.blendMode as StudioLiveGesturePreviewRendererSnapshot["blendMode"] }
      : {}),
    ...(element.paintModel === undefined ? {} : { paintModel: element.paintModel }),
    ...(element.pressureModel === undefined ? {} : { pressureModel: element.pressureModel }),
    ...(element.materialPressureModel === undefined
      ? {}
      : { materialPressureModel: element.materialPressureModel }),
    ...(element.materialMinimumDiameterRatio === undefined
      ? {}
      : { materialMinimumDiameterRatio: element.materialMinimumDiameterRatio }),
    ...(element.watercolorPipeline === undefined
      ? {}
      : { watercolorPipeline: element.watercolorPipeline }),
    ...(element.stampPipeline === undefined ? {} : { stampPipeline: element.stampPipeline }),
    ...(element.brushTip === undefined ? {} : { brushTip: { ...element.brushTip } }),
    ...(element.strokeStyle === undefined
      ? {}
      : { strokeStyle: { ...element.strokeStyle } }),
    ...(element.shapeParams === undefined
      ? {}
      : { shapeParams: { ...element.shapeParams } }),
    ...(element.sketch === undefined ? {} : { sketch: { ...element.sketch } }),
    ...(element.symmetry === undefined ? {} : { symmetry: { ...element.symmetry } }),
    ...(brushDynamics === undefined ? {} : { brushDynamics }),
  };
}

export function shapeOf(element: DrawEl): StudioLiveGesturePreviewShape | null {
  const kind = element.kind ?? "freehand";
  if (kind === "freehand" || element.points.length < 4) return null;
  const [x0, y0, x1, y1] = element.points;
  if (![x0, y0, x1, y1].every(finite)) return null;
  return { kind, x0: x0!, y0: y0!, x1: x1!, y1: y1! };
}

function sampleChannelKeysOf(
  element: DrawEl,
  sampleCount: number,
): readonly StudioLiveGesturePreviewSampleChannelKey[] {
  return STUDIO_LIVE_GESTURE_PREVIEW_SAMPLE_CHANNEL_KEYS.filter((key) => {
    const channel = element[key];
    return Array.isArray(channel) && channel.length >= sampleCount;
  });
}

export function samplesOf(
  element: DrawEl,
  startIndex: number,
  endIndex: number,
  channelKeys: readonly StudioLiveGesturePreviewSampleChannelKey[],
): StudioLiveGesturePreviewSamples | null {
  if (
    startIndex < 0
    || endIndex <= startIndex
    || endIndex > Math.floor(element.points.length / 2)
  ) return null;
  const samples: Record<string, number | number[]> = {
    startIndex,
    points: element.points.slice(startIndex * 2, endIndex * 2),
  };
  for (const key of channelKeys) {
    const channel = element[key];
    if (!Array.isArray(channel) || channel.length < endIndex) return null;
    samples[key] = channel.slice(startIndex, endIndex);
  }
  return samples as unknown as StudioLiveGesturePreviewSamples;
}

export function payloadFingerprint(value: unknown): string {
  return JSON.stringify(value);
}

export function appendSentSamples(
  current: StudioLiveGesturePreviewSamples | null,
  suffix: StudioLiveGesturePreviewSamples,
): StudioLiveGesturePreviewSamples {
  const next: Record<string, number | number[]> = {
    startIndex: 0,
    points: [...(current?.points ?? []), ...suffix.points],
  };
  for (const key of STUDIO_LIVE_GESTURE_PREVIEW_SAMPLE_CHANNEL_KEYS) {
    const channel = suffix[key];
    if (!channel) continue;
    next[key] = [...(current?.[key] ?? []), ...channel];
  }
  return next as unknown as StudioLiveGesturePreviewSamples;
}

export function sentPrefixMatchesElement(
  element: DrawEl,
  sent: StudioLiveGesturePreviewSamples | null,
): boolean {
  if (!sent) return true;
  const sampleCount = sent.points.length / 2;
  if (element.points.length < sent.points.length) return false;
  for (let index = 0; index < sent.points.length; index += 1) {
    if (element.points[index] !== sent.points[index]) return false;
  }
  for (const key of STUDIO_LIVE_GESTURE_PREVIEW_SAMPLE_CHANNEL_KEYS) {
    const expected = sent[key];
    if (!expected) continue;
    const actual = element[key];
    if (!actual || actual.length < sampleCount) return false;
    for (let index = 0; index < sampleCount; index += 1) {
      if (actual[index] !== expected[index]) return false;
    }
  }
  return true;
}

export function parsedPayload(value: unknown): StudioLiveGesturePreviewPayload | null {
  return parseStudioLiveGesturePreviewPayload(value);
}

export function beginPayload(
  input: StudioLiveGesturePreviewBeginInput,
): StudioLiveGesturePreviewBeginPlan | null {
  const operation = previewOperationOf(input.element);
  if (!operation) return null;
  const renderer = studioLiveGesturePreviewRendererOf(input.element);
  const rendererFingerprint = payloadFingerprint(renderer);
  const base = { documentGeneration: input.documentGeneration };

  if (operation === "shape") {
    const shape = shapeOf(input.element);
    if (!shape) return null;
    const payload = parsedPayload({
      version: STUDIO_LIVE_GESTURE_PREVIEW_VERSION,
      gestureId: input.element.id,
      pageId: input.pageId,
      seq: 1,
      phase: "begin",
      operation,
      base,
      renderer,
      shape,
    });
    return payload
      ? {
          payload,
          rendererFingerprint,
          sampleChannelKeys: [],
          sampleCount: 0,
          shapeFingerprint: payloadFingerprint(shape),
        }
      : null;
  }

  const totalSamples = Math.floor(input.element.points.length / 2);
  if (totalSamples < 1 || totalSamples > STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_GESTURE) {
    return null;
  }
  const sampleChannelKeys = sampleChannelKeysOf(input.element, totalSamples);
  let sampleCount = Math.min(totalSamples, STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_MESSAGE);
  while (sampleCount >= 1) {
    const samples = samplesOf(input.element, 0, sampleCount, sampleChannelKeys);
    const payload = samples
      ? parsedPayload({
          version: STUDIO_LIVE_GESTURE_PREVIEW_VERSION,
          gestureId: input.element.id,
          pageId: input.pageId,
          seq: 1,
          phase: "begin",
          operation,
          base,
          renderer,
          samples,
        })
      : null;
    if (payload) {
      return {
        payload,
        rendererFingerprint,
        sampleChannelKeys,
        sampleCount,
        shapeFingerprint: null,
      };
    }
    if (sampleCount === 1) break;
    sampleCount = Math.max(1, Math.floor(sampleCount / 2));
  }
  return null;
}

/** Builds a validated, detached v1 begin packet without touching transport state. */
export function planStudioLiveGesturePreviewBegin(
  input: StudioLiveGesturePreviewBeginInput,
): StudioLiveGesturePreviewPayload | null {
  return beginPayload(input)?.payload ?? null;
}
