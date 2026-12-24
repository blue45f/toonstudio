import * as Y from "yjs";
import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { STUDIO_CRDT_RASTER_ROOT_NAMES } from "@toonstudio/contracts/studio-crdt-raster-document-contract";
import { asStudioCrdtDocumentHost } from "../live/studio-crdt-document-host";
import { isSameStudioCrdtJson } from "../live/studio-crdt-json-value";
import type { StudioCrdtDocument } from "../live/studio-crdt-document";
import type { PageState } from "../project/page-state";

/**
 * A committed REST restore is rehydration, not an editing command. If the
 * current live document would project a different scene, reload instead of
 * sending a second mutation or resetting the local scene to stale data.
 */
export function canRehydrateStudioServerRevision(
  pages: readonly PageState[],
  document: StudioCrdtDocument | null,
  runtime: { readonly offlineBranch?: { readonly status: { readonly pendingOperations: number } } | null } | null,
): boolean {
  if (!document) return !runtime;
  if (!runtime || (runtime.offlineBranch?.status.pendingOperations ?? 0) > 0) return false;
  const probe = new Y.Doc();
  try {
    const { doc } = asStudioCrdtDocumentHost(document);
    if (doc.store.pendingStructs || doc.store.pendingDs) return false;
    // Only the probe creates decoded roots. Empty browser-initialized raster
    // maps are not persisted data, whereas actual retained raster history is.
    Y.applyUpdate(probe, document.encodeStateAsUpdate());
    if (STUDIO_CRDT_RASTER_ROOT_NAMES.some(root => probe.share.has(root))) return false;
    const baseline = { pagesList: pages };
    return isSameStudioCrdtJson(materializeStudioAuthoringFromCrdt({ baseline, doc: probe }), baseline);
  } catch {
    return false;
  } finally {
    probe.destroy();
  }
}
