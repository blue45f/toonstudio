import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import type { StudioAutoColorHintSeed } from "../studio-auto-color-hints";
import { encodeStudioAutoColorHintImageToPngDataUrl } from "../studio-auto-color-hints-image-source";
import type { StudioAutoColorLayerPairOutput } from "./studio-auto-color-layer-pair";
import {
  StudioAutoColorLatestController,
  type StudioAutoColorLatestState,
} from "./studio-auto-color-latest-controller";
import type { StudioAutoColorStrokeHintsState } from "./studio-auto-color-stroke-hints";
import type {
  StudioAutoColorWorkflowBasis,
  StudioAutoColorWorkflowOwnedReceipt,
  StudioAutoColorWorkflowPort,
  StudioAutoColorWorkflowPrepared,
  StudioAutoColorWorkflowRunner,
} from "./studio-auto-color-workflow-contract";
import { studioAutoColorWorkflowCopy as copy } from "./studio-auto-color-workflow-ui-copy";
import {
  studioAutoColorWorkflowRecipe,
  studioAutoColorWorkflowSelectionKey,
  studioAutoColorWorkflowSelectionReason,
  type StudioAutoColorWorkflowSelection,
} from "./studio-auto-color-workflow-selection";

interface WorkflowInput {
  readonly port?: StudioAutoColorWorkflowPort;
  readonly selection: StudioAutoColorWorkflowSelection;
  readonly onSelection: (selection: StudioAutoColorWorkflowSelection) => void;
  readonly getHints: () => StudioAutoColorStrokeHintsState;
  readonly externalSeeds?: readonly StudioAutoColorHintSeed[];
  readonly onRun?: StudioAutoColorWorkflowRunner;
  readonly onPrepared: (prepared: StudioAutoColorWorkflowPrepared) => void;
  readonly onDisarm: () => void;
}

function observe(input: WorkflowInput) {
  const port = input.port;
  const selection = input.selection;
  const hints = input.getHints();
  const source = port?.sourceOptions.find(option => option.id === selection.sourceLayerId);
  const character = selection.characterKind === "image"
    ? port?.sourceOptions.find(option => option.id === selection.characterLayerId) : undefined;
  const background = selection.splitBackground
    ? port?.sourceOptions.find(option => option.id === selection.backgroundLayerId) : undefined;
  return {
    scopeKey: port?.scopeKey, toolKey: port?.toolKey, selectedLayerId: port?.selectedLayerId,
    sourceId: selection.sourceLayerId, selectionKey: studioAutoColorWorkflowSelectionKey(selection),
    sourceContent: source?.contentKey, sourceGeometry: source?.geometryKey,
    characterContent: character?.contentKey, characterGeometry: character?.geometryKey,
    backgroundContent: background?.contentKey, backgroundGeometry: background?.geometryKey,
    seeds: selection.characterKind === "strokes" ? input.externalSeeds ?? hints.seeds : null,
    revision: selection.characterKind === "strokes" ? hints.revision : 0,
    completedRevision: selection.characterKind === "strokes" ? hints.completedRevision : 0,
    pending: selection.characterKind === "strokes" && hints.pending !== null,
  };
}
type Observation = ReturnType<typeof observe>;

function sameInput(left: Observation, right: Observation): boolean {
  return left.scopeKey === right.scopeKey && left.toolKey === right.toolKey
    && left.selectedLayerId === right.selectedLayerId && left.selectionKey === right.selectionKey
    && left.sourceContent === right.sourceContent && left.sourceGeometry === right.sourceGeometry
    && left.characterContent === right.characterContent && left.characterGeometry === right.characterGeometry
    && left.backgroundContent === right.backgroundContent && left.backgroundGeometry === right.backgroundGeometry
    && left.seeds === right.seeds && left.revision === right.revision && left.pending === right.pending;
}

interface Job {
  readonly mode: "plan" | "apply" | "automatic";
  readonly port: StudioAutoColorWorkflowPort;
  readonly basis: StudioAutoColorWorkflowBasis;
  readonly owned: StudioAutoColorWorkflowOwnedReceipt | null;
  readonly observation: Observation;
  readonly prepared?: StudioAutoColorWorkflowPrepared;
  readonly onRun?: StudioAutoColorWorkflowRunner;
}
interface Result {
  readonly prepared: StudioAutoColorWorkflowPrepared;
  readonly output: StudioAutoColorLayerPairOutput | null;
}
type Review = { readonly job: Job; readonly prepared: StudioAutoColorWorkflowPrepared };

