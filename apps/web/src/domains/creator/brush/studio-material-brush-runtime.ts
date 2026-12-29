import { mapBrushStudioMaterialInput } from "./stroke-sandbox/brush-studio-material-input";
import {
  createBrushStudioV6MaterialStroke,
  brushStudioV6MaterialMarksToSvg,
  renderBrushStudioV6MaterialMarks,
  type BrushStudioV6MaterialConfig,
} from "./stroke-sandbox/brush-studio-material-engine";

import type { StudioBrushEngineProgramSet } from "./studio-brush-engine-program-set";
import { studioBrushSymmetryTransforms, type StudioBrushSymmetrySpec } from "./studio-brush-symmetry";

export interface StudioMaterialBrushElement {
  readonly points: readonly number[];
  readonly pressures?: readonly number[];
  readonly tiltXs?: readonly number[];
  readonly tiltYs?: readonly number[];
  readonly twists?: readonly number[];
  readonly stroke: string;
  readonly strokeWidth: number;
  readonly opacity?: number;
  readonly brushEnginePrograms?: StudioBrushEngineProgramSet;
  readonly symmetry?: StudioBrushSymmetrySpec;
}

export function studioMaterialBrushConfig(element: StudioMaterialBrushElement): BrushStudioV6MaterialConfig | null {
  const material = element.brushEnginePrograms?.material;
  if (!material) return null;
  return {
    ...material,
    tuning: {
      ...material.tuning,
      size: Math.max(0.1, Math.min(240, element.strokeWidth)),
      primaryColor: /^#[\da-f]{6}$/iu.test(element.stroke) ? element.stroke : material.tuning.primaryColor,
      // Apply paint opacity per contact identically on Canvas and SVG.
      opacity: Math.max(0, Math.min(1, element.opacity ?? 1)),
    },
  };
}

type MaterialStroke = ReturnType<typeof createBrushStudioV6MaterialStroke>;
type MaterialSample = Parameters<MaterialStroke["push"]>[0];
export type StudioMaterialBrushMark = ReturnType<MaterialStroke["push"]>[number];

function sampleAt(element: StudioMaterialBrushElement, index: number, config: BrushStudioV6MaterialConfig): MaterialSample {
  return mapBrushStudioMaterialInput({
    x: element.points[index * 2]!, y: element.points[index * 2 + 1]!,
    pressure: element.pressures?.[index], tiltX: element.tiltXs?.[index],
    tiltY: element.tiltYs?.[index], twist: element.twists?.[index],
  }, config.input);
}

const MATERIAL_KEY_CACHE = new WeakMap<object, string>();
const symmetryKeyOf = (s?: StudioBrushSymmetrySpec): string => s ? `${s.type}|${s.centerX}|${s.centerY}|${s.radialCount ?? ""}` : "none";
function materialElementCacheKey(element: StudioMaterialBrushElement): string {
  const mat = element.brushEnginePrograms?.material;
  let matKey = "null";
  if (mat) {
    if (Object.isFrozen(mat)) { matKey = MATERIAL_KEY_CACHE.get(mat) ?? JSON.stringify(mat); MATERIAL_KEY_CACHE.set(mat, matKey); }
    else matKey = JSON.stringify(mat);
  }
  return `${matKey}|${element.strokeWidth}|${element.stroke}|${element.opacity ?? 1}|${symmetryKeyOf(element.symmetry)}`;
}
const sameSample = (a: MaterialSample, b: MaterialSample): boolean => a.x === b.x && a.y === b.y && a.pressure === b.pressure && a.tilt === b.tilt && a.twist === b.twist;

/** O(new samples) append path; authoritative corrections rebuild deterministically. */
export class StudioMaterialBrushPlanner {
  private stroke: MaterialStroke | null = null;
  private config: BrushStudioV6MaterialConfig | null = null;
  private source: BrushStudioV6MaterialConfig | undefined;
  private samples: MaterialSample[] = [];
  private width = 0;
  private color = "";
  private opacity = 1;
  private symmetryKey = "";

