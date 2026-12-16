import { type Page, type Locator } from "playwright";

import { setStudioPrimaryColorThroughUi as setPrimaryColor } from "./lib/studio-primary-color-interactions";
import { openStudioMainMenu, openStudioLayerNavigator, visibleStudioControl } from "./lib/studio-shell-interactions";
import { studioDocumentHistoryButtons } from "./lib/studio-verifier-entry-points";
import { type StudioNativeRasterPerformanceEvidence, type StudioNativeRasterPixelDiff } from "./studio-native-raster-tools-policy";
import { drawPointerPath, waitForDocumentSnapshot, readDocumentSnapshot, armRasterPerformanceProbe, markRasterPerformanceActivation, drawMeasuredPointerPath, finishRasterPerformanceProbe, assertCanvasPoints } from "./verify-studio-native-raster-tools-performance.mts";
import { buildRasterGesturePerformanceEvidence, imageSignature, elapsedMilliseconds, waitForRasterEffectBusyAndDurableAutosave, captureClip } from "./verify-studio-native-raster-tools-pixels.mts";
import { type RawRasterPerformanceProbe, type DocumentSnapshot, type RasterImagePresentationEvidence, toolButton, RECT_SELECTION_DOCUMENT_POINTS, documentPointsToScreen, waitForPressed, type RetouchScenarioId, RETOUCH_TOOL_IDS, tier, RETOUCH_ACTIVE_PANEL_LABELS, visibleLocator, waitForEnabled, invariant } from "./verify-studio-native-raster-tools-session.mts";

