import { appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BRUSH_PRESETS } from "../apps/web/src/domains/creator/brush/brush";
import { STUDIO_ALL_BRUSH_CATALOG_ITEMS, type StudioBrushCatalogItem, STUDIO_LIBRARY_ALL_BRUSH_CATALOG_ITEMS, STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS } from "../apps/web/src/domains/creator/brush/studio-brush-catalog";
import { DEFAULT_STUDIO_BRUSH_SNAPSHOT } from "../apps/web/src/domains/creator/brush/studio-brush-library";
import { resolveStudioBrushRuntimeContract } from "../apps/web/src/domains/creator/brush/studio-brush-runtime-contract";
import { type StudioBrushCatalogSelection } from "../apps/web/src/domains/creator/brush/studio-brush-selection";
import { captureStudioDrawPointerPressureContract } from "../apps/web/src/domains/creator/brush/studio-draw-pointer-pressure-contract";
import { studioAutosaveKey } from "../apps/web/src/domains/creator/studio-autosave";

import { type EraserLiftRatio } from "./lib/studio-brush-eraser-evidence";
import { type StudioLongBrushQualityResult } from "./studio-brush-long-matrix-quality";

export const BUILT_IN_BRUSH_PRESET_COUNT = BRUSH_PRESETS.length;
export const PRODUCT_BRUSH_CATALOG_COUNT = STUDIO_ALL_BRUSH_CATALOG_ITEMS.length;
export const SCRATCH =
  process.env.TOONSPECTRUM_BRUSH_VERIFY_DIR
  ?? process.env.TOONSPECTRUM_VERIFY_DIR
  ?? join(tmpdir(), "toonstudio-studio-brushes");
export const LOG_PATH = join(SCRATCH, "studio-brush-verify.log");
export const QUICKSTART_KEY = "toonstudio-studio-quick-start-dismissed";
export const MOBILE_HINT_KEY = "toonstudio-studio-mobile-hint-dismissed";
export const AUTOSAVE_PREFIX = "toonstudio-studio-autosave";
export const AUTOSAVE_KEY = studioAutosaveKey({});
export const CLEAN_SESSION_KEY = "toonstudio-brush-verifier-cleaned";
export const OPTIONAL_STATIC_PREVIEW_API_PATHS = [
  "/api/health/ready",
  "/api/auth/session",
  // The durability audit navigates to the catalogue home as its away-target. That route's data
  // comes from the API (or the static catalogue bundle) which no local preview serves. Excused
  // only on the local preview origin — see expectedStaticPreviewError, which checks the origin
  // and the exact pathname, so /api/home failing on a real deployment still fails the audit.
  "/api/home",
  "/api/kmas/merge-on-access",
  "/api/studio-ai/status",
  "/api/analytics/traffic/page-view",
  // 앱 셸이 읽는 런타임 설정(useAppConfig). 정적 preview에는 API가 없어 502가 난다.
  // 로컬 origin의 정확한 경로만 면제하며, 실배포 origin의 5xx는 여전히 실패한다.
  "/api/config",
  // 카탈로그 표지 프록시(48dd2cf5d). 정적 preview에는 중계 API가 없어 표지마다 502가 난다.
  // 면제 범위는 위와 같다(로컬 origin + 정확한 pathname). 쿼리의 원본 URL은 검사하지 않는다.
  "/api/cover",
] as const;
/**
 * Durability timing, both tied to the product's deferred-commit idle flush
 * (DEFERRED_STROKE_COMMIT_IDLE_MS = 2_000 in StudioCuttoonEditorHost.tsx). The unload prompt is held BELOW that
 * window so the idle flush cannot author the surviving payload and mask a pointerup write that
 * lost its race with teardown; the receipt budget is the ceiling for a write that is supposed to
 * begin at the input event's microtask checkpoint.
 */
export const UNLOAD_PROMPT_HOLD_MS = 150;
/**
 * Also close to the largest useful value, not a tightening: the debounced autosave mirrors a
 * marker-less payload into the same row about 1.7s after pointerup, so a receipt slower than this
 * would find the marker already erased and fail with a worse message.
 */
