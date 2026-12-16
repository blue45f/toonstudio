import { writeFileSync } from "node:fs";

import { decodePng } from "image-js";
import { type Page, type Locator, type Browser } from "playwright";

import { captureStudioDocumentRoi, captureStudioDocumentBeforeDeadline } from "./lib/studio-document-pixel-capture.mjs";
import { setStudioPrimaryColorThroughUi as setPrimaryColor } from "./lib/studio-primary-color-interactions";
import { openStudioLayerNavigator } from "./lib/studio-shell-interactions";
import { type StudioNativeRasterPixelDiff, studioNativeRasterNoiseExcludedChangedPixels, studioNativeRasterFixtureGeometryEquivalent, studioNativeRasterFixturePixelsSimilar, type StudioNativeRasterPerformanceEvidence } from "./studio-native-raster-tools-policy";
import { markRasterBusySettled, waitForExactRasterImagePresentation, markRasterOperationSettled, readDocumentSnapshot, markRasterImageSignatureObserved, ensureNativeRasterInteractionRegion, installTrustedPointerAudit, drawMeasuredPointerPath, waitForDocumentSnapshot, readTrustedPointerAudit, armRasterImagePresentationProbe } from "./verify-studio-native-raster-tools-performance.mts";
import { type RasterImagePresentationEvidence, type DocumentSnapshot, FIXTURE_CLIP_DOCUMENT_POINTS, RECT_SELECTION_DOCUMENT_POINTS, PIXEL_TRANSFORM_SELECTION_CHROME_RADIUS_PX, invariant, tier, type ScenarioArtifacts, type FixtureEvidence, documentPointsToScreen, NATIVE_OUTLINE_DOCUMENT_POINTS, NATIVE_INTERNAL_LINE_DOCUMENT_POINTS, NATIVE_FIXTURE_POINTER_STEP_DELAY_MS, type RetouchScenarioId, type PreparedRasterControlEvidence, collectBrowserErrors, prepareStudio, toolButton, RETOUCH_TOOL_IDS, waitForPressed, type RawRasterPerformanceProbe } from "./verify-studio-native-raster-tools-session.mts";

async function waitForRasterOperationSettled(
  page: Page,
  input: {
    busyControl: Locator;
    description: string;
    timeoutMs: number;
  },
): Promise<{
  busyTransitionObserved: boolean;
  operationSettledWallClockMs: number;
  presentation: RasterImagePresentationEvidence;
}> {
  const startedAt = Date.now();
  let busyTransitionObserved = false;
  let consecutiveEnabledPolls = 0;
  while (Date.now() - startedAt < input.timeoutMs) {
    const controlVisible = await input.busyControl.isVisible().catch(() => false);
    const controlEnabled = controlVisible
      && await input.busyControl.isEnabled().catch(() => false);
    if (controlVisible && !controlEnabled) {
      busyTransitionObserved = true;
      consecutiveEnabledPolls = 0;
    } else if (controlEnabled) {
      consecutiveEnabledPolls += 1;
    } else {
      consecutiveEnabledPolls = 0;
    }
    if (
      controlEnabled
      && (busyTransitionObserved || consecutiveEnabledPolls >= 2)
    ) {
      await markRasterBusySettled(page);
      const remainingMs = Math.max(1, input.timeoutMs - (Date.now() - startedAt));
      const presentation = await waitForExactRasterImagePresentation(
        page,
        `${input.description}; busy settled but the exact effect src was not drawn`,
        remainingMs,
      );
      return {
        busyTransitionObserved,
        operationSettledWallClockMs: await markRasterOperationSettled(page, presentation),
        presentation,
      };
    }
    await page.waitForTimeout(60);
  }
  throw new Error(
    `${input.description}; operationBusySettled=false `
    + `busyTransition=${String(busyTransitionObserved)}`,
  );
}