function buildRasterPerformanceEvidence(
  coldRaw: RawRasterPerformanceProbe,
  input: {
    cold: {
      measurement: StudioNativeRasterPerformanceEvidence["cold"]["measurement"];
      readiness: StudioNativeRasterPerformanceEvidence["cold"]["readiness"];
      pathPointCount: number;
      moveStepsPerSegment: number;
      configuredStepDelayMs: number;
      baselineImageSignature: string;
      observedImageSignature: string | null;
      finalSnapshot: DocumentSnapshot;
      busyTransitionObserved: boolean;
      presentation: RasterImagePresentationEvidence;
    };
    warm: {
      raw: RawRasterPerformanceProbe;
      pathPointCount: number;
      moveStepsPerSegment: number;
      configuredStepDelayMs: number;
      baselineImageSignature: string;
      observedImageSignature: string | null;
      finalSnapshot: DocumentSnapshot;
      busyTransitionObserved: boolean;
      presentation: RasterImagePresentationEvidence;
    };
  },
): StudioNativeRasterPerformanceEvidence {
  const coldGesture = buildRasterGesturePerformanceEvidence(coldRaw, input.cold);
  const warmGesture = buildRasterGesturePerformanceEvidence(input.warm.raw, input.warm);
  const editableImage = input.cold.finalSnapshot.elements.find(
    (element) => element.type === "image",
  );
  const coldFinalImageSignature = imageSignature(input.cold.finalSnapshot) || null;
  const warmFinalImageSignature = imageSignature(input.warm.finalSnapshot) || null;

  return {
    policy: "report-only",
    cold: {
      measurement: input.cold.measurement,
      readiness: input.cold.readiness,
      computeSettleFence: "tool-busy-control-enabled",
      operationSettleFence: "exact-raster-src-konva-layer-draw",
      persistenceFence: "post-effect-autosave-image-signature",
      activationToPointerDownMs: elapsedMilliseconds(
        coldRaw.activationAt,
        coldRaw.pointerDownAt,
      ),
      activationToEditableImageSignatureMs: elapsedMilliseconds(
        coldRaw.activationAt,
        coldRaw.signatureObservedAt,
      ),
      pointerUpToEditableImageSignatureMs: elapsedMilliseconds(
        coldRaw.pointerUpAt,
        coldRaw.signatureObservedAt,
      ),
    },
    wall: {
      dragMs: coldGesture.wall.pointerDownToPointerUpMs,
      pointerDownToOperationSettledMs: coldGesture.wall.pointerDownToOperationSettledMs,
      pointerUpToOperationSettledMs: coldGesture.wall.pointerUpToOperationSettledMs,
      activationToOperationSettledMs: elapsedMilliseconds(
        coldRaw.activationAt,
        coldRaw.operationSettledAt,
      ),
      pointerUpToBusySettledMs: elapsedMilliseconds(
        coldRaw.pointerUpAt,
        coldRaw.busySettledAt,
      ),
      activationToBusySettledMs: elapsedMilliseconds(
        coldRaw.activationAt,
        coldRaw.busySettledAt,
      ),
    },
    operationLongTasks: coldGesture.operationLongTasks,
    drag: coldGesture.drag,
    editableImage: {
      id: editableImage?.id || null,
      documentWidth: editableImage?.width ?? null,
      documentHeight: editableImage?.height ?? null,
      pixelWidth: editableImage?.pixelWidth ?? null,
      pixelHeight: editableImage?.pixelHeight ?? null,
    },
    completion: {
      observation: "effect-autosave-signature-after-busy-settle",
      baselineImageSignature: input.cold.baselineImageSignature,
      observedImageSignature: input.cold.observedImageSignature,
      finalImageSignature: coldFinalImageSignature,
      signatureChanged: Boolean(
        (
          input.cold.observedImageSignature
          && input.cold.observedImageSignature !== input.cold.baselineImageSignature
        )
        || (
          coldFinalImageSignature
          && coldFinalImageSignature !== input.cold.baselineImageSignature
        ),
      ),
      busySettled: coldRaw.busySettledAt !== null,
      busyTransitionObserved: input.cold.busyTransitionObserved,
      exactRasterPresentation: input.cold.presentation.expectationEpoch > 0,
      presentedElementId: input.cold.presentation.elementId,
    },
    warm: {
      measurement: "second-trusted-pointer-stroke",
      readiness: "editable-raster-and-tool-ready",
      computeSettleFence: "tool-busy-control-enabled",
      operationSettleFence: "exact-raster-src-konva-layer-draw",
      persistenceFence: "post-effect-autosave-image-signature",
      wall: {
        pointerDownToPointerUpMs: warmGesture.wall.pointerDownToPointerUpMs,
        pointerUpToEditableImageSignatureMs: elapsedMilliseconds(
          input.warm.raw.pointerUpAt,
          input.warm.raw.signatureObservedAt,
        ),
        pointerUpToBusySettledMs: elapsedMilliseconds(
          input.warm.raw.pointerUpAt,
          input.warm.raw.busySettledAt,
        ),
        pointerUpToOperationSettledMs: warmGesture.wall.pointerUpToOperationSettledMs,
      },
      operationLongTasks: warmGesture.operationLongTasks,
      drag: warmGesture.drag,
      completion: {
        observation: "effect-autosave-signature-after-busy-settle",
        baselineImageSignature: input.warm.baselineImageSignature,
        observedImageSignature: input.warm.observedImageSignature,
        finalImageSignature: warmFinalImageSignature,
        signatureChanged: Boolean(
          (
            input.warm.observedImageSignature
            && input.warm.observedImageSignature !== input.warm.baselineImageSignature
          )
          || (
            warmFinalImageSignature
            && warmFinalImageSignature !== input.warm.baselineImageSignature
          ),
        ),
        busySettled: input.warm.raw.busySettledAt !== null,
        busyTransitionObserved: input.warm.busyTransitionObserved,
        exactRasterPresentation: input.warm.presentation.expectationEpoch > 0,
        presentedElementId: input.warm.presentation.elementId,
        undoRestoredColdBaseline: null,
      },
    },
  };
}

export function restoredWithinTolerance(
  diff: StudioNativeRasterPixelDiff,
  operationDiff: StudioNativeRasterPixelDiff,
): boolean {
  const allowed = Math.max(2_500, Math.round(operationDiff.changedPixels * 0.22));
  return diff.changedPixels <= allowed;
}

export async function enabledHistoryButton(
  page: Page,
  label: "실행취소" | "다시실행" = "실행취소",
): Promise<Locator> {
  const candidates = await studioDocumentHistoryButtons(page, label);
  const startedAt = Date.now();
  while (Date.now() - startedAt < 12_000) {
    const count = await candidates.count();
    for (let index = 0; index < count; index += 1) {
      const candidate = candidates.nth(index);
      if (await candidate.isEnabled().catch(() => false)) return candidate;
    }
    await page.waitForTimeout(80);
  }
  throw new Error(`document ${label} button did not become enabled`);
}

