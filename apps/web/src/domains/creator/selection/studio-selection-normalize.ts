import {
  SELECTION_FEATHER_RANGE,
  polygonAreaNorm,
  type PixelSelection,
  type SelPoint,
  type SelectionCombineMode,
  type SelectionSubpath,
} from "../studio-selection-tools";

export type PixelSelectionHistoryLimits = Readonly<{
  /** Total retained snapshots, including the current snapshot. */
  maxEntries: number;
  /** Deterministic retained-size budget (structural estimate, not JS heap sampling). */
  maxBytes: number;
  maxSubpathsPerSnapshot: number;
  maxPointsPerSubpath: number;
  maxPointsPerSnapshot: number;
}>;

export const DEFAULT_PIXEL_SELECTION_HISTORY_LIMITS: PixelSelectionHistoryLimits = Object.freeze({
  maxEntries: 64,
  maxBytes: 4 * 1024 * 1024,
  maxSubpathsPerSnapshot: 512,
  maxPointsPerSubpath: 65_536,
  maxPointsPerSnapshot: 131_072,
});

export const STUDIO_COLOR_RANGE_WORKER_MAX_SUBPATHS = DEFAULT_PIXEL_SELECTION_HISTORY_LIMITS.maxSubpathsPerSnapshot;
export const STUDIO_COLOR_RANGE_WORKER_MAX_POINTS_PER_SUBPATH = DEFAULT_PIXEL_SELECTION_HISTORY_LIMITS.maxPointsPerSubpath;
export const STUDIO_COLOR_RANGE_WORKER_MAX_POINTS = DEFAULT_PIXEL_SELECTION_HISTORY_LIMITS.maxPointsPerSnapshot;
export const STUDIO_COLOR_RANGE_WORKER_MAX_FEATHER_PX = 60;
export const STUDIO_COLOR_RANGE_WORKER_MAX_BRUSH_RADIUS = 4;
const STUDIO_COLOR_RANGE_WORKER_POINT_MIN = -0.25;
const STUDIO_COLOR_RANGE_WORKER_POINT_MAX = 1.25;

const MIN_HISTORY_ENTRIES = 2;
const MAX_HISTORY_ENTRIES = 256;
const MIN_HISTORY_BYTES = 32 * 1024;
const MAX_HISTORY_BYTES = 64 * 1024 * 1024;
const MAX_SUBPATHS_HARD = 512;
const MAX_POINTS_PER_SUBPATH_HARD = 65_536;
const MAX_POINTS_PER_SNAPSHOT_HARD = 131_072;
const SEL_POINT_MIN = -0.25;
const SEL_POINT_MAX = 1.25;
const MAX_BRUSH_RADIUS_NORM = 4;

const COMBINE_MODES: ReadonlySet<string> = new Set<SelectionCombineMode>([
  "add",
  "subtract",
  "intersect",
]);

