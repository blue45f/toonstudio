/**
 * TSCR/WAL is an optional accelerator, not the canonical document save.
 * Enable only when the web origin routes both /api/studio/strokes/tsh1 and
 * /v1/crdt/strokes/tsh1 to the authorized Rust service with a durable WAL.
 * Legacy Node and isolated previews deliberately make neither request.
 */
export function studioBinaryStrokeSyncEnabled(): boolean {
  return import.meta.env.VITE_STUDIO_TSH1_STROKE_SYNC_ENABLED === "true";
}
