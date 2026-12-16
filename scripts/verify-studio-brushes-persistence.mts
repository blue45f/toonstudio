import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, relative, join } from "node:path";
import { performance } from "node:perf_hooks";

import { decodePng } from "image-js";
import { type Page } from "playwright";

import { type StudioBrushCatalogSelection } from "../apps/web/src/domains/creator/brush/studio-brush-selection";

import { readDurableStudioAutosaveDocument, readDurableStudioAutosaveError } from "./lib/studio-verify-durable-autosave.mjs";
import { type StudioLongBrushQualityResult, STUDIO_LONG_BRUSH_QUALITY_REPORT_SCHEMA_VERSION } from "./studio-brush-long-matrix-quality";
import { AUTOSAVE_KEY, invariant, type SmartShapeExpectedKind, type VerifierBrushOperation, type LongBrushArtifactPath, type LongBrushQualityArtifacts, SCRATCH, type LongBrushQualityEvidence, LONG_BRUSH_MATRIX_MODE, LONG_BRUSH_CATALOG_COUNT } from "./verify-studio-brushes-catalog.mts";

interface PersistedDrawElement {
  id: string | null;
  brush: string | null;
  brushCatalogId: string | null;
  brushCatalogName: string | null;
  brushDynamics: unknown;
  groupId: string | null;
  hidden: boolean;
  hasLivingInkReceipt: boolean;
  kind: string | null;
  mode: "pen" | "eraser";
  polygonSides: number | null;
  points: number[];
  pressures: number[];
  smartShape: { version?: number; kind?: string; original?: { points?: number[] } } | null;
}

export interface PersistedStudioDocument {
  savedAt?: string;
  currentPageId?: string;
  pagesList?: Array<{ id?: string; elements?: unknown[] }>;
}

export async function persistedStudioDocument(
  page: Page,
  moduleUrl: string | null = null,
  sqliteModuleUrl: string | null = null,
): Promise<PersistedStudioDocument | null> {
  const document = await readDurableStudioAutosaveDocument(page, AUTOSAVE_KEY, { moduleUrl, sqliteModuleUrl });
  const error = await readDurableStudioAutosaveError(page);
  if (error) throw new Error(error);
  // The shared reader exposes normalized page metadata alongside the complete raw payload.
  // Durability receipts live in that payload, so returning only the metadata loses their markers.
  return document ? JSON.parse(document.raw) as PersistedStudioDocument : null;
}

function drawElementsFromPersistedDocument(
  document: PersistedStudioDocument | null,
): PersistedDrawElement[] {
  if (!document?.pagesList) return [];
  const pageRecord = document.pagesList.find((candidate) => candidate.id === document.currentPageId)
    ?? document.pagesList[0];
  return (pageRecord?.elements ?? []).flatMap((element) => {
    if (!element || typeof element !== "object" || Array.isArray(element)) return [];
    const record = element as Record<string, unknown>;
    if (record.type !== "draw") return [];
    const shapeParams = record.shapeParams;
    const polygonSides = shapeParams && typeof shapeParams === "object" && !Array.isArray(shapeParams)
      && typeof (shapeParams as Record<string, unknown>).polygonSides === "number"
      ? (shapeParams as Record<string, number>).polygonSides
      : null;
    return [{
      id: typeof record.id === "string" ? record.id : null,
      brush: typeof record.brush === "string" ? record.brush : null,
      brushCatalogId: typeof record.brushCatalogId === "string"
        ? record.brushCatalogId
        : null,
      brushCatalogName: typeof record.brushCatalogName === "string"
        ? record.brushCatalogName
        : null,
      brushDynamics: record.brushDynamics,
      smartShape: record.smartShape && typeof record.smartShape === "object" ? record.smartShape as PersistedDrawElement["smartShape"] : null,
      groupId: typeof record.groupId === "string" ? record.groupId : null,
      hidden: record.hidden === true,
      hasLivingInkReceipt: record.livingInkReceipt != null,
      kind: typeof record.kind === "string" ? record.kind : "freehand",
      mode: record.mode === "eraser" ? "eraser" as const : "pen" as const,
      polygonSides,
      points: Array.isArray(record.points)
        ? record.points.filter((value): value is number =>
            typeof value === "number" && Number.isFinite(value)
          )
        : [],
      pressures: Array.isArray(record.pressures)
        ? record.pressures.filter((value): value is number =>
            typeof value === "number" && Number.isFinite(value)
          )
        : [],
    }];
  });
}

