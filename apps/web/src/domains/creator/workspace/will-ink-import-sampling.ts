/**
 * Bounded Catmull-Rom path sampling, width-stat splitting, and streaming replay
 * fingerprinting helpers for `will-v1-import-bridge.ts`.
 */

import { catmullRomPoint } from "./curve-smoothing";

import type { StudioWillV1Path } from "./will-v1-interchange";
import type { StudioWillV1OpcImportResult } from "./will-v1-opc-interchange";

const STUDIO_WILL_IMPORT_MAX_COORDINATE_MAGNITUDE = 10_000_000;

export type StudioWillV1ImportSkipReason =
  | "coordinate-outside-studio-safe-range"
  | "sample-budget-exceeded";

export interface SampledPath {
  readonly points: readonly number[];
  readonly widths: readonly number[];
  readonly maximumWidth: number;
  readonly minimumWidth: number;
}

export type SampledPathAttempt =
  | Readonly<{ kind: "sampled"; sampled: SampledPath }>
  | Readonly<{ kind: "coordinate-invalid" }>
  | Readonly<{ kind: "sample-budget-exceeded" }>;

interface StableHashState {
  first: number;
  second: number;
}

function stableHashState(): StableHashState {
  return {
    first: 0x811c9dc5,
    second: 0x9e3779b9,
  };
}

function updateStableHashByte(state: StableHashState, byte: number): void {
  state.first = Math.imul(state.first ^ byte, 0x01000193) >>> 0;
  state.second = Math.imul(state.second ^ byte, 0x85ebca6b) >>> 0;
}

function updateStableHashText(state: StableHashState, value: string): void {
  for (const byte of new TextEncoder().encode(value)) updateStableHashByte(state, byte);
  updateStableHashByte(state, 0xff);
}

const stableNumberBuffer = new ArrayBuffer(8);
const stableNumberView = new DataView(stableNumberBuffer);

function updateStableHashNumber(state: StableHashState, value: number): void {
  stableNumberView.setFloat64(0, value, true);
  for (let index = 0; index < 8; index += 1) {
    updateStableHashByte(state, stableNumberView.getUint8(index));
  }
}

function finishStableHash(state: StableHashState): string {
  return `${state.first.toString(16).padStart(8, "0")}${state.second.toString(16).padStart(8, "0")}`;
}

/**
 * Allocation-bounded replay identity, not a cryptographic integrity digest. The strict Worker owns
 * archive integrity; this streaming hash only keeps imported element IDs deterministic without
 * JSON-stringifying up to one million points on the main thread.
 */
export function stablePathFingerprint(path: StudioWillV1Path): string {
  const state = stableHashState();
  updateStableHashNumber(state, path.startParameter);
  updateStableHashNumber(state, path.endParameter);
  updateStableHashNumber(state, path.decimalPrecision);
  updateStableHashNumber(state, path.segmentCount);
  for (const point of path.points) {
    updateStableHashNumber(state, point.x);
    updateStableHashNumber(state, point.y);
  }
  updateStableHashByte(state, 0xfe);
  for (const width of path.strokeWidths) updateStableHashNumber(state, width);
  updateStableHashByte(state, path.strokeColor.r);
  updateStableHashByte(state, path.strokeColor.g);
  updateStableHashByte(state, path.strokeColor.b);
  updateStableHashByte(state, path.strokeColor.a);
  return finishStableHash(state);
}

export function stableSkippedPathFingerprint(
  path: StudioWillV1Path,
  reason: StudioWillV1ImportSkipReason,
): string {
  const state = stableHashState();
  updateStableHashText(state, "skipped");
  updateStableHashText(state, reason);
  updateStableHashNumber(state, path.points.length);
  updateStableHashNumber(state, path.strokeWidths.length);
  updateStableHashNumber(state, path.startParameter);
  updateStableHashNumber(state, path.endParameter);
  updateStableHashNumber(state, path.decimalPrecision);
  updateStableHashNumber(state, path.segmentCount);
  updateStableHashByte(state, path.strokeColor.r);
  updateStableHashByte(state, path.strokeColor.g);
  updateStableHashByte(state, path.strokeColor.b);
  updateStableHashByte(state, path.strokeColor.a);
  return `skipped:${finishStableHash(state)}`;
}

export function stableDocumentFingerprint(
  result: StudioWillV1OpcImportResult,
  pathFingerprints: readonly string[],
): `willfp:${string}` {
  const state = stableHashState();
  updateStableHashText(state, result.assurance.profile);
  updateStableHashNumber(state, result.width);
  updateStableHashNumber(state, result.height);
  updateStableHashText(state, result.title);
  updateStableHashText(state, result.createdAt);
  updateStableHashText(state, result.application);
  updateStableHashText(state, result.applicationVersion);
  for (const pathFingerprint of pathFingerprints) {
    updateStableHashText(state, pathFingerprint);
  }
  return `willfp:${finishStableHash(state)}`;
}

