import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { type Browser } from "playwright";

import { STUDIO_CANONICAL_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS } from "../apps/web/src/domains/creator/brush/studio-brush-catalog";

import { eraserLiftMatchesPreset } from "./lib/studio-brush-eraser-evidence";
import { activateDesktopPen } from "./lib/studio-desktop-brush-activation";
import { type DesktopBrushResult, DEBUG_BRUSH_VERIFIER, log, SCRATCH, BRUSH_MATRIX_CATALOG_COUNT, invariant, type BrushStrokeEvidence, DESKTOP_STABILITY_CASES, DESKTOP_SURVEY_MODE, surveyFailures, STABILITY_ROUNDS, PRODUCT_BRUSH_CATALOG_COUNT, BUILT_IN_BRUSH_PRESET_COUNT } from "./verify-studio-brushes-catalog.mts";
import { verifyDesktopPreset } from "./verify-studio-brushes-desktop-preset.mts";
import { collectBrowserErrors, prepareStudioPage, openDesktopCatalog, assertUiBrushCatalogMatchesProductCatalog, closeDesktopCatalog, activateDesktopEraser, assertUiEraserQuickPickerMatchesProductCatalog, clearStudioVerifierOriginStorage, reportBrowserErrors } from "./verify-studio-brushes-session.mts";

