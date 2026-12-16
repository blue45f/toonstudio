import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

import { type Browser, type Page, type BrowserContext, type Dialog } from "playwright";

import { BRUSH_PRESETS } from "../apps/web/src/domains/creator/brush/brush";
import { STUDIO_CANONICAL_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS, STUDIO_LISTED_ERASER_BRUSH_CATALOG_ITEMS } from "../apps/web/src/domains/creator/brush/studio-brush-catalog";

import { activateDesktopPen } from "./lib/studio-desktop-brush-activation";
import { clickStudioControlAfterReadiness } from "./lib/studio-drawing-readiness";
import { waitForStudioDurabilityPublication } from "./lib/studio-durability-publication-readiness";
import { type DeferredDurabilityResult, createStudioDurabilityViewportAudit, studioDurabilityDocumentRoi } from "./lib/studio-durability-viewport";
import { openMobileBrushSettings } from "./lib/studio-mobile-brush-settings";
import { resolveDurableStudioAutosaveModuleUrl, resolveDurableStudioAutosaveSqliteModuleUrl } from "./lib/studio-verify-durable-autosave.mjs";
import { type MobileTouchResult, SCRATCH, invariant, type EmergencyAutosaveRecord, AUTOSAVE_KEY, RECEIPT_SETTLE_BUDGET_MS, log, UNLOAD_PROMPT_HOLD_MS } from "./verify-studio-brushes-catalog.mts";
import { persistedStudioDocument, type PersistedStudioDocument } from "./verify-studio-brushes-persistence.mts";
import { compareScreenshotCoverage } from "./verify-studio-brushes-pixels.mts";
import { collectBrowserErrors, prepareStudioPage, type CatalogTouchTarget, collectVirtualizedBrushSelections, readCatalogTouchTargets, reportBrowserErrors, captureBrushStageFailure, selectDesktopBrush, dismissTransientChrome } from "./verify-studio-brushes-session.mts";

export async function runMobileTouchAudit(browser: Browser, studioUrl: string): Promise<MobileTouchResult> {
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  const errors = collectBrowserErrors(page, "mobile-catalogue", studioUrl);
  const screenshot = join(SCRATCH, "studio-brush-mobile-operations.png");

  try {
    await prepareStudioPage(page, studioUrl);
    const dock = page.locator('nav[data-studio-mobile-editing-dock="true"]');
    await dock.waitFor({ state: "visible", timeout: 10_000 });
    await openMobileBrushSettings(page, dock);
    const drawSheet = page.locator('[data-studio-sheet-id="draw"][data-studio-mobile-sheet="draw"]');
    await drawSheet.waitFor({ state: "visible" });
    await clickStudioControlAfterReadiness(
      page,
      drawSheet.locator('[data-studio-open-brush-library="true"]'),
    );
    const catalog = page.locator('[data-studio-brush-catalog-session="true"]');
    await catalog.waitFor({ state: "visible" });
    invariant(await catalog.count() === 1, "mobile opened more than one built-in catalogue session");
    await catalog.getByRole("tab", { name: "전체", exact: true }).click();
    // 가상화된 격자는 마운트된 창만 DOM 에 있다. 스크롤 끝에서만 재면 마지막 몇 줄뿐이라 "컨트롤이 너무
    // 적다"로 실패하므로 정본 카탈로그 전체의 터치 타깃을 창마다 모아 44px 기준으로 감사한다.
    const targetsByKey = new Map<string, CatalogTouchTarget>();
    const selectionCount = (await collectVirtualizedBrushSelections(catalog, async () => {
      for (const target of await readCatalogTouchTargets(catalog)) {
        targetsByKey.set(`${target.owner}|${target.label}|${target.width}x${target.height}`, target);
      }
    })).length;
    const expectedCatalogCount = STUDIO_CANONICAL_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS.length;
    invariant(
      selectionCount === expectedCatalogCount,
      `mobile paint catalogue exposes ${selectionCount}/${expectedCatalogCount} brush choices`,
    );

    const targets = [...targetsByKey.values()];
    const undersized = targets.filter((target) => target.width < 43.5 || target.height < 43.5);
    const minimumWidth = Math.min(...targets.map((target) => target.width));
    const minimumHeight = Math.min(...targets.map((target) => target.height));
    invariant(targets.length > 40, "mobile catalogue touch audit found too few controls");
    invariant(
      undersized.length === 0,
      `mobile catalogue has undersized targets: ${undersized
        .slice(0, 8)
        .map((target) => `${target.label}=${target.width}x${target.height}`)
        .join(", ")}`,
    );

    await catalog.locator('[data-studio-brush-library-close="true"]').click();
    await catalog.waitFor({ state: "detached" });
    const eraserButton = dock.locator('[data-studio-mobile-tool="eraser"]');
    await eraserButton.click();
    await dock.locator('[data-studio-mobile-tool="eraser"][aria-pressed="true"]')
      .waitFor({ state: "visible" });
    await openMobileBrushSettings(page, dock);
    await drawSheet.waitFor({ state: "visible" });
    const eraserQuickPicker = drawSheet.locator('[data-studio-eraser-quick-picker="true"]');
    await eraserQuickPicker.waitFor({ state: "visible" });
    const actualEraserIds = await eraserQuickPicker
      .locator("[data-studio-eraser-quick-option]")
      .evaluateAll((buttons) => buttons.map((button) =>
        button.getAttribute("data-studio-eraser-quick-option") ?? ""));
    const expectedEraserIds = STUDIO_LISTED_ERASER_BRUSH_CATALOG_ITEMS.map((item) => item.id);
    invariant(
      JSON.stringify(actualEraserIds) === JSON.stringify(expectedEraserIds),
      `mobile eraser quick picker exposes ${actualEraserIds.join(",") || "no choices"}; expected ${expectedEraserIds.join(",")}`,
    );
    for (const eraserId of expectedEraserIds) {
      const option = eraserQuickPicker.locator(
        `[data-studio-eraser-quick-option="${eraserId}"]`,
      );
      await option.click();
      await eraserQuickPicker
        .locator(`[data-studio-eraser-quick-option="${eraserId}"][aria-pressed="true"]`)
        .waitFor({ state: "visible" });
    }
    await page.screenshot({ path: screenshot, animations: "disabled" });
    reportBrowserErrors(errors);
    invariant(errors.messages.length === 0, "mobile browser emitted console/page errors");
    invariant(errors.failedResponses.length === 0, "mobile browser received unexpected 5xx responses");
    return {
      ok: true,
      selectionCount,
      eraserSelectionCount: actualEraserIds.length,
      interactiveTargetCount: targets.length,
      minimumWidth,
      minimumHeight,
      undersized,
      screenshot,
      errorCount: errors.messages.length + errors.failedResponses.length,
    };
  } catch (error) {
    await captureBrushStageFailure(page, "mobile", error, errors);
    throw error;
  } finally {
    await context.close();
  }
}

