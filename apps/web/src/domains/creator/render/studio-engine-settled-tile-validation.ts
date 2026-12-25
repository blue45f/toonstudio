/**
 * Boundary constants and request/metadata/snapshot/worker validation helpers for the settled tile
 * raster adapter.
 */

import {
  STUDIO_OFFSCREEN_RASTER_MAX_DIMENSION,
  STUDIO_OFFSCREEN_RASTER_MAX_JOB_KEY_CHARS,
  STUDIO_OFFSCREEN_RASTER_MAX_PIXELS,
  type StudioOffscreenRasterOutput,
} from "../workspace/offscreen-raster-worker-protocol";

import {
  STUDIO_ENGINE_SETTLED_TILE_RASTER_VERSION,
  type StudioEngineSettledTileAuthorityBoundary,
  type StudioEngineSettledTileRasterRequest,
  type StudioEngineSettledTileRevision,
} from "./studio-engine-settled-tile-raster-contract";
import {
  STUDIO_ENGINE_TILE_AUTHORITY_VERSION,
  STUDIO_ENGINE_TILE_ENCODING,
  studioEngineRgba16FloatTileDigest,
  type StudioEngineTileDeviceLossReplaySource,
  type StudioEngineTileReadResult,
} from "./studio-engine-tile-authority";

import type { StudioOffscreenRasterRunResult } from "../workspace/offscreen-raster-worker-client";

export const MAX_AUTHORITY_LAYERS = 4_096;
export const MAX_AUTHORITY_TILES = 262_144;
export const MAX_DIGEST_CHARACTERS = 512;
export const HALF_FLOAT_CHANNELS = 4;
export const HALF_FLOAT_BYTES = 2;
export const PIXEL_DOMAIN_EPSILON = 2 / 1_024;

export interface ValidatedAuthorityMetadata {
  readonly documentId: string;
  readonly documentWidth: number;
  readonly documentHeight: number;
  readonly tileSize: number;
  readonly tileByteLength: number;
  readonly shardBytes: bigint;
  readonly tileColumns: number;
  readonly tileRows: number;
  readonly tilesPerLayer: bigint;
}

export interface ValidatedSnapshot {
  readonly source: StudioEngineTileDeviceLossReplaySource;
  readonly metadata: ValidatedAuthorityMetadata;
  readonly layers: readonly Readonly<{
    layerId: string;
    layerRevision: number;
  }>[];
  readonly tiles: readonly StudioEngineTileReadResult[];
}

export function positiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function nonNegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 160;
}

function validDigest(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= MAX_DIGEST_CHARACTERS;
}

function validOutput(output: unknown): output is StudioOffscreenRasterOutput {
  if (!output || typeof output !== "object") return false;
  const value = output as Record<string, unknown>;
  const keys = Object.keys(value).sort();
  if (value.kind === "pixels" || value.kind === "bitmap") {
    return keys.length === 1 && keys[0] === "kind";
  }
  if (value.kind !== "encoded") return false;
  if (
    value.mime !== "image/png"
    && value.mime !== "image/webp"
    && value.mime !== "image/jpeg"
  ) return false;
  const allowedKeys = "quality" in value
    ? ["kind", "mime", "quality"]
    : ["kind", "mime"];
  if (keys.length !== allowedKeys.length || keys.some((key, index) => key !== allowedKeys[index])) {
    return false;
  }
  if (!("quality" in value)) return true;
  return value.mime !== "image/png"
    && typeof value.quality === "number"
    && Number.isFinite(value.quality)
    && value.quality > 0
    && value.quality <= 1;
}

function validExpectedRevision(value: unknown): value is StudioEngineSettledTileRevision {
  if (!value || typeof value !== "object") return false;
  const revision = value as Record<string, unknown>;
  return Object.keys(revision).length === 5
    && revision.kind === "studio-engine-settled-tile-revision"
    && revision.version === STUDIO_ENGINE_SETTLED_TILE_RASTER_VERSION
    && validId(revision.documentId)
    && nonNegativeSafeInteger(revision.documentRevision)
    && validDigest(revision.journalHeadDigest);
}

