import { STUDIO_DRY_MEDIA_UNION_COMPOSABLE_PROGRAM_DIGEST } from "./studio-brush-dynamics";

export const STUDIO_DRY_MEDIA_UNION_CONTINUATION_PROTOCOL_VERSION = 1 as const;
export const STUDIO_DRY_MEDIA_UNION_CONTINUATION_PAGE_TARGET_BYTES = 1024 * 1024;
export const STUDIO_DRY_MEDIA_UNION_CONTINUATION_MAX_GROUP_BYTES =
  STUDIO_DRY_MEDIA_UNION_CONTINUATION_PAGE_TARGET_BYTES;
export const STUDIO_DRY_MEDIA_UNION_CONTINUATION_MAX_INFLIGHT_BYTES = 2 * 1024 * 1024;
export const STUDIO_DRY_MEDIA_UNION_CONTINUATION_MAX_PACKED_BYTE_LENGTH =
  STUDIO_DRY_MEDIA_UNION_CONTINUATION_MAX_INFLIGHT_BYTES;
export const STUDIO_DRY_MEDIA_UNION_CONTINUATION_MAX_PAGE_COUNT = 2;
export const STUDIO_DRY_MEDIA_UNION_CONTINUATION_MAX_GROUP_COUNT = 4_096;
export const STUDIO_DRY_MEDIA_UNION_CONTINUATION_TILE_SIZE = 128;
export const STUDIO_DRY_MEDIA_UNION_CONTINUATION_PAGE_HEADER_BYTES = 128;
export const STUDIO_DRY_MEDIA_UNION_CONTINUATION_PAGE_MAGIC = "TSDRYPG1";

export interface StudioDryMediaUnionContinuationPage {
  readonly contract: "studio-dry-media-union-contour-page-v1";
  readonly version: 1;
  readonly pageIndex: number;
  readonly firstGroupIndex: number;
  readonly byteLength: number;
  /** One transferable slab; all typed views below are exact non-overlapping windows into it. */
  readonly buffer: ArrayBuffer;
  readonly stationIndexes: Uint32Array;
  readonly groupEntryIndexes: Uint32Array;
  /** Contour offsets for every group plus one terminal offset. */
  readonly groupContourOffsets: Uint32Array;
  /** Coordinate-scalar offsets for every contour plus one terminal offset. */
  readonly contourCoordinateOffsets: Uint32Array;
  readonly coordinates: Float64Array;
  /** document-space minX/minY/maxX/maxY for every group. */
  readonly groupBounds: Float64Array;
}

export type StudioDryMediaUnionContinuationPackResult =
  | Readonly<{
      status: "packed";
      pages: readonly StudioDryMediaUnionContinuationPage[];
      startCursor: StudioDryMediaUnionContinuationPackCursor;
      nextCursor: StudioDryMediaUnionContinuationPackCursor | null;
      inputComplete: boolean;
      groupCount: number;
      contourCount: number;
      coordinateCount: number;
      /** Exact sum of the unique ArrayBuffer allocations backing `pages`. */
      physicalBufferByteLength: number;
      /** Compatibility aliases; these are exact physical bytes, not target-size estimates. */
      logicalByteLength: number;
      slabCapacityByteLength: number;
      fragmentationByteLength: number;
    }>
  | Readonly<{
      status: "rejected";
      reason:
        | "invalid-cursor"
        | "invalid-program"
        | "invalid-group"
        | "group-too-large";
    }>;

export interface StudioDryMediaUnionContinuationPackCursor {
  readonly contract: "studio-dry-media-union-pack-cursor-v1";
  readonly version: 1;
  /** Source mark and causal-group positions for the next bounded call. */
  readonly entryIndex: number;
  readonly groupIndex: number;
  /** Persistent page/group authority indexes for the next page. */
  readonly nextPageIndex: number;
  readonly nextGlobalGroupIndex: number;
}

export interface PendingGroup {
  readonly stationIndex: number;
  readonly entryIndex: number;
  readonly polygons: readonly (readonly number[])[];
  readonly minimumX: number;
  readonly minimumY: number;
  readonly maximumX: number;
  readonly maximumY: number;
  readonly individualPageByteLength: number;
}