function sameSample(
  points: readonly number[],
  widths: readonly number[],
  x: number,
  y: number,
  width: number,
): boolean {
  const pointOffset = points.length - 2;
  return (
    pointOffset >= 0
    && points[pointOffset] === x
    && points[pointOffset + 1] === y
    && widths.at(-1) === width
  );
}

function sampledPathWithStats(points: number[], widths: number[]): SampledPath {
  let maximumWidth = 0;
  let minimumWidth = Number.POSITIVE_INFINITY;
  for (const width of widths) {
    maximumWidth = Math.max(maximumWidth, width);
    minimumWidth = Math.min(minimumWidth, width);
  }
  return Object.freeze({
    points: Object.freeze(points),
    widths: Object.freeze(widths),
    maximumWidth,
    minimumWidth,
  });
}

export function sampledPath(
  path: StudioWillV1Path,
  scale: number,
  maximumSamples: number,
): SampledPathAttempt {
  const points: number[] = [];
  const widths: number[] = [];
  const lastSegment = path.segmentCount - 1;
  for (let segment = 0; segment < path.segmentCount; segment += 1) {
    const firstT = segment === 0 ? path.startParameter : 0;
    const lastT = segment === lastSegment ? path.endParameter : 1;
    if (firstT > lastT) return Object.freeze({ kind: "coordinate-invalid" });
    const tValues = firstT === lastT
      ? [firstT]
      : [firstT, firstT + (lastT - firstT) / 2, lastT];
    const p0 = path.points[segment]!;
    const p1 = path.points[segment + 1]!;
    const p2 = path.points[segment + 2]!;
    const p3 = path.points[segment + 3]!;
    // WILL v1 explicitly repeats the final supplied width when the width stream is shorter than
    // the control-point stream. A common constant-width path therefore contains exactly one width.
    const lastWidthIndex = path.strokeWidths.length - 1;
    const widthStart = path.strokeWidths[Math.min(segment + 1, lastWidthIndex)]!;
    const widthEnd = path.strokeWidths[Math.min(segment + 2, lastWidthIndex)]!;
    for (const t of tValues) {
      const point = catmullRomPoint(p0, p1, p2, p3, t);
      const x = point.x * scale;
      const y = point.y * scale;
      const width = (widthStart + (widthEnd - widthStart) * t) * scale;
      if (
        !Number.isFinite(x)
        || !Number.isFinite(y)
        || !Number.isFinite(width)
        || width <= 0
        || Math.abs(x) > STUDIO_WILL_IMPORT_MAX_COORDINATE_MAGNITUDE
        || Math.abs(y) > STUDIO_WILL_IMPORT_MAX_COORDINATE_MAGNITUDE
      ) {
        return Object.freeze({ kind: "coordinate-invalid" });
      }
      if (!sameSample(points, widths, x, y, width)) {
        if (widths.length >= maximumSamples) {
          return Object.freeze({ kind: "sample-budget-exceeded" });
        }
        points.push(x, y);
        widths.push(width);
      }
    }
  }
  if (widths.length === 0) return Object.freeze({ kind: "coordinate-invalid" });
  if (widths.length === 1) {
    if (maximumSamples < 2) {
      return Object.freeze({ kind: "sample-budget-exceeded" });
    }
    points.push(points[0]!, points[1]!);
    widths.push(widths[0]!);
  }
  return Object.freeze({
    kind: "sampled",
    sampled: sampledPathWithStats(points, widths),
  });
}

export function toHexByte(value: number): string {
  return value.toString(16).padStart(2, "0");
}

export function splitSampledPath(
  sampled: SampledPath,
  maxSamplesPerElement: number,
): readonly SampledPath[] {
  const pointCount = sampled.widths.length;
  if (pointCount <= maxSamplesPerElement) {
    return Object.freeze([sampled]);
  }
  const chunks: SampledPath[] = [];
  let start = 0;
  while (start < pointCount) {
    const end = Math.min(pointCount, start + maxSamplesPerElement);
    const points = sampled.points.slice(start * 2, end * 2);
    const widths = sampled.widths.slice(start, end);
    if (widths.length === 1) {
      points.push(points[0]!, points[1]!);
      widths.push(widths[0]!);
    }
    chunks.push(sampledPathWithStats(points, widths));
    if (end >= pointCount) break;
    start = end - 1;
  }
  return Object.freeze(chunks);
}