  append(element: StudioMaterialBrushElement, verifyPrefix = false): {
    readonly reset: boolean;
    readonly marks: readonly StudioMaterialBrushMark[];
  } {
    const marks: StudioMaterialBrushMark[] = [];
    const result = this.appendBatches(element, (batch) => marks.push(...batch), verifyPrefix);
    return { reset: result.reset, marks };
  }

  appendBatches(
    element: StudioMaterialBrushElement,
    visitor: StudioMaterialBrushBatchVisitor,
    verifyPrefix = false,
    onReset?: () => void,
  ): StudioMaterialBrushBatchStatistics & { readonly reset: boolean } {
    const count = Math.floor(element.points.length / 2);
    const symmetryKey = symmetryKeyOf(element.symmetry);
    let reset = !this.stroke || this.source !== element.brushEnginePrograms?.material
      || this.width !== element.strokeWidth || this.color !== element.stroke
      || this.opacity !== (element.opacity ?? 1)
      || this.symmetryKey !== symmetryKey
      || count < this.samples.length;
    if (!reset && this.config && this.samples.length) {
      const start = verifyPrefix || count === this.samples.length ? 0 : this.samples.length - 1;
      for (let i = start; i < this.samples.length; i += 1) {
        if (!sameSample(this.samples[i]!, sampleAt(element, i, this.config))) { reset = true; break; }
      }
    }
    if (reset) {
      onReset?.();
      this.config = studioMaterialBrushConfig(element);
      this.stroke = this.config ? createBrushStudioV6MaterialStroke(this.config) : null;
      this.source = element.brushEnginePrograms?.material;
      this.width = element.strokeWidth;
      this.color = element.stroke;
      this.opacity = element.opacity ?? 1;
      this.symmetryKey = symmetryKey;
      this.samples = [];
    }
    const statistics = emptyBatchStatistics();
    if (!this.config || !this.stroke) return { reset, ...statistics };
    for (let i = this.samples.length; i < count; i += 1) {
      const sample = sampleAt(element, i, this.config);
      if (!Number.isFinite(sample.x) || !Number.isFinite(sample.y)) break;
      visitMarkChunks(this.stroke.push(sample), visitor, statistics);
      this.samples.push(sample);
    }
    return { reset, ...statistics };
  }
}

export const STUDIO_MATERIAL_BRUSH_BATCH_MARKS = 1024;
export type StudioMaterialBrushBatchVisitor = (marks: readonly StudioMaterialBrushMark[]) => void;
export interface StudioMaterialBrushBatchStatistics {
  readonly totalMarks: number;
  readonly batches: number;
  readonly maxBatchMarks: number;
  /** Largest kernel result before subdivision; independent of whole-stroke contact count. */
  readonly maxGeneratedBatchMarks: number;
}
function emptyBatchStatistics() {
  return { totalMarks: 0, batches: 0, maxBatchMarks: 0, maxGeneratedBatchMarks: 0 };
}
function visitMarkChunks(
  marks: readonly StudioMaterialBrushMark[],
  visitor: StudioMaterialBrushBatchVisitor,
  statistics: ReturnType<typeof emptyBatchStatistics>,
): void {
  statistics.maxGeneratedBatchMarks = Math.max(statistics.maxGeneratedBatchMarks, marks.length);
  for (let offset = 0; offset < marks.length; offset += STUDIO_MATERIAL_BRUSH_BATCH_MARKS) {
    const batch = marks.length <= STUDIO_MATERIAL_BRUSH_BATCH_MARKS
      ? marks : marks.slice(offset, offset + STUDIO_MATERIAL_BRUSH_BATCH_MARKS);
    visitor(batch);
    statistics.totalMarks += batch.length;
    statistics.batches += 1;
    statistics.maxBatchMarks = Math.max(statistics.maxBatchMarks, batch.length);
  }
}