export function validateSettledTileRequest(
  input: StudioEngineSettledTileRasterRequest,
): Readonly<{
  scale: number;
  background: string | null;
}> | null {
  const scale = input?.scale ?? 1;
  const background = input?.background ?? null;
  if (
    !input
    || typeof input.jobKey !== "string"
    || input.jobKey.length === 0
    || input.jobKey.length > STUDIO_OFFSCREEN_RASTER_MAX_JOB_KEY_CHARS
    || typeof scale !== "number"
    || !Number.isFinite(scale)
    || scale <= 0
    || (
      background !== null
      && (
        typeof background !== "string"
        || background.length === 0
        || background.length > 64
      )
    )
    || !validOutput(input.output)
    || (
      input.expectedRevision !== undefined
      && !validExpectedRevision(input.expectedRevision)
    )
  ) return null;
  return Object.freeze({ scale, background });
}

function validateMetadata(
  authority: StudioEngineSettledTileAuthorityBoundary,
): ValidatedAuthorityMetadata | null {
  try {
    if (
      !authority
      || !validId(authority.documentId)
      || !positiveSafeInteger(authority.documentWidth)
      || !positiveSafeInteger(authority.documentHeight)
      || !positiveSafeInteger(authority.tileSize)
      || !positiveSafeInteger(authority.tileByteLength)
      || typeof authority.shardBytes !== "bigint"
      || authority.shardBytes <= BigInt(0)
      || typeof authority.deviceLossReplaySource !== "function"
    ) return null;
    const expectedByteLength =
      authority.tileSize
      * authority.tileSize
      * HALF_FLOAT_CHANNELS
      * HALF_FLOAT_BYTES;
    if (
      !Number.isSafeInteger(expectedByteLength)
      || expectedByteLength !== authority.tileByteLength
    ) return null;
    const tileColumns = Math.ceil(authority.documentWidth / authority.tileSize);
    const tileRows = Math.ceil(authority.documentHeight / authority.tileSize);
    const tilesPerLayer = BigInt(tileColumns) * BigInt(tileRows);
    return Object.freeze({
      documentId: authority.documentId,
      documentWidth: authority.documentWidth,
      documentHeight: authority.documentHeight,
      tileSize: authority.tileSize,
      tileByteLength: authority.tileByteLength,
      shardBytes: authority.shardBytes,
      tileColumns,
      tileRows,
      tilesPerLayer,
    });
  } catch {
    return null;
  }
}

function compareTiles(left: StudioEngineTileReadResult, right: StudioEngineTileReadResult): number {
  return left.layerIndex - right.layerIndex
    || left.row - right.row
    || left.column - right.column;
}

