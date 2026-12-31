/**
 * Reproducible browser gate for Studio's unified brush catalogue and stroke durability.
 *
 * The harness intentionally drives the shipped UI rather than importing renderer internals:
 * - exactly one desktop built-in catalogue session and no inspector quick-shelf duplicate,
 * - every current built-in preset selected, fast-drawn, visually changed, undone, and redone,
 * - every core preset (or every product preset in opt-in exhaustive mode) survives a sparse
 *   300 px move with visible ink in every route segment and the exact selected runtime brush id
 *   in autosave,
 * - the shipped UI selection list exactly matches the unique full product catalogue, whose core
 *   partition must exactly match BRUSH_PRESETS,
 * - line/rect/ellipse/triangle/polygon Smart Shape gestures persist as the selected brush's exact
 *   snapped outline (rather than reverting to the original freehand gesture), without collapsing
 *   the hand-drawn bounds,
 * - every registered mobile-catalogue brush is exposed and its interactive target is at least
 *   44×44 CSS px,
 * - pointerup alone makes an opaque deferred stroke durable, and a second deferred stroke plus an
 *   immediate navigation survives pagehide through emergency autosave + restore.
 *
 * Run after `pnpm build`:
 *   pnpm verify:studio-brushes
 * Exhaustive full-catalogue long-route audit without repeating the short matrix:
 *   TOONSPECTRUM_ALL_BRUSH_LONG_MATRIX=1 TOONSPECTRUM_BRUSH_LONG_ONLY=1 \
 *     pnpm verify:studio-brushes
 * Focused paint → eraser → paint browser regression (desktop short + core long routes):
 *   TOONSPECTRUM_BRUSH_VERIFY_IDS=perfect-marker,kneaded-eraser,marker \
 *     TOONSPECTRUM_DRAWING_ONLY=1 pnpm verify:studio-brushes
 * Resume one independent product gate after a failure without replaying completed matrices:
 *   TOONSPECTRUM_BRUSH_VERIFY_STAGE=mobile pnpm verify:studio-brushes
 * Screenshots/logs:
 *   TOONSPECTRUM_BRUSH_VERIFY_DIR=/tmp/my-run pnpm verify:studio-brushes
 */
import { type ChildProcess } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { type Browser, chromium } from "playwright";

import { STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS, STUDIO_ALL_BRUSH_CATALOG_ITEMS, STUDIO_PAINT_BRUSH_CATALOG_ITEMS, STUDIO_ERASER_BRUSH_CATALOG_ITEMS } from "../apps/web/src/domains/creator/brush/studio-brush-catalog";

import { writeStudioBrushBrowserReceipt } from "./lib/studio-brush-browser-receipt";
import { type DeferredDurabilityResult } from "./lib/studio-durability-viewport";
import { cleanScratchDir, findFreePort, spawnVitePreview, waitForServer, stopChildProcess } from "./lib/studio-verify-preview-harness.mjs";
import { type DesktopBrushResult, type LongBrushResult, type SmartShapeResult, type MobileTouchResult, log, REQUESTED_BRUSH_VERIFY_IDS, ALL_BRUSH_LONG_MATRIX, SCRATCH, assertProductBrushCatalogContract, invariant, LONG_BRUSH_CATALOG_COUNT, BRUSH_MATRIX_CATALOG_ITEMS, LOG_PATH, BRUSH_MATRIX_CATALOG_COUNT } from "./verify-studio-brushes-catalog.mts";
import { runDesktopBrushMatrix } from "./verify-studio-brushes-desktop-matrix.mts";
import { runMobileTouchAudit, runDeferredDurabilityAudit } from "./verify-studio-brushes-durability.mts";
import { runLongBrushMatrix } from "./verify-studio-brushes-long-matrix.mts";
import { runSmartShapeMatrix } from "./verify-studio-brushes-shape.mts";

const EVIDENCE_RECEIPT_PATH = fileURLToPath(
  new URL("../tests/benchmarks/results/studio-brush-browser.json", import.meta.url),
);

/**
 * Writes the wave's receipt from the run that just passed: local runs update the checked-in
 * proof, CI publishes the same receipt alongside its evidence without modifying source. Hand-transcribing it from
 * stdout is how the receipt came to claim full route coverage while the same run's log recorded a
 * discrete carrier at four sixths — a number no assertion could catch, because both the claim and
 * the check were typed by the same hand. Only a complete, unfiltered run may author it: a focused
 * or single-stage run would otherwise overwrite the wave's proof with a partial one.
 */