/** Whole-stroke replay owns only one kernel suffix; it never duplicates the input or retains contacts. */
export function visitStudioMaterialBrushBatches(
  element: StudioMaterialBrushElement,
  visitor: StudioMaterialBrushBatchVisitor,
): StudioMaterialBrushBatchStatistics {
  const statistics = emptyBatchStatistics();
  const config = studioMaterialBrushConfig(element);
  if (!config) return statistics;
  const stroke = createBrushStudioV6MaterialStroke(config);
  for (let index = 0; index < Math.floor(element.points.length / 2); index++) {
    const sample = sampleAt(element, index, config);
    if (!Number.isFinite(sample.x) || !Number.isFinite(sample.y)) break;
    visitMarkChunks(stroke.push(sample), visitor, statistics);
  }
  return statistics;
}

/** Convenience for short previews/tests only. Production replay/export use the bounded visitor. */
export function planStudioMaterialBrush(element: StudioMaterialBrushElement): readonly StudioMaterialBrushMark[] {
  const marks: StudioMaterialBrushMark[] = [];
  visitStudioMaterialBrushBatches(element, (batch) => marks.push(...batch));
  return marks;
}

/** Contact-major order is invariant to pointer batching, including overlaps between copies. */
function* materialSymmetryBatches(marks: readonly StudioMaterialBrushMark[], symmetry?: StudioBrushSymmetrySpec): Generator<readonly StudioMaterialBrushMark[]> {
  const transforms = studioBrushSymmetryTransforms(symmetry);
  if (transforms.length === 1) { yield marks; return; }
  let batch: StudioMaterialBrushMark[] = [];
  for (const mark of marks) for (const [index, transform] of transforms.entries()) {
    if (index === 0) batch.push(mark);
    else {
      const cos = Math.cos(mark.angle);
      const sin = Math.sin(mark.angle);
      batch.push({ ...mark,
        x: transform.a * mark.x + transform.c * mark.y + transform.e,
        y: transform.b * mark.x + transform.d * mark.y + transform.f,
        angle: Math.atan2(transform.b * cos + transform.d * sin, transform.a * cos + transform.c * sin),
      });
    }
    if (batch.length === STUDIO_MATERIAL_BRUSH_BATCH_MARKS) { yield batch; batch = []; }
  }
  if (batch.length) yield batch;
}

/** All local primitives are reflection symmetric; transforming their axis is exact. */
export function renderStudioMaterialBrushMarks(context: CanvasRenderingContext2D, marks: readonly StudioMaterialBrushMark[], symmetry?: StudioBrushSymmetrySpec): void {
  for (const batch of materialSymmetryBatches(marks, symmetry)) renderBrushStudioV6MaterialMarks(context, batch);
}

export function studioMaterialBrushMarksToSvg(
  marks: readonly StudioMaterialBrushMark[],
  symmetry?: StudioBrushSymmetrySpec,
  curves: "legacy-primitives" | "canvas-paths" = "legacy-primitives",
): string {
  const parts: string[] = [];
  for (const batch of materialSymmetryBatches(marks, symmetry)) parts.push(brushStudioV6MaterialMarksToSvg(batch, curves));
  return parts.join("");
}

/** Exact primitive bounds for raster-copy crops; particles and wet spread exceed nib width. */
const boundsFallbackCache = new WeakMap<readonly number[], { key: string; bounds: { x: number; y: number; width: number; height: number } | null }>();

function computeMaterialMarksBounds(
  marks: readonly StudioMaterialBrushMark[],
  transforms: readonly { readonly a: number; readonly b: number; readonly c: number; readonly d: number; readonly e: number; readonly f: number }[],
): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const transform of transforms) for (const mark of marks) {
  const x = transform.a * mark.x + transform.c * mark.y + transform.e, y = transform.b * mark.x + transform.d * mark.y + transform.f;
    const cos = Math.cos(mark.angle), sin = Math.sin(mark.angle), axisX = transform.a * cos + transform.c * sin, axisY = transform.b * cos + transform.d * sin;
    const rectangle = mark.shape === "rect" || mark.shape === "capsule", ring = mark.shape === "ring" ? Math.max(0.3, Math.min(mark.radiusX, mark.radiusY) * 0.2) / 2 : 0;
    const extentX = (rectangle ? Math.abs(axisX) * mark.radiusX + Math.abs(axisY) * mark.radiusY : Math.hypot(axisX * mark.radiusX, axisY * mark.radiusY)) + ring;
    const extentY = (rectangle ? Math.abs(axisY) * mark.radiusX + Math.abs(axisX) * mark.radiusY : Math.hypot(axisY * mark.radiusX, axisX * mark.radiusY)) + ring;
    minX = Math.min(minX, x - extentX); minY = Math.min(minY, y - extentY); maxX = Math.max(maxX, x + extentX); maxY = Math.max(maxY, y + extentY);
  }
  return { minX, minY, maxX, maxY };
}

