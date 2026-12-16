import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

import { type Browser, type BrowserContext } from "playwright";

import { type StudioNativeRasterScenarioEvidence, type StudioNativeRasterPixelDiff } from "./studio-native-raster-tools-policy";
import { performRectLikeSelection, performLassoSelection, performRetouchGesture, performHealGesture, exposePixelSelectionUi, waitForClearedPixelSelectionUiState, enabledHistoryButton, restoredWithinTolerance } from "./verify-studio-native-raster-tools-evidence.mts";
import { emptyScenarioEvidence, performPaintBucket, performFilter, performCrop, performPixelTransform } from "./verify-studio-native-raster-tools-operations.mts";
import { waitForDocumentSnapshot, armRasterImagePresentationProbe, waitForExactRasterImagePresentation } from "./verify-studio-native-raster-tools-performance.mts";
import { drawNativeFixture, outlineEndpointDistance, screenshotPixelDiff, capturePreparedRasterOnlyControl, assertEquivalentNativeFixture, rasterControlNoiseExcludedChangedPixels, selectedImageObserved, captureClip, meaningfulPixelChange, durableDocumentFingerprint, exactImageSignature, imageSignature, pixelTransformDocumentDiff } from "./verify-studio-native-raster-tools-pixels.mts";
import { type ScenarioDefinition, type ScenarioRunResult, createArtifacts, collectBrowserErrors, type DocumentSnapshot, log, prepareStudio, invariant, tier } from "./verify-studio-native-raster-tools-session.mts";