export async function openFilterDialog(
  page: Page,
  onMenuOpened?: () => Promise<void>,
): Promise<Locator> {
  // Escape is also Studio's intentional pixel-selection clear shortcut. Only use it when a
  // previously opened application menu actually needs dismissal; sending it unconditionally here
  // would erase the selection whose inside/outside filter contract this scenario is proving.
  if (await page.locator('[data-studio-main-menu-panel="true"]:visible [role="menu"]').count() > 0) {
    await page.keyboard.press("Escape");
  }
  const menu = await openStudioMainMenu(page, "filter");
  await onMenuOpened?.();
  await menu.getByRole("menuitem", {
    name: /(?:명도 \/ 대비|Brightness \/ Contrast)/u,
  }).click();
  const dialog = page.getByRole("dialog", { name: "명도 / 대비" });
  await dialog.waitFor({ state: "visible", timeout: 20_000 });
  return dialog;
}

export async function setFilterBrightness(dialog: Locator, value: number): Promise<void> {
  const input = dialog.getByRole("textbox", { name: "명도 숫자", exact: true });
  await input.fill(String(value));
  await input.press("Enter");
}

interface PixelSelectionUiState {
  visiblePanelCount: number;
  clearDisabled: boolean | null;
  undoDisabled: boolean | null;
  redoDisabled: boolean | null;
}

async function readPixelSelectionUiState(page: Page): Promise<PixelSelectionUiState> {
  return page.evaluate(() => {
    const panels = [...document.querySelectorAll<HTMLElement>(
      '[data-studio-pixel-selection="true"]',
    )].filter((panel) => {
      const style = getComputedStyle(panel);
      return !panel.hidden
        && style.display !== "none"
        && style.visibility !== "hidden"
        && panel.getClientRects().length > 0;
    });
    const panel = panels[0];
    const disabled = (label: string): boolean | null => {
      const button = panel?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
      return button ? button.disabled : null;
    };
    return {
      visiblePanelCount: panels.length,
      clearDisabled: disabled("선택 해제"),
      undoDisabled: disabled("선택 작업 실행 취소"),
      redoDisabled: disabled("선택 작업 다시 실행"),
    };
  });
}

/** Clarity에서는 도구가 경로를 골라도 사용자가 닫아 둔 패널은 붙지 않는다. */
export async function exposeRasterInspector(page: Page, tab: "retouch" | "transform"): Promise<void> {
  const inspector = page.getByTestId("studio-inspector-navigator");
  if (!await inspector.isVisible()) await openStudioLayerNavigator(page);
  await inspector.waitFor({ state: "visible" });
  const properties = await visibleStudioControl(
    inspector.locator('[data-studio-inspector-primary-tab="properties"]'),
    "선택 항목 속성",
  );
  if (await properties.getAttribute("aria-selected") !== "true") await properties.click();
  const label = tab === "retouch" ? "선택·보정" : "크기·회전";
  const toolTab = await visibleStudioControl(
    inspector.getByRole("tab", { name: label, exact: true }),
    label,
  );
  if (await toolTab.getAttribute("aria-selected") !== "true") await toolTab.click();
  await inspector.getByRole("tab", { name: label, exact: true, selected: true })
    .waitFor({ state: "visible" });
}

export async function exposePixelSelectionUi(page: Page): Promise<PixelSelectionUiState> {
  await exposeRasterInspector(page, "retouch");
  await page.locator('[data-studio-pixel-selection="true"]:visible').first().waitFor({
    state: "visible",
    timeout: 10_000,
  });
  return readPixelSelectionUiState(page);
}

export async function waitForClearedPixelSelectionUiState(page: Page): Promise<PixelSelectionUiState> {
  const startedAt = Date.now();
  let state = await readPixelSelectionUiState(page);
  while (Date.now() - startedAt < 8_000) {
    if (
      state.visiblePanelCount === 1
      && state.clearDisabled === true
      && state.undoDisabled === true
      && state.redoDisabled === false
    ) return state;
    await page.waitForTimeout(50);
    state = await readPixelSelectionUiState(page);
  }
  throw new Error(`selection Undo did not clear its UI authority: ${JSON.stringify(state)}`);
}

