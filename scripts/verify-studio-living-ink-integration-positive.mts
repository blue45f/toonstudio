import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { type Browser } from "playwright";

import { prepareStudio, activatePenAndWatercolor, openLayerNavigator, waitForLayerCount, authoritativePointerRoute, drawAuthoritativeRoute, waitForStoredDocument, readMonitor, reloadStudioAfterDurableWriterRelease, restoreAutosave, readStoredDocument, pointerSampleCount } from "./verify-studio-living-ink-integration-document.mts";
import { collectBrowserDiagnostics, installStudioMonitor, mergeDiagnostics } from "./verify-studio-living-ink-integration-monitor.mts";
import { type BrowserDiagnostics, type StudioLivingInkPositiveEvidence, SCRATCH, invariant, type BrowserMonitorSnapshot, canonicalPair, pngDataUrlSha256, inspectCanonicalUntouchedAlpha, compareScreenshotRgbPatch, BRUSH, exactLivingInkReceipt, FIXED_PIGMENT_INVARIANT_GATE } from "./verify-studio-living-ink-integration-receipts.mts";

export async function runPositive(
  browser: Browser,
  studioUrl: string,
  aggregateDiagnostics: BrowserDiagnostics,
): Promise<Readonly<{
  evidence: StudioLivingInkPositiveEvidence;
  autosaveKey: string;
  autosaveRaw: string;
  canonicalPngSha256: string;
  canonicalPngDataSha256: string;
}>> {
  const context = await browser.newContext({ viewport: { width: 1_440, height: 1_000 } });
  const page = await context.newPage();
  const diagnostics = collectBrowserDiagnostics(page, "positive", studioUrl);
  const screenshotLive = join(SCRATCH, "positive-01-live.png");
  const screenshotBlank = join(SCRATCH, "positive-00-blank.png");
  const screenshotCommitted = join(SCRATCH, "positive-02-committed.png");
  const screenshotReloaded = join(SCRATCH, "positive-03-reloaded.png");
  const screenshotFixed = join(SCRATCH, "positive-04-fixed.png");
  const screenshotFixedAfterWater = join(SCRATCH, "positive-05-fixed-after-water.png");
  try {
    await installStudioMonitor(page);
    await prepareStudio(page, studioUrl);
    await activatePenAndWatercolor(page);
    await page.locator('[data-studio-living-ink-overlay="true"]').waitFor({ state: "attached" });
    await openLayerNavigator(page);
    const blankNativePageElementCount = await waitForLayerCount(page, 0);
    const stageBox = await page.locator(".konvajs-content").first().boundingBox();
    invariant(stageBox, "Studio canvas bounds are unavailable for the untouched-paper proof");
    const untouchedPaperPatch = Object.freeze({
      x: Math.floor(stageBox.x + 80),
      y: Math.floor(stageBox.y + 48),
      width: 160,
      height: 120,
    });
    await page.screenshot({ path: screenshotBlank, animations: "disabled" });
    const route = await authoritativePointerRoute(page);
    await drawAuthoritativeRoute(page, route, screenshotLive);
    await waitForLayerCount(page, 2);
    const committedStageBox = await page.locator(".konvajs-content").first().boundingBox();
    invariant(committedStageBox, "Studio canvas bounds disappeared after canonical handoff");
    const canonicalHandoffViewportMaxDelta = Math.max(
      Math.abs(stageBox.x - committedStageBox.x),
      Math.abs(stageBox.y - committedStageBox.y),
      Math.abs(stageBox.width - committedStageBox.width),
      Math.abs(stageBox.height - committedStageBox.height),
    );
    const canonicalHandoffSelectedLayerCount = await page.locator(
      '[data-studio-layer-row="true"][aria-selected="true"]',
    ).count();
    await page.waitForFunction(() => {
      const monitor = (globalThis as typeof globalThis & {
        __studioLivingInkIntegrationMonitor?: BrowserMonitorSnapshot;
      }).__studioLivingInkIntegrationMonitor;
      return Boolean(monitor && monitor.canonicalHandoffs.length > 0);
    }, undefined, { timeout: 18_000 });
    const committed = await waitForStoredDocument(
      page,
      (snapshot) => canonicalPair(snapshot) !== null && snapshot.elements.length === 2,
      "pointerup did not autosave one Living Ink canonical pair",
    );
    const committedPair = canonicalPair(committed);
    invariant(committedPair, "committed Living Ink pair is missing");
    invariant(committed.key && committed.raw, "committed autosave authority is missing");
    const receipt = committedPair.receipt;
    const storedCanonicalPngSha256 = pngDataUrlSha256(committedPair.image.src);
    invariant(storedCanonicalPngSha256, "stored canonical PNG data URL could not be hashed");
    const canonicalUntouchedAlpha = inspectCanonicalUntouchedAlpha(committedPair.image.src);
    await page.screenshot({ path: screenshotCommitted, animations: "disabled" });
    const untouchedPaperPatchDiff = compareScreenshotRgbPatch(
      screenshotBlank,
      screenshotCommitted,
      untouchedPaperPatch,
    );
    const preHistoryMonitor = await readMonitor(page);
    invariant(preHistoryMonitor.workerErrors.length === 0, `Living Ink Worker errors: ${preHistoryMonitor.workerErrors.join(", ")}`);

    await page.keyboard.press("Meta+z");
    const undoLayerCount = await waitForLayerCount(page, 0);
    const undone = await waitForStoredDocument(
      page,
      (snapshot) => snapshot.elements.length === 0,
      "Undo changed the layer navigator but did not remove the Living Ink pair from the stored model",
      18_000,
      committed.key,
    );
    await page.keyboard.press("Meta+Shift+z");
    const redoLayerCount = await waitForLayerCount(page, 2);
    const redone = await waitForStoredDocument(
      page,
      (snapshot) => canonicalPair(snapshot) !== null && snapshot.elements.length === 2,
      "Redo did not restore the Living Ink pair",
      18_000,
      committed.key,
    );
    const redonePair = canonicalPair(redone);
    invariant(redonePair, "redone Living Ink pair is missing");

    await reloadStudioAfterDurableWriterRelease(page, studioUrl);
    const restoreSequenceWatermark = await restoreAutosave(page);
    await openLayerNavigator(page);
    const reloadLayerCount = await waitForLayerCount(page, 2);
    const reloaded = await readStoredDocument(page, committed.key);
    const reloadedPair = canonicalPair(reloaded);
    invariant(reloadedPair, "reload did not preserve the flattened Living Ink pair");
    // Document recovery intentionally starts in selection mode. Re-enter the ordinary pen and
    // brush UI before asserting editable physical controls instead of reaching into React state.
    await activatePenAndWatercolor(page);
    const controls = page.locator('[data-studio-living-ink-controls="true"]');
    await controls.waitFor({ state: "visible", timeout: 12_000 });
    try {
      await page.waitForFunction((expected) => {
        const monitor = (globalThis as typeof globalThis & {
          __studioLivingInkIntegrationMonitor?: BrowserMonitorSnapshot;
        }).__studioLivingInkIntegrationMonitor;
        if (!monitor) return false;
        const acceptedFrame = monitor.frames.find((frame) => (
          frame.sequence > expected.watermark
          && frame.displaySha256 === expected.displaySha256
          && frame.operationSha256 === expected.operationSha256
        ));
        if (!acceptedFrame) return false;
        return monitor.controlStates.some((state) => (
          state.sequence > acceptedFrame.sequence
          && state.state === "ready"
          && !state.waterDisabled
          && !state.fixDisabled
          && !state.clearDisabled
        ));
      }, {
        watermark: restoreSequenceWatermark,
        displaySha256: receipt.displaySha256,
        operationSha256: receipt.operationSha256,
      }, { timeout: 18_000 });
    } catch (cause) {
      const failedMonitor = await readMonitor(page);
      writeFileSync(
        join(SCRATCH, "positive-03-replay-failed-monitor.json"),
        `${JSON.stringify(failedMonitor, null, 2)}\n`,
      );
      await page.screenshot({
        path: join(SCRATCH, "positive-03-replay-failed.png"),
        animations: "disabled",
      });
      throw new Error(
        `accepted replay frame did not unlock physical controls: ${JSON.stringify({
          watermark: restoreSequenceWatermark,
          displaySha256: receipt.displaySha256,
          operationSha256: receipt.operationSha256,
          frames: failedMonitor.frames,
          controlStates: failedMonitor.controlStates,
          workerErrors: failedMonitor.workerErrors,
        })}`,
        { cause },
      );
    }
    const waterButton = controls.getByRole("button", { name: "수채 번짐 물", exact: true });
    const fixButton = controls.locator('[data-studio-living-ink-fix="true"]');
    const clearButton = controls.locator('[data-studio-living-ink-clear="true"]');
    invariant(!(await waterButton.isDisabled()), "water stayed disabled after accepted replay");
    invariant(!(await fixButton.isDisabled()), "Fix stayed disabled after accepted replay");
    invariant(!(await clearButton.isDisabled()), "clear stayed disabled after accepted replay");
    const fixEnabledAfterReplay = !(await fixButton.isDisabled());
    await page.screenshot({ path: screenshotReloaded, animations: "disabled" });

    const reloadMonitor = await readMonitor(page);
    const replayAcceptedFrame = reloadMonitor.frames.find((frame) => (
      frame.sequence > restoreSequenceWatermark
      && frame.displaySha256 === receipt.displaySha256
      && frame.operationSha256 === receipt.operationSha256
    )) ?? null;
    const replayPreAcceptanceControls = replayAcceptedFrame
      ? reloadMonitor.controlStates.filter((state) => (
          state.sequence > restoreSequenceWatermark
          && state.sequence < replayAcceptedFrame.sequence
        ))
      : [];
    const replayPresenceBeforeAccepted = replayAcceptedFrame
      ? reloadMonitor.controlPresenceStates.findLast((state) => (
          state.sequence < replayAcceptedFrame.sequence
        )) ?? null
      : null;
    const replayControlsAbsentBeforeAcceptedFrame = Boolean(
      replayPresenceBeforeAccepted && !replayPresenceBeforeAccepted.present,
    );
    const replayReady = replayAcceptedFrame
      ? reloadMonitor.controlStates.filter((state) => (
          state.sequence > replayAcceptedFrame.sequence && state.state === "ready"
        ))
      : [];
    const contact = preHistoryMonitor.pointerContacts[0];
    const workerFinal = preHistoryMonitor.frames.findLast((frame) => (
      frame.displaySha256 === receipt.displaySha256
      && frame.operationSha256 === receipt.operationSha256
    ));
    // A long native route legitimately presents several interactive frames. Bind evidence to the
    // final Worker hashes persisted in the canonical receipt instead of accidentally comparing
    // the very first live preview against the pointer-up result.
    const handoff = preHistoryMonitor.canonicalHandoffs.findLast((candidate) => (
      candidate.pngSha256 === receipt.canonicalPngSha256
    )) ?? null;
    const firstPresentation = preHistoryMonitor.presentations.find((candidate) => (
      candidate.routeKey === receipt.routeKey
    )) ?? null;
    const physicalFirstPixelLatencyMs = contact && firstPresentation
      ? Math.max(0, firstPresentation.atMs - contact.downAtMs)
      : -1;
    const physicalCanonicalHandoffLatencyMs = contact?.upAtMs !== null
      && contact?.upAtMs !== undefined
      && handoff
      ? Math.max(0, handoff.atMs - contact.upAtMs)
      : -1;
    const presentation = preHistoryMonitor.presentations.findLast((candidate) => (
      candidate.routeKey === receipt.routeKey
      && candidate.displaySha256 === receipt.displaySha256
      && candidate.revision === workerFinal?.revision
      && (!handoff || candidate.sequence < handoff.sequence)
    )) ?? null;
    const source = committedPair.sources[0];
    const presentationBeforeCanonicalHandoff = Boolean(
      presentation && handoff && presentation.sequence < handoff.sequence,
    );

    await fixButton.click();
    const fixed = await waitForStoredDocument(
      page,
      (snapshot) => {
        const pair = canonicalPair(snapshot);
        return Boolean(
          pair
          && pair.receipt.routeKey !== reloadedPair.receipt.routeKey
          && pair.receipt.journalKinds.at(-1) === "fix"
        );
      },
      "Fix did not commit one canonical Living Ink action",
      18_000,
      committed.key,
    );
    const fixedPair = canonicalPair(fixed);
    invariant(fixedPair, "Fix removed the canonical Living Ink pair");
    const fixedPngSha256 = pngDataUrlSha256(fixedPair.image.src);
    invariant(fixedPngSha256, "fixed canonical PNG could not be hashed");
    await page.waitForFunction(() => {
      const root = document.querySelector('[data-studio-living-ink-controls="true"]');
      const fix = root?.querySelector<HTMLButtonElement>('[data-studio-living-ink-fix="true"]');
      return root?.getAttribute("data-studio-living-ink-state") === "ready" && fix?.disabled === false;
    }, undefined, { timeout: 18_000 });
    await page.screenshot({ path: screenshotFixed, animations: "disabled" });

    await page.keyboard.press("Meta+z");
    const fixUndone = await waitForStoredDocument(
      page,
      (snapshot) => JSON.stringify(canonicalPair(snapshot)?.receipt) === JSON.stringify(reloadedPair.receipt),
      "Undo did not restore the exact pre-Fix receipt",
      18_000,
      committed.key,
    );
    await page.keyboard.press("Meta+Shift+z");
    const fixRedone = await waitForStoredDocument(
      page,
      (snapshot) => JSON.stringify(canonicalPair(snapshot)?.receipt) === JSON.stringify(fixedPair.receipt),
      "Redo did not restore the exact Fix receipt",
      18_000,
      committed.key,
    );
    await page.waitForFunction(() => (
      document.querySelector('[data-studio-living-ink-controls="true"]')
        ?.getAttribute("data-studio-living-ink-state") === "ready"
    ), undefined, { timeout: 18_000 });

    await waterButton.click();
    const waterModeSelectableAfterReplay = await waterButton.getAttribute("aria-pressed") === "true";
    const fixedWaterRoute = await authoritativePointerRoute(page);
    await drawAuthoritativeRoute(page, fixedWaterRoute, screenshotFixedAfterWater);
    const fixedAfterWater = await waitForStoredDocument(
      page,
      (snapshot) => {
        const pair = canonicalPair(snapshot);
        const fixIndex = pair?.receipt.journalKinds.lastIndexOf("fix") ?? -1;
        const waterIndex = pair?.receipt.journalKinds.lastIndexOf("water") ?? -1;
        return Boolean(
          pair
          && snapshot.elements.length === 3
          && fixIndex >= 0
          && waterIndex > fixIndex
          && pair.receipt.journalKinds.at(-1) === "advance"
        );
      },
      "Water after Fix did not commit through the canonical Living Ink route",
      18_000,
      committed.key,
    );
    // Selecting the brush restores the property inspector by design. Re-open Layers only after
    // autosave proves the canonical action finished, then verify the same three stored elements
    // are represented in the navigator instead of mistaking a hidden tab for an empty document.
    await openLayerNavigator(page);
    await waitForLayerCount(page, 3);
    const fixedAfterWaterPair = canonicalPair(fixedAfterWater);
    invariant(fixedAfterWaterPair, "Water after Fix removed the canonical Living Ink pair");
    const fixedAfterWaterPngSha256 = pngDataUrlSha256(fixedAfterWaterPair.image.src);
    invariant(fixedAfterWaterPngSha256, "Water-after-Fix canonical PNG could not be hashed");
    await page.screenshot({ path: screenshotFixedAfterWater, animations: "disabled" });

    await page.keyboard.press("Meta+z");
    await waitForLayerCount(page, 2);
    const fixedWaterUndone = await waitForStoredDocument(
      page,
      (snapshot) => JSON.stringify(canonicalPair(snapshot)?.receipt) === JSON.stringify(fixedPair.receipt),
      "Undo after fixed-pigment Water did not restore the exact Fix receipt",
      18_000,
      committed.key,
    );
    await page.keyboard.press("Meta+Shift+z");
    await waitForLayerCount(page, 3);
    const fixedWaterRedone = await waitForStoredDocument(
      page,
      (snapshot) => JSON.stringify(canonicalPair(snapshot)?.receipt) === JSON.stringify(fixedAfterWaterPair.receipt),
      "Redo after fixed-pigment Water did not restore its exact receipt",
      18_000,
      committed.key,
    );

    await reloadStudioAfterDurableWriterRelease(page, studioUrl);
    await restoreAutosave(page);
    await openLayerNavigator(page);
    await waitForLayerCount(page, 3);
    const fixedWaterReloaded = await readStoredDocument(page, committed.key);
    const fixedWaterReloadedPair = canonicalPair(fixedWaterReloaded);
    invariant(fixedWaterReloadedPair, "reload removed the fixed-pigment Water receipt");
    return {
      evidence: {
        blankNativePageElementCount: blankNativePageElementCount as 0,
        brushId: BRUSH.id,
        workerInitializeCount: preHistoryMonitor.livingInkInitializes,
        workerReadyCount: preHistoryMonitor.livingInkReady,
        depositOperationCount: preHistoryMonitor.requests.filter(({ operationKind }) => (
          operationKind === "ink" || operationKind === "water"
        )).length,
        advanceOperationCount: preHistoryMonitor.requests.filter(({ operationKind }) => operationKind === "advance").length,
        competingSpecialistMessageCount: preHistoryMonitor.competingSpecialistMessages.length,
        trustedPointerSampleCount: pointerSampleCount(contact),
        coalescedApiCallCount: contact?.coalescedCalls ?? 0,
        coalescedSampleCount: contact?.coalescedSamples ?? 0,
        persistedSourcePointCount: source?.pointCount ?? 0,
        strictRouteKey: receipt.routeKey,
        presentationReceipt: presentation,
        canonicalHandoffReceipt: handoff,
        overlayDrawCount: preHistoryMonitor.overlayDraws,
        presentationBeforeCanonicalHandoff,
        canonicalPairElementCount: committed.elements.length,
        hiddenSourceCount: committedPair.sources.filter(({ hidden }) => hidden).length,
        visibleCanonicalPngCount: committed.elements.filter((element) => (
          element.type === "image" && !element.hidden && element.src?.startsWith("data:image/png;base64,")
        )).length,
        canonicalReceiptCount: committed.elements.filter((element) => (
          exactLivingInkReceipt(element.livingInkReceipt) !== null
        )).length,
        storedCanonicalPngHashMatched: storedCanonicalPngSha256 === receipt.canonicalPngSha256,
        workerFinalHashMatched: Boolean(workerFinal && presentation && handoff)
          && presentation?.displaySha256 === receipt.displaySha256
          && handoff?.pngSha256 === receipt.canonicalPngSha256,
        physicalFirstPixelLatencyMs,
        physicalCanonicalHandoffLatencyMs,
        untouchedPaperPatchChangedPixels: untouchedPaperPatchDiff.changedPixels,
        untouchedPaperPatchMaxChannelDelta: untouchedPaperPatchDiff.maxChannelDelta,
        canonicalUntouchedAlphaSampleCount: canonicalUntouchedAlpha.sampleCount,
        canonicalUntouchedNonTransparentPixels: canonicalUntouchedAlpha.nonTransparentPixels,
        canonicalUntouchedMaxAlpha: canonicalUntouchedAlpha.maxAlpha,
        canonicalHandoffSelectedLayerCount,
        canonicalHandoffViewportMaxDelta,
        undoLayerCount,
        undoStoredElementCount: undone.elements.length,
        redoLayerCount,
        reloadLayerCount,
        redoReceiptPreserved: JSON.stringify(redonePair.receipt) === JSON.stringify(receipt),
        reloadReceiptPreserved: JSON.stringify(reloadedPair.receipt) === JSON.stringify(receipt),
        replayAcceptedFrameObserved: Boolean(replayAcceptedFrame),
        replayPreAcceptanceControlStateCount: replayPreAcceptanceControls.length,
        replayControlsAbsentBeforeAcceptedFrame,
        replayControlsFailClosedBeforeAcceptedFrame:
          Boolean(replayAcceptedFrame)
          && replayPreAcceptanceControls.every(
            ({ waterDisabled, fixDisabled, clearDisabled }) => (
              waterDisabled && fixDisabled && clearDisabled
            ),
          )
          && (
            replayControlsAbsentBeforeAcceptedFrame
            || replayPreAcceptanceControls.length > 0
          ),
        physicsReadyAfterAcceptedHash: Boolean(replayAcceptedFrame) && replayReady.some(({ waterDisabled, fixDisabled, clearDisabled }) => (
          !waterDisabled && !fixDisabled && !clearDisabled
        )),
        waterModeSelectableAfterReplay,
        fixEnabledAfterReplay,
        fixJournalCommitted: fixedPair.receipt.journalKinds.at(-1) === "fix",
        fixCanonicalPngHashMatched: fixedPngSha256 === fixedPair.receipt.canonicalPngSha256,
        fixUndoRestoredPriorReceipt:
          JSON.stringify(canonicalPair(fixUndone)?.receipt) === JSON.stringify(reloadedPair.receipt),
        fixRedoRestoredReceipt:
          JSON.stringify(canonicalPair(fixRedone)?.receipt) === JSON.stringify(fixedPair.receipt),
        waterAfterFixJournalCommitted:
          fixedAfterWaterPair.receipt.journalKinds.lastIndexOf("water")
            > fixedAfterWaterPair.receipt.journalKinds.lastIndexOf("fix"),
        fixedWaterCanonicalPngHashMatched:
          fixedAfterWaterPngSha256 === fixedAfterWaterPair.receipt.canonicalPngSha256,
        fixedPigmentInvariantGate: FIXED_PIGMENT_INVARIANT_GATE,
        fixedWaterUndoRestoredFixReceipt:
          JSON.stringify(canonicalPair(fixedWaterUndone)?.receipt) === JSON.stringify(fixedPair.receipt),
        fixedWaterRedoRestoredReceipt:
          JSON.stringify(canonicalPair(fixedWaterRedone)?.receipt) === JSON.stringify(fixedAfterWaterPair.receipt),
        fixedWaterReloadReceiptPreserved:
          JSON.stringify(fixedWaterReloadedPair.receipt) === JSON.stringify(fixedAfterWaterPair.receipt),
        screenshotLive,
        screenshotBlank,
        screenshotCommitted,
        screenshotReloaded,
        screenshotFixed,
        screenshotFixedAfterWater,
      },
      autosaveKey: committed.key,
      autosaveRaw: committed.raw,
      canonicalPngSha256: receipt.canonicalPngSha256,
      canonicalPngDataSha256: storedCanonicalPngSha256,
    };
  } finally {
    mergeDiagnostics(aggregateDiagnostics, diagnostics);
    await context.close();
  }
}
