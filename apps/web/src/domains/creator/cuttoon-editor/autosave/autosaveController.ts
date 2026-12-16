import type { EditorTestTap } from "../runtime/testTap";
import { createStore, type Store } from "../state/createStore";
import {
  classifyAutosaveFailure,
  computeAutosaveRetryDelayMs,
  shouldScheduleRetry,
  type AutosaveRetryPolicyOptions,
} from "./retryPolicy";

export type AutosaveControllerPhase =
  | "idle"
  | "scheduled"
  | "saving"
  | "saved"
  | "backoff"
  | "error";

export interface AutosaveControllerState {
  readonly phase: AutosaveControllerPhase;
  readonly dirtyGeneration: number;
  readonly savedGeneration: number;
  readonly retryCount: number;
  readonly lastSavedAtMs: number | null;
  readonly lastFailureAtMs: number | null;
  readonly lastError: string | null;
}

export interface AutosaveReceipt {
  readonly authority: "opfs-journal" | "sqlite-fallback" | "tombstone";
  readonly savedAtMs: number;
  readonly generation: number;
}

export interface AutosaveControllerPorts {
  readonly isMounted: () => boolean;
  readonly isLeader: () => boolean;
  readonly getGeneration: () => number;
  readonly canPublishSnapshot: (scheduledGeneration: number) => boolean;
  readonly isMeaningfulContent: () => boolean;
  readonly hasExistingAuthority: () => boolean;
  readonly persistDurable: (generation: number) => Promise<AutosaveReceipt | null>;
  readonly writeEmptyTombstone: (generation: number) => Promise<AutosaveReceipt | null>;
  readonly onReceipt?: (receipt: AutosaveReceipt) => void;
  readonly onFailure?: (cause: unknown, retryable: boolean) => void;
  readonly debounceMs?: number;
  readonly retryPolicy?: AutosaveRetryPolicyOptions;
}

export interface AutosaveController {
  readonly store: Store<AutosaveControllerState>;
  readonly schedule: (options?: { readonly immediate?: boolean }) => void;
  readonly flushNow: () => Promise<AutosaveReceipt | null>;
  readonly noteSaved: (receipt: AutosaveReceipt) => void;
  readonly cancelPending: () => void;
  readonly dispose: () => void;
}

export function createAutosaveController(
  ports: AutosaveControllerPorts,
  tap?: EditorTestTap,
): AutosaveController {
  const store = createStore<AutosaveControllerState>({
    phase: "idle",
    dirtyGeneration: 0,
    savedGeneration: 0,
    retryCount: 0,
    lastSavedAtMs: null,
    lastFailureAtMs: null,
    lastError: null,
  });

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<AutosaveReceipt | null> | null = null;
  let disposed = false;

  function clearTimers(): void {
    if (debounceTimer !== null) {
      globalThis.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (retryTimer !== null) {
      globalThis.clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function noteSaved(receipt: AutosaveReceipt): void {
    store.setState((prev) => ({
      ...prev,
      phase: "saved",
      savedGeneration: Math.max(prev.savedGeneration, receipt.generation),
      retryCount: 0,
      lastSavedAtMs: receipt.savedAtMs,
      lastError: null,
    }));
    ports.onReceipt?.(receipt);
    tap?.emit("autosave", "autosave.saved", receipt);
  }

  async function executeSave(scheduledGeneration: number): Promise<AutosaveReceipt | null> {
    if (disposed || !ports.isMounted() || !ports.isLeader()) return null;
    if (!ports.canPublishSnapshot(scheduledGeneration)) {
      tap?.emit("autosave", "autosave.superseded", { scheduledGeneration });
      return null;
    }

    store.setState((prev) => ({ ...prev, phase: "saving", lastError: null }));
    try {
      const meaningful = ports.isMeaningfulContent();
      let receipt: AutosaveReceipt | null = null;
      if (meaningful) {
        receipt = await ports.persistDurable(scheduledGeneration);
      } else if (ports.hasExistingAuthority()) {
        receipt = await ports.writeEmptyTombstone(scheduledGeneration);
      } else {
        store.setState((prev) => ({ ...prev, phase: "idle" }));
        return null;
      }

      if (disposed || !ports.isMounted() || !ports.canPublishSnapshot(scheduledGeneration)) {
        tap?.emit("autosave", "autosave.receipt.ignored", { scheduledGeneration });
        return null;
      }
      if (receipt) {
        noteSaved(receipt);
      }
      return receipt;
    } catch (cause) {
      return handleFailure(cause, scheduledGeneration);
    }
  }

  function handleFailure(cause: unknown, scheduledGeneration: number): null {
    const kind = classifyAutosaveFailure(cause);
    if (kind === "superseded" || disposed || !ports.isMounted()) {
      tap?.emit("autosave", "autosave.failure.superseded", { scheduledGeneration });
      return null;
    }
    const currentRetry = store.getState().retryCount;
    const maxAttempts = ports.retryPolicy?.maxAttempts ?? 4;
    const retryable = shouldScheduleRetry(kind, currentRetry, maxAttempts);
    const delayMs = retryable
      ? computeAutosaveRetryDelayMs(currentRetry, ports.retryPolicy)
      : null;

    store.setState((prev) => ({
      ...prev,
      phase: delayMs !== null ? "backoff" : "error",
      retryCount: currentRetry + 1,
      lastFailureAtMs: Date.now(),
      lastError: cause instanceof Error ? cause.message : String(cause),
    }));
    ports.onFailure?.(cause, delayMs !== null);
    tap?.emit("autosave", "autosave.failure", { kind, retryable, delayMs });

    if (delayMs !== null) {
      retryTimer = globalThis.setTimeout(() => {
        retryTimer = null;
        if (!disposed) {
          void flushNow();
        }
      }, delayMs);
    }
    return null;
  }

  async function flushNow(): Promise<AutosaveReceipt | null> {
    clearTimers();
    if (disposed || !ports.isMounted() || !ports.isLeader()) return null;
    if (inFlight) return inFlight;
    const generation = ports.getGeneration();
    const run = executeSave(generation).finally(() => {
      if (inFlight === run) inFlight = null;
    });
    inFlight = run;
    return run;
  }

  function schedule(options: { readonly immediate?: boolean } = {}): void {
    if (disposed || !ports.isMounted() || !ports.isLeader()) return;
    clearTimers();
    const generation = ports.getGeneration();
    store.setState((prev) => ({
      ...prev,
      phase: "scheduled",
      dirtyGeneration: Math.max(prev.dirtyGeneration, generation),
    }));
    const delay = options.immediate ? 0 : (ports.debounceMs ?? 1_500);
    debounceTimer = globalThis.setTimeout(() => {
      debounceTimer = null;
      void flushNow();
    }, delay);
    tap?.emit("autosave", "autosave.scheduled", { generation, delay });
  }

  function cancelPending(): void {
    clearTimers();
    store.setState((prev) => (prev.phase === "scheduled" || prev.phase === "backoff"
      ? { ...prev, phase: "idle" }
      : prev));
  }

  function dispose(): void {
    disposed = true;
    clearTimers();
  }

  return { store, schedule, flushNow, noteSaved, cancelPending, dispose };
}