function writeBrowserEvidenceReceipt(run: {
  desktop: DesktopBrushResult | null;
  longBrushes: LongBrushResult | null;
  smartShapes: SmartShapeResult | null;
  mobile: MobileTouchResult | null;
  durability: DeferredDurabilityResult | null;
}): void {
  const { desktop, longBrushes, smartShapes, mobile, durability } = run;
  if (!desktop || !longBrushes || !smartShapes || !mobile || !durability) {
    log("receipt: skipped — not every stage ran, so this run cannot author the wave's proof");
    return;
  }
  if (REQUESTED_BRUSH_VERIFY_IDS.length > 0 || ALL_BRUSH_LONG_MATRIX) {
    log("receipt: skipped — brush selection was filtered, so the counts are not the shipped set");
    return;
  }
  const listedCoreCount = STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS.filter(
    (item) => item.source === "core",
  ).length;
  const receipt = {
    schemaVersion: 2,
    measuredAt: new Date().toISOString(),
    command: "pnpm run verify:studio-brushes",
    status: "pass",
    catalog: {
      total: STUDIO_ALL_BRUSH_CATALOG_ITEMS.length,
      core: STUDIO_ALL_BRUSH_CATALOG_ITEMS.filter((item) => item.source === "core").length,
      pro: STUDIO_ALL_BRUSH_CATALOG_ITEMS.filter((item) => item.source === "pro").length,
      paint: STUDIO_PAINT_BRUSH_CATALOG_ITEMS.length,
      erase: STUDIO_ERASER_BRUSH_CATALOG_ITEMS.length,
      quarantined:
        STUDIO_ALL_BRUSH_CATALOG_ITEMS.length - STUDIO_LISTED_ALL_BRUSH_CATALOG_ITEMS.length,
    },
    desktop: {
      stabilityRounds: desktop.stabilityRounds,
      uniquePresetCount: desktop.uniquePresetCount,
      selectedAndRendered: desktop.evidence.filter((entry) => entry.selected && entry.visualChanged)
        .length,
      undoPassed: desktop.evidence.filter((entry) => entry.undoRestoredPixels).length,
      redoPassed: desktop.evidence.filter((entry) => entry.redoRestoredStroke).length,
      uiCatalogMatchSkipped: desktop.uiCatalogMatchSkipped,
      surveyMode: desktop.surveyMode,
      errorCount: desktop.errorCount,
      // Per-eraser lift, kept in the receipt because it is the only place the erase behaviour is
      // recorded: a standard eraser must clear its ink, a kneaded one must only lighten it.
      erasers: Object.fromEntries(
        desktop.evidence
          .filter((entry) => entry.operation === "erase")
          .map((entry) => [entry.id, {
            operation: entry.operation,
            liveRetainedLayerActive: entry.eraseLiveOperationActive,
            residualEnergyRatio: entry.eraseResidualRatio,
            lowerQuartileResidual: entry.eraseLift?.lowerQuartileResidual ?? null,
          }]),
      ),
    },
    longRouteCore: {
      passed: longBrushes.presetCount,
      total: listedCoreCount,
      totalSegmentsPerTool: longBrushes.totalSegmentsPerTool,
      continuousPolicyTools: longBrushes.continuousPolicyTools,
      discretePolicyTools: longBrushes.discretePolicyTools,
      continuousMinimumVisibleSegments: longBrushes.continuousMinimumVisibleSegments,
      discreteMinimumVisibleSegments: longBrushes.discreteMinimumVisibleSegments,
      toolsBelowFullCoverage: longBrushes.toolsBelowFullCoverage,
      continuousPolicyFailures: longBrushes.evidence.filter(
        (entry) => entry.qualityPolicy !== "record-only-discrete" && !entry.qualityOk,
      ).length,
      undoPassed: longBrushes.evidence.filter((entry) => entry.undoRestoredPixels).length,
      representativePersistedPathDistancePx:
        longBrushes.evidence[0]?.persistedPathDistance ?? 0,
      qualityPolicyCounts: longBrushes.qualityPolicyCounts,
      errorCount: longBrushes.errorCount,
    },
    smartShapes: {
      passed: smartShapes.evidence.filter(
        (entry) => entry.persistenceMatched && entry.visualChanged,
      ).length,
      total: smartShapes.evidence.length,
      representation: smartShapes.evidence[0]?.persistenceRepresentation ?? null,
      errorCount: smartShapes.errorCount,
    },
    mobile: {
      paintSelections: mobile.selectionCount,
      eraserSelections: mobile.eraserSelectionCount,
      interactiveTargets: mobile.interactiveTargetCount,
      minimumTargetWidthPx: mobile.minimumWidth,
      minimumTargetHeightPx: mobile.minimumHeight,
      undersizedTargets: mobile.undersized.length,
      errorCount: mobile.errorCount,
    },
    pointerUpDurability: {
      receiptMarkerReason: durability.receiptMarkerReason,
      receiptSettledInMs: Number(durability.receiptSettledInMs.toFixed(2)),
      receiptStrokeCount: durability.receiptStrokeCount,
      survivorMarkerReason: durability.survivorMarkerReason,
      survivorStrokeCount: durability.survivorStrokeCount,
      unloadPromptHeldMs: durability.unloadPromptHeldMs,
      navigationIssuedInMs: Number(durability.navigationIssuedInMs.toFixed(2)),
      unloadGuardShown: durability.unloadGuardShown,
      payloadContainsEveryStroke: durability.payloadContainsEveryStroke,
      recoveryBannerShown: durability.recoveryBannerShown,
      recoveredPixelsChanged: durability.recoveredPixelsChanged,
      recoveryMode: durability.recoveryMode,
      recoveredStrokeVisibleSegments: durability.recoveredStrokeVisibleSegments,
      errorCount: durability.errorCount,
    },
  };
  const output = writeStudioBrushBrowserReceipt({
    receipt, checkedInPath: EVIDENCE_RECEIPT_PATH, evidenceDirectory: SCRATCH,
    ci: process.env.CI === "1" || process.env.CI === "true",
  });
  log(`receipt: wrote ${output}`);
}