export async function waitForPersistedDrawElements(
  page: Page,
  predicate: (draws: PersistedDrawElement[]) => boolean,
  label: string,
  timeoutMilliseconds = 8_000,
): Promise<PersistedDrawElement[]> {
  const deadline = performance.now() + timeoutMilliseconds;
  let latest: PersistedDrawElement[] = [];
  let lastFailure: unknown = null;
  while (performance.now() < deadline) {
    try {
      latest = drawElementsFromPersistedDocument(await persistedStudioDocument(page));
      if (predicate(latest)) return latest;
      lastFailure = null;
    } catch (cause: unknown) {
      lastFailure = cause;
    }
    await page.waitForTimeout(100);
  }
  // 타임아웃 메시지에 "몇 개"만 남기면 어떤 획이 왜 남아 있는지 알 수 없어, 같은 원인이
  // 다음 190개 프리셋으로 번져도 원인을 못 잡는다. 남아 있는 획의 정체를 함께 적는다.
  // 그림 요소로 해석되지 않은 것까지 포함해 페이지에 실제로 무엇이 저장됐는지 종류별로 센다 —
  // 지우개가 draw 가 아닌 다른 종류로 저장되기 시작했다면 그 사실이 여기서만 보인다.
  const rawKinds = await persistedStudioDocument(page)
    .then((document) => {
      const pageRecord = document?.pagesList?.find((candidate) => candidate.id === document?.currentPageId)
        ?? document?.pagesList?.[0];
      const counts = new Map<string, number>();
      for (const element of pageRecord?.elements ?? []) {
        const record = element as { type?: unknown; mode?: unknown; kind?: unknown } | null;
        const key = `${String(record?.type ?? "?")}${record?.mode ? `:${String(record.mode)}` : ""}${record?.kind ? `:${String(record.kind)}` : ""}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      return [...counts.entries()].map(([key, count]) => `${key}×${count}`).join(", ") || "none";
    })
    .catch((cause: unknown) => `unreadable: ${cause instanceof Error ? cause.message : String(cause)}`);
  const durable = latest.map((draw) => [
    draw.id,
    draw.brush,
    draw.mode,
    `pts=${draw.points.length}`,
    draw.hidden ? "hidden" : "",
    draw.groupId !== null ? `group=${draw.groupId}` : "",
    draw.hasLivingInkReceipt ? "living-ink-receipt" : "",
  ].filter(Boolean).join("/")).join(" | ");
  const suffix = lastFailure instanceof Error
    ? `; last durable read failed: ${lastFailure.message}`
    : `; last durable draw count: ${latest.length} [${durable}] raw=[${rawKinds}]`;
  throw new Error(`${label} timed out after ${timeoutMilliseconds}ms${suffix}`);
}

export async function persistedDrawElements(page: Page): Promise<PersistedDrawElement[]> {
  return drawElementsFromPersistedDocument(await persistedStudioDocument(page));
}

export async function waitForPersistedSingleCatalogStroke(
  page: Page,
  expected: StudioBrushCatalogSelection,
): Promise<PersistedDrawElement> {
  const [saved] = await waitForPersistedDrawElements(page, (draws) => {
    const draw = draws[0];
    return draws.length === 1
      && draw?.brushCatalogId === expected.catalogId
      && draw.brushCatalogName === expected.catalogName
      && draw.brush === expected.runtimeBrushId
      && !draw.hidden
      && draw.groupId === null
      && !draw.hasLivingInkReceipt
      && draw.points.length >= 4
      && Boolean(draw.brushDynamics)
      && typeof draw.brushDynamics === "object";
  }, `${expected.catalogId}: durable autosave did not expose the isolated pro stroke`);
  invariant(saved, `${expected.catalogId}: autosave did not expose the isolated pro stroke`);
  invariant(
    saved.brushCatalogId === expected.catalogId,
    `${expected.catalogId}: persisted catalogue id is ${saved.brushCatalogId ?? "missing"}`,
  );
  invariant(
    saved.brushCatalogName === expected.catalogName,
    `${expected.catalogId}: persisted catalogue name is ${saved.brushCatalogName ?? "missing"}`,
  );
  invariant(
    saved.brush === expected.runtimeBrushId,
    `${expected.catalogId}: persisted runtime brush is ${saved.brush ?? "missing"}, expected ${expected.runtimeBrushId}`,
  );
  invariant(!saved.hidden, `${expected.catalogId}: ordinary stroke was hidden after pointerup`);
  invariant(saved.groupId === null, `${expected.catalogId}: ordinary stroke was grouped after pointerup`);
  invariant(
    !saved.hasLivingInkReceipt,
    `${expected.catalogId}: ordinary stroke unexpectedly entered the Living Ink document route`,
  );
  return saved;
}

function pointsEqual(
  points: readonly number[],
  leftIndex: number,
  rightIndex: number,
  tolerance = 0.02,
): boolean {
  return Math.abs(points[leftIndex * 2]! - points[rightIndex * 2]!) <= tolerance
    && Math.abs(points[leftIndex * 2 + 1]! - points[rightIndex * 2 + 1]!) <= tolerance;
}

function hasNonDegenerateBounds(points: readonly number[]): boolean {
  const xs = points.filter((_, index) => index % 2 === 0);
  const ys = points.filter((_, index) => index % 2 === 1);
  return Math.max(...xs) - Math.min(...xs) > 1
    && Math.max(...ys) - Math.min(...ys) > 1;
}

/**
 * Selected-brush Smart Shape deliberately persists a freehand render path: that is how pressure,
 * calligraphy and textured brush engines can replay the snapped outline in Canvas and SVG. Merely
 * accepting `kind: "freehand"` would hide a recognition regression, though, so verify the exact
 * outline topology emitted for each recognized primitive. The legacy geometry branch remains
 * described for diagnostics but is not accepted by the current default-pen browser scenario.
 */
export function persistedSmartShapeRepresentation(
  saved: PersistedDrawElement | undefined,
  fixture: Readonly<{
    expectedKind: SmartShapeExpectedKind;
    expectedPolygonSides?: number;
  }>,
): "brush-outline" | "geometry" | null {
  if (!saved || saved.points.length < 4 || saved.points.length % 2 !== 0) return null;
  if (saved.kind === fixture.expectedKind) {
    if (
      fixture.expectedPolygonSides !== undefined
      && saved.polygonSides !== fixture.expectedPolygonSides
    ) return null;
    return "geometry";
  }
  if (saved.kind !== "freehand" || !saved.brush) return null;

  const sampleCount = saved.points.length / 2;
  const closed = sampleCount >= 2 && pointsEqual(saved.points, 0, sampleCount - 1);
  if (fixture.expectedKind === "line") {
    return sampleCount === 2 && !pointsEqual(saved.points, 0, 1)
      ? "brush-outline"
      : null;
  }
  if (!closed || !hasNonDegenerateBounds(saved.points)) return null;
  if (fixture.expectedKind === "rect") {
    return sampleCount === 5 ? "brush-outline" : null;
  }
  if (fixture.expectedKind === "triangle") {
    return sampleCount === 4 ? "brush-outline" : null;
  }
  if (fixture.expectedKind === "polygon") {
    return sampleCount === (fixture.expectedPolygonSides ?? 0) + 1
      ? "brush-outline"
      : null;
  }
  // Ellipse output is adaptively sampled but always has at least 32 unique outline points plus
  // the explicit closing sample. A hand-drawn closed gesture contains the verifier's much smaller
  // fixture route and therefore cannot accidentally satisfy this contract.
  return sampleCount >= 33 ? "brush-outline" : null;
}

export async function waitForPersistedDrawCount(page: Page, expectedCount: number): Promise<void> {
  await waitForPersistedDrawElements(
    page,
    (draws) => draws.length >= expectedCount,
    `durable autosave did not reach ${expectedCount} draws`,
  );
}

export async function waitForPersistedSelectedOperation(
  page: Page,
  expected: StudioBrushCatalogSelection,
  operation: VerifierBrushOperation,
  expectedDrawCount: number,
  requireCatalogIdentity: boolean,
  timeoutMilliseconds = 5_000,
): Promise<{
  stroke: PersistedDrawElement;
  draws: PersistedDrawElement[];
}> {
  const draws = await waitForPersistedDrawElements(page, (candidates) => {
    if (candidates.length !== expectedDrawCount) return false;
    if (candidates.some((draw) => (
      draw.hidden || draw.groupId !== null || draw.hasLivingInkReceipt
    ))) return false;
    const draw = candidates.at(-1);
    if (!draw || draw.points.length < 4) return false;
    if (operation === "erase") {
      return draw.mode === "eraser"
        && draw.brush === expected.runtimeBrushId
        && draw.brushCatalogId === expected.catalogId
        && draw.brushCatalogName === expected.catalogName;
    }
    return draw.mode !== "eraser"
      && draw.brush === expected.runtimeBrushId
      && (
        !requireCatalogIdentity
        || (
          draw.brushCatalogId === expected.catalogId
          && draw.brushCatalogName === expected.catalogName
          && Boolean(draw.brushDynamics)
          && typeof draw.brushDynamics === "object"
        )
      );
  }, `${expected.catalogId}: durable autosave did not expose the selected ${operation} operation`,
  timeoutMilliseconds);
  invariant(
    draws.length === expectedDrawCount,
    `${expected.catalogId}: autosave exposed ${draws.length}/${expectedDrawCount} draw operations`,
  );
  const stroke = draws.at(-1);
  invariant(stroke, `${expected.catalogId}: autosave did not expose the selected operation`);
  invariant(
    operation === "erase"
      ? stroke.mode === "eraser" && stroke.brush === expected.runtimeBrushId
      : stroke.mode === "pen" && stroke.brush === expected.runtimeBrushId,
    `${expected.catalogId}: autosave persisted the wrong ${operation} operation`,
  );
  invariant(
    draws.every((draw) => !draw.hidden),
    `${expected.catalogId}: an ordinary operation was hidden after pointerup`,
  );
  invariant(
    draws.every((draw) => draw.groupId === null),
    `${expected.catalogId}: an ordinary operation gained a group id`,
  );
  invariant(
    draws.every((draw) => !draw.hasLivingInkReceipt),
    `${expected.catalogId}: an ordinary operation entered the Living Ink document route`,
  );
  return { stroke, draws };
}

export function persistedStrokePathDistance(points: readonly number[]): number {
  let distance = 0;
  for (let offset = 2; offset + 1 < points.length; offset += 2) {
    distance += Math.hypot(
      points[offset]! - points[offset - 2]!,
      points[offset + 1]! - points[offset - 1]!,
    );
  }
  return distance;
}

export function longBrushArtifactPath(
  scratch: string,
  path: string,
): LongBrushArtifactPath {
  return {
    absolute: resolve(path),
    relativeToScratch: relative(resolve(scratch), resolve(path)),
  };
}

export function decodeLongBrushQualityImage(buffer: Buffer) {
  const image = decodePng(new Uint8Array(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength,
  ));
  const raw = image.getRawImage();
  return {
    width: image.width,
    height: image.height,
    channels: image.channels,
    data: raw.data,
  };
}

export function saveLongBrushQualityArtifacts(
  runDirectory: string,
  index: number,
  id: string,
  images: Readonly<{
    baseline: Buffer;
    live: Buffer;
    released: Buffer;
    settled: Buffer;
  }>,
): LongBrushQualityArtifacts {
  const safeId = id.replaceAll(/[^a-zA-Z0-9_-]/g, "_");
  const directory = join(
    runDirectory,
    `${String(index + 1).padStart(3, "0")}-${safeId}`,
  );
  mkdirSync(directory, { recursive: true });
  const paths = {
    baseline: join(directory, "00-baseline.png"),
    live: join(directory, "01-live-pointer-down.png"),
    released: join(directory, "02-released-immediate.png"),
    settled: join(directory, "03-settled-autosaved.png"),
  };
  writeFileSync(paths.baseline, images.baseline);
  writeFileSync(paths.live, images.live);
  writeFileSync(paths.released, images.released);
  writeFileSync(paths.settled, images.settled);
  return {
    baseline: longBrushArtifactPath(SCRATCH, paths.baseline),
    live: longBrushArtifactPath(SCRATCH, paths.live),
    released: longBrushArtifactPath(SCRATCH, paths.released),
    settled: longBrushArtifactPath(SCRATCH, paths.settled),
  };
}

function summarizeLongBrushQualityTransition(
  evidence: readonly LongBrushQualityEvidence[],
  key: keyof StudioLongBrushQualityResult["transitions"],
) {
  const transitions = evidence.map((entry) => entry.quality.transitions[key]);
  const mean = (values: readonly number[]) => values.length > 0
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0;
  const maximum = (values: readonly number[]) => Math.max(0, ...values);
  return {
    analyzedBrushCount: transitions.length,
    exactPixelParityBrushCount: transitions.filter(
      ({ rawChangedPixels }) => rawChangedPixels === 0,
    ).length,
    maximumRawChangedPixels: maximum(
      transitions.map(({ rawChangedPixels }) => rawChangedPixels),
    ),
    maximumRawChangedPixelRatio: maximum(
      transitions.map(({ rawChangedPixelRatio }) => rawChangedPixelRatio),
    ),
    maximumChannelDelta: maximum(
      transitions.map(({ maxChannelDelta }) => maxChannelDelta),
    ),
    meanEnergyRatio: mean(transitions.map(({ energyRatio }) => energyRatio)),
    meanPerPixelDifferenceRatio: mean(
      transitions.map(({ perPixelDifferenceRatio }) => perPixelDifferenceRatio),
    ),
    meanShapeDifferenceRatio: mean(
      transitions.map(({ shapeDifferenceRatio }) => shapeDifferenceRatio),
    ),
    maximumBoundsDriftPx: maximum(
      transitions.flatMap(({ boundsDriftPx }) =>
        boundsDriftPx === null ? [] : [boundsDriftPx]
      ),
    ),
    maximumCentroidDriftPx: maximum(
      transitions.flatMap(({ centroidDriftPx }) =>
        centroidDriftPx === null ? [] : [centroidDriftPx]
      ),
    ),
    maximumCenterlineDriftPx: maximum(
      transitions.flatMap(({ centerlineDriftPx }) =>
        centerlineDriftPx === null ? [] : [centerlineDriftPx]
      ),
    ),
  };
}

export function writeLongBrushQualityReport(input: Readonly<{
  reportPath: string;
  runDirectory: string;
  evidence: readonly LongBrushQualityEvidence[];
  completed: boolean;
}>): void {
  const policyCounts: Record<
    StudioLongBrushQualityResult["policy"]["kind"],
    number
  > = {
    "strict-continuous": 0,
    "soft-wet-continuous": 0,
    "record-only-discrete": 0,
    "record-only-transparent": 0,
  };
  for (const entry of input.evidence) {
    policyCounts[entry.quality.policy.kind] += 1;
  }
  writeFileSync(input.reportPath, `${JSON.stringify({
    schemaVersion: STUDIO_LONG_BRUSH_QUALITY_REPORT_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    mode: LONG_BRUSH_MATRIX_MODE,
    expectedPresetCount: LONG_BRUSH_CATALOG_COUNT,
    analyzedPresetCount: input.evidence.length,
    completed: input.completed,
    runDirectory: longBrushArtifactPath(SCRATCH, input.runDirectory),
    reportPath: longBrushArtifactPath(SCRATCH, input.reportPath),
    measurementContract: {
      capturesPerBrush: [
        "00-baseline",
        "01-live-pointer-down",
        "02-released-immediate",
        "03-settled-autosaved",
      ],
      identicalCropWithinBrush: true,
      uiContamination:
        "The crop is confined to the exposed central canvas, both route endpoints must pass "
        + "elementFromPoint(.konvajs-content), and the brush HUD, brush cursor canvas and nib "
        + "tactile VFX overlay are hidden by verifier-only CSS "
        + "before the gesture. The immediate release frame is captured before any pointer move "
        + "or wait, so fixed and transient editor chrome never contributes to the ROI.",
      cursorIsolation:
        "The isolated browser context persists brushCursorStyle='none' in an init script before "
        + "Studio initializes. All transition metrics therefore compare the complete ink ROI; "
        + "no endpoint pixels are masked.",
      startCirclePolicy:
        "No route pixels are masked; a live-only circular start deposit is a hard "
        + "continuous-carrier failure.",
      transparentWashPolicy:
        "A brush that deposits no pigment (studioWetInkBrushDepositsPigment=false) is "
        + "record-only-transparent: its live wet hint is recorded, and any ink left in the "
        + "released or settled frame is a transparent-wash-residue error because it can only be "
        + "another stroke's pigment resurrected by the shared wash.",
      exactTransitionPolicy:
        "Every transition reports rawChangedPixels/maxChannelDelta at zero RGB tolerance as well "
        + "as perceptible changedPixels. released-to-settled exact parity therefore cannot be "
        + "hidden by the perceptual threshold.",
      intentionalDiscretePolicy:
        "Authored particles, motifs, tones, and stamps retain metrics and PNGs but new "
        + "continuous-carrier findings are record-only.",
    },
    policyCounts,
    qualityFailureCount: input.evidence.filter((entry) => !entry.quality.ok).length,
    transitionSummary: {
      liveToReleased: summarizeLongBrushQualityTransition(
        input.evidence,
        "liveToReleased",
      ),
      liveToSettled: summarizeLongBrushQualityTransition(
        input.evidence,
        "liveToSettled",
      ),
      releasedToSettled: summarizeLongBrushQualityTransition(
        input.evidence,
        "releasedToSettled",
      ),
    },
    representativeFailures: input.evidence
      .filter((entry) => !entry.quality.ok)
      .slice(0, 12)
      .map((entry) => ({
        id: entry.id,
        name: entry.name,
        policy: entry.quality.policy,
        findings: entry.quality.findings.filter(({ level }) => level === "error"),
        artifacts: entry.artifacts,
      })),
    evidence: input.evidence,
  }, null, 2)}\n`);
}

export async function readWetPaperStroke(page: Page, id: string | null) {
  const document = await persistedStudioDocument(page);
  const pageRecord = document?.pagesList?.find((entry) => entry.id === document.currentPageId);
  const stroke = pageRecord?.elements?.find((entry) =>
    typeof entry === "object" && entry !== null && "id" in entry && entry.id === id,
  );
  invariant(stroke && id, "정착 안료를 다시 그릴 원본 획을 찾지 못했습니다.");
  return stroke;
}