export function validateSettledTileSnapshot(
  authority: StudioEngineSettledTileAuthorityBoundary,
  source: StudioEngineTileDeviceLossReplaySource,
): ValidatedSnapshot | null {
  const metadata = validateMetadata(authority);
  if (!metadata) return null;
  try {
    if (
      !source
      || source.kind !== "studio-engine-tile-device-loss-replay"
      || source.version !== STUDIO_ENGINE_TILE_AUTHORITY_VERSION
      || source.encoding !== STUDIO_ENGINE_TILE_ENCODING
      || source.documentId !== metadata.documentId
      || !nonNegativeSafeInteger(source.documentRevision)
      || !validDigest(source.journalHeadDigest)
      || !Array.isArray(source.layers)
      || source.layers.length === 0
      || source.layers.length > MAX_AUTHORITY_LAYERS
      || !Array.isArray(source.tiles)
      || source.tiles.length > MAX_AUTHORITY_TILES
    ) return null;

    const layerById = new Map<string, Readonly<{
      layerId: string;
      layerRevision: number;
      layerIndex: number;
    }>>();
    let revisionSum = 0;
    const layers = source.layers.map((layer, layerIndex) => {
      if (
        !layer
        || !validId(layer.layerId)
        || !nonNegativeSafeInteger(layer.layerRevision)
        || layerById.has(layer.layerId)
      ) throw new TypeError("invalid layer");
      const normalized = Object.freeze({
        layerId: layer.layerId,
        layerRevision: layer.layerRevision,
        layerIndex,
      });
      revisionSum += normalized.layerRevision;
      if (!Number.isSafeInteger(revisionSum)) throw new TypeError("invalid revision frontier");
      layerById.set(layer.layerId, normalized);
      return Object.freeze({
        layerId: normalized.layerId,
        layerRevision: normalized.layerRevision,
      });
    });
    if (revisionSum !== source.documentRevision) {
      throw new TypeError("invalid revision frontier");
    }

    const seen = new Set<string>();
    const tiles = source.tiles.map((tile) => {
      const layer = layerById.get(tile?.layerId);
      if (
        !tile
        || !layer
        || tile.layerIndex !== layer.layerIndex
        || !nonNegativeSafeInteger(tile.column)
        || !nonNegativeSafeInteger(tile.row)
        || tile.column >= metadata.tileColumns
        || tile.row >= metadata.tileRows
        || tile.tileId !== `${tile.column}:${tile.row}`
        || !positiveSafeInteger(tile.tileRevision)
        || tile.tileRevision > layer.layerRevision
        || tile.baseTileRevision !== Math.max(0, tile.tileRevision - 1)
        || tile.byteLength !== metadata.tileByteLength
        || !(tile.encoded instanceof ArrayBuffer)
        || tile.encoded.byteLength !== metadata.tileByteLength
        || !validDigest(tile.contentDigest)
      ) throw new TypeError("invalid tile");
      const key = `${tile.layerId}\u0000${tile.tileId}`;
      if (seen.has(key)) throw new TypeError("duplicate tile");
      seen.add(key);

      const tileInLayer =
        BigInt(tile.row) * BigInt(metadata.tileColumns) + BigInt(tile.column);
      const logicalTileIndex = BigInt(tile.layerIndex) * metadata.tilesPerLayer + tileInLayer;
      const logicalByteOffset = logicalTileIndex * BigInt(metadata.tileByteLength);
      if (
        tile.logicalTileIndex !== logicalTileIndex
        || tile.logicalByteOffset !== logicalByteOffset
        || tile.shardIndex !== logicalByteOffset / metadata.shardBytes
        || tile.shardByteOffset !== logicalByteOffset % metadata.shardBytes
        || studioEngineRgba16FloatTileDigest(tile.encoded) !== tile.contentDigest
      ) throw new TypeError("invalid tile provenance");
      return tile;
    }).sort(compareTiles);

    return Object.freeze({
      source,
      metadata,
      layers: Object.freeze(layers),
      tiles: Object.freeze(tiles),
    });
  } catch {
    return null;
  }
}

export function matchesExpectedRevision(
  source: StudioEngineTileDeviceLossReplaySource,
  expected: StudioEngineSettledTileRevision | undefined,
): boolean {
  return expected === undefined
    || (
      source.documentId === expected.documentId
      && source.documentRevision === expected.documentRevision
      && source.journalHeadDigest === expected.journalHeadDigest
    );
}

export function resolveSettledTileOutputDimensions(
  metadata: ValidatedAuthorityMetadata,
  scale: number,
): Readonly<{ width: number; height: number }> | null {
  const width = Math.round(metadata.documentWidth * scale);
  const height = Math.round(metadata.documentHeight * scale);
  const pixelCount = width * height;
  if (
    !positiveSafeInteger(width)
    || !positiveSafeInteger(height)
    || width > STUDIO_OFFSCREEN_RASTER_MAX_DIMENSION
    || height > STUDIO_OFFSCREEN_RASTER_MAX_DIMENSION
    || !Number.isSafeInteger(pixelCount)
    || pixelCount > STUDIO_OFFSCREEN_RASTER_MAX_PIXELS
  ) return null;
  return Object.freeze({ width, height });
}

export function validSettledTileWorkerSuccess(
  result: Extract<StudioOffscreenRasterRunResult, { ok: true }>,
  output: StudioOffscreenRasterOutput,
  width: number,
  height: number,
): boolean {
  if (
    !positiveSafeInteger(result.runId)
    || result.width !== width
    || result.height !== height
    || result.payload.kind !== output.kind
  ) return false;
  const payload = result.payload;
  if (payload.kind === "pixels") {
    return payload.pixels instanceof ArrayBuffer
      && payload.pixels.byteLength === width * height * HALF_FLOAT_CHANNELS;
  }
  if (payload.kind === "bitmap") {
    return typeof payload.bitmap === "object" && payload.bitmap !== null;
  }
  return output.kind === "encoded"
    && payload.mime === output.mime
    && payload.blob instanceof Blob
    && payload.blob.size > 0;
}