async function waitForRasterDurableAutosaveAfterOperation(
  page: Page,
  input: {
    baselineImageSignature: string;
    description: string;
    operationSettledWallClockMs: number;
    timeoutMs: number;
  },
): Promise<DocumentSnapshot> {
  const startedAt = Date.now();
  let latest: DocumentSnapshot | null = null;
  while (Date.now() - startedAt < input.timeoutMs) {
    latest = await readDocumentSnapshot(page);
    const latestSavedAtMs = latest ? Date.parse(latest.savedAt) : Number.NaN;
    if (
      latest
      && latest.imageCount === 1
      && latest.hiddenDrawCount === 2
      && imageSignature(latest) !== input.baselineImageSignature
      && Number.isFinite(latestSavedAtMs)
      && latestSavedAtMs >= input.operationSettledWallClockMs - 100
    ) {
      await markRasterImageSignatureObserved(page);
      return latest;
    }
    await page.waitForTimeout(60);
  }
  throw new Error(
    `${input.description}; durableEffectSignature=false latest=${JSON.stringify(latest)}`,
  );
}

export async function waitForRasterEffectBusyAndDurableAutosave(
  page: Page,
  input: {
    baselineImageSignature: string;
    busyControl: Locator;
    description: string;
    operationTimeoutMs: number;
    persistenceTimeoutMs: number;
  },
): Promise<{
  snapshot: DocumentSnapshot;
  busyTransitionObserved: boolean;
  presentation: RasterImagePresentationEvidence;
}> {
  // Keep the measured operation window observer-light: only the shipped busy control is queried.
  // The exact-src Konva draw receipt fixes the performance fence; autosave then gets its own full
  // persistence budget so a slow operation cannot silently consume durability verification time.
  const operation = await waitForRasterOperationSettled(page, {
    busyControl: input.busyControl,
    description: input.description,
    timeoutMs: input.operationTimeoutMs,
  });
  const snapshot = await waitForRasterDurableAutosaveAfterOperation(page, {
    baselineImageSignature: input.baselineImageSignature,
    description: input.description,
    operationSettledWallClockMs: operation.operationSettledWallClockMs,
    timeoutMs: input.persistenceTimeoutMs,
  });
  return {
    snapshot,
    busyTransitionObserved: operation.busyTransitionObserved,
    presentation: operation.presentation,
  };
}

function screenshotPixelDiffWithExclusion(
  first: Buffer,
  second: Buffer,
  excluded?: (x: number, y: number) => boolean,
): StudioNativeRasterPixelDiff {
  const before = decodePng(new Uint8Array(first.buffer, first.byteOffset, first.byteLength));
  const after = decodePng(new Uint8Array(second.buffer, second.byteOffset, second.byteLength));
  const beforeRaw = before.getRawImage();
  const afterRaw = after.getRawImage();
  if (before.width !== after.width || before.height !== after.height) {
    const totalPixels = Math.max(before.width * before.height, after.width * after.height);
    return {
      changedPixels: totalPixels,
      totalPixels,
      maxChannelDelta: 255,
      meanChangedChannelDelta: 255,
    };
  }
  const channels = Math.min(before.channels, after.channels);
  let changedPixels = 0;
  let totalPixels = 0;
  let maxChannelDelta = 0;
  let changedDeltaTotal = 0;
  for (let pixel = 0; pixel < before.width * before.height; pixel += 1) {
    const x = pixel % before.width;
    const y = Math.floor(pixel / before.width);
    if (excluded?.(x, y)) continue;
    totalPixels += 1;
    let pixelDelta = 0;
    let pixelDeltaTotal = 0;
    for (let channel = 0; channel < channels; channel += 1) {
      const delta = Math.abs(
        beforeRaw.data[pixel * before.channels + channel]!
        - afterRaw.data[pixel * after.channels + channel]!,
      );
      pixelDelta = Math.max(pixelDelta, delta);
      pixelDeltaTotal += delta;
    }
    if (pixelDelta <= 3) continue;
    changedPixels += 1;
    maxChannelDelta = Math.max(maxChannelDelta, pixelDelta);
    changedDeltaTotal += pixelDeltaTotal / Math.max(1, channels);
  }
  return {
    changedPixels,
    totalPixels,
    maxChannelDelta,
    meanChangedChannelDelta: changedPixels > 0 ? changedDeltaTotal / changedPixels : 0,
  };
}

export function screenshotPixelDiff(first: Buffer, second: Buffer): StudioNativeRasterPixelDiff {
  return screenshotPixelDiffWithExclusion(first, second);
}