function cleanScratch(): void {
  cleanScratchDir({
    directory: SCRATCH,
    filePrefix: "studio-brush-",
    extensions: [".png", ".log"],
  });
}

async function main(): Promise<void> {
  cleanScratch();
  const catalogContract = assertProductBrushCatalogContract();
  log(
    `catalog contract: ${catalogContract.presetCount} core presets + `
      + `${catalogContract.proCatalogItemCount} pro presets = `
      + `${catalogContract.catalogItemCount} unique product selections`,
  );
  const drawingOnly = process.env.TOONSPECTRUM_DRAWING_ONLY === "1";
  const shapesOnly = process.env.TOONSPECTRUM_SHAPES_ONLY === "1";
  const longOnly = process.env.TOONSPECTRUM_BRUSH_LONG_ONLY === "1";
  const requestedStage = process.env.TOONSPECTRUM_BRUSH_VERIFY_STAGE?.trim() ?? "";
  const supportedStages = ["desktop", "long", "shapes", "mobile", "durability"] as const;
  invariant(
    requestedStage === "" || supportedStages.some((stage) => stage === requestedStage),
    `unsupported TOONSPECTRUM_BRUSH_VERIFY_STAGE: ${requestedStage}`,
  );
  invariant(
    requestedStage === "" || (!drawingOnly && !shapesOnly && !longOnly),
    "TOONSPECTRUM_BRUSH_VERIFY_STAGE cannot be combined with legacy only-stage flags",
  );
  const runDesktop = requestedStage
    ? requestedStage === "desktop"
    : !shapesOnly && !longOnly;
  const runLong = requestedStage ? requestedStage === "long" : !shapesOnly;
  const runShapes = requestedStage
    ? requestedStage === "shapes"
    : !drawingOnly && !longOnly;
  const runMobile = requestedStage
    ? requestedStage === "mobile"
    : !drawingOnly && !shapesOnly && !longOnly;
  const runDurability = requestedStage
    ? requestedStage === "durability"
    : !drawingOnly && !shapesOnly && !longOnly;
  invariant(
    !(shapesOnly && longOnly),
    "TOONSPECTRUM_SHAPES_ONLY and TOONSPECTRUM_BRUSH_LONG_ONLY cannot be combined",
  );
  invariant(
    !runLong || LONG_BRUSH_CATALOG_COUNT > 0,
    "the requested brush subset contains no brush admitted by the selected long-matrix mode",
  );
  if (REQUESTED_BRUSH_VERIFY_IDS.length > 0) {
    log(
      `focused brush subset: ${BRUSH_MATRIX_CATALOG_ITEMS.map((item) => item.id).join(", ")}`,
    );
  }
  const externalOrigin = process.env.TOONSPECTRUM_VERIFY_ORIGIN?.trim();
  const port = externalOrigin ? null : await findFreePort();
  const origin = externalOrigin
    ? `${externalOrigin.replace(/\/+$/, "")}/`
    : `http://127.0.0.1:${port}/`;
  const studioUrl = `${origin}studio/canvas`;
  const server: ChildProcess | null = port === null
    ? null
    : spawnVitePreview({
      port, runner: "node-vite-bin", logPath: LOG_PATH,
      outDir: process.env.TOONSPECTRUM_VERIFY_DIST?.trim() || undefined,
    });

  let browser: Browser | null = null;
  try {
    await waitForServer(origin);
    // 샌드박스 이미지가 저장소의 Playwright 고정판과 다른 Chromium 리비전을 담고 있을 때
    // playwright.config.ts 와 같은 규약으로 실행 파일 경로를 받아들인다.
    browser = await chromium.launch({
      headless: true,
      ...(process.env.TOONSPECTRUM_BRUSH_VERIFY_GPU === "1" ? { channel: "chromium" } : {}),
      args: ["--no-sandbox", ...(process.env.TOONSPECTRUM_BRUSH_VERIFY_GPU === "1" ? ["--enable-unsafe-webgpu", "--use-gpu-in-tests"] : [])],
      ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH
        ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH }
        : {}),
    });
    const desktop = runDesktop ? await runDesktopBrushMatrix(browser, studioUrl) : null;
    if (desktop) {
      writeFileSync(join(SCRATCH, "studio-brush-desktop-result.json"), JSON.stringify(desktop, null, 2));
      invariant(
        desktop.ok,
        `desktop ${BRUSH_MATRIX_CATALOG_COUNT}-brush matrix failed`,
      );
    }
    const longBrushes = runLong ? await runLongBrushMatrix(browser, studioUrl) : null;
    if (longBrushes) {
      writeFileSync(join(SCRATCH, "studio-brush-long-result.json"), JSON.stringify(longBrushes, null, 2));
      invariant(
        longBrushes.ok,
        `long ${LONG_BRUSH_CATALOG_COUNT}-brush matrix failed`,
      );
    }
    const smartShapes = runShapes ? await runSmartShapeMatrix(browser, studioUrl) : null;
    if (smartShapes) invariant(smartShapes.ok, "Smart Shape matrix failed");
    const mobile = runMobile ? await runMobileTouchAudit(browser, studioUrl) : null;
    if (mobile) invariant(mobile.ok, "mobile catalogue touch audit failed");
    const durability = runDurability
      ? await runDeferredDurabilityAudit(browser, origin, studioUrl)
      : null;
    if (durability) invariant(durability.ok, "deferred stroke durability audit failed");

    await browser.close();
    browser = null;
    log(
      REQUESTED_BRUSH_VERIFY_IDS.length > 0
        ? `ALL ${BRUSH_MATRIX_CATALOG_COUNT} FOCUSED BRUSH GATES OK`
        : longOnly
          ? `ALL ${LONG_BRUSH_CATALOG_COUNT} LONG-ROUTE BRUSH GATES OK`
          : "ALL BRUSH AND SMART SHAPE BROWSER GATES OK",
    );
    writeBrowserEvidenceReceipt({ desktop, longBrushes, smartShapes, mobile, durability });
    const stageReport = {
      ok: true,
      stage: requestedStage || "all",
      finishedAt: new Date().toISOString(),
      scratch: SCRATCH,
      desktop, longBrushes, smartShapes, mobile, durability,
    };
    writeFileSync(join(SCRATCH, `studio-brush-${requestedStage || "all"}-report.json`),
      JSON.stringify(stageReport, null, 2));
    console.log(JSON.stringify(stageReport, null, 2));
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (server) await stopChildProcess(server).catch(() => undefined);
  }
}

void main().then(
  () => process.exit(0),
  (error: unknown) => {
    log(`FATAL: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    process.exit(1);
  },
);
