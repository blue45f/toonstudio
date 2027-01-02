import { resolveStudioInkPressure } from "../../brush/studio-ink-pressure-model";
import { isValidStudioGpuStroke } from "../studio-webgpu-dab-planner";
import {
  sameStudioGpuStroke,
  STUDIO_GPU_STROKE_FEED_REVISION,
  type StudioGpuStroke,
} from "../studio-webgpu-stroke";
import {
  advanceStudioGpuStrokeFeedBatchCompact,
  advanceStudioGpuStrokeFeedCompact,
  appendStudioGpuStrokeFeedOperations,
  createStudioGpuStrokeFeedCompactBaseline,
  isTrustedStudioGpuStrokeFeedRevision,
  isTrustedStudioGpuStrokeFeedStroke,
  materializeStudioGpuStrokeFeedStroke,
  sameStudioGpuStrokeFeedStyle,
  studioGpuStrokeFeedPointCount,
  type StudioGpuStrokeCompactSuffixBatchPatch,
  type StudioGpuStrokeCompactSuffixPatch,
  type StudioGpuStrokeOperationsAppendPatch,
  type StudioGpuStrokeSuffixBatchPatch,
  type StudioGpuStrokeSuffixPatch,
} from "../studio-webgpu-stroke-feed";
import type {
  StudioGpuStrokeJournalSuffixBatchPatch,
  StudioGpuStrokeJournalSuffixPatch,
} from "./engine-contracts";

function compactJournalSuffixPatch(
  strokes: readonly StudioGpuStroke[],
  patch: StudioGpuStrokeJournalSuffixPatch
): StudioGpuStrokeCompactSuffixPatch | null {
  const stroke = Number.isSafeInteger(patch.strokeIndex)
    ? strokes[patch.strokeIndex]
    : undefined;
  const revision = stroke?.[STUDIO_GPU_STROKE_FEED_REVISION];
  if (
    !stroke
    || !isTrustedStudioGpuStrokeFeedStroke(stroke)
    || !isTrustedStudioGpuStrokeFeedRevision(revision)
    || patch.previousPointCount !== revision.pointCount
  ) return null;
  return {
    strokeIndex: patch.strokeIndex,
    previousPointCount: revision.pointCount,
    previousRevisionToken: revision.token,
    suffixPoints: patch.suffixPoints,
    suffixPressures: patch.suffixPressures,
  };
}

function legacySuffixPatchMatchesCurrent(
  strokes: readonly StudioGpuStroke[],
  patch: StudioGpuStrokeSuffixPatch,
  fallbackStrokes: readonly StudioGpuStroke[]
): boolean {
  const current = strokes[patch.strokeIndex];
  if (
    !current
    || fallbackStrokes.length !== strokes.length
    || fallbackStrokes[patch.strokeIndex] !== patch.nextStroke
    || !sameStudioGpuStrokeFeedStyle(current, patch.nextStroke)
    || patch.previousPointCount !== studioGpuStrokeFeedPointCount(current)
    || patch.suffixPoints.length < 2
    || patch.suffixPoints.length % 2 !== 0
    || patch.suffixPressures.length !== patch.suffixPoints.length / 2
  ) return false;
  const nextPointCount = patch.nextStroke.points.length / 2;
  if (
    !Number.isSafeInteger(nextPointCount)
    || nextPointCount !== patch.previousPointCount + patch.suffixPressures.length
    || (patch.nextStroke.pressures !== undefined
      && patch.nextStroke.pressures.length !== nextPointCount)
  ) return false;
  const coordinateOffset = patch.previousPointCount * 2;
  for (let index = 0; index < patch.suffixPoints.length; index += 1) {
    if (!Object.is(patch.suffixPoints[index], patch.nextStroke.points[coordinateOffset + index])) {
      return false;
    }
  }
  for (let index = 0; index < patch.suffixPressures.length; index += 1) {
    const resolved = resolveStudioInkPressure(
      patch.nextStroke.pressures?.[patch.previousPointCount + index],
      patch.nextStroke.pressureModel
    );
    const supplied = Math.min(1, Math.max(0, patch.suffixPressures[index]!));
    if (!Object.is(resolved, supplied)) return false;
  }
  return true;
}

