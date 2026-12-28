import type { StudioLocalDatabase } from "./local-database";

export interface StudioLocalDatabaseReadyGeneration {
  readonly database: StudioLocalDatabase;
  readonly isCurrent: () => boolean;
}

type ReadyListener = (generation: StudioLocalDatabaseReadyGeneration) => void;
const listeners = new Set<ReadyListener>();
let ready: StudioLocalDatabaseReadyGeneration | null = null;

/** Observes only an already-open, still-current generation. Never opens or resets SQLite. */
export function readStudioLocalDatabaseReadyGeneration(): StudioLocalDatabaseReadyGeneration | null {
  return ready?.isCurrent() ? ready : null;
}

export function subscribeStudioLocalDatabaseReady(listener: ReadyListener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The runtime is the sole product publisher, after its current opening resolves successfully. */
export function publishStudioLocalDatabaseReadyGeneration(generation: StudioLocalDatabaseReadyGeneration): void {
  if (!generation.isCurrent() || ready === generation) return;
  ready = generation;
  for (const listener of [...listeners]) {
    try { listener(generation); } catch { /* An observer must not change the database opening outcome. */ }
  }
}

/** Release a closed/replaced generation without affecting a healthy current one. */
export function forgetClosedStudioLocalDatabaseGeneration(): void {
  if (ready && !ready.isCurrent()) ready = null;
}