export function pixelTransformDocumentDiff(
  first: Buffer,
  second: Buffer,
): StudioNativeRasterPixelDiff {
  const clipStart = FIXTURE_CLIP_DOCUMENT_POINTS[0]!;
  const clipEnd = FIXTURE_CLIP_DOCUMENT_POINTS[1]!;
  const selectionStart = RECT_SELECTION_DOCUMENT_POINTS[0];
  const selectionEnd = RECT_SELECTION_DOCUMENT_POINTS[1];
  const decoded = decodePng(new Uint8Array(first.buffer, first.byteOffset, first.byteLength));
  const scaleX = decoded.width / Math.abs(clipEnd.x - clipStart.x);
  const scaleY = decoded.height / Math.abs(clipEnd.y - clipStart.y);
  const left = (Math.min(selectionStart.x, selectionEnd.x) - clipStart.x) * scaleX;
  const right = (Math.max(selectionStart.x, selectionEnd.x) - clipStart.x) * scaleX;
  const top = (Math.min(selectionStart.y, selectionEnd.y) - clipStart.y) * scaleY;
  const bottom = (Math.max(selectionStart.y, selectionEnd.y) - clipStart.y) * scaleY;
  const radius = PIXEL_TRANSFORM_SELECTION_CHROME_RADIUS_PX;
  return screenshotPixelDiffWithExclusion(first, second, (x, y) => {
    const onVerticalEdge = (Math.abs(x - left) <= radius || Math.abs(x - right) <= radius)
      && y >= top - radius
      && y <= bottom + radius;
    const onHorizontalEdge = (Math.abs(y - top) <= radius || Math.abs(y - bottom) <= radius)
      && x >= left - radius
      && x <= right + radius;
    return onVerticalEdge || onHorizontalEdge;
  });
}

function screenshotPixelChangeMask(
  first: Buffer,
  second: Buffer,
): { width: number; height: number; pixels: Uint8Array } {
  const before = decodePng(new Uint8Array(first.buffer, first.byteOffset, first.byteLength));
  const after = decodePng(new Uint8Array(second.buffer, second.byteOffset, second.byteLength));
  invariant(
    before.width === after.width && before.height === after.height,
    "native fixture noise masks have different dimensions",
  );
  const beforeRaw = before.getRawImage();
  const afterRaw = after.getRawImage();
  const channels = Math.min(before.channels, after.channels);
  const pixels = new Uint8Array(before.width * before.height);
  for (let pixel = 0; pixel < pixels.length; pixel += 1) {
    let pixelDelta = 0;
    for (let channel = 0; channel < channels; channel += 1) {
      pixelDelta = Math.max(
        pixelDelta,
        Math.abs(
          beforeRaw.data[pixel * before.channels + channel]!
          - afterRaw.data[pixel * after.channels + channel]!,
        ),
      );
    }
    if (pixelDelta > 3) pixels[pixel] = 1;
  }
  return { width: before.width, height: before.height, pixels };
}

export function rasterControlNoiseExcludedChangedPixels(input: {
  measuredFixture: Buffer;
  controlFixture: Buffer;
  rasterControl: Buffer;
  coldEffect: Buffer;
}): number {
  const fixtureNoise = screenshotPixelChangeMask(input.measuredFixture, input.controlFixture);
  const effectChange = screenshotPixelChangeMask(input.rasterControl, input.coldEffect);
  invariant(
    fixtureNoise.width === effectChange.width && fixtureNoise.height === effectChange.height,
    "native fixture and cold-effect masks have different dimensions",
  );
  return studioNativeRasterNoiseExcludedChangedPixels(
    fixtureNoise.pixels,
    effectChange.pixels,
    fixtureNoise.width,
    fixtureNoise.height,
    2,
  );
}

export function meaningfulPixelChange(diff: StudioNativeRasterPixelDiff | null): boolean {
  return Boolean(diff && diff.changedPixels >= 8 && diff.maxChannelDelta >= 4);
}

export async function captureClip(
  page: Page,
  settleMs = tier === "deep" ? 260 : 140,
): Promise<Buffer> {
  await page.mouse.move(4, 4);
  await page.waitForTimeout(settleMs);
  const base64 = await page.evaluate(captureStudioDocumentRoi, FIXTURE_CLIP_DOCUMENT_POINTS);
  return Buffer.from(base64, "base64");
}