function legacySettledPrefixMatchesCurrent(
  strokes: readonly StudioGpuStroke[],
  fallbackStrokes: readonly StudioGpuStroke[],
  settledCount: number
): boolean {
  if (fallbackStrokes.length !== strokes.length) return false;
  for (let index = 0; index < settledCount; index += 1) {
    const current = strokes[index]!;
    const exact = isTrustedStudioGpuStrokeFeedStroke(current)
      ? materializeStudioGpuStrokeFeedStroke(current)
      : current;
    if (!exact || !sameStudioGpuStroke(exact, fallbackStrokes[index]!)) return false;
  }
  return true;
}

export interface StudioGpuStrokeFeedHost {
  readonly nextEpochId: () => string;
  readonly getLastStrokes: () => readonly StudioGpuStroke[];
  readonly renderSnapshot: (strokes: readonly StudioGpuStroke[], requestId: string) => void;
  readonly renderPrepared: (strokes: readonly StudioGpuStroke[], requestId: string) => void;
  readonly retain: (requestId: string) => void;
  readonly replace: (strokes: readonly StudioGpuStroke[], requestId: string) => void;
}

export function replaceStrokeFeedOnHost(
  host: StudioGpuStrokeFeedHost,
  strokes: readonly StudioGpuStroke[],
  requestId: string
): void {
  const epochId = host.nextEpochId();
  if (!strokes.every(isValidStudioGpuStroke)) {
    host.renderSnapshot(strokes, requestId);
    return;
  }
  const baseline = createStudioGpuStrokeFeedCompactBaseline(strokes, epochId);
  if (!baseline) {
    host.renderSnapshot(strokes, requestId);
    return;
  }
  host.renderPrepared(baseline, requestId);
}

/** Starts a compact journal epoch and rolls back intact if validation or snapshotting fails. */
export function replaceStrokeFeedJournalBaselineOnHost(
  host: StudioGpuStrokeFeedHost,
  strokes: readonly StudioGpuStroke[],
  requestId: string
): "replaced" | "rejected" {
  try {
    if (strokes.length < 1 || !strokes.every(isValidStudioGpuStroke)) {
      host.retain(requestId);
      return "rejected";
    }
    const baseline = createStudioGpuStrokeFeedCompactBaseline(strokes, host.nextEpochId());
    if (!baseline) {
      host.retain(requestId);
      return "rejected";
    }
    host.renderPrepared(baseline, requestId);
    return "replaced";
  } catch {
    host.retain(requestId);
    return "rejected";
  }
}

export function appendStrokeFeedSuffixOnHost(
  host: StudioGpuStrokeFeedHost,
  patch: StudioGpuStrokeSuffixPatch,
  requestId: string
): "appended" | "rebuilt" {
  let fallbackStrokes: readonly StudioGpuStroke[];
  try {
    fallbackStrokes = patch.fallbackStrokes;
  } catch {
    host.retain(requestId);
    return "rebuilt";
  }
  try {
    const lastStrokes = host.getLastStrokes();
    if (!legacySuffixPatchMatchesCurrent(lastStrokes, patch, fallbackStrokes)) {
      host.replace(fallbackStrokes, requestId);
      return "rebuilt";
    }
    const compact = compactJournalSuffixPatch(lastStrokes, {
      strokeIndex: patch.strokeIndex,
      previousPointCount: patch.previousPointCount,
      suffixPoints: patch.suffixPoints,
      suffixPressures: patch.suffixPressures,
    });
    const advanced = compact
      ? advanceStudioGpuStrokeFeedCompact(lastStrokes, compact)
      : null;
    if (!advanced || advanced.status === "rejected") {
      host.replace(fallbackStrokes, requestId);
      return "rebuilt";
    }
    host.renderPrepared(advanced.strokes, requestId);
    return "appended";
  } catch {
    host.replace(fallbackStrokes, requestId);
    return "rebuilt";
  }
}