export const RECEIPT_SETTLE_BUDGET_MS = 1_500;
export const DEBUG_BRUSH_VERIFIER = process.env.TOONSPECTRUM_DEBUG_BRUSH_VERIFIER === "1";
/** Opt-in diagnostic sweep: keep auditing after a preset fails so one pass lists them all. */
export const DESKTOP_SURVEY_MODE = process.env.TOONSPECTRUM_BRUSH_SURVEY === "1";
/**
 * 장획 매트릭스의 시각 불변식을 루프 브레이커가 아니라 집계 실패로 낮춘다.
 *
 * 이 스위치가 없으면 10번째 브러시 하나가 나머지 181개의 증거를 통째로 가린다 — 아래 품질
 * 리포트가 이미 같은 이유로 집계 방식을 쓰고 있다. 서베이가 아닐 때는 동작이 완전히 같다.
 */
export const LONG_MATRIX_SURVEY_MODE =
  DESKTOP_SURVEY_MODE || process.env.TOONSPECTRUM_BRUSH_LONG_SURVEY === "1";
export const surveyFailures: string[] = [];
export const ALL_BRUSH_LONG_MATRIX =
  process.env.TOONSPECTRUM_ALL_BRUSH_LONG_MATRIX === "1";
export const REQUESTED_BRUSH_VERIFY_IDS = (process.env.TOONSPECTRUM_BRUSH_VERIFY_IDS ?? "")
  .split(",")
  .map((id) => id.trim())
  .filter(Boolean);
const REQUESTED_BRUSH_VERIFY_ID_SET = new Set(REQUESTED_BRUSH_VERIFY_IDS);
// The matrices drive the shipped UI, so they iterate the LISTED (quarantine-aware) catalogue;
// quarantined ids stay registered for persisted replay but are not selectable choices.
export const BRUSH_MATRIX_CATALOG_ITEMS: readonly StudioBrushCatalogItem[] =
  REQUESTED_BRUSH_VERIFY_IDS.length > 0
    ? STUDIO_LIBRARY_ALL_BRUSH_CATALOG_ITEMS.filter((item) =>
        REQUESTED_BRUSH_VERIFY_ID_SET.has(item.id)
      )
    : STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS;
export const BRUSH_MATRIX_CATALOG_COUNT = BRUSH_MATRIX_CATALOG_ITEMS.length;
/** Repeat the complete short-stroke matrix in the SAME page/context, without reloading on success. */
export const STABILITY_ROUNDS = Number(process.env.TOONSPECTRUM_BRUSH_STABILITY_ROUNDS ?? "1");
if (!Number.isSafeInteger(STABILITY_ROUNDS) || STABILITY_ROUNDS < 1 || STABILITY_ROUNDS > 20) {
  throw new RangeError("TOONSPECTRUM_BRUSH_STABILITY_ROUNDS must be an integer from 1 to 20");
}
export const DESKTOP_STABILITY_CASES = Array.from(
  { length: STABILITY_ROUNDS }, () => BRUSH_MATRIX_CATALOG_ITEMS,
).flat();
const LONG_BRUSH_CATALOG_CANDIDATES: readonly StudioBrushCatalogItem[] =
  ALL_BRUSH_LONG_MATRIX
    ? STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS
    : STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS.filter((item) => item.source === "core");
export const LONG_BRUSH_CATALOG_ITEMS: readonly StudioBrushCatalogItem[] =
  REQUESTED_BRUSH_VERIFY_IDS.length > 0
    ? LONG_BRUSH_CATALOG_CANDIDATES.filter((item) =>
        REQUESTED_BRUSH_VERIFY_ID_SET.has(item.id)
      )
    : LONG_BRUSH_CATALOG_CANDIDATES;
export const LONG_BRUSH_CATALOG_COUNT = LONG_BRUSH_CATALOG_ITEMS.length;
export const LONG_BRUSH_MATRIX_MODE =
  REQUESTED_BRUSH_VERIFY_IDS.length > 0
    ? `focused-${LONG_BRUSH_CATALOG_COUNT}`
    : ALL_BRUSH_LONG_MATRIX
      ? `all-${LONG_BRUSH_CATALOG_COUNT}`
      : "core-only";

