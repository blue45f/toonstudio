import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Page, type Browser } from "playwright";

import { clickStudioToolThroughUi } from "./lib/studio-tool-interactions";
import { type StudioNativeRasterScenarioEvidence } from "./studio-native-raster-tools-policy";
import { exposeRasterInspector, performRectLikeSelection, openFilterDialog, setFilterBrightness } from "./verify-studio-native-raster-tools-evidence.mts";
import { assertCanvasPoints, waitForDocumentSnapshot, armRasterImagePresentationProbe, waitForExactRasterImagePresentation, drawPointerPath, readDocumentSnapshot } from "./verify-studio-native-raster-tools-performance.mts";
import { captureClip, imageSignature, drawNativeFixture } from "./verify-studio-native-raster-tools-pixels.mts";
import { type DocumentSnapshot, toolButton, waitForPressed, documentPointsToScreen, invariant, waitForEnabled, log, waitForToolButton, type ScenarioDefinition, type RasterPreparationCancellationAction, type RasterPreparationCancellationEvidence, SCRATCH, collectBrowserErrors, prepareStudio, RETOUCH_TOOL_IDS } from "./verify-studio-native-raster-tools-session.mts";

export async function performPaintBucket(
  page: Page,
): Promise<{ inactiveBefore: boolean; activeAfter: boolean; snapshot: DocumentSnapshot }> {
  const button = await toolButton(page, "fill");
  const inactiveBefore = await button.getAttribute("aria-pressed") !== "true";
  await button.click();
  await waitForPressed(button, true);
  // The vector-backed entry selects the newest native line on a double-rAF before exposing the
  // inspector.  The rail can report pressed one render earlier, so prove the actual fill session
  // is armed before delivering the first canvas tap.
  const activeFillToggle = page.getByRole("button", {
    name: "채우기 도구 종료",
    exact: true,
  });
  await activeFillToggle.waitFor({ state: "visible", timeout: 16_000 });
  const activeAfter = await button.getAttribute("aria-pressed") === "true";
  // 같은 닫힌 영역에서 자동 선택된 내부 선의 회전·크기 핸들을 피해 채운다.
  const [fillPoint] = await documentPointsToScreen(page, [{ x: 250, y: 380 }]);
  invariant(fillPoint, "paint-bucket point is unavailable");
  await assertCanvasPoints(page, [fillPoint], "paint-bucket first tap");
  await page.mouse.click(fillPoint.x, fillPoint.y);
  const apply = page.getByRole("button", { name: "적용 · 실행취소 1회", exact: true });
  await apply.waitFor({ state: "visible", timeout: 25_000 });
  await apply.click();
  const snapshot = await waitForDocumentSnapshot(
    page,
    (candidate) => candidate.imageCount === 1 && candidate.drawCount === 2,
    "paint bucket did not commit its vector-backed fill layer",
    20_000,
  );
  return { inactiveBefore, activeAfter, snapshot };
}

export async function performCrop(
  page: Page,
): Promise<{
  inactiveBefore: boolean;
  activeAfter: boolean;
  snapshot: DocumentSnapshot;
  preparedSnapshot: DocumentSnapshot;
  preparedBaselineScreenshot: Buffer;
}> {
  const button = await toolButton(page, "crop");
  const inactiveBefore = await button.getAttribute("aria-pressed") !== "true";
  await armRasterImagePresentationProbe(page);
  await button.click();
  await waitForPressed(button, true);
  const prepared = await waitForDocumentSnapshot(
    page,
    (candidate) => candidate.imageCount === 1 && candidate.hiddenDrawCount === 2,
    "crop did not create its editable raster target",
  );
  await waitForExactRasterImagePresentation(
    page,
    "crop editable raster target did not draw its exact prepared src",
    24_000,
  );
  await exposeRasterInspector(page, "transform");
  const preparedBaselineScreenshot = await captureClip(page);
  const preparedSignature = imageSignature(prepared);
  const [start, end] = await documentPointsToScreen(page, [
    { x: 3, y: 3 },
    { x: 235, y: 365 },
  ]);
  invariant(start && end, "crop handle route is unavailable");
  await drawPointerPath(page, [start, end], 12);
  const apply = page.locator('button[title^="크롭을 적용해"]:visible');
  await waitForEnabled(apply, 12_000);
  await apply.click();
  const snapshot = await waitForDocumentSnapshot(
    page,
    (candidate) =>
      candidate.imageCount === 1
      && candidate.hiddenDrawCount === 2
      && imageSignature(candidate) !== preparedSignature,
    "crop apply did not change the editable raster frame/source",
    20_000,
  );
  return {
    inactiveBefore,
    activeAfter: true,
    snapshot,
    preparedSnapshot: prepared,
    preparedBaselineScreenshot,
  };
}