type PendingGroupSnapshotResult = PendingGroup | "invalid-group" | "group-too-large";

const MISSING_DATA_PROPERTY = Symbol("studio-dry-media-union/missing-data-property");

export function ownDataValue(value: object, key: PropertyKey): unknown | typeof MISSING_DATA_PROPERTY {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor && "value" in descriptor ? descriptor.value : MISSING_DATA_PROPERTY;
  } catch {
    return MISSING_DATA_PROPERTY;
  }
}

export function arrayLength(value: unknown): number | null {
  if (!Array.isArray(value)) return null;
  const length = ownDataValue(value, "length");
  return Number.isSafeInteger(length) && (length as number) >= 0
    ? length as number
    : null;
}

export function safeUint32(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

export function snapshotGroup(
  value: unknown,
  entryIndex: number,
): PendingGroupSnapshotResult {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return "invalid-group";
  }
  const stationIndex = ownDataValue(value, "stationIndex");
  const rawPolygons = ownDataValue(value, "polygons");
  const polygonCount = arrayLength(rawPolygons);
  if (
    !safeUint32(stationIndex as number)
    || !safeUint32(entryIndex)
    || polygonCount === null
    || polygonCount === 0
  ) return "invalid-group";
  const polygons: number[][] = [];
  let contourCount = 0;
  let coordinateCount = 0;
  let minimumX = Number.POSITIVE_INFINITY;
  let minimumY = Number.POSITIVE_INFINITY;
  let maximumX = Number.NEGATIVE_INFINITY;
  let maximumY = Number.NEGATIVE_INFINITY;
  for (let polygonIndex = 0; polygonIndex < polygonCount; polygonIndex += 1) {
    const rawPolygon = ownDataValue(rawPolygons as object, String(polygonIndex));
    const scalarCount = arrayLength(rawPolygon);
    if (scalarCount === null || scalarCount < 6 || scalarCount % 2 !== 0) {
      return "invalid-group";
    }
    const polygon: number[] = [];
    contourCount += 1;
    coordinateCount += scalarCount;
    const prospectivePageByteLength = pageByteLength(1, contourCount, coordinateCount);
    if (!Number.isSafeInteger(prospectivePageByteLength)) return "invalid-group";
    if (prospectivePageByteLength > STUDIO_DRY_MEDIA_UNION_CONTINUATION_MAX_GROUP_BYTES) {
      return "group-too-large";
    }
    for (let index = 0; index < scalarCount; index += 2) {
      const x = ownDataValue(rawPolygon as object, String(index));
      const y = ownDataValue(rawPolygon as object, String(index + 1));
      if (typeof x !== "number" || typeof y !== "number") return "invalid-group";
      if (!Number.isFinite(x) || !Number.isFinite(y)) return "invalid-group";
      polygon.push(x, y);
      minimumX = Math.min(minimumX, x);
      minimumY = Math.min(minimumY, y);
      maximumX = Math.max(maximumX, x);
      maximumY = Math.max(maximumY, y);
    }
    polygons.push(polygon);
  }
  if (!(maximumX > minimumX) || !(maximumY > minimumY)) return "invalid-group";
  const individualPageByteLength = pageByteLength(1, contourCount, coordinateCount);
  if (!Number.isSafeInteger(individualPageByteLength)) return "invalid-group";
  return {
    stationIndex: stationIndex as number,
    entryIndex,
    polygons,
    minimumX,
    minimumY,
    maximumX,
    maximumY,
    individualPageByteLength,
  };
}

export function pageByteLength(
  groupCount: number,
  contourCount: number,
  coordinateCount: number,
): number {
  const uint32Bytes = groupCount * Uint32Array.BYTES_PER_ELEMENT * 2
    + (groupCount + 1) * Uint32Array.BYTES_PER_ELEMENT
    + (contourCount + 1) * Uint32Array.BYTES_PER_ELEMENT;
  const alignedUint32Bytes = Math.ceil(uint32Bytes / Float64Array.BYTES_PER_ELEMENT)
    * Float64Array.BYTES_PER_ELEMENT;
  return STUDIO_DRY_MEDIA_UNION_CONTINUATION_PAGE_HEADER_BYTES
    + alignedUint32Bytes
    + coordinateCount * Float64Array.BYTES_PER_ELEMENT
    + groupCount * 4 * Float64Array.BYTES_PER_ELEMENT;
}