export type VerifierBrushOperation = "paint" | "erase";

export interface BrowserErrorCollector {
  messages: string[];
  failedResponses: string[];
  optionalReadinessFailures: string[];
}

export interface BrushStrokeEvidence {
  id: string;
  source: StudioBrushCatalogItem["source"];
  operation: VerifierBrushOperation;
  selected: boolean;
  visualChanged: boolean;
  transparentPaint: boolean;
  eraseLiveOperationActive: boolean | null;
  eraseResidualRatio: number | null;
  eraseLift: EraserLiftRatio | null;
  undoEnabled: boolean;
  undoRestoredPixels: boolean;
  redoRestoredStroke: boolean;
  persistedOperationMatched: boolean;
  persistedCatalogId: string | null;
  persistedRuntimeBrushId: string | null;
  persistedDynamicsMatched: boolean | null;
}

export interface LongBrushStrokeEvidence {
  id: string;
  source: StudioBrushCatalogItem["source"];
  operation: VerifierBrushOperation;
  expectedRuntimeBrushId: string;
  visualChanged: boolean;
  visibleSegments: number;
  totalSegments: number;
  persistedBrushId: string | null;
  persistedMode: "pen" | "eraser";
  persistedCatalogId: string | null;
  persistedDynamicsMatched: boolean | null;
  persistedPathDistance: number;
  undoRestoredPixels: boolean;
  qualityPolicy: StudioLongBrushQualityResult["policy"]["kind"];
  qualityOk: boolean;
  settledDiffusionRestored?: boolean;
}

export interface LongBrushArtifactPath {
  absolute: string;
  relativeToScratch: string;
}

export interface LongBrushQualityArtifacts {
  baseline: LongBrushArtifactPath;
  live: LongBrushArtifactPath;
  released: LongBrushArtifactPath;
  settled: LongBrushArtifactPath;
}

export interface LongBrushQualityEvidence {
  id: string;
  name: string;
  source: StudioBrushCatalogItem["source"];
  runtimeBrushId: string;
  capture: Readonly<{
    settledDiffusionWidthPx?: number;
    clip: Readonly<{ x: number; y: number; width: number; height: number }>;
    localRouteStart: Readonly<{ x: number; y: number }>;
    localRouteEnd: Readonly<{ x: number; y: number }>;
    brushCursorStyle: "none";
    endpointExclusion: Readonly<{
      enabled: false;
      center: { x: number; y: number };
      radius: 0;
    }>;
  }>;
  quality: StudioLongBrushQualityResult;
  artifacts: LongBrushQualityArtifacts;
}

export interface PixelDiff {
  changedPixels: number;
  totalPixels: number;
  maxChannelDelta: number;
}

export interface PixelCoverage extends PixelDiff {
  visibleSegments: number;
  segmentChangedPixels: number[];
  bounds: { left: number; top: number; right: number; bottom: number } | null;
}

export interface DesktopBrushResult {
  ok: boolean;
  stabilityRounds: number;
  uniquePresetCount: number;
  catalogSessionCount: number;
  catalogDialogCount: number;
  catalogItemCount: number;
  coreCatalogItemCount: number;
  proCatalogItemCount: number;
  inspectorQuickTrayCount: number;
  presetCount: number;
  evidence: BrushStrokeEvidence[];
  screenshot: string;
  catalogScreenshot: string;
  /**
   * Escape hatches, recorded so a receipt produced with one on can never read like a full run:
   * the external-origin skip drops the picker/catalogue equality check, and survey mode keeps
   * going past a failing preset.
   */
  uiCatalogMatchSkipped: boolean;
  surveyMode: boolean;
  errorCount: number;
}

