/**
 * Print-geometry resolution math and dialogue-ruby enrichment helpers for
 * `studio-export-package-preflight.ts`. Pure — no canvas/DOM I/O.
 */

import type {
  DialogueBatchItem,
  DialogueElementLike,
  DialoguePageLike,
} from "../lettering/studio-dialogue-batch";
import {
  formatDialogueTextWithRubyPreview,
  type DialogueRubySpan,
} from "../lettering/studio-dialogue-ruby";
import { exportScaleLabel } from "./export-scale-label";

export type StudioExportGeometryInput = {
  /** Authored canvas width in CSS pixels. */
  widthPx: number;
  /** Authored canvas height in CSS pixels (per page or max). */
  heightPx: number;
  /** Target output DPI (72 for screen, 300 for print-class). */
  dpi: number;
  /** Trim (finished) width in millimeters. Optional for webtoon-only packs. */
  trimWidthMm?: number;
  trimHeightMm?: number;
  /** Bleed on each side in millimeters. */
  bleedMm?: number;
};

export type StudioExportPackageIssueSeverity = "error" | "warning";

export type StudioExportPackageIssueCode =
  | "PAGE_COUNT_INVALID"
  | "PAGE_RANGE_INVALID"
  | "PAGE_RANGE_EMPTY"
  | "DPI_INVALID"
  | "DIMENSIONS_INVALID"
  | "TRIM_INVALID"
  | "BLEED_INVALID"
  | "BLEED_EXCEEDS_TRIM"
  | "PRINT_DPI_BELOW_TARGET"
  | "PRINT_DPI_UNREACHABLE"
  | "DIALOGUE_TXT_REQUIRED"
  | "DIALOGUE_TXT_EMPTY";

export interface StudioExportPackageIssue {
  code: StudioExportPackageIssueCode;
  severity: StudioExportPackageIssueSeverity;
  message: string;
}

/** Inclusive DPI bounds for print/export geometry editors and validation. */
export const STUDIO_EXPORT_DPI_RANGE = { min: 36, max: 1200 } as const;
/** Inclusive bleed (mm) bounds for print/export geometry editors and validation. */
export const STUDIO_EXPORT_BLEED_MM_RANGE = { min: 0, max: 50 } as const;
/** Inclusive trim (mm) bounds for print/export geometry editors (aligned with MAX_MM). */
export const STUDIO_EXPORT_TRIM_MM_RANGE = { min: 0.1, max: 2_000 } as const;

/** Millimetres per inch — used for DPI ↔ physical size conversion. */
const MM_PER_INCH = 25.4;

/** Convert millimetres to CSS/device-independent pixels at a target DPI. */
export function mmToPxAtDpi(mm: number, dpi: number): number {
  return (mm / MM_PER_INCH) * dpi;
}

/** Convert pixels to millimetres at a target DPI. */
export function pxToMmAtDpi(px: number, dpi: number): number {
  return (px / dpi) * MM_PER_INCH;
}

export type StudioExportGeometryPresetId = "webtoon72" | "print300-b6" | "print300-a4";

/**
 * Named geometry presets for export preflight editors.
 * `webtoon72` is screen-only (no trim/bleed); print presets include B6/A4 trim + 3 mm bleed.
 */
export function studioExportGeometryPreset(
  id: StudioExportGeometryPresetId
): Pick<StudioExportGeometryInput, "dpi" | "trimWidthMm" | "trimHeightMm" | "bleedMm"> {
  if (id === "print300-b6") {
    return { dpi: 300, trimWidthMm: 148, trimHeightMm: 210, bleedMm: 3 };
  }
  if (id === "print300-a4") {
    return { dpi: 300, trimWidthMm: 210, trimHeightMm: 297, bleedMm: 3 };
  }
  return { dpi: 72 };
}

/**
 * Recommend an integer export scale for the 1–3 button row in the export menu.
 *
 * @deprecated No production caller remains; retained only so the regression suite can pin the
 * legacy clamp it replaced. Do not use it to report or record resolution.
 */