export function buildPage(
  groups: readonly PendingGroup[],
  pageIndex: number,
  firstGroupIndex: number,
): StudioDryMediaUnionContinuationPage {
  const contourCount = groups.reduce((sum, group) => sum + group.polygons.length, 0);
  const coordinateCount = groups.reduce((sum, group) => (
    sum + group.polygons.reduce((inner, polygon) => inner + polygon.length, 0)
  ), 0);
  const byteLength = pageByteLength(groups.length, contourCount, coordinateCount);
  const buffer = new ArrayBuffer(byteLength);
  const header = new Uint8Array(buffer, 0, STUDIO_DRY_MEDIA_UNION_CONTINUATION_PAGE_HEADER_BYTES);
  header.set(new TextEncoder().encode(STUDIO_DRY_MEDIA_UNION_CONTINUATION_PAGE_MAGIC), 0);
  header.set(new TextEncoder().encode(STUDIO_DRY_MEDIA_UNION_COMPOSABLE_PROGRAM_DIGEST), 32);
  const headerView = new DataView(buffer, 0, STUDIO_DRY_MEDIA_UNION_CONTINUATION_PAGE_HEADER_BYTES);
  headerView.setUint32(8, 1, true);
  headerView.setUint32(12, pageIndex, true);
  headerView.setUint32(16, firstGroupIndex, true);
  headerView.setUint32(20, groups.length, true);
  headerView.setUint32(24, contourCount, true);
  headerView.setUint32(28, coordinateCount, true);
  let byteOffset = STUDIO_DRY_MEDIA_UNION_CONTINUATION_PAGE_HEADER_BYTES;
  const stationIndexes = new Uint32Array(buffer, byteOffset, groups.length);
  byteOffset += stationIndexes.byteLength;
  const groupEntryIndexes = new Uint32Array(buffer, byteOffset, groups.length);
  byteOffset += groupEntryIndexes.byteLength;
  const groupContourOffsets = new Uint32Array(buffer, byteOffset, groups.length + 1);
  byteOffset += groupContourOffsets.byteLength;
  const contourCoordinateOffsets = new Uint32Array(buffer, byteOffset, contourCount + 1);
  byteOffset += contourCoordinateOffsets.byteLength;
  byteOffset = Math.ceil(byteOffset / Float64Array.BYTES_PER_ELEMENT)
    * Float64Array.BYTES_PER_ELEMENT;
  const coordinates = new Float64Array(buffer, byteOffset, coordinateCount);
  byteOffset += coordinates.byteLength;
  const groupBounds = new Float64Array(buffer, byteOffset, groups.length * 4);
  let contourOffset = 0;
  let coordinateOffset = 0;
  for (const [groupIndex, group] of groups.entries()) {
    stationIndexes[groupIndex] = group.stationIndex;
    groupEntryIndexes[groupIndex] = group.entryIndex;
    groupContourOffsets[groupIndex] = contourOffset;
    groupBounds[groupIndex * 4] = group.minimumX;
    groupBounds[groupIndex * 4 + 1] = group.minimumY;
    groupBounds[groupIndex * 4 + 2] = group.maximumX;
    groupBounds[groupIndex * 4 + 3] = group.maximumY;
    for (const polygon of group.polygons) {
      contourCoordinateOffsets[contourOffset] = coordinateOffset;
      coordinates.set(polygon, coordinateOffset);
      coordinateOffset += polygon.length;
      contourOffset += 1;
    }
  }
  groupContourOffsets[groups.length] = contourOffset;
  contourCoordinateOffsets[contourCount] = coordinateOffset;
  return Object.freeze({
    contract: "studio-dry-media-union-contour-page-v1" as const,
    version: 1 as const,
    pageIndex,
    firstGroupIndex,
    byteLength,
    buffer,
    stationIndexes,
    groupEntryIndexes,
    groupContourOffsets,
    contourCoordinateOffsets,
    coordinates,
    groupBounds,
  });
}