export function clampInteger(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function plainRecord(value: unknown): Record<PropertyKey, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  try {
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null
      ? (value as Record<PropertyKey, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Read only own data properties; hostile accessors are treated as malformed instead of invoked. */
function dataProperty(record: Record<PropertyKey, unknown>, key: PropertyKey): unknown {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(record, key);
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function arrayDataItem(array: readonly unknown[], index: number): unknown {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(array, String(index));
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

export function normalizePixelSelectionHistoryLimits(
  input?: Partial<PixelSelectionHistoryLimits>,
): PixelSelectionHistoryLimits {
  const inputRecord = plainRecord(input);
  const maxEntries = clampInteger(
    inputRecord ? dataProperty(inputRecord, "maxEntries") : undefined,
    MIN_HISTORY_ENTRIES,
    MAX_HISTORY_ENTRIES,
    DEFAULT_PIXEL_SELECTION_HISTORY_LIMITS.maxEntries,
  );
  const maxBytes = clampInteger(
    inputRecord ? dataProperty(inputRecord, "maxBytes") : undefined,
    MIN_HISTORY_BYTES,
    MAX_HISTORY_BYTES,
    DEFAULT_PIXEL_SELECTION_HISTORY_LIMITS.maxBytes,
  );
  // Reserve enough space for snapshot/owner/selection metadata. The remaining structural budget
  // caps both path objects and points, so even a malicious snapshot fits as the current entry.
  const structuralBudget = Math.max(3_072, maxBytes - 4_096);
  const memoryBoundSubpaths = Math.max(1, Math.floor(structuralBudget / (128 + 48)));
  const maxSubpathsPerSnapshot = clampInteger(
    inputRecord ? dataProperty(inputRecord, "maxSubpathsPerSnapshot") : undefined,
    1,
    Math.min(MAX_SUBPATHS_HARD, memoryBoundSubpaths),
    Math.min(DEFAULT_PIXEL_SELECTION_HISTORY_LIMITS.maxSubpathsPerSnapshot, memoryBoundSubpaths),
  );
  const pointsBudget = Math.max(
    3,
    Math.floor((structuralBudget - maxSubpathsPerSnapshot * 128) / 48),
  );
  const maxPointsPerSnapshot = clampInteger(
    inputRecord ? dataProperty(inputRecord, "maxPointsPerSnapshot") : undefined,
    3,
    Math.min(MAX_POINTS_PER_SNAPSHOT_HARD, pointsBudget),
    Math.min(DEFAULT_PIXEL_SELECTION_HISTORY_LIMITS.maxPointsPerSnapshot, pointsBudget),
  );
  const maxPointsPerSubpath = clampInteger(
    inputRecord ? dataProperty(inputRecord, "maxPointsPerSubpath") : undefined,
    3,
    Math.min(MAX_POINTS_PER_SUBPATH_HARD, maxPointsPerSnapshot),
    Math.min(DEFAULT_PIXEL_SELECTION_HISTORY_LIMITS.maxPointsPerSubpath, maxPointsPerSnapshot),
  );
  return Object.freeze({
    maxEntries,
    maxBytes,
    maxSubpathsPerSnapshot,
    maxPointsPerSubpath,
    maxPointsPerSnapshot,
  });
}

function normalizedSampleIndexes(length: number, limit: number): number[] {
  if (length <= limit) return Array.from({ length }, (_, index) => index);
  if (limit <= 1) return [0];
  const indexes: number[] = [];
  for (let index = 0; index < limit; index += 1) {
    indexes.push(Math.floor((index * (length - 1)) / (limit - 1)));
  }
  return indexes;
}

function normalizePoint(value: unknown): SelPoint | null {
  const record = plainRecord(value);
  if (!record) return null;
  const rawX = dataProperty(record, "x");
  const rawY = dataProperty(record, "y");
  if (typeof rawX !== "number" || !Number.isFinite(rawX)) return null;
  if (typeof rawY !== "number" || !Number.isFinite(rawY)) return null;
  return Object.freeze({
    x: Math.max(SEL_POINT_MIN, Math.min(SEL_POINT_MAX, rawX)),
    y: Math.max(SEL_POINT_MIN, Math.min(SEL_POINT_MAX, rawY)),
  });
}

function normalizePoints(value: unknown, limit: number): SelPoint[] {
  if (!Array.isArray(value) || limit <= 0) return [];
  const points: SelPoint[] = [];
  for (const index of normalizedSampleIndexes(value.length, limit)) {
    const point = normalizePoint(arrayDataItem(value, index));
    if (point) points.push(point);
  }
  return points;
}

function sampledSubpathIndexes(length: number, limit: number): number[] {
  return normalizedSampleIndexes(length, limit);
}

/**
 * Deep-clone, clamp, cap, and freeze untrusted selection data.
 * `null`/`undefined` means a deliberate cleared selection. A malformed object becomes a safe empty
 * selection rather than inheriting attacker-controlled prototypes or accessors.
 */
export function normalizePixelSelection(
  value: unknown,
  inputLimits: Partial<PixelSelectionHistoryLimits> = DEFAULT_PIXEL_SELECTION_HISTORY_LIMITS,
): PixelSelection | null {
  if (value === null || value === undefined) return null;
  const record = plainRecord(value);
  if (!record) return null;
  const rawSubpaths = dataProperty(record, "subpaths");
  const rawInvert = dataProperty(record, "invert");
  const rawFeather = dataProperty(record, "featherPx");
  const limits = normalizePixelSelectionHistoryLimits(inputLimits);
  const subpaths: SelectionSubpath[] = [];
  let pointsRemaining = limits.maxPointsPerSnapshot;

  if (Array.isArray(rawSubpaths)) {
    for (const index of sampledSubpathIndexes(rawSubpaths.length, limits.maxSubpathsPerSnapshot)) {
      if (pointsRemaining <= 0) break;
      const rawSubpath = plainRecord(arrayDataItem(rawSubpaths, index));
      if (!rawSubpath) continue;
      const rawMode = dataProperty(rawSubpath, "mode");
      if (typeof rawMode !== "string" || !COMBINE_MODES.has(rawMode)) continue;
      const mode = rawMode as SelectionCombineMode;
      const kind = dataProperty(rawSubpath, "kind");
      const pathLimit = Math.min(limits.maxPointsPerSubpath, pointsRemaining);
      const points = normalizePoints(dataProperty(rawSubpath, "points"), pathLimit);
      if (kind === "brush") {
        const radius = clampFinite(dataProperty(rawSubpath, "radius"), 0, MAX_BRUSH_RADIUS_NORM, 0);
        if (points.length < 1 || radius <= 0) continue;
        const frozenPoints = Object.freeze(points.slice()) as unknown as SelPoint[];
        subpaths.push(Object.freeze({ mode, kind: "brush", points: frozenPoints, radius }));
        pointsRemaining -= points.length;
        continue;
      }
      if (kind !== undefined || points.length < 3 || polygonAreaNorm(points) <= 0) {
        continue;
      }
      const frozenPoints = Object.freeze(points.slice()) as unknown as SelPoint[];
      subpaths.push(Object.freeze({ mode, points: frozenPoints }));
      pointsRemaining -= points.length;
    }
  }

  const selection: PixelSelection = {
    subpaths: Object.freeze(subpaths.slice()) as unknown as SelectionSubpath[],
    featherPx: clampInteger(
      rawFeather,
      SELECTION_FEATHER_RANGE.min,
      SELECTION_FEATHER_RANGE.max,
      0,
    ),
    invert: typeof rawInvert === "boolean" ? rawInvert : false,
  };
  return Object.freeze(selection);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function isSelectionCombineMode(value: unknown): value is SelectionCombineMode {
  return value === "add" || value === "subtract" || value === "intersect";
}

function isBoundedSelectionPoint(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const { x, y } = value;
  return (
    typeof x === "number"
    && Number.isFinite(x)
    && x >= STUDIO_COLOR_RANGE_WORKER_POINT_MIN
    && x <= STUDIO_COLOR_RANGE_WORKER_POINT_MAX
    && typeof y === "number"
    && Number.isFinite(y)
    && y >= STUDIO_COLOR_RANGE_WORKER_POINT_MIN
    && y <= STUDIO_COLOR_RANGE_WORKER_POINT_MAX
  );
}

/**
 * Strictly validates clone data returned by the color-range Worker.
 *
 * This intentionally rejects instead of normalizing. Silently sampling or clamping a malformed
 * success response would turn a Worker/version fault into a different visible selection.
 */
export function isStudioColorRangeWorkerSelection(
  value: unknown,
): value is PixelSelection | null {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  const { subpaths, featherPx, invert } = value;
  if (
    !Array.isArray(subpaths)
    || subpaths.length > STUDIO_COLOR_RANGE_WORKER_MAX_SUBPATHS
    || typeof featherPx !== "number"
    || !Number.isFinite(featherPx)
    || featherPx < 0
    || featherPx > STUDIO_COLOR_RANGE_WORKER_MAX_FEATHER_PX
    || typeof invert !== "boolean"
  ) {
    return false;
  }

  let totalPoints = 0;
  for (const subpath of subpaths) {
    if (!isRecord(subpath) || !isSelectionCombineMode(subpath.mode)) return false;
    const points = subpath.points;
    if (
      !Array.isArray(points)
      || points.length > STUDIO_COLOR_RANGE_WORKER_MAX_POINTS_PER_SUBPATH
    ) {
      return false;
    }
    totalPoints += points.length;
    if (totalPoints > STUDIO_COLOR_RANGE_WORKER_MAX_POINTS) return false;
    if (!points.every(isBoundedSelectionPoint)) return false;

    if (subpath.kind === "brush") {
      if (
        points.length < 1
        || typeof subpath.radius !== "number"
        || !Number.isFinite(subpath.radius)
        || subpath.radius <= 0
        || subpath.radius > STUDIO_COLOR_RANGE_WORKER_MAX_BRUSH_RADIUS
      ) {
        return false;
      }
      continue;
    }
    if (subpath.kind !== undefined || points.length < 3) return false;
  }
  return true;
}