export async function performRectLikeSelection(
  page: Page,
  kind: "rect" | "circle",
): Promise<{ inactiveBefore: boolean; activeAfter: boolean; snapshot: DocumentSnapshot }> {
  const button = await toolButton(
    page,
    kind === "rect" ? "marquee-rect" : "marquee-circle",
  );
  const inactiveBefore = await button.getAttribute("aria-pressed") !== "true";
  const documentRoute = kind === "rect"
    ? RECT_SELECTION_DOCUMENT_POINTS
    : [{ x: 185, y: 285 }, { x: 455, y: 575 }];
  const route = await documentPointsToScreen(page, documentRoute);
  await button.click();
  // Intentionally do not wait for raster preparation. This is the first user gesture that the
  // shipped pending-pointer journal must replay after the editable copy commits.
  await drawPointerPath(page, route, 12);
  await page.mouse.move(4, 4);
  await waitForPressed(button, true);
  const snapshot = await waitForDocumentSnapshot(
    page,
    (candidate) =>
      candidate.imageCount === 1
      && candidate.hiddenDrawCount === 2
      && candidate.visibleDrawCount === 0,
    `${kind} selection did not create the hidden-originals editable raster copy`,
  );
  return {
    inactiveBefore,
    activeAfter: await button.getAttribute("aria-pressed") === "true",
    snapshot,
  };
}

export async function performLassoSelection(
  page: Page,
): Promise<{ inactiveBefore: boolean; activeAfter: boolean; snapshot: DocumentSnapshot }> {
  // The rail's lasso is arm-anytime for existing rasters. On a vector-only page, the rectangle
  // entry owns the explicit editable-copy preparation seam; prepare through that shipped UI first,
  // then exercise the lasso itself with a real freehand pointer path.
  const rectButton = await toolButton(page, "marquee-rect");
  await rectButton.click();
  const snapshot = await waitForDocumentSnapshot(
    page,
    (candidate) => candidate.imageCount === 1 && candidate.hiddenDrawCount === 2,
    "lasso precondition did not create an editable raster copy",
  );
  await waitForPressed(rectButton, true);
  const lasso = await toolButton(page, "lasso");
  const inactiveBefore = await lasso.getAttribute("aria-pressed") !== "true";
  await lasso.click();
  const path = await documentPointsToScreen(page, [
    { x: 155, y: 265 },
    { x: 405, y: 285 },
    { x: 425, y: 555 },
    { x: 285, y: 590 },
    { x: 150, y: 500 },
    { x: 155, y: 265 },
  ]);
  await drawPointerPath(page, path, 5);
  await page.mouse.move(4, 4);
  await waitForPressed(lasso, true);
  return {
    inactiveBefore,
    activeAfter: await lasso.getAttribute("aria-pressed") === "true",
    snapshot,
  };
}