async function waitForNativeFixturePresentation(
  page: Page,
  blankBaseline: Buffer,
): Promise<Buffer> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 4_000) {
    const screenshot = await captureStudioDocumentBeforeDeadline(() => captureClip(page, 80), startedAt + 4_000);
    if (screenshot === null) break;
    if (meaningfulPixelChange(screenshotPixelDiff(blankBaseline, screenshot))) return screenshot;
  }
  throw new Error("native pointer fixture persisted but did not reach the Konva presentation");
}

export async function drawNativeFixture(
  page: Page,
  artifacts: ScenarioArtifacts | null,
): Promise<FixtureEvidence> {
  await page.keyboard.press("b");
  const drawOptions = page.locator('[data-studio-draw-options="true"]');
  await drawOptions.waitFor({ state: "visible" });
  await page.waitForFunction(() =>
    document.querySelector('[data-studio-draw-options="true"]')
      ?.getAttribute("data-studio-active-draw-mode") === "pen"
  );
  await drawOptions.locator('[data-studio-brush-active-pill="true"]').waitFor({ state: "visible" });
  await setPrimaryColor(page, "#6b7280");
  await ensureNativeRasterInteractionRegion(page);
  const blankBaseline = await captureClip(page, 80);
  await installTrustedPointerAudit(page);

  const outline = await documentPointsToScreen(page, NATIVE_OUTLINE_DOCUMENT_POINTS);
  const internalLine = await documentPointsToScreen(page, NATIVE_INTERNAL_LINE_DOCUMENT_POINTS);
  await drawMeasuredPointerPath(page, outline, 6, NATIVE_FIXTURE_POINTER_STEP_DELAY_MS);
  await page.waitForTimeout(100);
  await drawMeasuredPointerPath(page, internalLine, 5, NATIVE_FIXTURE_POINTER_STEP_DELAY_MS);
  await page.mouse.move(4, 4);

  const screenshot = await waitForNativeFixturePresentation(page, blankBaseline);
  const snapshot = await waitForDocumentSnapshot(
    page,
    (candidate) => candidate.drawCount === 2 && candidate.imageCount === 0,
    "native pointer fixture did not persist exactly two draw elements",
  );
  if (artifacts) writeFileSync(artifacts.fixture, screenshot);
  return {
    snapshot,
    pointer: await readTrustedPointerAudit(page),
    screenshot,
  };
}

export async function capturePreparedRasterOnlyControl(
  browser: Browser,
  studioUrl: string,
  id: RetouchScenarioId,
  configuredCanvasHeight: number | null,
): Promise<PreparedRasterControlEvidence> {
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1050 },
    reducedMotion: "reduce",
    locale: "ko-KR",
  });
  const page = await context.newPage();
  const errors = collectBrowserErrors(page, `${id}-raster-only-control`, studioUrl);
  try {
    await prepareStudio(page, studioUrl, configuredCanvasHeight);
    const fixture = await drawNativeFixture(page, null);
    if (id === "wet-mix") await setPrimaryColor(page, "#e11d48");
    const inspector = page.getByTestId("studio-inspector-navigator");
    if (!await inspector.isVisible()) await openStudioLayerNavigator(page);
    const button = await toolButton(page, RETOUCH_TOOL_IDS[id]);
    await armRasterImagePresentationProbe(page);
    await button.click();
    const presentation = await waitForExactRasterImagePresentation(
      page,
      `${id} raster-only control did not draw its exact prepared src`,
      24_000,
    );
    const prepared = await waitForDocumentSnapshot(
      page,
      (candidate) =>
        candidate.imageCount === 1
        && candidate.hiddenDrawCount === 2
        && imageSignature(candidate).length > 0,
      `${id} raster-only control did not prepare an editable image`,
      12_000,
    );
    invariant(
      prepared.visibleDrawCount === 0,
      `${id} raster-only control retained visible native sources`,
    );
    await waitForPressed(button, true);
    const screenshot = await captureClip(page);
    invariant(
      errors.messages.length === 0 && errors.failedResponses.length === 0,
      `${id} raster-only control emitted browser errors: `
        + [...errors.messages, ...errors.failedResponses].join(" | "),
    );
    return { fixture, presentation, screenshot };
  } finally {
    await context.close().catch(() => undefined);
  }
}

export function selectedImageObserved(page: Page): Promise<boolean | null> {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('[data-studio-layer-row="true"]')];
    if (rows.length === 0) return null;
    return rows.some((row) =>
      row.dataset.studioLayerSelected === "true"
      && /이미지|래스터|합성/u.test(row.getAttribute("aria-label") ?? "")
    );
  });
}