export function studioMaterialBrushBounds(element: StudioMaterialBrushElement): { x: number; y: number; width: number; height: number } | null {
  const key = `${materialElementCacheKey(element)}|len=${element.points.length}`;
  const cachedBounds = materialRenderCache.peekBounds(element, key) ?? boundsFallbackCache.get(element.points);
  if (cachedBounds && cachedBounds.key === key) return cachedBounds.bounds;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const transforms = studioBrushSymmetryTransforms(element.symmetry);
  visitStudioMaterialBrushBatches(element, (marks) => {
    const b = computeMaterialMarksBounds(marks, transforms);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  });
  const result = Number.isFinite(minX) ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY } : null;
  boundsFallbackCache.set(element.points, { key, bounds: result });
  return result;
}

export const STUDIO_MATERIAL_BRUSH_CACHE_MARK_BUDGET = 262_144;
export const STUDIO_MATERIAL_BRUSH_CACHE_BYTE_BUDGET = 32 * 1024 * 1024;
const ESTIMATED_BYTES_PER_MARK = 128;
const CACHE_STROKE_MARKS = 32_768;
const CACHE_STROKE_SAMPLES = 2048;
type SampleSnapshot = Pick<StudioMaterialBrushElement, "points" | "pressures" | "tiltXs" | "tiltYs" | "twists">;
interface MaterialCacheEntry {
  readonly key: string;
  readonly samples: SampleSnapshot;
  readonly marks: readonly StudioMaterialBrushMark[];
  readonly estimatedBytes: number;
  readonly bounds?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
}
function estimateEntryBytes(marksCount: number, samples: SampleSnapshot): number {
  const sampleCount = samples.points.length
    + (samples.pressures?.length ?? 0)
    + (samples.tiltXs?.length ?? 0)
    + (samples.tiltYs?.length ?? 0)
    + (samples.twists?.length ?? 0);
  return marksCount * ESTIMATED_BYTES_PER_MARK + sampleCount * 8;
}
function arrayMatches(left: readonly number[] | undefined, right: readonly number[] | undefined): boolean {
  if (left === undefined || right === undefined) return left === right;
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) if (left[i] !== right[i]) return false;
  return true;
}
const sampleSnapshotMatches = (s: SampleSnapshot, e: StudioMaterialBrushElement): boolean =>
  arrayMatches(s.points, e.points) && arrayMatches(s.pressures, e.pressures) && arrayMatches(s.tiltXs, e.tiltXs) && arrayMatches(s.tiltYs, e.tiltYs) && arrayMatches(s.twists, e.twists);

/** Small immutable contact plans only; oversized strokes stream without being cached. */
export class StudioMaterialBrushRenderCache {
  private entries = new Map<readonly number[], MaterialCacheEntry>();
  private retainedMarks = 0;
  private retainedBytes = 0;

  statistics(): { readonly entries: number; readonly retainedMarks: number } {
    return { entries: this.entries.size, retainedMarks: this.retainedMarks };
  }

  retainedByteCount(): number {
    return this.retainedBytes;
  }

  peekBounds(
    element: StudioMaterialBrushElement,
    boundsKey: string,
  ): { readonly key: string; readonly bounds: { x: number; y: number; width: number; height: number } | null } | null {
    const cached = this.entries.get(element.points);
    if (!cached || !sampleSnapshotMatches(cached.samples, element)) return null;
    if (cached.bounds !== undefined) return { key: boundsKey, bounds: cached.bounds };
    const transforms = studioBrushSymmetryTransforms(element.symmetry);
    const b = computeMaterialMarksBounds(cached.marks, transforms);
    const computed = Number.isFinite(b.minX) ? { x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY } : null;
    this.entries.set(element.points, { ...cached, bounds: computed });
    return { key: boundsKey, bounds: computed };
  }