export async function runScenario(
  browser: Browser,
  studioUrl: string,
  definition: ScenarioDefinition,
  configuredCanvasHeight: number | null,
): Promise<ScenarioRunResult> {
  const startedAt = performance.now();
  const artifacts = createArtifacts(definition.id);
  const evidence = emptyScenarioEvidence(definition);
  const context: BrowserContext = await browser.newContext({
    viewport: { width: 1600, height: 1050 },
    reducedMotion: "reduce",
    locale: "ko-KR",
  });
  const page = await context.newPage();
  const errors = collectBrowserErrors(page, definition.id, studioUrl);
  let beforeSnapshot: DocumentSnapshot | null = null;
  let afterSnapshot: DocumentSnapshot | null = null;
  let undoneSnapshot: DocumentSnapshot | null = null;
  let warmUndoBaselineSnapshot: DocumentSnapshot | null = null;
  let phase: NonNullable<StudioNativeRasterScenarioEvidence["failurePhase"]> = "setup";

  try {
    log(`${definition.id}: preparing isolated native-pointer fixture`);
    await prepareStudio(page, studioUrl, configuredCanvasHeight);
    const fixture = await drawNativeFixture(page, artifacts);
    beforeSnapshot = fixture.snapshot;
    const nativeDraws = fixture.snapshot.elements.filter((element) => element.type === "draw");
    evidence.fixture = {
      usedExternalImageFixture: false,
      ...fixture.pointer,
      drawCount: fixture.snapshot.drawCount,
      closedOutlinePointCount: nativeDraws[0]?.pointCount ?? 0,
      closedOutlineEndpointDistance: outlineEndpointDistance(fixture.snapshot),
      internalLinePointCount: nativeDraws[1]?.pointCount ?? 0,
    };

    let beforeOperation = fixture.screenshot;
    let selectionGestureDiff: StudioNativeRasterPixelDiff | null = null;
    let activation = { inactiveBefore: false, activeAfter: false };

    phase = "operation";
    switch (definition.id) {
      case "paint-bucket": {
        const result = await performPaintBucket(page);
        activation = result;
        afterSnapshot = result.snapshot;
        break;
      }
      case "selection-rect":
      case "selection-circle": {
        const result = await performRectLikeSelection(
          page,
          definition.id === "selection-rect" ? "rect" : "circle",
        );
        activation = result;
        afterSnapshot = result.snapshot;
        break;
      }
      case "selection-lasso": {
        const result = await performLassoSelection(page);
        activation = result;
        afterSnapshot = result.snapshot;
        break;
      }
      case "filter-whole":
      case "filter-inside":
      case "filter-outside": {
        const scope = definition.id === "filter-whole"
          ? "whole"
          : definition.id === "filter-inside"
            ? "inside"
            : "outside";
        const result = await performFilter(page, scope);
        activation = result;
        afterSnapshot = result.snapshot;
        if (result.selectionBaseline) {
          beforeOperation = result.selectionBaseline;
          selectionGestureDiff = screenshotPixelDiff(fixture.screenshot, result.selectionBaseline);
        }
        break;
      }
      case "smudge":
      case "wet-mix":
      case "dodge-burn":
      case "liquify": {
        const result = await performRetouchGesture(page, definition.id);
        activation = result;
        afterSnapshot = result.snapshot;
        beforeOperation = result.coldBaselineScreenshot;
        // Run the control only after both measured probes have stopped. It exercises the same
        // shipped tool activation without a stroke in an isolated context, so conversion pixels
        // cannot masquerade as proof that the queued cold gesture replayed.
        const rasterOnlyControl = await capturePreparedRasterOnlyControl(
          browser,
          studioUrl,
          definition.id,
          configuredCanvasHeight,
        );
        writeFileSync(artifacts.controlFixture, rasterOnlyControl.fixture.screenshot);
        evidence.firstGesture.fixtureControlDiff = assertEquivalentNativeFixture(
          definition.id,
          fixture,
          rasterOnlyControl.fixture,
        );
        writeFileSync(artifacts.coldRasterControl, rasterOnlyControl.screenshot);
        evidence.firstGesture.noiseExcludedChangedPixels =
          rasterControlNoiseExcludedChangedPixels({
            measuredFixture: fixture.screenshot,
            controlFixture: rasterOnlyControl.fixture.screenshot,
            rasterControl: rasterOnlyControl.screenshot,
            coldEffect: result.coldBaselineScreenshot,
          });
        selectionGestureDiff = screenshotPixelDiff(
          rasterOnlyControl.screenshot,
          result.coldBaselineScreenshot,
        );
        evidence.firstGesture.rasterControlDiff = selectionGestureDiff;
        warmUndoBaselineSnapshot = result.coldSnapshot;
        evidence.performance = result.performance;
        break;
      }
      case "heal": {
        const result = await performHealGesture(page);
        activation = result;
        afterSnapshot = result.snapshot;
        beforeOperation = result.coldBaselineScreenshot;
        warmUndoBaselineSnapshot = result.coldSnapshot;
        evidence.performance = result.performance;
        break;
      }
      case "crop": {
        const result = await performCrop(page);
        activation = result;
        afterSnapshot = result.snapshot;
        beforeOperation = result.preparedBaselineScreenshot;
        warmUndoBaselineSnapshot = result.preparedSnapshot;
        break;
      }
      case "pixel-transform": {
        const result = await performPixelTransform(page);
        activation = result;
        afterSnapshot = result.snapshot;
        beforeOperation = result.transformBaselineScreenshot;
        selectionGestureDiff = screenshotPixelDiff(
          fixture.screenshot,
          result.transformBaselineScreenshot,
        );
        warmUndoBaselineSnapshot = result.selectionSnapshot;
        break;
      }
      case "dodge-burn-burn":
      case "liquify-twirl":
        throw new Error(`${definition.id} deep variant is not part of the required matrix yet`);
    }

    evidence.activation = {
      inactiveBefore: activation.inactiveBefore,
      activeAfter: activation.activeAfter,
    };
    invariant(afterSnapshot, `${definition.id}: operation did not expose a persisted snapshot`);
    const persistedAfterSnapshot = afterSnapshot;
    evidence.editableRaster = {
      expected: definition.expectedEditableRaster,
      createdImage: persistedAfterSnapshot.imageCount >= 1,
      nativeDrawCount: persistedAfterSnapshot.drawCount,
      hiddenNativeDrawCount: persistedAfterSnapshot.hiddenDrawCount,
      selectedImageObserved: await selectedImageObserved(page),
    };

    writeFileSync(artifacts.operationBaseline, beforeOperation);
    const after = await captureClip(page, tier === "deep" ? 450 : 260);
    writeFileSync(artifacts.after, after);
    const operationDiff = screenshotPixelDiff(beforeOperation, after);
    evidence.operationDiff = operationDiff;
    invariant(
      meaningfulPixelChange(operationDiff),
      `${definition.id}: operation produced no meaningful ROI pixel change (${JSON.stringify(operationDiff)})`,
    );

    phase = "undo";
    evidence.undo.attempted = true;
    const selectionOnlyUndo = definition.id.startsWith("selection-");
    let selectionUndoStateCleared = false;
    let selectionUndoDurableSnapshotRetained = false;
    let documentRedoEnabledAfterUndo = false;
    let exactRestoredImagePresented = false;
    if (selectionOnlyUndo) {
      const selectionUiBeforeUndo = await exposePixelSelectionUi(page);
      invariant(
        selectionUiBeforeUndo.visiblePanelCount === 1
        && selectionUiBeforeUndo.clearDisabled === false
        && selectionUiBeforeUndo.undoDisabled === false
        && selectionUiBeforeUndo.redoDisabled === true,
        `selection Undo precondition is not authoritative: ${JSON.stringify(selectionUiBeforeUndo)}`,
      );
      const durableBeforeUndo = durableDocumentFingerprint(persistedAfterSnapshot);
      await page.keyboard.press("Meta+z");
      await waitForClearedPixelSelectionUiState(page);
      selectionUndoStateCleared = true;
      undoneSnapshot = await waitForDocumentSnapshot(
        page,
        (candidate) =>
          candidate.imageCount === 1
          && candidate.drawCount === persistedAfterSnapshot.drawCount
          && candidate.hiddenDrawCount === persistedAfterSnapshot.hiddenDrawCount
          && candidate.visibleDrawCount === persistedAfterSnapshot.visibleDrawCount
          && durableDocumentFingerprint(candidate) === durableBeforeUndo,
        `${definition.id}: selection Undo changed or lost the durable raster document`,
        12_000,
      );
      selectionUndoDurableSnapshotRetained =
        durableDocumentFingerprint(undoneSnapshot) === durableBeforeUndo;
    } else {
      const undo = await enabledHistoryButton(page);
      if (definition.id === "pixel-transform") {
        const baselineImage = warmUndoBaselineSnapshot?.elements.find(
          (element) => element.type === "image",
        );
        invariant(
          baselineImage?.id
          && baselineImage.srcSha256,
          "pixel-transform Undo baseline lacks an exact durable image identity",
        );
        await armRasterImagePresentationProbe(page, {
          elementId: baselineImage.id,
          srcSha256: baselineImage.srcSha256,
        });
      }
      await undo.click();
      if (definition.editableRasterRetainedAfterUndo) {
        const warmUndoBaselineSignature = exactImageSignature(warmUndoBaselineSnapshot);
        undoneSnapshot = await waitForDocumentSnapshot(
          page,
          (candidate) =>
            candidate.imageCount === 1
            && candidate.hiddenDrawCount === 2
            && (
              warmUndoBaselineSnapshot
                ? exactImageSignature(candidate) === warmUndoBaselineSignature
                : imageSignature(candidate) !== imageSignature(persistedAfterSnapshot)
            ),
          `${definition.id}: one-step Undo removed the editable copy or did not revert the operation`,
          18_000,
        );
      } else {
        undoneSnapshot = await waitForDocumentSnapshot(
          page,
          (candidate) =>
            candidate.imageCount === 0
            && candidate.visibleDrawCount === 2
            && candidate.hiddenDrawCount === 0,
          `${definition.id}: one-step Undo did not restore the two native draws`,
          18_000,
        );
      }
      if (definition.id === "pixel-transform") {
        const undoPresentation = await waitForExactRasterImagePresentation(
          page,
          "pixel-transform Undo restored durable src but did not draw that exact src",
          18_000,
        );
        exactRestoredImagePresented = undoPresentation.expectationEpoch > 0;
        await enabledHistoryButton(page, "다시실행");
        documentRedoEnabledAfterUndo = true;
      }
    }

    const undone = await captureClip(page, tier === "deep" ? 500 : 300);
    writeFileSync(artifacts.undone, undone);
    const rawUndoDiff = screenshotPixelDiff(beforeOperation, undone);
    const undoDiff = definition.id === "pixel-transform"
      ? pixelTransformDocumentDiff(beforeOperation, undone)
      : rawUndoDiff;
    // Selection history is transient UI authority: one Undo must clear that state while retaining
    // the exact durable raster document. Marquee animation pixels are diagnostic only and are not
    // accepted as history proof.
    const selectionUndoRestored = selectionOnlyUndo
      && selectionUndoStateCleared
      && selectionUndoDurableSnapshotRetained;
    const retainedAsExpected = definition.editableRasterRetainedAfterUndo
      ? Boolean(undoneSnapshot && undoneSnapshot.imageCount === 1 && undoneSnapshot.hiddenDrawCount === 2)
      : Boolean(undoneSnapshot && undoneSnapshot.imageCount === 0 && undoneSnapshot.visibleDrawCount === 2);
    const historyChanged = selectionOnlyUndo
      ? selectionUndoStateCleared
      : imageSignature(persistedAfterSnapshot) !== imageSignature(undoneSnapshot);
    const warmUndoRestoredColdBaseline = warmUndoBaselineSnapshot
      ? exactImageSignature(undoneSnapshot) === exactImageSignature(warmUndoBaselineSnapshot)
      : true;
    evidence.undo = {
      attempted: true,
      restored:
        (selectionOnlyUndo
          ? selectionUndoRestored
          : restoredWithinTolerance(undoDiff, operationDiff))
        && retainedAsExpected
        && historyChanged
        && warmUndoRestoredColdBaseline,
      retainedEditableRasterWhenExpected: retainedAsExpected,
      rawDiffFromBefore: rawUndoDiff,
      diffFromBefore: undoDiff,
      selectionStateCleared: selectionOnlyUndo ? selectionUndoStateCleared : null,
      durableSnapshotRetained:
        selectionOnlyUndo ? selectionUndoDurableSnapshotRetained : null,
      durableImageRestored: warmUndoBaselineSnapshot
        ? warmUndoRestoredColdBaseline
        : null,
      exactRestoredImagePresented: definition.id === "pixel-transform"
        ? exactRestoredImagePresented
        : null,
      documentRedoEnabledAfterUndo: definition.id === "pixel-transform"
        ? documentRedoEnabledAfterUndo
        : null,
    };
    if (evidence.performance) {
      evidence.performance.warm.completion.undoRestoredColdBaseline =
        warmUndoRestoredColdBaseline && evidence.undo.restored;
    }

    if (definition.firstGestureExpected) {
      const gestureDiff = selectionGestureDiff ?? operationDiff;
      evidence.firstGesture.replayed = meaningfulPixelChange(gestureDiff)
        && retainedAsExpected
        && (selectionOnlyUndo || historyChanged || definition.id === "paint-bucket");
    }

    phase = "verification";
    evidence.browserErrors = [...errors.messages];
    evidence.failedResponses = [...errors.failedResponses];
    invariant(errors.messages.length === 0, `unexpected browser errors: ${errors.messages.join(" | ")}`);
    invariant(
      errors.failedResponses.length === 0,
      `unexpected 5xx responses: ${errors.failedResponses.join(" | ")}`,
    );
    invariant(evidence.undo.restored, `${definition.id}: one-step Undo pixel/history contract failed`);
    evidence.status = "passed";
    const perfSummary = evidence.performance
      ? ` pointerUpToSettled=${evidence.performance.wall.pointerUpToOperationSettledMs ?? "n/a"}ms`
        + ` dragRafP95=${evidence.performance.drag.frameIntervals.p95Ms ?? "n/a"}ms`
        + ` dragLongTasks=${evidence.performance.drag.longTasks.count}`
        + ` operationLongTasks=${evidence.performance.operationLongTasks.count}`
        + ` operationLongTaskMax=${evidence.performance.operationLongTasks.maxDurationMs ?? "n/a"}ms`
        + ` dragReactCommits=${evidence.performance.drag.reactProfiler.commitCount}`
        + ` warmPointerDownToUp=${evidence.performance.warm.wall.pointerDownToPointerUpMs ?? "n/a"}ms`
        + ` warmPointerUpToSignature=${evidence.performance.warm.wall.pointerUpToEditableImageSignatureMs ?? "n/a"}ms`
        + ` warmPointerUpToBusy=${evidence.performance.warm.wall.pointerUpToBusySettledMs ?? "n/a"}ms`
        + ` warmRafP95=${evidence.performance.warm.drag.frameIntervals.p95Ms ?? "n/a"}ms`
        + ` warmLongTasks=${evidence.performance.warm.operationLongTasks.count}`
        + ` warmReactCommits=${evidence.performance.warm.drag.reactProfiler.commitCount}`
      : "";
    log(
      `${definition.id}: PASS diff=${operationDiff.changedPixels}/${operationDiff.totalPixels} `
      + `undoResidual=${undoDiff.changedPixels}`
      + (definition.id === "pixel-transform"
        ? ` rawUndoResidual=${rawUndoDiff.changedPixels}`
        : "")
      + ` rasterAfterUndo=${undoneSnapshot?.imageCount ?? -1}`
      + perfSummary,
    );
  } catch (error) {
    const message = error instanceof Error ? error.stack ?? error.message : String(error);
    evidence.failure = message;
    evidence.failurePhase = phase;
    evidence.browserErrors = [...errors.messages];
    evidence.failedResponses = [...errors.failedResponses];
    log(`${definition.id}: FAIL ${message}`);
    await page.screenshot({ path: artifacts.diagnostic, fullPage: true, animations: "disabled" })
      .catch(() => undefined);
  } finally {
    await context.close().catch(() => undefined);
  }

  return {
    evidence,
    artifacts,
    durationMs: performance.now() - startedAt,
    beforeSnapshot,
    afterSnapshot,
    undoneSnapshot,
  };
}