export async function performRetouchGesture(
  page: Page,
  id: RetouchScenarioId,
): Promise<{
  inactiveBefore: boolean;
  activeAfter: boolean;
  snapshot: DocumentSnapshot;
  coldSnapshot: DocumentSnapshot;
  coldBaselineScreenshot: Buffer;
  performance: StudioNativeRasterPerformanceEvidence;
}> {
  if (id === "wet-mix") await setPrimaryColor(page, "#e11d48");
  const inspector = page.getByTestId("studio-inspector-navigator");
  if (!await inspector.isVisible()) await openStudioLayerNavigator(page);
  const button = await toolButton(page, RETOUCH_TOOL_IDS[id]);
  const inactiveBefore = await button.getAttribute("aria-pressed") !== "true";
  const documentPath = id === "liquify"
    ? [
        { x: 315, y: 485 },
        { x: 350, y: 495 },
        { x: 390, y: 520 },
        { x: 445, y: 545 },
      ]
    : [
        { x: 230, y: 500 },
        { x: 300, y: 493 },
        { x: 375, y: 505 },
        { x: 455, y: 493 },
        { x: 510, y: 500 },
      ];
  // Keep the warm stroke inside the first stroke's brush footprint while avoiding an identical
  // saturated pass. This makes cold-vs-warm pixel evidence deterministic for every retouch mode.
  const warmDocumentPath = documentPath.map(({ x, y }) => ({ x, y: y + 18 }));
  const baselineSnapshot = await readDocumentSnapshot(page);
  const baselineImageSignature = imageSignature(baselineSnapshot);
  const moveStepsPerSegment = tier === "deep" ? 9 : 6;
  const configuredStepDelayMs = tier === "deep" ? 5 : 4;
  await armRasterPerformanceProbe(page);
  await markRasterPerformanceActivation(page);
  await button.click();
  // 도구 활성화가 캔버스 배치를 바꾼 뒤에도 첫 입력은 같은 문서 위치를 가리켜야 한다.
  const path = await documentPointsToScreen(page, documentPath);
  // This drag starts while createEditableRasterCopyForInspector is still decoding the vector page.
  // A small explicit delay makes the rAF sample window observable without turning timing into a
  // pass/fail gate or changing the number of trusted pointermove samples.
  await drawMeasuredPointerPath(page, path, moveStepsPerSegment, configuredStepDelayMs);
  await page.mouse.move(4, 4);
  await waitForPressed(button, true);
  const activePanelToggle = page.locator("#studio-inspector").getByRole("button", {
    name: RETOUCH_ACTIVE_PANEL_LABELS[id],
  });
  const busyControl = await visibleStudioControl(activePanelToggle, `${id} 활성 보정 도구`);
  const coldSettle = await waitForRasterEffectBusyAndDurableAutosave(page, {
    baselineImageSignature,
    busyControl,
    description: `${id} cold replay did not reach effect autosave and busy settle`,
    operationTimeoutMs: 24_000,
    persistenceTimeoutMs: 12_000,
  });
  const coldRawPerformance = await finishRasterPerformanceProbe(page);
  const coldBaselineScreenshot = await captureClip(page);
  const coldSnapshot = coldSettle.snapshot;

  const warmBaselineImageSignature = imageSignature(coldSnapshot);
  // cold 도구 준비가 inspector를 열어 캔버스 배치를 바꿀 수 있으므로 실제 현재 좌표를 쓴다.
  const warmPath = await documentPointsToScreen(page, warmDocumentPath);
  await armRasterPerformanceProbe(page);
  await drawMeasuredPointerPath(
    page,
    warmPath,
    moveStepsPerSegment,
    configuredStepDelayMs,
  );
  await page.mouse.move(4, 4);
  const warmSettle = await waitForRasterEffectBusyAndDurableAutosave(page, {
    baselineImageSignature: warmBaselineImageSignature,
    busyControl,
    description: `${id} warm stroke did not reach signature and busy settle`,
    operationTimeoutMs: 22_000,
    persistenceTimeoutMs: 12_000,
  });
  const warmRawPerformance = await finishRasterPerformanceProbe(page);
  return {
    inactiveBefore,
    activeAfter: await button.getAttribute("aria-pressed") === "true",
    snapshot: warmSettle.snapshot,
    coldSnapshot,
    coldBaselineScreenshot,
    performance: buildRasterPerformanceEvidence(coldRawPerformance, {
      cold: {
        measurement: "retouch-activation-preparation-and-first-replayed-stroke",
        readiness: "native-vector-before-tool-activation",
        pathPointCount: documentPath.length,
        moveStepsPerSegment,
        configuredStepDelayMs,
        baselineImageSignature,
        observedImageSignature: imageSignature(coldSettle.snapshot) || null,
        finalSnapshot: coldSnapshot,
        busyTransitionObserved: coldSettle.busyTransitionObserved,
        presentation: coldSettle.presentation,
      },
      warm: {
        raw: warmRawPerformance,
        pathPointCount: warmDocumentPath.length,
        moveStepsPerSegment,
        configuredStepDelayMs,
        baselineImageSignature: warmBaselineImageSignature,
        observedImageSignature: imageSignature(warmSettle.snapshot) || null,
        finalSnapshot: warmSettle.snapshot,
        busyTransitionObserved: warmSettle.busyTransitionObserved,
        presentation: warmSettle.presentation,
      },
    }),
  };
}