export async function performFilter(
  page: Page,
  scope: "whole" | "inside" | "outside",
): Promise<{
  inactiveBefore: boolean;
  activeAfter: boolean;
  snapshot: DocumentSnapshot;
  selectionBaseline: Buffer | null;
  selectionSnapshot: DocumentSnapshot | null;
}> {
  const selectionUiDiagnostic = () => page.evaluate(() => ({
    pixelPanels: [...document.querySelectorAll<HTMLElement>('[data-studio-pixel-selection="true"]')]
      .map((panel) => ({
        hidden: panel.hidden || getComputedStyle(panel).display === "none",
        selectionClearDisabled:
          panel.querySelector<HTMLButtonElement>('button[aria-label="선택 해제"]')?.disabled
          ?? null,
      })),
    railTransforms: [...document.querySelectorAll<HTMLElement>('[data-studio-tool-rail="true"] button')]
      .filter((button) => {
        const name = button.getAttribute("aria-label") ?? button.getAttribute("title") ?? button.textContent ?? "";
        return name.includes("변형") || name.includes("선택 시작");
      })
      .map((button) => ({
        ariaLabel: button.getAttribute("aria-label"),
        disabled: (button as HTMLButtonElement).disabled,
        pressed: button.getAttribute("aria-pressed"),
        title: button.getAttribute("title"),
      })),
  }));
  let selectionBaseline: Buffer | null = null;
  let selectionSnapshot: DocumentSnapshot | null = null;
  if (scope !== "whole") {
    const selection = await performRectLikeSelection(page, "rect");
    selectionSnapshot = selection.snapshot;
    selectionBaseline = await captureClip(page);
    log(`filter-${scope}: selection UI before menu ${JSON.stringify(await selectionUiDiagnostic())}`);
  }
  const dialogBefore = await page.getByRole("dialog", { name: "명도 / 대비" }).count() > 0;
  const dialog = await openFilterDialog(
    page,
    scope === "whole"
      ? undefined
      : async () => {
          log(`filter-${scope}: selection UI after menu open ${JSON.stringify(await selectionUiDiagnostic())}`);
        },
  );
  if (scope !== "whole") {
    const scopeRadioCount = await dialog
      .locator('input[name="studio-filter-application-scope"]')
      .count();
    invariant(
      scopeRadioCount === 3,
      `filter ${scope} first dialog open did not expose all three selection scopes `
        + `(found ${scopeRadioCount})`,
    );
  }
  const activeAfter = await dialog.isVisible();
  if (scope !== "whole") {
    log(
      `filter-${scope}: selection UI after dialog ${JSON.stringify({
        ...(await selectionUiDiagnostic()),
        scopeRadioCount: await dialog.locator('input[name="studio-filter-application-scope"]').count(),
        targetDescription: await dialog.locator("#studio-filter-dialog-description").textContent(),
      })}`,
    );
  }
  await setFilterBrightness(dialog, -45);
  if (scope !== "whole") {
    const radio = dialog.getByRole("radio", {
      name: scope === "inside" ? "선택 안" : "선택 밖",
      exact: true,
    });
    // The shipped segmented control intentionally makes the accessible radio visually hidden and
    // delegates its hit target to the wrapping label. Exercise that real pointer target; clicking
    // the sr-only input is both less representative and can be intercepted by the visible caption.
    await radio.locator("..").click();
    invariant(await radio.isChecked(), `filter ${scope} scope did not become checked`);
  }
  const applyName = scope === "inside"
    ? "선택 안에 적용"
    : scope === "outside"
      ? "선택 밖에 적용"
      : "적용";
  await dialog.getByRole("button", { name: applyName, exact: true }).click();
  await dialog.waitFor({ state: "detached", timeout: 25_000 });
  const snapshot = await waitForDocumentSnapshot(
    page,
    (candidate) => {
      if (candidate.imageCount !== 1 || candidate.drawCount !== 2) return false;
      if (
        scope === "whole"
          ? candidate.hiddenDrawCount !== 0 || candidate.visibleDrawCount !== 2
          : candidate.hiddenDrawCount !== 2 || candidate.visibleDrawCount !== 0
      ) return false;
      const image = candidate.elements.find((element) => element.type === "image");
      return Boolean(
        image
        && (
          image.smartFilterCount > 0
          || image.filterMaskPresent
          || image.filterFieldSignature.includes("-")
        ),
      );
    },
    `filter ${scope} did not commit its editable composite/filter state`,
    22_000,
  );
  return {
    inactiveBefore: !dialogBefore,
    activeAfter,
    snapshot,
    selectionBaseline,
    selectionSnapshot,
  };
}