  render(context: CanvasRenderingContext2D, element: StudioMaterialBrushElement): StudioMaterialBrushBatchStatistics & { readonly cacheHit: boolean } {
    const key = materialElementCacheKey(element);
    const cached = this.entries.get(element.points);
    if (cached && cached.key === key && sampleSnapshotMatches(cached.samples, element)) {
      this.entries.delete(element.points);
      this.entries.set(element.points, cached);
      const statistics = emptyBatchStatistics();
      visitMarkChunks(cached.marks, (batch) => renderStudioMaterialBrushMarks(context, batch, element.symmetry), statistics);
      return { ...statistics, cacheHit: true };
    }
    if (cached) {
      this.entries.delete(element.points);
      this.retainedMarks -= cached.marks.length;
      this.retainedBytes -= cached.estimatedBytes;
    }
    let candidate: StudioMaterialBrushMark[] | null = element.points.length <= CACHE_STROKE_SAMPLES * 2 ? [] : null;
    const statistics = visitStudioMaterialBrushBatches(element, (marks) => {
      renderStudioMaterialBrushMarks(context, marks, element.symmetry);
      if (candidate && candidate.length + marks.length <= CACHE_STROKE_MARKS) candidate.push(...marks);
      else candidate = null;
    });
    if (candidate) {
      const samples: SampleSnapshot = {
        points: [...element.points], pressures: element.pressures?.slice(),
        tiltXs: element.tiltXs?.slice(), tiltYs: element.tiltYs?.slice(), twists: element.twists?.slice(),
      };
      const estimatedBytes = estimateEntryBytes(candidate.length, samples);
      while (
        this.entries.size >= 32
        || this.retainedMarks + candidate.length > STUDIO_MATERIAL_BRUSH_CACHE_MARK_BUDGET
        || this.retainedBytes + estimatedBytes > STUDIO_MATERIAL_BRUSH_CACHE_BYTE_BUDGET
      ) {
        const oldest = this.entries.keys().next().value;
        if (oldest === undefined) break;
        const victim = this.entries.get(oldest)!;
        this.retainedMarks -= victim.marks.length;
        this.retainedBytes -= victim.estimatedBytes;
        this.entries.delete(oldest);
      }
      this.entries.set(element.points, { key, samples, marks: candidate, estimatedBytes });
      this.retainedMarks += candidate.length;
      this.retainedBytes += estimatedBytes;
    }
    return { ...statistics, cacheHit: false };
  }
}

const materialRenderCache = new StudioMaterialBrushRenderCache();
export function renderStudioMaterialBrush(context: CanvasRenderingContext2D, element: StudioMaterialBrushElement): StudioMaterialBrushBatchStatistics & { readonly cacheHit: boolean } {
  return materialRenderCache.render(context, element);
}

export const STUDIO_MATERIAL_BRUSH_SVG_UTF16_BYTE_BUDGET = 64 * 1024 * 1024;
export class StudioMaterialBrushSvgBudgetError extends Error {
  constructor(readonly byteBudget: number) {
    super("재료 브러시 SVG가 내보내기 크기 한도를 넘었어요. 획을 줄이거나 PNG로 내보내 주세요. 원고의 획은 보존돼요.");
    this.name = "StudioMaterialBrushSvgBudgetError";
  }
}