export function outlineEndpointDistance(snapshot: DocumentSnapshot): number {
  const firstDraw = snapshot.elements.find((element) => element.type === "draw");
  if (!firstDraw?.firstPoint || !firstDraw.lastPoint) return Number.POSITIVE_INFINITY;
  return Math.hypot(
    firstDraw.firstPoint.x - firstDraw.lastPoint.x,
    firstDraw.firstPoint.y - firstDraw.lastPoint.y,
  );
}

export function assertEquivalentNativeFixture(
  scenarioId: RetouchScenarioId,
  measured: FixtureEvidence,
  control: FixtureEvidence,
): StudioNativeRasterPixelDiff {
  const drawGeometry = (fixture: FixtureEvidence) => fixture.snapshot.elements
    .filter((element) => element.type === "draw")
    .map((element) => ({
      pointCount: element.pointCount,
      firstPoint: element.firstPoint,
      lastPoint: element.lastPoint,
      hidden: element.hidden,
    }));
  invariant(
    studioNativeRasterFixtureGeometryEquivalent(
      drawGeometry(measured),
      drawGeometry(control),
    ),
    `${scenarioId} raster-only control fixture semantic geometry differed from the measured fixture`,
  );
  const pixelDiff = screenshotPixelDiff(measured.screenshot, control.screenshot);
  invariant(
    studioNativeRasterFixturePixelsSimilar(pixelDiff),
    `${scenarioId} raster-only control fixture pixels differed from the measured fixture: `
      + JSON.stringify(pixelDiff),
  );
  return pixelDiff;
}

export function imageSignature(snapshot: DocumentSnapshot | null): string {
  return (snapshot?.elements ?? [])
    .filter((element) => element.type === "image")
    .map((element) => [
      element.id,
      element.srcSignature,
      element.width,
      element.height,
      element.smartFilterCount,
      element.filterMaskPresent,
      element.filterFieldSignature,
    ].join(":"))
    .join("|");
}

export function exactImageSignature(snapshot: DocumentSnapshot | null): string {
  return (snapshot?.elements ?? [])
    .filter((element) => element.type === "image")
    .map((element) => [
      element.id,
      element.srcSha256,
      element.width,
      element.height,
      element.smartFilterCount,
      element.filterMaskPresent,
      element.filterFieldSignature,
    ].join(":"))
    .join("|");
}

export function durableDocumentFingerprint(snapshot: DocumentSnapshot | null): string {
  return (snapshot?.elements ?? []).map((element) => JSON.stringify([
    element.id,
    element.type,
    element.hidden,
    element.pointCount,
    element.firstPoint,
    element.lastPoint,
    element.srcSignature,
    element.srcSha256,
    element.width,
    element.height,
    element.pixelWidth,
    element.pixelHeight,
    element.smartFilterCount,
    element.filterMaskPresent,
    element.filterFieldSignature,
  ])).join("|");
}

function roundedMilliseconds(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.round(value * 10) / 10;
}

export function elapsedMilliseconds(start: number | null, end: number | null): number | null {
  if (start === null || end === null || end < start) return null;
  return roundedMilliseconds(end - start);
}

function percentile(values: readonly number[], ratio: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1));
  return roundedMilliseconds(sorted[index]!);
}

function renderCounterDelta(
  before: Readonly<Record<string, number>>,
  after: Readonly<Record<string, number>>,
  id: string,
): number {
  return Math.max(0, (after[id] ?? 0) - (before[id] ?? 0));
}

