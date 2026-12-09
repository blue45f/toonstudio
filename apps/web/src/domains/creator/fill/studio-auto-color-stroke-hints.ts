import { appendStudioAutoColorScribbleSeed } from "../studio-auto-color-hints-advanced-fill";
import type { StudioAutoColorHintRgba, StudioAutoColorHintSeed } from "../studio-auto-color-hints";
import { studioAutoColorCanvasSeedId, type StudioAutoColorCanvasSeedHit } from "../studio-auto-color-hints-canvas-seed";

export interface StudioAutoColorStrokeHintsState {
  readonly seeds: StudioAutoColorHintSeed[];
  readonly sequence: number;
  readonly lastNonce: number;
  readonly blockedStrokeNonce: number;
  readonly requirePreview: boolean;
  readonly revision: number;
  readonly completedRevision: number;
  readonly pending: { readonly id: string; readonly nonce: number; readonly color: StudioAutoColorHintRgba } | null;
}

export function createStudioAutoColorStrokeHintsState(): StudioAutoColorStrokeHintsState {
  return { seeds: [], sequence: 0, lastNonce: -1, blockedStrokeNonce: -1, requirePreview: false,
    revision: 0, completedRevision: 0, pending: null };
}

export function resetStudioAutoColorStrokeHints(
  previous: StudioAutoColorStrokeHintsState,
  hits: readonly StudioAutoColorCanvasSeedHit[],
  clearSeeds: boolean,
): StudioAutoColorStrokeHintsState {
  const lastNonce = hits.reduce((value, hit) => Number.isSafeInteger(hit.nonce) ? Math.max(value, hit.nonce) : value, previous.lastNonce);
  return { ...previous, lastNonce, blockedStrokeNonce: lastNonce, requirePreview: true, pending: null,
    seeds: clearSeeds ? [] : previous.seeds.filter(seed => seed.id !== previous.pending?.id),
    revision: previous.revision + 1 };
}

/** 누르는 동안의 한 점은 미리보기이고, 완료 시 해당 획의 최종 표본으로 바꾼다. */
export function ingestStudioAutoColorStrokeHints(
  previous: StudioAutoColorStrokeHintsState,
  hits: readonly StudioAutoColorCanvasSeedHit[],
  color: StudioAutoColorHintRgba,
): StudioAutoColorStrokeHintsState {
  const first = hits[0];
  if (!first) return previous;
  if (first.phase === "cancelled") {
    if (!previous.pending || previous.pending.nonce !== first.strokeNonce) return previous;
    return { ...previous, seeds: previous.seeds.filter(seed => seed.id !== previous.pending?.id),
      pending: null, blockedStrokeNonce: Math.max(previous.blockedStrokeNonce, first.strokeNonce ?? first.nonce),
      requirePreview: true, revision: previous.revision + 1 };
  }
  const completed = first.phase === "completed";
  if (completed && (first.strokeNonce === undefined || first.strokeNonce <= previous.blockedStrokeNonce
    || (previous.requirePreview && previous.pending?.nonce !== first.strokeNonce))) return previous;
  const fresh = hits.filter(hit => Number.isSafeInteger(hit.nonce) && hit.nonce > previous.lastNonce
    && Number.isFinite(hit.x) && Number.isFinite(hit.y) && hit.phase === first.phase
    && hit.strokeNonce === first.strokeNonce);
  if (fresh.length === 0) return previous;
  let seeds = previous.seeds;
  let sequence = previous.sequence;
  let lastNonce = previous.lastNonce;
  let pending = previous.pending;
  const strokeColor = completed && pending && pending.nonce === first.strokeNonce ? pending.color : color;
  if (pending && (first.phase === "preview" || (completed && pending.nonce === first.strokeNonce))) {
    const previewId = pending.id;
    seeds = seeds.filter(seed => seed.id !== previewId);
    pending = null;
  }
  let accepted = 0;
  for (const hit of fresh) {
    if (hit.nonce <= lastNonce) continue;
    const id = studioAutoColorCanvasSeedId(sequence);
    sequence += 1;
    seeds = appendStudioAutoColorScribbleSeed(seeds, { id, x: hit.x, y: hit.y, color: strokeColor });
    lastNonce = hit.nonce;
    accepted += 1;
    if (hit.phase === "preview") pending = { id, nonce: hit.strokeNonce ?? hit.nonce, color: strokeColor };
  }
  if (accepted === 0) return previous;
  return { ...previous, seeds, sequence, lastNonce, pending,
    requirePreview: first.phase === "preview" ? false : previous.requirePreview,
    revision: previous.revision + 1,
    completedRevision: previous.completedRevision + (completed ? 1 : 0) };
}