/** Chunk sinks may write incrementally; the string adapter below always enforces its fixed budget. */
export function writeStudioMaterialBrushSvg(
  element: StudioMaterialBrushElement,
  write: (chunk: string) => void,
  byteBudget = STUDIO_MATERIAL_BRUSH_SVG_UTF16_BYTE_BUDGET,
): StudioMaterialBrushBatchStatistics & { readonly serializedUtf16Bytes: number } {
  let serializedUtf16Bytes = 0;
  const statistics = visitStudioMaterialBrushBatches(element, (marks) => {
    for (const batch of materialSymmetryBatches(marks, element.symmetry)) {
      const chunk = brushStudioV6MaterialMarksToSvg(batch,
        element.brushEnginePrograms?.material?.version === 2 ? "canvas-paths" : "legacy-primitives");
      serializedUtf16Bytes += chunk.length * 2;
      if (serializedUtf16Bytes > byteBudget) throw new StudioMaterialBrushSvgBudgetError(byteBudget);
      write(chunk);
    }
  });
  return { ...statistics, serializedUtf16Bytes };
}

export function studioMaterialBrushToSvg(element: StudioMaterialBrushElement): string {
  const chunks: string[] = [];
  writeStudioMaterialBrushSvg(element, (chunk) => chunks.push(chunk));
  return chunks.join("");
}

type Wasm64LiveCanvasBridgeModule = typeof import("../kernel/wasm64-live-canvas-bridge");
let wasm64BridgePromise: Promise<Wasm64LiveCanvasBridgeModule> | null = null;

/** Wasm64 + 240Hz 스타일러스 브리지를 동적 import로 지연 로드한다(eager 그래프 증가 0). */
export function loadStudioMaterialBrushWasm64Bridge(): Promise<Wasm64LiveCanvasBridgeModule> {
  if (!wasm64BridgePromise) wasm64BridgePromise = import("../kernel/wasm64-live-canvas-bridge");
  return wasm64BridgePromise;
}

/** 240Hz 스타일러스 입력에 1-Euro 보정과 확정/예측 꼬리 분리를 적용해 브러시 댑을 계획한다. */
export async function planStudioMaterialBrushFrom240HzStylus(
  baseElement: Omit<StudioMaterialBrushElement, "points" | "pressures" | "tiltXs" | "tiltYs" | "twists">,
  inputs: Parameters<Wasm64LiveCanvasBridgeModule["process240HzStylusStrokeStream"]>[0],
  options?: Parameters<Wasm64LiveCanvasBridgeModule["process240HzStylusStrokeStream"]>[1],
) {
  const bridge = await loadStudioMaterialBrushWasm64Bridge();
  const stream = bridge.process240HzStylusStrokeStream(inputs, options);
  const toEl = (samples: typeof stream.committedSamples): StudioMaterialBrushElement => {
    const n = samples.length, points = new Array<number>(n * 2), pressures = new Array<number>(n), tiltXs = new Array<number>(n), tiltYs = new Array<number>(n), twists = new Array<number>(n);
    for (let i = 0; i < n; i += 1) { const s = samples[i]!; points[i * 2] = s.x; points[i * 2 + 1] = s.y; pressures[i] = s.pressure; tiltXs[i] = s.tiltX; tiltYs[i] = s.tiltY; twists[i] = s.twist; }
    return { ...baseElement, points, pressures, tiltXs, tiltYs, twists };
  };
  const committedElement = toEl(stream.committedSamples);
  const committedMarks = planStudioMaterialBrush(committedElement);
  const anchor = stream.committedSamples[stream.committedSamples.length - 1];
  const predictedOverlayMarks =
    stream.predictedTail.length > 0 && anchor
      ? planStudioMaterialBrush(toEl([anchor, ...stream.predictedTail]))
      : [];
  return { stream, committedElement, committedMarks, predictedOverlayMarks };
}

/** 머티리얼 브러시 획을 지연 로드된 Wasm64 256×256 더티 타일 파이프라인에 래스터화한다. */
export async function rasterizeStudioMaterialBrushWithWasm64(
  element: StudioMaterialBrushElement,
  surfaceWidth: number,
  surfaceHeight: number,
  options?: Parameters<Wasm64LiveCanvasBridgeModule["rasterizeMaterialBrushMarksWithWasm64"]>[3],
) {
  const bridge = await loadStudioMaterialBrushWasm64Bridge();
  return bridge.rasterizeMaterialBrushMarksWithWasm64(
    planStudioMaterialBrush(element),
    surfaceWidth,
    surfaceHeight,
    options,
  );
}