export async function performPixelTransform(
  page: Page,
): Promise<{
  inactiveBefore: boolean;
  activeAfter: boolean;
  snapshot: DocumentSnapshot;
  selectionSnapshot: DocumentSnapshot;
  transformBaselineScreenshot: Buffer;
}> {
  const recovery = await toolButton(
    page,
    "transform",
  );
  const inactiveBefore = await recovery.getAttribute("aria-pressed") !== "true";
  const selection = await performRectLikeSelection(page, "rect");
  const transform = await waitForToolButton(page, "transform");
  await waitForEnabled(transform);
  await transform.click();
  await exposeRasterInspector(page, "retouch");
  const flip = page.getByRole("button", { name: "픽셀 내용 좌우 반전", exact: true });
  await waitForEnabled(flip, 18_000);
  // Capture the visual Undo baseline only after transform mode has mounted. A selection-only
  // screenshot predates this mode's chrome, so its residual can measure UI entry rather than the
  // transform being reverted. The persisted selection snapshot remains the durable authority.
  const transformBaselineScreenshot = await captureClip(page);
  const beforeSignature = imageSignature(selection.snapshot);
  await flip.click();
  const snapshot = await waitForDocumentSnapshot(
    page,
    (candidate) =>
      candidate.imageCount === 1
      && candidate.hiddenDrawCount === 2
      && imageSignature(candidate) !== beforeSignature,
    "pixel transform did not bake the selected content",
    22_000,
  );
  return {
    inactiveBefore,
    activeAfter: await flip.isEnabled(),
    snapshot,
    selectionSnapshot: selection.snapshot,
    transformBaselineScreenshot,
  };
}

export function emptyScenarioEvidence(definition: ScenarioDefinition): StudioNativeRasterScenarioEvidence {
  return {
    id: definition.id,
    status: "failed",
    fixture: {
      usedExternalImageFixture: false,
      trustedCanvasPointerDowns: 0,
      trustedCanvasPointerMoves: 0,
      trustedCanvasPointerUps: 0,
      drawCount: 0,
      closedOutlinePointCount: 0,
      closedOutlineEndpointDistance: Number.POSITIVE_INFINITY,
      internalLinePointCount: 0,
    },
    activation: { inactiveBefore: false, activeAfter: false },
    editableRaster: {
      expected: definition.expectedEditableRaster,
      createdImage: false,
      nativeDrawCount: 0,
      hiddenNativeDrawCount: 0,
      selectedImageObserved: null,
    },
    firstGesture: {
      expected: definition.firstGestureExpected,
      replayed: definition.firstGestureExpected ? false : null,
      fixtureControlDiff: null,
      noiseExcludedChangedPixels: null,
      rasterControlDiff: null,
    },
    operationDiff: null,
    undo: {
      attempted: false,
      restored: false,
      retainedEditableRasterWhenExpected: false,
      rawDiffFromBefore: null,
      diffFromBefore: null,
      selectionStateCleared: null,
      durableSnapshotRetained: null,
      durableImageRestored: null,
      exactRestoredImagePresented: null,
      documentRedoEnabledAfterUndo: null,
    },
    performance: null,
    browserErrors: [],
    failedResponses: [],
  };
}

async function installRasterPreparationCancellationProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    type CancellationProbe = {
      abortCalls: number;
      allAbortCalls: number;
      retouchReplayPosts: number;
      workerPostTypes: string[];
    };
    type ProbeWindow = typeof window & {
      __studioRasterPreparationCancellationProbe?: CancellationProbe;
    };
    const probe: CancellationProbe = {
      abortCalls: 0,
      allAbortCalls: 0,
      retouchReplayPosts: 0,
      workerPostTypes: [],
    };
    (window as ProbeWindow).__studioRasterPreparationCancellationProbe = probe;

    const abortPrototype = AbortController.prototype as unknown as {
      abort: (this: AbortController, reason?: unknown) => void;
    };
    const originalAbort = abortPrototype.abort;
    abortPrototype.abort = function abort(reason?: unknown): void {
      probe.allAbortCalls += 1;
      if (new Error().stack?.includes("cancelStudioRasterPreparation")) {
        probe.abortCalls += 1;
      }
      originalAbort.call(this, reason);
    };

    const workerPrototype = Worker.prototype as unknown as {
      postMessage: (this: Worker, ...args: unknown[]) => void;
    };
    const originalPostMessage = workerPrototype.postMessage;
    workerPrototype.postMessage = function postMessage(...messageArgs: unknown[]): void {
      const payload = messageArgs[0];
      const type = payload && typeof payload === "object" && "type" in payload
        ? String((payload as { type?: unknown }).type ?? "")
        : "";
      if (type) probe.workerPostTypes.push(type);
      if (
        type === "studio-smudge/run"
        || type === "studio-retouch/run"
        || type === "studio-liquify/run"
      ) {
        probe.retouchReplayPosts += 1;
      }
      Reflect.apply(originalPostMessage, this, messageArgs);
    };
  });
}

async function readRasterPreparationCancellationProbe(page: Page): Promise<{
  abortCalls: number;
  allAbortCalls: number;
  retouchReplayPosts: number;
  workerPostTypes: string[];
}> {
  return page.evaluate(() => {
    const probe = (window as typeof window & {
      __studioRasterPreparationCancellationProbe?: {
        abortCalls: number;
        allAbortCalls: number;
        retouchReplayPosts: number;
        workerPostTypes: string[];
      };
    }).__studioRasterPreparationCancellationProbe;
    return {
      abortCalls: probe?.abortCalls ?? -1,
      allAbortCalls: probe?.allAbortCalls ?? -1,
      retouchReplayPosts: probe?.retouchReplayPosts ?? -1,
      workerPostTypes: [...(probe?.workerPostTypes ?? [])],
    };
  });
}