export function recommendExportScaleForPrint(input: {
  canvasWidthPx: number;
  canvasHeightPx: number;
  trimWidthMm: number;
  trimHeightMm: number;
  dpi: number;
}): number {
  const { canvasWidthPx, canvasHeightPx, trimWidthMm, trimHeightMm, dpi } = input;
  if (
    !(canvasWidthPx > 0)
    || !(canvasHeightPx > 0)
    || !(trimWidthMm > 0)
    || !(trimHeightMm > 0)
    || !(dpi > 0)
  ) {
    return 1;
  }
  const targetW = mmToPxAtDpi(trimWidthMm, dpi);
  const targetH = mmToPxAtDpi(trimHeightMm, dpi);
  const needed = Math.max(targetW / canvasWidthPx, targetH / canvasHeightPx);
  return Math.min(3, Math.max(1, Math.round(needed)));
}

/**
 * Longest safe canvas side for a single `stage.toCanvas()` export — the conservative
 * cross-browser limit already used by the strip exporter (`studio-export.MAX_CANVAS_DIM`).
 */
export const STUDIO_EXPORT_MAX_CANVAS_DIM = 16_384;
/**
 * Total pixel budget for one exported canvas. Browsers cap canvas *area* as well as side
 * length (desktop Chrome/Safari refuse past ≈268 MPix and return a blank canvas), and every
 * exported pixel costs 4 bytes of RGBA plus the encoder's copy. 100 MPix ≈ 400 MB per buffer
 * is the conservative desktop-print ceiling — roughly A2 at 300 DPI.
 */
export const STUDIO_EXPORT_MAX_CANVAS_PIXELS = 100_000_000;

function floorToHundredth(value: number): number {
  return Math.floor(value * 100) / 100;
}

function ceilToHundredth(value: number): number {
  return Math.ceil(value * 100) / 100;
}

export function createExportPackageIssue(
  code: StudioExportPackageIssueCode,
  severity: StudioExportPackageIssueSeverity,
  message: string
): StudioExportPackageIssue {
  return { code, severity, message };
}

export function finiteExportNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Largest export scale that still produces a canvas the browser will actually rasterize.
 */
export function studioExportMaxSafeScale(input: {
  canvasWidthPx: number;
  canvasHeightPx: number;
  maxCanvasDim?: number;
  maxCanvasPixels?: number;
}): number {
  const {
    canvasWidthPx,
    canvasHeightPx,
    maxCanvasDim = STUDIO_EXPORT_MAX_CANVAS_DIM,
    maxCanvasPixels = STUDIO_EXPORT_MAX_CANVAS_PIXELS,
  } = input;
  if (!(canvasWidthPx > 0) || !(canvasHeightPx > 0)) return 1;
  const bySide = maxCanvasDim / Math.max(canvasWidthPx, canvasHeightPx);
  const byArea = Math.sqrt(maxCanvasPixels / (canvasWidthPx * canvasHeightPx));
  return Math.max(0.01, floorToHundredth(Math.min(bySide, byArea)));
}

export interface StudioExportPrintPlanInput {
  /** Authored canvas size in CSS pixels. */
  canvasWidthPx: number;
  canvasHeightPx: number;
  /** Target output DPI the author asked for. */
  dpi: number;
  trimWidthMm: number;
  trimHeightMm: number;
  bleedMm?: number;
  /** Export scale currently selected in the menu. */
  exportScale: number;
  maxCanvasDim?: number;
  maxCanvasPixels?: number;
}