export async function performHealGesture(
  page: Page,
): Promise<{
  inactiveBefore: boolean;
  activeAfter: boolean;
  snapshot: DocumentSnapshot;
  coldSnapshot: DocumentSnapshot;
  coldBaselineScreenshot: Buffer;
  performance: StudioNativeRasterPerformanceEvidence;
}> {
  // Heal/clone has no rail shortcut that owns raster preparation. Exercise the shipped rectangle
  // selection entry first; it creates and selects the editable raster and opens the retouch panel.
  const rectangle = await toolButton(page, "marquee-rect");
  await rectangle.click();
  const preparedSnapshot = await waitForDocumentSnapshot(
    page,
    (candidate) => candidate.imageCount === 1 && candidate.hiddenDrawCount === 2,
    "heal precondition did not create an editable raster copy",
    20_000,
  );
  await waitForPressed(rectangle, true);

  await exposeRasterInspector(page, "retouch");
  const healCandidates = page.getByRole("button", {
    name: "복구 브러시",
    exact: true,
  });
  await healCandidates.first().waitFor({ state: "visible", timeout: 16_000 });
  const heal = await visibleLocator(healCandidates);
  await waitForEnabled(heal, 10_000);
  const inactiveBefore = await heal.getAttribute("aria-pressed") !== "true";
  await heal.click();
  await waitForPressed(heal, true);

  const [sourcePoint] = await documentPointsToScreen(page, [{ x: 230, y: 500 }]);
  invariant(sourcePoint, "heal source point is unavailable");
  await assertCanvasPoints(page, [sourcePoint], "heal source anchor");
  await page.keyboard.down("Alt");
  try {
    await page.mouse.click(sourcePoint.x, sourcePoint.y);
  } finally {
    await page.keyboard.up("Alt");
  }
  await page.getByText(/이제 드래그해서 칠하세요/u).waitFor({
    state: "visible",
    timeout: 8_000,
  });

  const documentPath = [
    { x: 230, y: 420 },
    { x: 300, y: 408 },
    { x: 375, y: 425 },
    { x: 450, y: 408 },
    { x: 510, y: 420 },
  ];
  const path = await documentPointsToScreen(page, documentPath);
  const warmDocumentPath = documentPath.map(({ x, y }) => ({ x, y: y + 22 }));
  const warmPath = await documentPointsToScreen(page, warmDocumentPath);
  const baselineImageSignature = imageSignature(preparedSnapshot);
  const moveStepsPerSegment = tier === "deep" ? 9 : 6;
  const configuredStepDelayMs = tier === "deep" ? 5 : 4;
  await armRasterPerformanceProbe(page);
  await markRasterPerformanceActivation(page);
  await drawMeasuredPointerPath(page, path, moveStepsPerSegment, configuredStepDelayMs);
  await page.mouse.move(4, 4);
  const coldSettle = await waitForRasterEffectBusyAndDurableAutosave(page, {
    baselineImageSignature,
    busyControl: heal,
    description: "heal cold stroke did not reach signature and busy settle",
    operationTimeoutMs: 22_000,
    persistenceTimeoutMs: 12_000,
  });
  const coldRawPerformance = await finishRasterPerformanceProbe(page);
  const coldBaselineScreenshot = await captureClip(page);
  const coldSnapshot = coldSettle.snapshot;

  // Do not Alt-click again: this second stroke proves the shipped heal session retains its source
  // anchor and measures only the warm worker/ROI path after the first operation is fully ready.
  await page.getByText(/이제 드래그해서 칠하세요/u).waitFor({
    state: "visible",
    timeout: 8_000,
  });
  const warmBaselineImageSignature = imageSignature(coldSnapshot);
  await armRasterPerformanceProbe(page);
  await drawMeasuredPointerPath(
    page,
    warmPath,
    moveStepsPerSegment,
    configuredStepDelayMs,
  );
  await page.mouse.move(4, 4);
  const warmSettle = await waitForRasterEffectBusyAndDurableAutosave(page, {
    baselineImageSignature: warmBaselineImageSignature,
    busyControl: heal,
    description: "heal warm stroke did not retain the source anchor or reach busy settle",
    operationTimeoutMs: 22_000,
    persistenceTimeoutMs: 12_000,
  });
  const warmRawPerformance = await finishRasterPerformanceProbe(page);
  return {
    inactiveBefore,
    activeAfter: await heal.getAttribute("aria-pressed") === "true",
    snapshot: warmSettle.snapshot,
    coldSnapshot,
    coldBaselineScreenshot,
    performance: buildRasterPerformanceEvidence(coldRawPerformance, {
      cold: {
        measurement: "heal-first-stroke-on-prepared-raster",
        readiness: "editable-raster-and-heal-source-ready",
        pathPointCount: documentPath.length,
        moveStepsPerSegment,
        configuredStepDelayMs,
        baselineImageSignature,
        observedImageSignature: imageSignature(coldSettle.snapshot) || null,
        finalSnapshot: coldSnapshot,
        busyTransitionObserved: coldSettle.busyTransitionObserved,
        presentation: coldSettle.presentation,
      },
      warm: {
        raw: warmRawPerformance,
        pathPointCount: warmDocumentPath.length,
        moveStepsPerSegment,
        configuredStepDelayMs,
        baselineImageSignature: warmBaselineImageSignature,
        observedImageSignature: imageSignature(warmSettle.snapshot) || null,
        finalSnapshot: warmSettle.snapshot,
        busyTransitionObserved: warmSettle.busyTransitionObserved,
        presentation: warmSettle.presentation,
      },
    }),
  };
}