async function prepareJob(job: Job, signal: AbortSignal): Promise<Result> {
  const prepared = job.prepared ?? await job.port.prepare(job.basis, signal, job.onRun);
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  if (job.mode === "plan") return { prepared, output: null };
  if (prepared.plan.status !== "ready") throw new Error(copy("failed"));
  if (prepared.plan.operations.length === 0 && prepared.backgroundStatus !== "separated") {
    return { prepared, output: null };
  }
  const { buildStudioAutoColorHintLayerPair } = await import("./studio-auto-color-layer-pair");
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  const pair = buildStudioAutoColorHintLayerPair(prepared.plan, prepared.sourceImage, prepared.backgroundSeeds);
  const output: StudioAutoColorLayerPairOutput = {
    baseDataUrl: encodeStudioAutoColorHintImageToPngDataUrl(pair.base),
    lineDataUrl: encodeStudioAutoColorHintImageToPngDataUrl(pair.line),
    ...(pair.background ? { backgroundDataUrl: encodeStudioAutoColorHintImageToPngDataUrl(pair.background) } : {}),
    width: pair.base.width, height: pair.base.height,
  };
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  return { prepared, output };
}

/** 문서 소유권은 host에 두고 완료 입력의 실행 순서와 화면 세션만 관리한다. */
export function useStudioAutoColorWorkflow(input: WorkflowInput) {
  const latest = useRef(input);
  const observed = useRef<Observation | null>(null);
  const owned = useRef<StudioAutoColorWorkflowOwnedReceipt | null>(null);
  const ownedSelectionKey = useRef<string | null>(null);
  const reviewRef = useRef<Review | null>(null);
  const controller = useRef<StudioAutoColorLatestController<Job, Result> | null>(null);
  const runSequence = useRef(0);
  const stateRef = useRef<StudioAutoColorLatestState>({ automatic: false, running: false, queued: false });
  const [state, setState] = useState(stateRef.current);
  const [review, setReview] = useState<Review | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [backgroundStatus, setBackgroundStatus] = useState<StudioAutoColorWorkflowPrepared["backgroundStatus"] | null>(null);
  const [hasOwned, setHasOwned] = useState(false);
  const [lastPrepared, setLastPrepared] = useState<Observation | null>(null);

  const clearReview = useCallback(() => {
    reviewRef.current = null;
    setReview(null);
  }, []);
  function invalidate(stop: boolean) {
    if (stop) controller.current?.cancel(); else controller.current?.invalidate();
    latest.current.port?.cancel();
    clearReview();
  }
  function request(mode: Job["mode"]): boolean {
    const current = latest.current;
    const port = current.port;
    const observation = observe(current);
    const reason = studioAutoColorWorkflowSelectionReason(current.selection, port);
    if (!port || reason || observation.pending) {
      setStatus(reason || copy(observation.pending ? "finishStroke" : "unavailable"));
      return false;
    }
    const hints = current.getHints();
    const recipe = studioAutoColorWorkflowRecipe(current.selection, current.externalSeeds ?? hints.seeds, hints.revision);
    const basis = port.begin(recipe, owned.current);
    if (!basis) { if (stateRef.current.automatic) invalidate(true); setStatus(copy("stopped")); return false; }
    const cached = reviewRef.current;
    if (mode === "apply" && (!cached || !sameInput(cached.job.observation, observation))) {
      setStatus(copy("unavailable"));
      return false;
    }
    const job: Job = { mode, port, observation, owned: owned.current, onRun: current.onRun,
      basis: mode === "apply" && cached ? cached.job.basis : basis,
      ...(mode === "apply" && cached ? { prepared: cached.prepared } : {}) };
    runSequence.current += 1;
    return controller.current?.submit(job, String(runSequence.current), mode === "automatic") ?? false;
  }

  useLayoutEffect(() => {
    const next = new StudioAutoColorLatestController<Job, Result>({
      prepare: prepareJob,
      isCurrent: job => sameInput(job.observation, observe(latest.current)),
      accept: (result, job, automatic) => {
        latest.current.onPrepared(result.prepared);
        setLastPrepared(job.observation);
        setBackgroundStatus(result.prepared.backgroundStatus);
        if (job.mode === "plan") {
          const nextReview = { job, prepared: result.prepared };
          reviewRef.current = nextReview;
          setReview(nextReview);
          setStatus(copy("planned"));
          return true;
        }
        clearReview();
        if (!result.output) { setStatus(copy("waiting")); return true; }
        const applied = job.port.apply(result.output, job.basis, job.owned, { automatic });
        if (!applied.ok) throw new Error(applied.reason);
        owned.current = applied.owned;
        ownedSelectionKey.current = job.observation.selectionKey;
        setHasOwned(true);
        setStatus(copy("applied"));
        return true;
      },
      onState: nextState => {
        const previous = stateRef.current;
        stateRef.current = nextState;
        if (previous.automatic !== nextState.automatic || previous.running !== nextState.running
          || previous.queued !== nextState.queued) setState(nextState);
      },
      onError: error => setStatus(error instanceof Error && error.message !== "studio-auto-color-result-changed"
        ? error.message : copy("stopped")),
    });
    controller.current = next;
    return () => {
      next.dispose();
      if (controller.current === next) controller.current = null;
      latest.current.port?.cancel();
      latest.current.onDisarm();
    };
  }, [clearReview]);

  useLayoutEffect(() => { latest.current = input; }, [input]);
  const reconcileInput = useEffectEvent((nextInput: WorkflowInput) => {
    const current = observe(nextInput);
    const previous = observed.current;
    observed.current = current;
    if (!nextInput.port || !previous) return;
    const sourceChanged = previous.scopeKey !== current.scopeKey || previous.sourceId !== current.sourceId;
    if (sourceChanged || previous.toolKey !== current.toolKey || previous.selectionKey !== current.selectionKey) {
      invalidate(true);
      if (sourceChanged) { owned.current = null; ownedSelectionKey.current = null; setHasOwned(false); }
      nextInput.onDisarm();
      setStatus(copy("stopped"));
      return;
    }
    const hints = nextInput.getHints();
    const recipe = studioAutoColorWorkflowRecipe(nextInput.selection, nextInput.externalSeeds ?? hints.seeds, hints.revision);
    const basis = nextInput.port.begin(recipe, owned.current);
    // A successful application can publish UI state before the same document commit
    // reaches this port. A real input change is still rejected, as is any newer
    // projection whose ownership snapshot no longer matches.
    const ownProjectionPending = owned.current !== null
      && nextInput.port.isOwnCommitProjectionPending?.(owned.current) === true;
    if (!basis && ownProjectionPending && sameInput(previous, current)) return;
    if (!basis && (owned.current || stateRef.current.automatic || stateRef.current.running || reviewRef.current)) {
      invalidate(true);
      nextInput.onDisarm();
      setStatus(copy("stopped"));
      return;
    }
    const geometryChanged = previous.sourceGeometry !== current.sourceGeometry
      || previous.characterGeometry !== current.characterGeometry || previous.backgroundGeometry !== current.backgroundGeometry;
    if (previous.sourceContent !== current.sourceContent || geometryChanged) {
      invalidate(true);
      nextInput.onDisarm();
      setStatus(copy("stopped"));
      return;
    }
    if (sameInput(previous, current)) return;
    invalidate(false);
    if (previous.selectedLayerId !== current.selectedLayerId) nextInput.onDisarm();
    const completed = current.completedRevision !== previous.completedRevision;
    const imageChanged = previous.characterContent !== current.characterContent || previous.backgroundContent !== current.backgroundContent;
    if (basis && stateRef.current.automatic && !current.pending && (completed || imageChanged)) request("automatic");
  });
  // The parent publishes the current document port in its layout effect. Reconcile
  // after that commit, not during the child layout pass while the port is empty.
  useEffect(() => reconcileInput(input), [input]);

  const currentObservation = observe(input);
  const unavailableReason = studioAutoColorWorkflowSelectionReason(input.selection, input.port);
  const needsManual = hasOwned && ownedSelectionKey.current !== studioAutoColorWorkflowSelectionKey(input.selection);
  return {
    ...state, status, backgroundStatus, hasOwned, unavailableReason,
    planIsCurrent: lastPrepared !== null && sameInput(lastPrepared, currentObservation),
    sameLineArt: lastPrepared !== null && lastPrepared.scopeKey === currentObservation.scopeKey
      && lastPrepared.sourceId === currentObservation.sourceId && lastPrepared.sourceContent === currentObservation.sourceContent
      && lastPrepared.sourceGeometry === currentObservation.sourceGeometry,
    automaticUnavailableReason: unavailableReason || (needsManual ? copy("manualRequired") : null),
    hasCurrentPlan: review !== null && sameInput(review.job.observation, currentObservation)
      && review.prepared.plan.status === "ready"
      && (review.prepared.plan.operations.length > 0 || review.prepared.backgroundStatus === "separated"),
    plan() { return request("plan"); },
    apply() { return request("apply"); },
    configure(selection: StudioAutoColorWorkflowSelection) {
      invalidate(true);
      input.onDisarm();
      if (selection.sourceLayerId !== input.selection.sourceLayerId) {
        if (selection.sourceLayerId && !input.port?.selectSource(selection.sourceLayerId)) {
          setStatus(copy("unavailable"));
          return;
        }
        owned.current = null;
        ownedSelectionKey.current = null;
        setHasOwned(false);
      }
      setBackgroundStatus(null);
      input.onSelection(selection);
    },
    selectSource() {
      invalidate(false);
      input.onDisarm();
      if (!input.port?.selectSource(input.selection.sourceLayerId, owned.current)) setStatus(copy("unavailable"));
    },
    setAutomatic(enabled: boolean) {
      if (!enabled) { invalidate(true); input.onDisarm(); setStatus(copy("automaticOff")); return; }
      if (unavailableReason || needsManual || currentObservation.pending) {
        setStatus(unavailableReason || copy(needsManual ? "manualRequired" : "finishStroke"));
        return;
      }
      const hints = input.getHints();
      if (!input.port?.begin(studioAutoColorWorkflowRecipe(input.selection, input.externalSeeds ?? hints.seeds, hints.revision), owned.current)) {
        setStatus(copy("stopped"));
        return;
      }
      observed.current = observe(input);
      controller.current?.setAutomatic(true);
      setStatus(copy("waiting"));
      // 켠 순간에는 계획과 선화 치수만 준비한다. 문서 적용은 이후 완료 입력만 수행한다.
      if (!reviewRef.current && !stateRef.current.running) request("plan");
    },
  };
}