export function buildRasterGesturePerformanceEvidence(
  raw: RawRasterPerformanceProbe,
  input: {
    pathPointCount: number;
    moveStepsPerSegment: number;
    configuredStepDelayMs: number;
  },
) {
  const dragStart = raw.pointerDownAt;
  const dragEnd = raw.pointerUpAt;
  const frameIntervals: number[] = [];
  if (dragStart !== null && dragEnd !== null) {
    for (let index = 1; index < raw.frameTimestamps.length; index += 1) {
      const previous = raw.frameTimestamps[index - 1]!;
      const current = raw.frameTimestamps[index]!;
      if (current >= dragStart && previous <= dragEnd) frameIntervals.push(current - previous);
    }
  }
  const frameSampleCount = dragStart === null || dragEnd === null
    ? 0
    : raw.frameTimestamps.filter((timestamp) => timestamp >= dragStart && timestamp <= dragEnd).length;
  const frameTotal = frameIntervals.reduce((total, value) => total + value, 0);
  const dragLongTasks = dragStart === null || dragEnd === null
    ? []
    : raw.longTasks.filter(({ startTime, duration }) =>
        startTime < dragEnd && startTime + duration > dragStart
      );
  const operationLongTasks = raw.pointerUpAt === null || raw.operationSettledAt === null
    ? []
    : raw.longTasks.filter(({ startTime, duration }) =>
        startTime < raw.operationSettledAt!
        && startTime + duration > raw.pointerUpAt!
      );
  const summarizeLongTasks = (
    entries: readonly { startTime: number; duration: number }[],
  ): StudioNativeRasterPerformanceEvidence["operationLongTasks"] => ({
    supported: raw.supportedLongTasks,
    count: entries.length,
    totalDurationMs: roundedMilliseconds(
      entries.reduce((total, entry) => total + entry.duration, 0),
    ) ?? 0,
    maxDurationMs: entries.length > 0
      ? roundedMilliseconds(Math.max(...entries.map((entry) => entry.duration)))
      : null,
  });
  const profilerSamples = dragStart === null || dragEnd === null
    ? []
    : raw.profilerSamples.filter(({ id, at }) =>
        id === "studio:editor" && at >= dragStart - 1 && at <= dragEnd + 1
      );
  const editorRenderCount = renderCounterDelta(
    raw.countersAtPointerDown,
    raw.countersAtPointerUp,
    "studio:editor",
  );
  const canvasRenderCount = renderCounterDelta(
    raw.countersAtPointerDown,
    raw.countersAtPointerUp,
    "studio:canvas",
  );
  const operationEditorRenderCount = renderCounterDelta(
    raw.countersAtPointerDown,
    raw.countersAtOperationSettled,
    "studio:editor",
  );
  const operationCanvasRenderCount = renderCounterDelta(
    raw.countersAtPointerDown,
    raw.countersAtOperationSettled,
    "studio:canvas",
  );
  return {
    wall: {
      pointerDownToPointerUpMs: elapsedMilliseconds(raw.pointerDownAt, raw.pointerUpAt),
      pointerDownToOperationSettledMs: elapsedMilliseconds(
        raw.pointerDownAt,
        raw.operationSettledAt,
      ),
      pointerUpToOperationSettledMs: elapsedMilliseconds(
        raw.pointerUpAt,
        raw.operationSettledAt,
      ),
    },
    operationLongTasks: summarizeLongTasks(operationLongTasks),
    drag: {
      pathPointCount: input.pathPointCount,
      moveStepsPerSegment: input.moveStepsPerSegment,
      configuredStepDelayMs: input.configuredStepDelayMs,
      expectedPointerMoveCount: Math.max(0, input.pathPointCount - 1) * input.moveStepsPerSegment,
      observedTrustedPointerMoveCount: raw.observedTrustedPointerMoves,
      frameIntervals: {
        sampleCount: frameSampleCount,
        intervalCount: frameIntervals.length,
        meanMs: frameIntervals.length > 0
          ? roundedMilliseconds(frameTotal / frameIntervals.length)
          : null,
        medianMs: percentile(frameIntervals, 0.5),
        p95Ms: percentile(frameIntervals, 0.95),
        maxMs: frameIntervals.length > 0
          ? roundedMilliseconds(Math.max(...frameIntervals))
          : null,
        over50MsCount: frameIntervals.filter((interval) => interval > 50).length,
        over100MsCount: frameIntervals.filter((interval) => interval > 100).length,
      },
      longTasks: summarizeLongTasks(dragLongTasks),
      reactProfiler: {
        source: raw.profilerAvailable
          ? "studio-profiler-buffer" as const
          : "armed-studio-render-counter" as const,
        commitCount: raw.profilerAvailable ? profilerSamples.length : editorRenderCount,
        actualDurationMs: raw.profilerAvailable
          ? roundedMilliseconds(profilerSamples.reduce((total, sample) => total + sample.ms, 0))
          : null,
        editorRenderCount,
        canvasRenderCount,
        operationEditorRenderCount,
        operationCanvasRenderCount,
      },
    },
  };
}