export async function runRasterPreparationCancellationScenario(
  browser: Browser,
  studioUrl: string,
  action: RasterPreparationCancellationAction,
  configuredCanvasHeight: number | null,
): Promise<RasterPreparationCancellationEvidence> {
  const directory = join(SCRATCH, `cancellation-${action}`);
  mkdirSync(directory, { recursive: true });
  const screenshot = join(directory, "after-stale-worker-settle.png");
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1050 },
    reducedMotion: "reduce",
    locale: "ko-KR",
  });
  const page = await context.newPage();
  const errors = collectBrowserErrors(page, `cancellation-${action}`, studioUrl);
  let delayedSvgWorkerRequests = 0;
  let finalSnapshot: DocumentSnapshot | null = null;
  let probe = {
    abortCalls: -1,
    allAbortCalls: -1,
    retouchReplayPosts: -1,
    workerPostTypes: [] as string[],
  };

  try {
    await prepareStudio(page, studioUrl, configuredCanvasHeight);
    const fixture = await drawNativeFixture(page, null);
    invariant(
      fixture.snapshot.imageCount === 0
      && fixture.snapshot.drawCount === 2
      && fixture.snapshot.hiddenDrawCount === 0,
      `${action}: cancellation fixture did not start as two visible native draws`,
    );
    await installRasterPreparationCancellationProbe(page);
    await page.route("**/*studio-svg-export.worker*", async (route) => {
      delayedSvgWorkerRequests += 1;
      await new Promise((resolve) => setTimeout(resolve, 3_200));
      await route.continue().catch(() => undefined);
    });

    const smudge = await toolButton(page, RETOUCH_TOOL_IDS.smudge);
    await smudge.click();
    await page.waitForFunction(() =>
      document.querySelector<HTMLButtonElement>('[data-studio-rail-tool-id="blend"]')?.disabled
        === true
    , undefined, { timeout: 5_000 });
    const routeWaitStartedAt = Date.now();
    while (delayedSvgWorkerRequests === 0 && Date.now() - routeWaitStartedAt < 5_000) {
      await page.waitForTimeout(25);
    }
    invariant(delayedSvgWorkerRequests > 0, `${action}: SVG Worker delay seam was not exercised`);
    const probeBeforeCancellation = await readRasterPreparationCancellationProbe(page);

    if (action === "escape") {
      await page.keyboard.press("Escape");
    } else {
      await clickStudioToolThroughUi(page, "select");
    }

    // Exercise the exact stale-pointer boundary after cancellation. A leaked preparation owner
    // would journal this trusted click and later replay it into the delayed editable copy.
    const [canvasPoint] = await documentPointsToScreen(page, [{ x: 360, y: 500 }]);
    invariant(canvasPoint, `${action}: could not resolve the stale-pointer probe coordinate`);
    await page.mouse.click(canvasPoint.x, canvasPoint.y);
    await page.mouse.move(4, 4);

    // Wait past the delayed Worker response, then read durable document state. This distinguishes
    // immediate UI cancellation from a stale completion that commits after the visible busy state.
    await page.waitForTimeout(4_200);
    finalSnapshot = await readDocumentSnapshot(page);
    invariant(finalSnapshot, `${action}: no persisted document snapshot after cancellation`);
    const probeAfterCancellation = await readRasterPreparationCancellationProbe(page);
    probe = {
      abortCalls: probeAfterCancellation.abortCalls - probeBeforeCancellation.abortCalls,
      allAbortCalls:
        probeAfterCancellation.allAbortCalls - probeBeforeCancellation.allAbortCalls,
      retouchReplayPosts:
        probeAfterCancellation.retouchReplayPosts - probeBeforeCancellation.retouchReplayPosts,
      workerPostTypes: probeAfterCancellation.workerPostTypes.slice(
        probeBeforeCancellation.workerPostTypes.length,
      ),
    };
    await page.screenshot({ path: screenshot, fullPage: true, animations: "disabled" });

    const staleCompletionNoOp =
      finalSnapshot.imageCount === 0
      && finalSnapshot.hiddenDrawCount === 0
      && finalSnapshot.visibleDrawCount === 2
      && finalSnapshot.drawCount === 2;
    invariant(probe.abortCalls === 1, `${action}: expected one preparation abort, got ${probe.abortCalls}`);
    invariant(
      probe.retouchReplayPosts === 0,
      `${action}: stale gesture posted ${probe.retouchReplayPosts} retouch Worker run(s)`,
    );
    invariant(staleCompletionNoOp, `${action}: delayed completion changed image/hidden-draw state`);
    invariant(errors.messages.length === 0, `unexpected browser errors: ${errors.messages.join(" | ")}`);
    invariant(
      errors.failedResponses.length === 0,
      `unexpected 5xx responses: ${errors.failedResponses.join(" | ")}`,
    );
    log(
      `cancellation-${action}: PASS image=0 hiddenDraw=0 replay=0 abort=1 `
      + `delayedSvgWorkerRequests=${delayedSvgWorkerRequests}`,
    );
    return {
      action,
      status: "passed",
      delayedSvgWorkerRequests,
      ...probe,
      imageCount: finalSnapshot.imageCount,
      hiddenDrawCount: finalSnapshot.hiddenDrawCount,
      visibleDrawCount: finalSnapshot.visibleDrawCount,
      drawCount: finalSnapshot.drawCount,
      staleCompletionNoOp,
      browserErrors: [...errors.messages],
      failedResponses: [...errors.failedResponses],
      screenshot,
    };
  } catch (error) {
    const failure = error instanceof Error ? error.stack ?? error.message : String(error);
    await page.screenshot({ path: screenshot, fullPage: true, animations: "disabled" })
      .catch(() => undefined);
    finalSnapshot ??= await readDocumentSnapshot(page).catch(() => null);
    probe = await readRasterPreparationCancellationProbe(page).catch(() => probe);
    log(`cancellation-${action}: FAIL ${failure}`);
    return {
      action,
      status: "failed",
      delayedSvgWorkerRequests,
      ...probe,
      imageCount: finalSnapshot?.imageCount ?? -1,
      hiddenDrawCount: finalSnapshot?.hiddenDrawCount ?? -1,
      visibleDrawCount: finalSnapshot?.visibleDrawCount ?? -1,
      drawCount: finalSnapshot?.drawCount ?? -1,
      staleCompletionNoOp: false,
      browserErrors: [...errors.messages],
      failedResponses: [...errors.failedResponses],
      screenshot,
      failure,
    };
  } finally {
    await context.close().catch(() => undefined);
  }
}
