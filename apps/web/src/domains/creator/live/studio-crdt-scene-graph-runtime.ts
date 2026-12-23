import type { StudioOfflineBranchRuntime } from "../offline/branch-merge/studio-offline-branch-runtime";
import type { StudioCrdtAuthoritativeAckBarrierResult, StudioCrdtDraftProtectionBarrierResult } from "./studio-crdt-room-binding";

export type StudioCrdtAuthoritativeSaveBarrier = (
  timeoutMs?: number
) => Promise<StudioCrdtAuthoritativeAckBarrierResult>;

export interface StudioCrdtSceneGraphRuntime {
  offlineBranch?: StudioOfflineBranchRuntime | null;
  flushAndWaitForDelivery: (timeoutMs?: number) => Promise<void>;
  flushAndWaitForDraftProtection: (
    timeoutMs?: number
  ) => Promise<StudioCrdtDraftProtectionBarrierResult>;
  acknowledgeDraftProtection: (
    protectedUpdateIds: readonly string[]
  ) => Promise<void>;
  admitNativePageMutation: typeof import("./studio-crdt-frontier-reconciliation-binding").admitNativePageMutation;
  bindFrontierReconciliation: typeof import("./studio-crdt-frontier-reconciliation-binding").bindStudioCrdtFrontierReconciliation;
  publish: typeof import("./studio-crdt-scene-publisher").publishStudioCrdtSceneGraphDiff;
  assertRestorableRemovals?: typeof import("./studio-crdt-scene-publisher").assertStudioCrdtRestorableRemovals;
  reconcileHistory: typeof import( "./studio-crdt-history").reconcileStudioCrdtSceneGraphHistory;
  reconcilePages: typeof import("./studio-crdt-page-bridge").reconcileStudioCrdtSceneGraphPages;
  nextRasterLogicalClock: typeof import( "./studio-crdt-raster-ui-bridge").nextStudioRasterLogicalClock;
  planRasterDrawPromotion: typeof import( "./studio-crdt-raster-ui-bridge").planStudioRasterDrawPromotion;
  rasterDrawPromotionSourceMatches: typeof import( "./studio-crdt-raster-ui-bridge").studioRasterDrawPromotionSourceMatches;
  publishRasterHistoryTransition: typeof import( "./studio-crdt-raster-ui-bridge").publishStudioRasterHistoryTransition;
  sha256RasterSemanticParameters: typeof import( "./studio-crdt-raster-ui-bridge").sha256StudioRasterSemanticParameters;
}