export interface StudioExportPrintPlan {
  readonly targetDpi: number;
  /** Physical deliverable = trim + bleed on every side. */
  readonly outputWidthMm: number;
  readonly outputHeightMm: number;
  /** Pixels the deliverable needs at the target DPI. */
  readonly requiredWidthPx: number;
  readonly requiredHeightPx: number;
  /** Exact (unclamped) scale that would hit the target DPI. */
  readonly neededScale: number;
  readonly maxSafeScale: number;
  /** Scale we can actually recommend: needed, never below 1×, never past the safe ceiling. */
  readonly recommendedScale: number;
  readonly recommendedDpi: number;
  readonly recommendedWidthPx: number;
  readonly recommendedHeightPx: number;
  readonly currentScale: number;
  readonly currentWidthPx: number;
  readonly currentHeightPx: number;
  /** DPI the current export scale really delivers against the output box. */
  readonly currentDpi: number;
  readonly meetsTargetDpi: boolean;
  /** False when even the safe ceiling cannot reach the target — the canvas is too small. */
  readonly reachable: boolean;
  /** Canvas size that would reach the target DPI at `recommendedScale`. */
  readonly requiredCanvasWidthPx: number;
  readonly requiredCanvasHeightPx: number;
  /** How far the printed page overruns the output box (canvas aspect ≠ output aspect). */
  readonly overflowWidthMm: number;
  readonly overflowHeightMm: number;
  readonly issue: StudioExportPackageIssue | null;
}

/**
 * Pixels the export actually produces at a scale (truncation matches HTML canvas spec).
 */
function dpiForScale(input: {
  canvasWidthPx: number;
  canvasHeightPx: number;
  outputWidthMm: number;
  outputHeightMm: number;
  scale: number;
}): { dpi: number; widthPx: number; heightPx: number } {
  const widthPx = Math.max(1, Math.floor(input.canvasWidthPx * input.scale));
  const heightPx = Math.max(1, Math.floor(input.canvasHeightPx * input.scale));
  const dpi = Math.min(
    widthPx / (input.outputWidthMm / MM_PER_INCH),
    heightPx / (input.outputHeightMm / MM_PER_INCH)
  );
  return { dpi, widthPx, heightPx };
}

/**
 * Plan the print resolution of a raster export.
 */