export async function runDesktopBrushMatrix(browser: Browser, studioUrl: string): Promise<DesktopBrushResult> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  const page = await context.newPage();
  if (DEBUG_BRUSH_VERIFIER) {
    page.on("console", (entry) => log(`console(${entry.type()}):${entry.text()}`));
  }
  const errors = collectBrowserErrors(page, "desktop-brushes", studioUrl);
  const screenshot = join(SCRATCH, `studio-brush-desktop-${BRUSH_MATRIX_CATALOG_COUNT}.png`);
  const catalogScreenshot = join(SCRATCH, "studio-brush-desktop-catalog.png");

  try {
    await prepareStudioPage(page, studioUrl);
    await activateDesktopPen(page);
    if (DEBUG_BRUSH_VERIFIER) {
      const flag = await page.evaluate(
        () => (globalThis as { __debugPerfectInk?: boolean }).__debugPerfectInk,
      );
      log(`DEBUG global __debugPerfectInk=${String(flag)}`);
    }

    // Desktop palettes now mount their contents inside an explicit popup. Open it through the
    // shipped control before asserting the summary; waiting for unmounted content never tests ink.
    const subToolsTrigger = page.locator('[data-studio-drawing-palette-icon-trigger="sub-tools"]');
    if (await subToolsTrigger.count() > 0
      && await subToolsTrigger.getAttribute("aria-expanded") !== "true") {
      await subToolsTrigger.click();
    }
    const summary = page.locator('[data-studio-inspector-brush-summary="true"]');
    await summary.waitFor({ state: "attached", timeout: 45_000 });
    const inspectorSummaryCount = await summary.count();
    const inspectorQuickTrayCount = await page
      .locator('[data-testid="studio-inspector-context-drawing"]')
      .locator('[data-studio-brush-tray="true"], [data-studio-open-brush-library="true"]')
      .count();
    invariant(inspectorSummaryCount === 1, "desktop inspector is missing its read-only brush summary");
    invariant(inspectorQuickTrayCount === 0, "desktop inspector still duplicates the quick brush shelf");
    if (await subToolsTrigger.count() > 0
      && await subToolsTrigger.getAttribute("aria-expanded") === "true") {
      await subToolsTrigger.click();
    }

    const firstCatalog = await openDesktopCatalog(page);
    const catalogSessionCount = await page
      .locator('[data-studio-brush-catalog-session="true"]')
      .count();
    const catalogDialogCount = await page
      .locator('[role="dialog"][data-studio-brush-floating]')
      .count();
    // External-origin runs may target a build whose catalogue predates this tree; the strict
    // UI-vs-catalogue match only holds for the co-built local preview.
    const skipUiCatalogMatch =
      process.env.TOONSPECTRUM_SKIP_UI_CATALOG_MATCH === "1"
      && Boolean(process.env.TOONSPECTRUM_VERIFY_ORIGIN);
    if (!skipUiCatalogMatch) {
      await assertUiBrushCatalogMatchesProductCatalog(
        firstCatalog,
        STUDIO_CANONICAL_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS,
        "paint",
      );
    } else {
      log("desktop: UI/catalogue equality SKIPPED (external origin) — receipt records the skip");
    }
    await page.screenshot({ path: catalogScreenshot, animations: "disabled" });
    await closeDesktopCatalog(page, firstCatalog);

    await activateDesktopEraser(page);
    const eraserCatalog = await openDesktopCatalog(page);
    await assertUiEraserQuickPickerMatchesProductCatalog(eraserCatalog);
    await closeDesktopCatalog(page, eraserCatalog);
    await activateDesktopPen(page);

    const stage = page.locator(".konvajs-content").first();
    await stage.waitFor({ state: "visible" });
    const viewport = page.viewportSize();
    invariant(viewport, "could not measure the desktop viewport");

    const evidence: BrushStrokeEvidence[] = [];
    for (const [index, preset] of DESKTOP_STABILITY_CASES.entries()) {
      try {
        await verifyDesktopPreset(page, stage, viewport, preset, index, evidence);
      } catch (error) {
        // Survey mode is diagnostic only: the gate still fails at the end, but one pass
        // enumerates every broken preset instead of stopping at the first.
        if (!DESKTOP_SURVEY_MODE) throw error;
        const message = error instanceof Error ? error.message : String(error);
        surveyFailures.push(message);
        log(`SURVEY FAILURE ${index + 1}/${DESKTOP_STABILITY_CASES.length} ${message}`);
        await clearStudioVerifierOriginStorage(page, studioUrl);
        await prepareStudioPage(page, studioUrl);
        await activateDesktopPen(page);
      }
    }
    if (DESKTOP_SURVEY_MODE) {
      log(`SURVEY COMPLETE: ${surveyFailures.length} failing preset(s)`);
      for (const failure of surveyFailures) log(`SURVEY -> ${failure}`);
      // Without this the mode is not diagnostic-only as advertised: the cleanup invariants throw
      // after the entry is already recorded, so a survey run could satisfy every per-entry
      // predicate and report a pass while presets were failing.
      invariant(
        surveyFailures.length === 0,
        `survey mode recorded ${surveyFailures.length} failing preset(s)`,
      );
    }

    await page.screenshot({ path: screenshot, animations: "disabled" });
    reportBrowserErrors(errors);
    invariant(errors.messages.length === 0, "desktop browser emitted console/page errors");
    invariant(errors.failedResponses.length === 0, "desktop browser received unexpected 5xx responses");
    const ok = evidence.length === DESKTOP_STABILITY_CASES.length && DESKTOP_STABILITY_CASES.every((preset, index) => {
      const entry = evidence[index];
      return entry?.id === preset.id
        && entry.selected
        && (entry.transparentPaint || entry.visualChanged)
        && (entry.operation === "paint" || entry.eraseLiveOperationActive === true)
        && (
          entry.operation === "paint"
          || (
            entry.eraseLift !== null
            && eraserLiftMatchesPreset(preset, entry.eraseLift)
          )
        )
        && entry.undoEnabled
        && entry.undoRestoredPixels
        && entry.redoRestoredStroke
        && entry.persistedOperationMatched
        && (
          entry.operation === "erase"
          || entry.source === "core"
          || (
            entry.persistedCatalogId === entry.id
            && entry.persistedRuntimeBrushId !== null
            && entry.persistedDynamicsMatched === true
          )
        );
    });
    return {
      ok,
      stabilityRounds: STABILITY_ROUNDS,
      uniquePresetCount: BRUSH_MATRIX_CATALOG_COUNT,
      catalogSessionCount,
      catalogDialogCount,
      catalogItemCount: PRODUCT_BRUSH_CATALOG_COUNT,
      coreCatalogItemCount: BUILT_IN_BRUSH_PRESET_COUNT,
      proCatalogItemCount: PRODUCT_BRUSH_CATALOG_COUNT - BUILT_IN_BRUSH_PRESET_COUNT,
      inspectorQuickTrayCount,
      presetCount: evidence.length,
      evidence,
      screenshot,
      catalogScreenshot,
      uiCatalogMatchSkipped: skipUiCatalogMatch,
      surveyMode: DESKTOP_SURVEY_MODE,
      errorCount: errors.messages.length + errors.failedResponses.length,
    };
  } catch (error) {
    await page.screenshot({ path: join(SCRATCH, "studio-brush-desktop-failure.png") })
      .catch(() => undefined);
    writeFileSync(join(SCRATCH, "studio-brush-desktop-failure.json"), JSON.stringify({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      browserErrors: errors,
      surveyFailures,
      requestedRounds: STABILITY_ROUNDS,
      uniquePresetCount: BRUSH_MATRIX_CATALOG_COUNT,
    }, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}