export function appendStrokeFeedSuffixBatchOnHost(
  host: StudioGpuStrokeFeedHost,
  patch: StudioGpuStrokeSuffixBatchPatch,
  requestId: string
): "appended" | "rebuilt" {
  let fallbackStrokes: readonly StudioGpuStroke[];
  try {
    fallbackStrokes = patch.fallbackStrokes;
  } catch {
    host.retain(requestId);
    return "rebuilt";
  }
  try {
    const lastStrokes = host.getLastStrokes();
    if (
      patch.patches.length < 1
      || !legacySettledPrefixMatchesCurrent(
        lastStrokes,
        fallbackStrokes,
        lastStrokes.length - patch.patches.length
      )
      || patch.patches.some((candidate) => (
        !legacySuffixPatchMatchesCurrent(lastStrokes, candidate, fallbackStrokes)
        || candidate.fallbackStrokes !== fallbackStrokes
      ))
    ) {
      host.replace(fallbackStrokes, requestId);
      return "rebuilt";
    }
    const compactPatches = patch.patches.map((candidate) => compactJournalSuffixPatch(
      lastStrokes,
      {
        strokeIndex: candidate.strokeIndex,
        previousPointCount: candidate.previousPointCount,
        suffixPoints: candidate.suffixPoints,
        suffixPressures: candidate.suffixPressures,
      }
    ));
    if (compactPatches.some((candidate) => candidate === null)) {
      host.replace(fallbackStrokes, requestId);
      return "rebuilt";
    }
    const advanced = advanceStudioGpuStrokeFeedBatchCompact(lastStrokes, {
      patches: compactPatches as StudioGpuStrokeCompactSuffixPatch[],
    });
    if (advanced.status === "rejected") {
      host.replace(fallbackStrokes, requestId);
      return "rebuilt";
    }
    host.renderPrepared(advanced.strokes, requestId);
    return "appended";
  } catch {
    host.replace(fallbackStrokes, requestId);
    return "rebuilt";
  }
}

export function appendStrokeFeedJournalSuffixOnHost(
  host: StudioGpuStrokeFeedHost,
  patch: StudioGpuStrokeJournalSuffixPatch,
  requestId: string
): "appended" | "rejected" {
  try {
    const lastStrokes = host.getLastStrokes();
    const compact = compactJournalSuffixPatch(lastStrokes, patch);
    if (!compact) {
      host.retain(requestId);
      return "rejected";
    }
    const advanced = advanceStudioGpuStrokeFeedCompact(lastStrokes, compact);
    if (advanced.status === "rejected") {
      host.retain(requestId);
      return "rejected";
    }
    host.renderPrepared(advanced.strokes, requestId);
    return "appended";
  } catch {
    host.retain(requestId);
    return "rejected";
  }
}

export function appendStrokeFeedJournalSuffixBatchOnHost(
  host: StudioGpuStrokeFeedHost,
  patch: StudioGpuStrokeJournalSuffixBatchPatch,
  requestId: string
): "appended" | "rejected" {
  try {
    const lastStrokes = host.getLastStrokes();
    const compactPatches: StudioGpuStrokeCompactSuffixPatch[] = [];
    for (const candidate of patch.patches) {
      const compact = compactJournalSuffixPatch(lastStrokes, candidate);
      if (!compact) {
        host.retain(requestId);
        return "rejected";
      }
      compactPatches.push(compact);
    }
    const compactBatch: StudioGpuStrokeCompactSuffixBatchPatch = {
      patches: compactPatches,
    };
    const advanced = advanceStudioGpuStrokeFeedBatchCompact(lastStrokes, compactBatch);
    if (advanced.status === "rejected") {
      host.retain(requestId);
      return "rejected";
    }
    host.renderPrepared(advanced.strokes, requestId);
    return "appended";
  } catch {
    host.retain(requestId);
    return "rejected";
  }
}

export function appendStrokeFeedOperationsOnHost(
  host: StudioGpuStrokeFeedHost,
  patch: StudioGpuStrokeOperationsAppendPatch,
  requestId: string
): "appended" | "rebuilt" {
  if (!patch.suffixStrokes.every(isValidStudioGpuStroke)) {
    host.replace(patch.fallbackStrokes, requestId);
    return "rebuilt";
  }
  const advanced = appendStudioGpuStrokeFeedOperations(
    host.getLastStrokes(),
    patch,
    host.nextEpochId()
  );
  if (!advanced) {
    host.replace(patch.fallbackStrokes, requestId);
    return "rebuilt";
  }
  host.renderPrepared(advanced, requestId);
  return "appended";
}