export interface LongBrushResult {
  ok: boolean;
  presetCount: number;
  evidence: LongBrushStrokeEvidence[];
  screenshot: string;
  qualityRunDirectory: LongBrushArtifactPath;
  qualityReport: LongBrushArtifactPath;
  qualityPolicyCounts: Readonly<Record<StudioLongBrushQualityResult["policy"]["kind"], number>>;
  /**
   * Measured route coverage, so the receipt records the distribution instead of a universal claim.
   * `continuousMinimumVisibleSegments` is the one that must stay at the full count: a continuous
   * carrier with a gap is a defect, while a discrete carrier is authored to leave gaps.
   */
  totalSegmentsPerTool: number;
  /** Lane sizes travel with the minimums: an empty lane must not report perfect coverage. */
  continuousPolicyTools: number;
  discretePolicyTools: number;
  continuousMinimumVisibleSegments: number;
  discreteMinimumVisibleSegments: number;
  toolsBelowFullCoverage: number;
  errorCount: number;
}

export type SmartShapeExpectedKind = "line" | "rect" | "ellipse" | "triangle" | "polygon";

export interface SmartShapeEvidence {
  expectedKind: SmartShapeExpectedKind;
  persistedKind: string | null;
  persistedBrush: string | null;
  polygonSides: number | null;
  persistenceMatched: boolean;
  persistenceRepresentation: "brush-outline" | "geometry" | null;
  visualChanged: boolean;
  widthCoverage: number;
  heightCoverage: number;
}

export interface SmartShapeResult {
  ok: boolean;
  evidence: SmartShapeEvidence[];
  screenshot: string;
  errorCount: number;
}

export interface MobileTouchResult {
  ok: boolean;
  selectionCount: number;
  eraserSelectionCount: number;
  interactiveTargetCount: number;
  minimumWidth: number;
  minimumHeight: number;
  undersized: Array<{ label: string; width: number; height: number }>;
  screenshot: string;
  errorCount: number;
}

export interface EmergencyAutosaveRecord {
  key: string;
  pendingStrokeDurability?: {
    kind?: unknown;
    reason?: unknown;
    pageId?: unknown;
    strokeIds?: unknown;
  };
  pagesList?: Array<{ id?: unknown; elements?: Array<{ id?: unknown }> }>;
}

export function log(message: string): void {
  const line = `[verify-studio-brushes] ${message}`;
  console.log(line);
  try {
    appendFileSync(LOG_PATH, `${line}\n`);
  } catch {
    // The verifier will still fail on the real assertion; diagnostics are best-effort.
  }
}

export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function verifierBrushOperation(
  selection: Pick<
    StudioBrushCatalogSelection,
    "catalogId" | "runtimeBrushId" | "drawMode"
  >,
): VerifierBrushOperation {
  const runtimeContract =
    resolveStudioBrushRuntimeContract(selection.catalogId)
    ?? resolveStudioBrushRuntimeContract(selection.runtimeBrushId);
  const selectionOperation: VerifierBrushOperation =
    selection.drawMode === "eraser" ? "erase" : "paint";
  const contractOperation = runtimeContract?.operation ?? "paint";
  invariant(
    contractOperation === selectionOperation,
    `${selection.catalogId}: runtime operation ${contractOperation} conflicts with `
      + `selection drawMode ${selection.drawMode ?? "pen"}`,
  );
  return contractOperation;
}

export function verifierBaselinePaintItem(): StudioBrushCatalogItem {
  const item = STUDIO_ALL_BRUSH_CATALOG_ITEMS.find((candidate) => {
    if (candidate.source !== "core" || candidate.defaultOpacity < 0.95) return false;
    const contract = resolveStudioBrushRuntimeContract(candidate.id);
    return contract?.engine === "causal-ink" && (contract.operation ?? "paint") === "paint";
  });
  invariant(item, "could not resolve an opaque causal paint brush for eraser baselines");
  return item;
}

/**
 * Catalogue dynamics describe the selected library profile; a persisted stroke additionally owns
 * its selected width and the strictest artist/family/profile geometry floor. Keep the browser oracle
 * on that complete replay contract so exact canonical equality still catches every stale tip,
 * pipeline, mapping, scatter and pressure field without mistaking intentional stroke-local capture
 * for catalogue drift.
 */