async function readEmergencyAutosave(page: Page): Promise<EmergencyAutosaveRecord | null> {
  const payload = await persistedStudioDocument(page) as Omit<
    EmergencyAutosaveRecord,
    "key"
  > | null;
  return payload?.pendingStrokeDurability?.kind === "pending-strokes"
    ? { ...payload, key: AUTOSAVE_KEY }
    : null;
}

/** Every persisted element id on every page, so a lost stroke is visible regardless of paging. */
function persistedElementIds(
  document: Pick<EmergencyAutosaveRecord, "pagesList"> | PersistedStudioDocument,
): Set<string> {
  return new Set(
    (document.pagesList ?? []).flatMap((savedPage) =>
      ((savedPage.elements ?? []) as Array<{ id?: unknown }>).flatMap((element) =>
        typeof element?.id === "string" ? [element.id] : []
      )
    )
  );
}

async function waitForPersistedStudioDocument(
  page: Page,
  timeoutMilliseconds = 8_000,
  moduleUrl: string | null = null,
  sqliteModuleUrl: string | null = null,
): Promise<PersistedStudioDocument | null> {
  const deadline = performance.now() + timeoutMilliseconds;
  let lastFailure: unknown = null;
  while (performance.now() < deadline) {
    try {
      const document = await persistedStudioDocument(page, moduleUrl, sqliteModuleUrl);
      if (document) return document;
      lastFailure = null;
    } catch (cause: unknown) {
      lastFailure = cause;
    }
    await page.waitForTimeout(100);
  }
  if (lastFailure instanceof Error) {
    throw new Error(
      `post-navigation durable autosave read failed: ${lastFailure.message}`,
      { cause: lastFailure },
    );
  }
  return null;
}