export function planStudioExportPrintGeometry(
  input: StudioExportPrintPlanInput
): StudioExportPrintPlan | null {
  const bleed = input.bleedMm != null && input.bleedMm >= 0 ? input.bleedMm : 0;
  const outputWidthMm = input.trimWidthMm + bleed * 2;
  const outputHeightMm = input.trimHeightMm + bleed * 2;
  if (
    !(input.canvasWidthPx > 0)
    || !(input.canvasHeightPx > 0)
    || !(input.dpi > 0)
    || !(outputWidthMm > 0)
    || !(outputHeightMm > 0)
  ) {
    return null;
  }
  const currentScale = input.exportScale > 0 ? input.exportScale : 1;
  const requiredWidthPx = Math.ceil(mmToPxAtDpi(outputWidthMm, input.dpi));
  const requiredHeightPx = Math.ceil(mmToPxAtDpi(outputHeightMm, input.dpi));
  const neededScale = Math.max(
    requiredWidthPx / input.canvasWidthPx,
    requiredHeightPx / input.canvasHeightPx
  );
  const maxSafeScale = studioExportMaxSafeScale({
    canvasWidthPx: input.canvasWidthPx,
    canvasHeightPx: input.canvasHeightPx,
    ...(input.maxCanvasDim != null ? { maxCanvasDim: input.maxCanvasDim } : {}),
    ...(input.maxCanvasPixels != null ? { maxCanvasPixels: input.maxCanvasPixels } : {}),
  });
  const scaleCeiling = Math.max(1, maxSafeScale);
  let recommendedScale = Math.min(scaleCeiling, Math.max(1, ceilToHundredth(neededScale)));
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const widthPx = Math.floor(input.canvasWidthPx * recommendedScale);
    const heightPx = Math.floor(input.canvasHeightPx * recommendedScale);
    if (widthPx >= requiredWidthPx && heightPx >= requiredHeightPx) break;
    const nudged = Math.min(scaleCeiling, ceilToHundredth(recommendedScale + 0.01));
    if (nudged <= recommendedScale) break;
    recommendedScale = nudged;
  }

  const geometry = {
    canvasWidthPx: input.canvasWidthPx,
    canvasHeightPx: input.canvasHeightPx,
    outputWidthMm,
    outputHeightMm,
  };
  const recommended = dpiForScale({ ...geometry, scale: recommendedScale });
  const current = dpiForScale({ ...geometry, scale: currentScale });

  const reachable = recommended.dpi >= input.dpi - 0.05;
  const meetsTargetDpi = current.dpi >= input.dpi - 0.05;
  const requiredCanvasWidthPx = Math.ceil(requiredWidthPx / recommendedScale);
  const requiredCanvasHeightPx = Math.ceil(requiredHeightPx / recommendedScale);
  const printedWidthMm = pxToMmAtDpi(current.widthPx, current.dpi);
  const printedHeightMm = pxToMmAtDpi(current.heightPx, current.dpi);

  let planIssue: StudioExportPackageIssue | null = null;
  if (!reachable) {
    planIssue = createExportPackageIssue(
      "PRINT_DPI_UNREACHABLE",
      "error",
      `현재 캔버스(${input.canvasWidthPx}×${input.canvasHeightPx}px)로는 ${Math.round(input.dpi)}DPI `
        + `${outputWidthMm}×${outputHeightMm}mm 원고를 만들 수 없어요. `
        + `안전 배율 상한 ${maxSafeScale}×에서는 최대 ${Math.round(recommended.dpi)}DPI까지 가능해요. `
        + `캔버스를 ${requiredCanvasWidthPx}×${requiredCanvasHeightPx}px 이상으로 키운 뒤 다시 내보내세요. `
        + `지금 저장하면 파일에는 실제 해상도 ${Math.round(current.dpi)}DPI가 기록돼요.`
    );
  } else if (!meetsTargetDpi) {
    planIssue = createExportPackageIssue(
      "PRINT_DPI_BELOW_TARGET",
      "error",
      `현재 배율 ${exportScaleLabel(currentScale)}는 ${current.widthPx}×${current.heightPx}px = 실제 `
        + `${Math.round(current.dpi)}DPI라 목표 ${Math.round(input.dpi)}DPI에 못 미쳐요. `
        + `"배율 권장"으로 ${recommendedScale}×(${recommended.widthPx}×${recommended.heightPx}px, `
        + `${Math.round(recommended.dpi)}DPI)를 적용하세요.`
    );
  }

  return {
    targetDpi: input.dpi,
    outputWidthMm,
    outputHeightMm,
    requiredWidthPx,
    requiredHeightPx,
    neededScale,
    maxSafeScale,
    recommendedScale,
    recommendedDpi: recommended.dpi,
    recommendedWidthPx: recommended.widthPx,
    recommendedHeightPx: recommended.heightPx,
    currentScale,
    currentWidthPx: current.widthPx,
    currentHeightPx: current.heightPx,
    currentDpi: current.dpi,
    meetsTargetDpi,
    reachable,
    requiredCanvasWidthPx,
    requiredCanvasHeightPx,
    overflowWidthMm: Math.max(0, printedWidthMm - outputWidthMm),
    overflowHeightMm: Math.max(0, printedHeightMm - outputHeightMm),
    issue: planIssue,
  };
}

type DialogueElementWithRuby = DialogueElementLike & {
  rubySpans?: readonly DialogueRubySpan[];
};

/** pageId + element id → source element for ruby lookup (export-only, pure). */
function dialogueElementLookup(
  pages: readonly DialoguePageLike[]
): Map<string, DialogueElementWithRuby> {
  const map = new Map<string, DialogueElementWithRuby>();
  for (const page of pages) {
    for (const element of page.elements) {
      map.set(`${page.id}\0${element.id}`, element as DialogueElementWithRuby);
    }
  }
  return map;
}

/**
 * Prefer 漢字(かんじ) plain-text ruby preview on cue text when the source element
 * carries `rubySpans`. Items without spans keep raw text.
 */
export function enrichDialogueItemsWithRubyPreview(
  items: readonly DialogueBatchItem[],
  pages: readonly DialoguePageLike[]
): DialogueBatchItem[] {
  const byKey = dialogueElementLookup(pages);
  return items.map((item) => {
    const element = byKey.get(`${item.pageId}\0${item.id}`);
    const rubySpans = element?.rubySpans;
    if (!rubySpans?.length) return item;
    const text = formatDialogueTextWithRubyPreview(item.text, rubySpans);
    return text === item.text ? item : { ...item, text };
  });
}