export function expectedPersistedDynamicsForDefaultSelection(
  selection: StudioBrushCatalogSelection,
) {
  if (!selection.brushDynamics) return null;
  const captured = captureStudioDrawPointerPressureContract({
    drawMode: "pen",
    brush: selection.runtimeBrushId,
    brushDynamics: selection.brushDynamics,
    pressureMinSize: DEFAULT_STUDIO_BRUSH_SNAPSHOT.pressureMinSize,
    strokeWidth: selection.defaultWidth,
  }, true).brushDynamics;
  invariant(
    captured,
    `${selection.catalogId}: catalogue dynamics did not produce a persisted stroke contract`,
  );
  return captured;
}

export function assertProductBrushCatalogContract(): {
  presetCount: number;
  catalogItemCount: number;
  coreCatalogItemCount: number;
  proCatalogItemCount: number;
} {
  const presetIds = BRUSH_PRESETS.map((preset) => preset.id);
  const catalogIds = STUDIO_ALL_BRUSH_CATALOG_ITEMS.map((item) => item.id);
  const catalogNames = STUDIO_ALL_BRUSH_CATALOG_ITEMS.map((item) => item.name);
  const coreCatalogItems = STUDIO_ALL_BRUSH_CATALOG_ITEMS
    .filter((item) => item.source === "core");
  const coreCatalogIds = coreCatalogItems.map((item) => item.id);
  const proCatalogIds = STUDIO_ALL_BRUSH_CATALOG_ITEMS
    .filter((item) => item.source === "pro")
    .map((item) => item.id);
  const presetById = new Map(BRUSH_PRESETS.map((preset) => [preset.id, preset]));

  invariant(presetIds.length > 0, "BRUSH_PRESETS must not be empty");
  invariant(catalogIds.length > 0, "the product brush catalogue must not be empty");
  invariant(
    new Set(presetIds).size === presetIds.length,
    "BRUSH_PRESETS contains duplicate ids",
  );
  invariant(
    new Set(catalogIds).size === catalogIds.length,
    "the full product brush catalogue contains duplicate ids",
  );
  invariant(
    new Set(catalogNames).size === catalogNames.length,
    "the full product brush catalogue contains duplicate names, making UI selections ambiguous",
  );
  invariant(
    coreCatalogIds.length === presetIds.length
      && coreCatalogIds.every((id) => presetById.has(id)),
    "the product catalogue core partition does not contain exactly the BRUSH_PRESETS ids",
  );
  invariant(
    coreCatalogItems.every((item) => {
      const preset = presetById.get(item.id);
      return preset?.name === item.name
        && preset.defaultWidth === item.defaultWidth
        && preset.defaultOpacity === item.defaultOpacity;
    }),
    "the product catalogue core metadata has drifted from BRUSH_PRESETS",
  );
  invariant(
    catalogIds.length === coreCatalogIds.length + proCatalogIds.length,
    "the product catalogue contains an item outside the core/pro partitions",
  );
  invariant(
    new Set(REQUESTED_BRUSH_VERIFY_IDS).size === REQUESTED_BRUSH_VERIFY_IDS.length,
    "TOONSPECTRUM_BRUSH_VERIFY_IDS contains duplicate ids",
  );
  invariant(
    BRUSH_MATRIX_CATALOG_COUNT === REQUESTED_BRUSH_VERIFY_ID_SET.size
      || REQUESTED_BRUSH_VERIFY_IDS.length === 0,
    "TOONSPECTRUM_BRUSH_VERIFY_IDS contains an unknown product brush id",
  );
  invariant(
    JSON.stringify(catalogIds) === JSON.stringify([...coreCatalogIds, ...proCatalogIds]),
    "the product catalogue no longer exposes the ordered core-then-pro selection contract",
  );

  return {
    presetCount: presetIds.length,
    catalogItemCount: catalogIds.length,
    coreCatalogItemCount: coreCatalogIds.length,
    proCatalogItemCount: proCatalogIds.length,
  };
}