async function waitForEmergencyAutosave(
  page: Page,
  timeoutMilliseconds = 8_000,
): Promise<EmergencyAutosaveRecord | null> {
  const deadline = performance.now() + timeoutMilliseconds;
  let lastFailure: unknown = null;
  while (performance.now() < deadline) {
    try {
      const emergency = await readEmergencyAutosave(page);
      if (emergency) return emergency;
      lastFailure = null;
    } catch (cause: unknown) {
      lastFailure = cause;
    }
    await page.waitForTimeout(100);
  }
  if (lastFailure instanceof Error) {
    throw new Error(
      `pagehide durable autosave read failed: ${lastFailure.message}`,
      { cause: lastFailure },
    );
  }
  return null;
}

export async function runDeferredDurabilityAudit(
  browser: Browser,
  origin: string,
  studioUrl: string,
): Promise<DeferredDurabilityResult> {
  const context: BrowserContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = collectBrowserErrors(page, "deferred-durability", studioUrl);
  const screenshot = join(SCRATCH, "studio-brush-emergency-recovery.png");
  const viewportAudit = createStudioDurabilityViewportAudit(page);

  try {
    await prepareStudioPage(page, studioUrl);
    await activateDesktopPen(page);
    await selectDesktopBrush(page, BRUSH_PRESETS[0]!);
    const initialViewport = await viewportAudit.measure();
    const { stageBox, viewport } = initialViewport;
    invariant(stageBox && viewport, "could not measure canvas for deferred-stroke audit");
    await page.mouse.move(4, 4);
    // This stage owns its own lanes, measured from the exposed paper rather than the brush-matrix
    // grid: that grid's row pitch shrinks with a focused brush subset, which pushed the gesture
    // below the viewport, where a silent no-op is indistinguishable from a lost durability receipt.
    const safeLeft = Math.max(stageBox.x + 70, viewport.width * 0.34);
    const safeRight = Math.min(stageBox.x + stageBox.width - 70, viewport.width * 0.69);
    const safeTop = Math.max(stageBox.y + 70, viewport.height * 0.18);
    const safeBottom = Math.min(stageBox.y + stageBox.height - 70, viewport.height * 0.56);
    invariant(safeRight - safeLeft >= 240, "visible canvas is too narrow for the deferred stroke");
    invariant(safeBottom - safeTop >= 120, "visible canvas is too short for the deferred stroke");
    const receiptLane = { x: safeLeft, y: safeTop + (safeBottom - safeTop) * 0.3 };
    const navigationLane = { x: safeLeft, y: safeTop + (safeBottom - safeTop) * 0.6 };
    const endX = Math.min(safeRight, safeLeft + 240);
    // This crop owns only the second, at-risk stroke. Whole-stage screenshots also include
    // changing chrome and cannot alone prove the released stroke repainted after recovery.
    const navigationEvidenceClip = {
      x: safeLeft - 12, y: navigationLane.y - 12,
      width: endX - safeLeft + 24, height: 70,
    };
    // 같은 문서 영역을 실제 Stage 변환으로 재투영한다. 복귀 후 보기를 바꿔 재게시하지 않는다.
    const navigationRoi = studioDurabilityDocumentRoi(initialViewport, navigationEvidenceClip);
    const inkRoi = studioDurabilityDocumentRoi(initialViewport, { ...navigationEvidenceClip,
      y: receiptLane.y - 12, height: navigationLane.y - receiptLane.y + 70 });
    const baseline = await viewportAudit.capture(inkRoi, "baseline");
    const emptyNavigationLane = await viewportAudit.capture(navigationRoi, "empty-navigation");
    invariant(baseline && emptyNavigationLane, "내구 복원 전 문서 ROI를 캡처하지 못했습니다.");
    // A gesture that never reaches Konva paints nothing, so it would fail this audit as a missing
    // emergency autosave. Prove both routes hit canvas first and fail with the real reason.
    const canvasReceivesStrokes = await page.evaluate(
      ({ lanes, routeEndX }) =>
        lanes.every((lane) =>
          document.elementFromPoint(lane.x, lane.y)?.closest(".konvajs-content") !== null
          && document.elementFromPoint(routeEndX, lane.y + 46)?.closest(".konvajs-content") !== null
        ),
      { lanes: [receiptLane, navigationLane], routeEndX: endX },
    );
    invariant(canvasReceivesStrokes, "deferred-stroke route is covered by editor chrome");

    // 1) The pointerup write alone must make a still-deferred stroke durable. Nothing else has run
    // yet — no idle flush, no debounced autosave — so a receipt here can only come from pointerup.
    await page.mouse.move(receiptLane.x, receiptLane.y);
    await page.mouse.down();
    await page.mouse.move(endX, receiptLane.y + 46, { steps: 14 });
    await page.mouse.up();
    const receiptRequestedAt = performance.now();
    // Bounded on purpose: pointerup starts the durable write at the input event's microtask
    // checkpoint, so the receipt lands in tens of milliseconds. An unbounded poll would also
    // accept a write that had been pushed behind a timer or a dynamic import — exactly the
    // regression the product forbids — because it would still arrive "eventually".
    const receipt = await waitForEmergencyAutosave(page, RECEIPT_SETTLE_BUDGET_MS);
    const receiptSettledInMs = performance.now() - receiptRequestedAt;
    if (!receipt) {
      const raw = await persistedStudioDocument(page).catch((cause: unknown) => ({
        readFailure: cause instanceof Error ? cause.message : String(cause),
      })) as Record<string, unknown> | null;
      // A payload that carries only a lifecycle marker means the stroke never entered the deferred
      // batch, so the durable write it produced belongs to a later lifecycle event, not pointerup.
      log(`durability diagnostic: persisted markers ${JSON.stringify({
        present: raw !== null,
        lifecycleDurability: raw?.lifecycleDurability ?? null,
        pendingStrokeDurability: raw?.pendingStrokeDurability ?? null,
      })}`);
      log(`durability diagnostic: console messages ${JSON.stringify(errors.messages).slice(0, 800)}`);
    }
    invariant(receipt, "pointerup did not create a durable autosave for the deferred stroke");
    const marker = receipt.pendingStrokeDurability;
    const receiptStrokeIds = Array.isArray(marker?.strokeIds)
      ? marker.strokeIds.filter((id): id is string => typeof id === "string")
      : [];
    const markerReason = typeof marker?.reason === "string" ? marker.reason : "missing";
    invariant(receiptStrokeIds.length > 0, "emergency autosave contains no deferred stroke ids");
    invariant(
      markerReason === "pointerup",
      `the deferred stroke became durable through ${markerReason} instead of pointerup`,
    );
    const receiptPayloadIds = persistedElementIds(receipt);
    invariant(
      receiptStrokeIds.every((id) => receiptPayloadIds.has(id)),
      "pointerup receipt marker references a stroke missing from its own payload",
    );
    invariant(
      receiptSettledInMs < RECEIPT_SETTLE_BUDGET_MS,
      `pointerup receipt took ${receiptSettledInMs.toFixed(0)}ms, past its microtask checkpoint`,
    );
    await page.mouse.move(4, 4);
    // The canvas as it stands with ONLY the proven-durable stroke. Recovery must differ from this,
    // or it repainted stroke one and silently dropped the stroke that was actually at risk.
    const afterReceiptStroke = await viewportAudit.capture(inkRoi, "receipt");
    invariant(afterReceiptStroke, "첫 획의 문서 ROI를 캡처하지 못했습니다.");

    // 2) Navigating away in the same beat as the release must lose nothing, AND the payload that
    // survives teardown must be the one pointerup wrote — a survivor written by pagehide would mean
    // the microtask checkpoint lost its race and durability now rides on the unload handler.
    const knownStrokeIds = [...receiptPayloadIds];
    // The away route never mounts Studio. Keep the shipped reader URL before navigation clears
    // resource timing, so recovery still reads the same journal without re-entering the editor.
    const autosaveModuleUrl = await resolveDurableStudioAutosaveModuleUrl(page);
    const sqliteModuleUrl = await resolveDurableStudioAutosaveSqliteModuleUrl(page);
    invariant(sqliteModuleUrl, "Studio did not expose its SQLite autosave store module");
    invariant(autosaveModuleUrl, "Studio did not expose its durable autosave session module");
    // Separate the gestures without reaching the 2s idle commit: the second pointerup must
    // produce a new durable receipt for the batch, including the just-released stroke.
    await page.waitForTimeout(400);
    await page.mouse.move(navigationLane.x, navigationLane.y);
    await page.mouse.down();
    await page.mouse.move(endX, navigationLane.y + 46, { steps: 14 });
    await page.mouse.up();
    const releasedAt = performance.now();
    let unloadGuardShown = false;
    let dialogFailure: Error | null = null;
    let dialogSettlement: Promise<void> | null = null;
    const handleDialog = (dialog: Dialog): void => {
      dialogSettlement = (async () => {
        if (dialog.type() !== "beforeunload") {
          dialogFailure = new Error(`unexpected durability dialog: ${dialog.type()}`);
          await dialog.dismiss();
          return;
        }
        unloadGuardShown = true;
        // Deliberately shorter than the product's deferred-commit idle flush: a longer prompt lets
        // that flush produce the surviving payload, which would mask a pointerup write that had
        // been pushed past teardown. Holding the prompt under the idle window keeps pointerup the
        // only authority that can have written what survives.
        await new Promise((resolve) => setTimeout(resolve, UNLOAD_PROMPT_HOLD_MS));
        await dialog.accept();
      })().catch((cause: unknown) => {
        dialogFailure = cause instanceof Error ? cause : new Error(String(cause));
      });
    };
    page.on("dialog", handleDialog);
    const navigation = page.goto(origin, { waitUntil: "domcontentloaded", timeout: 20_000 });
    const navigationIssuedInMs = performance.now() - releasedAt;
    await navigation;
    if (dialogSettlement) await dialogSettlement;
    page.off("dialog", handleDialog);
    if (dialogFailure) throw dialogFailure;
    invariant(
      navigationIssuedInMs < 50,
      `navigation was not immediate after pointerup (${navigationIssuedInMs.toFixed(2)}ms)`,
    );

    const survivor = await waitForPersistedStudioDocument(page, 8_000, autosaveModuleUrl, sqliteModuleUrl);
    if (!survivor) {
      log(`durability diagnostic: console messages ${JSON.stringify(errors.messages).slice(0, 800)}`);
    }
    invariant(survivor, "immediate navigation left no durable document behind");
    // Which authority refused decides the diagnosis: a follower verdict means the leadership guard
    // suppressed the SQLite write (product defect), while a payload that lost the just-released
    // stroke points at the write racing document teardown instead.
    const survivorIds = persistedElementIds(survivor);
    const payloadContainsEveryStroke =
      knownStrokeIds.every((id) => survivorIds.has(id))
      && survivorIds.size === knownStrokeIds.length + 1;
    invariant(
      payloadContainsEveryStroke,
      `immediate navigation lost deferred ink: kept ${survivorIds.size} of ${knownStrokeIds.length + 1} strokes`,
    );
    // Cardinality alone would accept any extra element — a live-surface draft, or the committed
    // element with its geometry projected away. Name the released stroke and check it carries ink.
    const releasedStrokeId = [...survivorIds].find((id) => !knownStrokeIds.includes(id));
    invariant(releasedStrokeId, "the survivor kept a stroke count but not the released stroke");
    const releasedStrokeHasGeometry = ((survivor.pagesList ?? []) as Array<{
      elements?: Array<{ id?: unknown; points?: unknown }>;
    }>).some((savedPage) =>
      (savedPage.elements ?? []).some((element) =>
        element?.id === releasedStrokeId
        && Array.isArray(element.points)
        && element.points.length > 0
      )
    );
    invariant(
      releasedStrokeHasGeometry,
      "the released stroke survived as an empty shell with no points",
    );
    // Provenance is the whole contract: pointerup must beat teardown. With the unload prompt held
    // under the idle-flush window, a survivor marked anything else means the durable write moved
    // behind document teardown and a tab kill (which shows no prompt at all) would lose the ink.
    const survivorMarker = (survivor as unknown as {
      pendingStrokeDurability?: { reason?: unknown; strokeIds?: unknown };
    }).pendingStrokeDurability;
    const survivorMarkerReason =
      typeof survivorMarker?.reason === "string" ? survivorMarker.reason : "missing";
    invariant(
      survivorMarkerReason === "pointerup",
      `the payload that survived teardown was written by ${survivorMarkerReason}, not pointerup`,
    );
    const survivorMarkerStrokeIds = Array.isArray(survivorMarker?.strokeIds)
      ? survivorMarker.strokeIds.filter((id): id is string => typeof id === "string")
      : [];
    invariant(
      survivorMarkerStrokeIds.includes(releasedStrokeId),
      "the surviving pointerup marker does not claim the stroke released just before navigation",
    );

    await page.goto(studioUrl, { waitUntil: "domcontentloaded", timeout: 20_000 });
    await page.locator('[data-studio-editor="true"]').waitFor({ state: "visible", timeout: 12_000 });
    await dismissTransientChrome(page, false);
    const recoveryText = page.locator("[data-studio-recovery-notice]");
    let recoveryBannerShown = false;
    let recoveryMode: "automatic" | "manual" = "automatic";
    let recoveredStrokeVisibleSegments = 0;
    let recoveredStrokeChangedPixels = 0;
    const restoredStage = page.locator(".konvajs-content").first();
    await restoredStage.waitFor({ state: "visible" });
    await page.mouse.move(4, 4);
    const recoveryDeadline = performance.now() + 8_000;
    while (performance.now() < recoveryDeadline) {
      const noticeVisible = await recoveryText.isVisible();
      recoveryBannerShown ||= noticeVisible;
      if (noticeVisible) {
        // 미확정 리더십은 명시 선택, 호환 리더는 자동 복원하며 자동 실패를 재시도로 숨기지 않는다.
        const manualRestore = recoveryText.getByRole("button", { name: "이어서 그리기", exact: true });
        if (await manualRestore.isVisible() && await manualRestore.isEnabled()) {
          invariant(recoveryMode !== "manual", "manual recovery did not restore the saved drawing");
          recoveryMode = "manual";
          await manualRestore.click();
        } else if (await recoveryText.getByRole("button", { name: /^(다시 이어 열기|백업 파일 받기)$/u }).isVisible()) {
          throw new Error(`durability recovery was blocked or automatic restore failed: ${await recoveryText.textContent()}`);
        }
      } else {
        const recoveredLane = await viewportAudit.capture(navigationRoi, "recovered-navigation", recoveryDeadline);
        if (!recoveredLane) { await page.waitForTimeout(100); continue; }
        const coverage = await compareScreenshotCoverage(page, emptyNavigationLane, recoveredLane, 3, 12, {
          start: 12, end: navigationEvidenceClip.width - 12,
        });
        if (performance.now() >= recoveryDeadline) break;
        recoveredStrokeVisibleSegments = coverage.segmentChangedPixels.filter((count) => count >= 4).length;
        recoveredStrokeChangedPixels = coverage.changedPixels;
        if (recoveredStrokeVisibleSegments === 3 && recoveredStrokeChangedPixels >= 24) break;
      }
      await page.waitForTimeout(100);
    }
    invariant(
      recoveredStrokeVisibleSegments === 3 && recoveredStrokeChangedPixels >= 24,
      `recovery did not repaint the at-risk stroke across its route (${recoveredStrokeVisibleSegments}/3 segments, ${recoveredStrokeChangedPixels} pixels)`,
    );
    await recoveryText.waitFor({ state: "detached", timeout: 8_000 });
    log(`durability publication ready: ${JSON.stringify(await waitForStudioDurabilityPublication(page, recoveryDeadline))}`);
    const restored = await viewportAudit.capture(inkRoi, "restored");
    invariant(restored, "복원된 문서 ROI를 캡처하지 못했습니다.");
    const recoveredPixelsChanged = !baseline.equals(restored);
    invariant(recoveredPixelsChanged, "restored emergency autosave did not repaint the deferred stroke");
    // 빈 baseline만으로는 첫 획 복원도 통과하므로, 둘째 획은 첫 획이 있는 화면과 비교한다.
    invariant(
      !afterReceiptStroke.equals(restored),
      "recovery repainted only the proven stroke; the released stroke is missing from the canvas",
    );
    await page.screenshot({ path: screenshot, animations: "disabled" });

    reportBrowserErrors(errors);
    invariant(errors.messages.length === 0, `durability browser emitted console/page errors: ${errors.messages.slice(0, 3).map((m) => m.slice(0, 300)).join(" | ")}`);
    invariant(errors.failedResponses.length === 0, "durability browser received unexpected 5xx responses");
    return {
      ok: true,
      navigationIssuedInMs,
      unloadGuardShown,
      // Two measurements over two strokes: the receipt fields come from phase 1 on a live page,
      // the survivor fields from phase 2's payload after teardown. Naming them apart keeps a
      // reader from combining them into a claim neither phase makes on its own.
      receiptMarkerReason: markerReason,
      receiptSettledInMs,
      receiptStrokeCount: receiptStrokeIds.length,
      survivorMarkerReason,
      survivorStrokeCount: survivorIds.size,
      unloadPromptHeldMs: UNLOAD_PROMPT_HOLD_MS,
      payloadContainsEveryStroke,
      recoveryBannerShown,
      recoveredPixelsChanged,
      recoveryMode,
      recoveredStrokeVisibleSegments,
      viewportEvidence: viewportAudit.evidence,
      screenshot,
      errorCount: errors.messages.length + errors.failedResponses.length,
    };
  } catch (error) {
    await captureBrushStageFailure(page, "durability", error, errors);
    throw error;
  } finally {
    try {
      writeFileSync(join(SCRATCH, "studio-brush-durability-viewport.json"), JSON.stringify(viewportAudit.evidence, null, 2));
    } finally { await context.close(); }
  }
}
