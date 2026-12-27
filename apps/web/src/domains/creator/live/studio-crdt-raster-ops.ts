/**
 * Compatibility facade for the browser creator domain.
 *
 * The semantic raster contract is shared with the NestJS API and therefore lives outside `src/`.
 */
export {
  STUDIO_RASTER_ASSET_MEDIA_TYPES, STUDIO_RASTER_CRDT_VERSION, STUDIO_RASTER_INTENTS, STUDIO_RASTER_KERNEL,
  STUDIO_RASTER_MAX_ASSET_BYTES, STUDIO_RASTER_MAX_DOCUMENT_REFERENCED_BYTES, STUDIO_RASTER_MAX_OPERATIONS,
  STUDIO_RASTER_MAX_OPERATION_DESCRIPTOR_BYTES, STUDIO_RASTER_MAX_OPERATION_REFERENCED_BYTES,
  STUDIO_RASTER_MAX_PATCHES_PER_OPERATION, STUDIO_RASTER_MAX_SURFACE_DIMENSION,
  STUDIO_RASTER_MAX_SURFACE_TILES, STUDIO_RASTER_MAX_TILE_SIZE, STUDIO_RASTER_MAX_TOTAL_PATCHES,
  STUDIO_RASTER_MAX_UNDO_OPERATIONS, STUDIO_RASTER_MIN_TILE_SIZE, assertStudioRasterAssetReference,
  assertStudioRasterOperation, assertStudioRasterOperationLog, assertStudioRasterSurfaceSpec,
  compareStudioRasterEventOrder, compareStudioRasterOperations, createStudioRasterOperationLog,
  mergeStudioRasterOperationLogs, replayStudioRasterOperationLog, studioRasterUndoneOperationIds,
} from "../../../shared/lib/studio-crdt-raster-ops";
export type {
  StudioRasterAssetMediaType, StudioRasterAssetReference, StudioRasterCompositeEffect,
  StudioRasterEventOrder, StudioRasterIntent, StudioRasterOperation, StudioRasterOperationLog,
  StudioRasterReplaceEffect, StudioRasterReplayAdapter, StudioRasterReplayResult, StudioRasterReplayStep,
  StudioRasterReplayTile, StudioRasterSurfaceSpec, StudioRasterTileEffect, StudioRasterTilePatch,
  StudioRasterTileRegion, StudioRasterUndoAcknowledgement, StudioRasterUndoOperation,
} from "../../../shared/lib/studio-crdt-raster-ops";
