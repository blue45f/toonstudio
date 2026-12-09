import { useCallback, useLayoutEffect, useRef, useState, type SetStateAction } from "react";

import type { StudioAutoColorHintRgba, StudioAutoColorHintSeed } from "../studio-auto-color-hints";
import type { StudioAutoColorCanvasSeedHit } from "../studio-auto-color-hints-canvas-seed";
import {
  createStudioAutoColorStrokeHintsState,
  ingestStudioAutoColorStrokeHints,
  resetStudioAutoColorStrokeHints,
} from "./studio-auto-color-stroke-hints";

export function useStudioAutoColorCanvasHints(input: {
  readonly scopeKey: string | undefined;
  readonly enabled: boolean;
  readonly color: StudioAutoColorHintRgba;
  readonly hit?: StudioAutoColorCanvasSeedHit | null;
  readonly hits?: readonly StudioAutoColorCanvasSeedHit[] | null;
  readonly onConsumed?: () => void;
}) {
  const { scopeKey, enabled, color, hit, hits: inputHits, onConsumed } = input;
  const [state, setState] = useState(createStudioAutoColorStrokeHintsState);
  const stateRef = useRef(state);
  const scopeRef = useRef({ key: scopeKey, enabled: enabled });
  useLayoutEffect(() => {
    const hits = inputHits?.length ? inputHits : hit ? [hit] : [];
    const scopeChanged = scopeRef.current.key !== scopeKey;
    const enabledChanged = scopeRef.current.enabled !== enabled;
    scopeRef.current = { key: scopeKey, enabled: enabled };
    let next = stateRef.current;
    if (scopeChanged || enabledChanged) next = resetStudioAutoColorStrokeHints(next, hits, scopeChanged);
    if (hits.length > 0 && enabled && !scopeChanged && !enabledChanged) {
      next = ingestStudioAutoColorStrokeHints(next, hits, color);
    }
    if (next !== stateRef.current) {
      stateRef.current = next;
      setState(next);
    }
    if (hits.length > 0) onConsumed?.();
  }, [scopeKey, enabled, hit, inputHits, color, onConsumed]);
  const setSeeds = useCallback((value: SetStateAction<StudioAutoColorHintSeed[]>) => {
    const previous = stateRef.current;
    const current = previous.pending ? previous.seeds.filter(seed => seed.id !== previous.pending?.id) : previous.seeds;
    const seeds = typeof value === "function" ? value(current) : value;
    if (seeds === previous.seeds) return;
    const next = { ...resetStudioAutoColorStrokeHints(previous, [], false), seeds };
    stateRef.current = next;
    setState(next);
  }, []);
  const cancelPending = useCallback(() => {
    if (!stateRef.current.pending) return;
    const next = resetStudioAutoColorStrokeHints(stateRef.current, [], false);
    stateRef.current = next;
    setState(next);
  }, []);
  const getCurrent = useCallback(() => stateRef.current, []);
  return { seeds: state.seeds, setSeeds, revision: state.revision,
    completedRevision: state.completedRevision, pending: state.pending !== null, getCurrent, cancelPending };
}
