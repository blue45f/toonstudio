import { performance } from "node:perf_hooks";

import { type Page } from "playwright";

import { readDurableStudioAutosaveDocument, readDurableStudioAutosaveError } from "./lib/studio-verify-durable-autosave.mjs";
import { type Point, type CanvasPointHitResult, invariant, documentPointsToScreen, NATIVE_RASTER_VIEW_NORMALIZATION_MAX_ZOOM_OUT_STEPS, NATIVE_RASTER_INTERACTION_DOCUMENT_POINTS, NATIVE_RASTER_INTERACTION_MARGIN_PX, type RasterImagePresentationEvidence, type RawRasterPerformanceProbe, type FixtureEvidence, type DocumentSnapshot, AUTOSAVE_KEY, tier } from "./verify-studio-native-raster-tools-session.mts";

async function canvasPointHitResults(
  page: Page,
  points: readonly Point[],
  marginPx = 0,
): Promise<CanvasPointHitResult[]> {
  return page.evaluate(({ targets, margin }) => {
    const offsets = margin > 0
      ? [-margin, 0, margin].flatMap((y) =>
          [-margin, 0, margin].map((x) => ({ x, y }))
        )
      : [{ x: 0, y: 0 }];
    const describe = (target: Element | null): string => {
      if (!target) return "viewport boundary";
      const owner = target.closest<HTMLElement>(
        "[data-studio-status-bar], [data-studio-draw-options], [aria-label], [title]",
      ) ?? target;
      const label = owner.getAttribute("aria-label") ?? owner.getAttribute("title");
      const marker = owner.hasAttribute("data-studio-status-bar")
        ? "data-studio-status-bar"
        : owner.hasAttribute("data-studio-draw-options")
          ? "data-studio-draw-options"
          : null;
      return `${owner.tagName.toLowerCase()}${label ? `[${label}]` : marker ? `[${marker}]` : ""}`;
    };
    return targets.map(({ x, y }) => {
      const blocked = offsets
        .map((offset) => ({ x: x + offset.x, y: y + offset.y }))
        .find((sample) =>
          !document.elementFromPoint(sample.x, sample.y)?.closest(".konvajs-content")
        );
      return {
        x,
        y,
        reachesCanvas: blocked === undefined,
        blockedAt: blocked ?? null,
        blocker: blocked
          ? describe(document.elementFromPoint(blocked.x, blocked.y))
          : null,
      };
    });
  }, { targets: points, margin: marginPx });
}

function canvasPointFailureSummary(results: readonly CanvasPointHitResult[]): string {
  return results
    .filter((result) => !result.reachesCanvas)
    .map((result) => {
      const blocked = result.blockedAt ?? result;
      return `(${result.x.toFixed(1)},${result.y.toFixed(1)}) sample `
        + `(${blocked.x.toFixed(1)},${blocked.y.toFixed(1)}) hit ${result.blocker ?? "unknown"}`;
    })
    .join(" | ");
}

export async function assertCanvasPoints(page: Page, points: readonly Point[], label: string): Promise<void> {
  const results = await canvasPointHitResults(page, points);
  invariant(
    results.every((result) => result.reachesCanvas),
    `${label} is covered by Studio chrome: ${canvasPointFailureSummary(results)}`,
  );
}

async function waitForDocumentPointMappingChange(
  page: Page,
  documentPoint: Point,
  previousScreenPoint: Point,
): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 2_000) {
    const [current] = await documentPointsToScreen(page, [documentPoint]);
    if (
      current
      && Math.hypot(
        current.x - previousScreenPoint.x,
        current.y - previousScreenPoint.y,
      ) > 0.5
    ) return;
    await page.waitForTimeout(40);
  }
  throw new Error("Studio zoom control did not update the document-to-screen transform");
}

export async function ensureNativeRasterInteractionRegion(page: Page): Promise<void> {
  const statusBar = page.getByRole("group", { name: "캔버스 상태 및 보기" });
  const zoomOut = statusBar.getByRole("button", { name: "축소", exact: true });

  for (
    let step = 0;
    step <= NATIVE_RASTER_VIEW_NORMALIZATION_MAX_ZOOM_OUT_STEPS;
    step += 1
  ) {
    const screenPoints = await documentPointsToScreen(
      page,
      NATIVE_RASTER_INTERACTION_DOCUMENT_POINTS,
    );
    const results = await canvasPointHitResults(
      page,
      screenPoints,
      NATIVE_RASTER_INTERACTION_MARGIN_PX,
    );
    if (results.every((result) => result.reachesCanvas)) return;
    invariant(
      step < NATIVE_RASTER_VIEW_NORMALIZATION_MAX_ZOOM_OUT_STEPS,
      `could not expose the native raster interaction region: ${canvasPointFailureSummary(results)}`,
    );
    await zoomOut.waitFor({ state: "visible", timeout: 8_000 });
    invariant(
      await zoomOut.getAttribute("aria-disabled") !== "true",
      `native raster interaction region remains covered at minimum zoom: `
        + canvasPointFailureSummary(results),
    );
    const previousScreenPoint = screenPoints[0];
    invariant(previousScreenPoint, "native raster interaction region has no anchor point");
    await zoomOut.press("Enter");
    await waitForDocumentPointMappingChange(
      page,
      NATIVE_RASTER_INTERACTION_DOCUMENT_POINTS[0]!,
      previousScreenPoint,
    );
  }
}

export async function drawPointerPath(page: Page, points: readonly Point[], steps = 5): Promise<void> {
  invariant(points.length >= 2, "pointer path requires at least two points");
  await assertCanvasPoints(page, [points[0]!, points.at(-1)!], "native pointer route");
  await page.mouse.move(points[0]!.x, points[0]!.y);
  await page.mouse.down();
  for (const point of points.slice(1)) {
    await page.mouse.move(point.x, point.y, { steps });
  }
  await page.mouse.up();
}

export async function drawMeasuredPointerPath(
  page: Page,
  points: readonly Point[],
  stepsPerSegment: number,
  stepDelayMs: number,
): Promise<void> {
  invariant(points.length >= 2, "measured pointer path requires at least two points");
  invariant(stepsPerSegment >= 1, "measured pointer path requires at least one move step");
  await assertCanvasPoints(page, [points[0]!, points.at(-1)!], "measured pointer route");
  await page.mouse.move(points[0]!.x, points[0]!.y);
  await page.mouse.down();
  for (let segment = 1; segment < points.length; segment += 1) {
    const from = points[segment - 1]!;
    const to = points[segment]!;
    for (let step = 1; step <= stepsPerSegment; step += 1) {
      const ratio = step / stepsPerSegment;
      await page.mouse.move(
        from.x + (to.x - from.x) * ratio,
        from.y + (to.y - from.y) * ratio,
      );
      if (stepDelayMs > 0) await page.waitForTimeout(stepDelayMs);
    }
  }
  await page.mouse.up();
}

export async function armRasterPerformanceProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    type CounterSnapshot = Record<string, number>;
    type BrowserProbe = {
      supportedLongTasks: boolean;
      armedAt: number;
      activationAt: number | null;
      pointerDownAt: number | null;
      pointerUpAt: number | null;
      signatureObservedAt: number | null;
      busySettledAt: number | null;
      operationSettledAt: number | null;
      frameTimestamps: number[];
      longTasks: Array<{ startTime: number; duration: number }>;
      observedTrustedPointerMoves: number;
      countersAtPointerDown: CounterSnapshot;
      countersAtPointerUp: CounterSnapshot;
      countersAtOperationSettled: CounterSnapshot;
      stop: () => void;
    };
    type ProbeWindow = typeof window & {
      __studioHotPathRenderCounters?: CounterSnapshot;
      __studioNativeRasterPerfProbe?: BrowserProbe;
      __studioRasterImagePresentationProbe?: {
        version: 1;
        expectationEpoch: number;
        expected: null;
        receiptEpoch: number;
        receipt: null;
      };
    };
    const target = window as ProbeWindow;
    target.__studioNativeRasterPerfProbe?.stop();
    target.__studioRasterImagePresentationProbe = {
      version: 1,
      expectationEpoch: 0,
      expected: null,
      receiptEpoch: 0,
      receipt: null,
    };
    const snapshotCounters = (): CounterSnapshot => ({
      ...(target.__studioHotPathRenderCounters ?? {}),
    });
    const supportedLongTasks = typeof PerformanceObserver === "function"
      && PerformanceObserver.supportedEntryTypes?.includes("longtask") === true;
    let observer: PerformanceObserver | null = null;
    let animationFrame = 0;
    const frameTimestamps: number[] = [];
    const longTasks: Array<{ startTime: number; duration: number }> = [];
    const probe: BrowserProbe = {
      supportedLongTasks,
      armedAt: performance.now(),
      activationAt: null,
      pointerDownAt: null,
      pointerUpAt: null,
      signatureObservedAt: null,
      busySettledAt: null,
      operationSettledAt: null,
      frameTimestamps,
      longTasks,
      observedTrustedPointerMoves: 0,
      countersAtPointerDown: {},
      countersAtPointerUp: {},
      countersAtOperationSettled: {},
      stop: () => undefined,
    };
    const onPointerDown = (event: PointerEvent) => {
      const eventTarget = event.target instanceof Element ? event.target : null;
      if (!event.isTrusted || !eventTarget?.closest(".konvajs-content")) return;
      if (probe.pointerDownAt !== null) return;
      probe.pointerDownAt = performance.now();
      probe.countersAtPointerDown = snapshotCounters();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (probe.pointerDownAt === null || probe.pointerUpAt !== null || !event.isTrusted) return;
      const eventTarget = event.target instanceof Element ? event.target : null;
      if (!eventTarget?.closest(".konvajs-content")) return;
      probe.observedTrustedPointerMoves += 1;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (probe.pointerDownAt === null || probe.pointerUpAt !== null || !event.isTrusted) return;
      const eventTarget = event.target instanceof Element ? event.target : null;
      if (!eventTarget?.closest(".konvajs-content")) return;
      probe.pointerUpAt = performance.now();
      probe.countersAtPointerUp = snapshotCounters();
    };
    const onFrame = (timestamp: number) => {
      frameTimestamps.push(timestamp);
      animationFrame = window.requestAnimationFrame(onFrame);
    };
    document.addEventListener("pointerdown", onPointerDown, { capture: true });
    document.addEventListener("pointermove", onPointerMove, { capture: true });
    document.addEventListener("pointerup", onPointerUp, { capture: true });
    if (supportedLongTasks) {
      observer = new PerformanceObserver((records) => {
        for (const entry of records.getEntries()) {
          longTasks.push({ startTime: entry.startTime, duration: entry.duration });
        }
      });
      observer.observe({ entryTypes: ["longtask"] });
    }
    animationFrame = window.requestAnimationFrame(onFrame);
    probe.stop = () => {
      window.cancelAnimationFrame(animationFrame);
      document.removeEventListener("pointerdown", onPointerDown, { capture: true });
      document.removeEventListener("pointermove", onPointerMove, { capture: true });
      document.removeEventListener("pointerup", onPointerUp, { capture: true });
      if (observer) {
        for (const entry of observer.takeRecords()) {
          longTasks.push({ startTime: entry.startTime, duration: entry.duration });
        }
        observer.disconnect();
      }
    };
    target.__studioNativeRasterPerfProbe = probe;
  });
}

export async function markRasterPerformanceActivation(page: Page): Promise<void> {
  await page.evaluate(() => {
    const target = window as typeof window & {
      __studioNativeRasterPerfProbe?: { activationAt: number | null };
    };
    if (target.__studioNativeRasterPerfProbe) {
      target.__studioNativeRasterPerfProbe.activationAt = performance.now();
    }
  });
}

export async function markRasterImageSignatureObserved(page: Page): Promise<void> {
  await page.evaluate(() => {
    const target = window as typeof window & {
      __studioNativeRasterPerfProbe?: { signatureObservedAt: number | null };
    };
    if (target.__studioNativeRasterPerfProbe?.signatureObservedAt === null) {
      target.__studioNativeRasterPerfProbe.signatureObservedAt = performance.now();
    }
  });
}

export async function markRasterBusySettled(page: Page): Promise<void> {
  await page.evaluate(() => {
    const target = window as typeof window & {
      __studioNativeRasterPerfProbe?: { busySettledAt: number | null };
    };
    if (target.__studioNativeRasterPerfProbe?.busySettledAt === null) {
      target.__studioNativeRasterPerfProbe.busySettledAt = performance.now();
    }
  });
}

export async function markRasterOperationSettled(
  page: Page,
  presentation: RasterImagePresentationEvidence,
): Promise<number> {
  return page.evaluate((receipt) => {
    type CounterSnapshot = Record<string, number>;
    const target = window as typeof window & {
      __studioNativeRasterPerfProbe?: {
        operationSettledAt: number | null;
        countersAtOperationSettled: CounterSnapshot;
      };
    };
    const probe = target.__studioNativeRasterPerfProbe;
    if (probe?.operationSettledAt === null) {
      probe.operationSettledAt = receipt.presentedAt;
      probe.countersAtOperationSettled = { ...receipt.renderCounters };
    }
    return receipt.presentedWallClockMs;
  }, presentation);
}

export async function armRasterImagePresentationProbe(
  page: Page,
  expected?: {
    readonly elementId: string;
    readonly srcSha256: `sha256:${string}`;
  },
): Promise<void> {
  await page.evaluate((expectedInput) => {
    const target = window as typeof window & {
      __studioNativeRasterDurableImageSources?: Map<string, string>;
      __studioRasterImagePresentationProbe?: {
        version: 1;
        expectationEpoch: number;
        expected: { elementId: string; epoch: number; src: string } | null;
        receiptEpoch: number;
        receipt: null;
      };
    };
    const expectedSrc = expectedInput
      ? target.__studioNativeRasterDurableImageSources?.get(expectedInput.srcSha256)
      : undefined;
    if (expectedInput && !expectedSrc) {
      throw new Error(
        `durable baseline source ${expectedInput.srcSha256} is unavailable for presentation proof`,
      );
    }
    target.__studioRasterImagePresentationProbe = {
      version: 1,
      expectationEpoch: expectedInput ? 1 : 0,
      expected: expectedInput && expectedSrc
        ? { elementId: expectedInput.elementId, epoch: 1, src: expectedSrc }
        : null,
      receiptEpoch: 0,
      receipt: null,
    };
  }, expected ?? null);
}

async function readExactRasterImagePresentation(
  page: Page,
): Promise<RasterImagePresentationEvidence | null> {
  return page.evaluate(() => {
    type Probe = {
      version: number;
      expectationEpoch: number;
      expected: { elementId: string; epoch: number; src: string } | null;
      receiptEpoch: number;
      receipt: {
        elementId: string;
        expectationEpoch: number;
        presentedAt: number;
        presentedWallClockMs: number;
        receiptEpoch: number;
        renderCounters: Record<string, number>;
        src: string;
      } | null;
    };
    const probe = (window as typeof window & {
      __studioRasterImagePresentationProbe?: Probe;
    }).__studioRasterImagePresentationProbe;
    const expected = probe?.expected;
    const receipt = probe?.receipt;
    if (
      probe?.version !== 1
      || !expected
      || !receipt
      || expected.epoch <= 0
      || receipt.expectationEpoch !== expected.epoch
      || receipt.elementId !== expected.elementId
      || receipt.src !== expected.src
    ) return null;
    // Never serialize the raw data URL across the Playwright boundary. Equality is proven in-page;
    // only the compact exact-identity receipt metadata leaves the browser realm.
    return {
      expectationEpoch: expected.epoch,
      receiptEpoch: receipt.receiptEpoch,
      elementId: receipt.elementId,
      presentedAt: receipt.presentedAt,
      presentedWallClockMs: receipt.presentedWallClockMs,
      renderCounters: { ...receipt.renderCounters },
    };
  });
}

export async function waitForExactRasterImagePresentation(
  page: Page,
  description: string,
  timeoutMs: number,
): Promise<RasterImagePresentationEvidence> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const receipt = await readExactRasterImagePresentation(page);
    if (receipt) return receipt;
    await page.waitForTimeout(40);
  }
  throw new Error(`${description}; exactRasterPresentation=false`);
}

export async function finishRasterPerformanceProbe(page: Page): Promise<RawRasterPerformanceProbe> {
  const result = await page.evaluate(() => {
    type CounterSnapshot = Record<string, number>;
    type BrowserProbe = Omit<RawRasterPerformanceProbe, "profilerAvailable" | "profilerSamples"> & {
      stop: () => void;
    };
    const target = window as typeof window & {
      __studioHotPathRenderCounters?: CounterSnapshot;
      __studioRenderProfile?: Array<{ id: string; phase: string; ms: number; at: number }>;
      __studioNativeRasterPerfProbe?: BrowserProbe;
    };
    const probe = target.__studioNativeRasterPerfProbe;
    if (!probe) throw new Error("native-raster performance probe was not armed");
    if (probe.operationSettledAt === null) {
      probe.operationSettledAt = performance.now();
      probe.countersAtOperationSettled = { ...(target.__studioHotPathRenderCounters ?? {}) };
    }
    probe.stop();
    return {
      supportedLongTasks: probe.supportedLongTasks,
      armedAt: probe.armedAt,
      activationAt: probe.activationAt,
      pointerDownAt: probe.pointerDownAt,
      pointerUpAt: probe.pointerUpAt,
      signatureObservedAt: probe.signatureObservedAt,
      busySettledAt: probe.busySettledAt,
      operationSettledAt: probe.operationSettledAt,
      frameTimestamps: [...probe.frameTimestamps],
      longTasks: [...probe.longTasks],
      observedTrustedPointerMoves: probe.observedTrustedPointerMoves,
      profilerAvailable: Array.isArray(target.__studioRenderProfile),
      profilerSamples: (target.__studioRenderProfile ?? []).map(({ id, ms, at }) => ({ id, ms, at })),
      countersAtPointerDown: { ...probe.countersAtPointerDown },
      countersAtPointerUp: { ...probe.countersAtPointerUp },
      countersAtOperationSettled: { ...probe.countersAtOperationSettled },
    };
  });
  return result;
}

export async function installTrustedPointerAudit(page: Page): Promise<void> {
  await page.evaluate(() => {
    type PointerAuditEvent = {
      type: string;
      trusted: boolean;
      canvas: boolean;
    };
    const audit = { events: [] as PointerAuditEvent[] };
    (window as typeof window & { __studioNativeRasterPointerAudit?: typeof audit })
      .__studioNativeRasterPointerAudit = audit;
    for (const type of ["pointerdown", "pointermove", "pointerup"] as const) {
      document.addEventListener(type, (event) => {
        const target = event.target instanceof Element ? event.target : null;
        audit.events.push({
          type,
          trusted: event.isTrusted,
          canvas: target?.closest(".konvajs-content") !== null,
        });
      }, { capture: true });
    }
  });
}

export async function readTrustedPointerAudit(page: Page): Promise<FixtureEvidence["pointer"]> {
  return page.evaluate(() => {
    const audit = (window as typeof window & {
      __studioNativeRasterPointerAudit?: {
        events: Array<{ type: string; trusted: boolean; canvas: boolean }>;
      };
    }).__studioNativeRasterPointerAudit;
    let downs = 0;
    let moves = 0;
    let ups = 0;
    for (const event of audit?.events ?? []) {
      if (!event.trusted || !event.canvas) continue;
      if (event.type === "pointerdown") downs += 1;
      else if (event.type === "pointermove") moves += 1;
      else if (event.type === "pointerup") ups += 1;
    }
    return {
      trustedCanvasPointerDowns: downs,
      trustedCanvasPointerMoves: moves,
      trustedCanvasPointerUps: ups,
    };
  });
}

export async function readDocumentSnapshot(page: Page): Promise<DocumentSnapshot | null> {
  const durable = await readDurableStudioAutosaveDocument(page, AUTOSAVE_KEY);
  if (!durable) return null;
  return page.evaluate(async ({ key, raw }) => {
    type RawPage = { id?: unknown; elements?: unknown[] };
    type RawPayload = {
      savedAt?: unknown;
      currentPageId?: unknown;
      pagesList?: RawPage[];
    };
    const latest = { key, payload: JSON.parse(raw) as RawPayload };
    const browserWindow = window as typeof window & {
      __studioNativeRasterDurableImageSources?: Map<string, string>;
    };
    if (!latest?.payload.pagesList) return null;
    const currentPageId = typeof latest.payload.currentPageId === "string"
      ? latest.payload.currentPageId
      : null;
    const page = latest.payload.pagesList.find((candidate) => candidate.id === currentPageId)
      ?? latest.payload.pagesList[0];
    if (!page) return null;
    const elements = (await Promise.all((page.elements ?? []).map(async (rawElement) => {
      if (!rawElement || typeof rawElement !== "object" || Array.isArray(rawElement)) return null;
      const element = rawElement as Record<string, unknown>;
      const points = Array.isArray(element.points)
        ? element.points.filter((value): value is number =>
            typeof value === "number" && Number.isFinite(value)
          )
        : [];
      const src = typeof element.src === "string" ? element.src : null;
      let pixelWidth: number | null = null;
      let pixelHeight: number | null = null;
      // Keep the no-fixture-injection contract unambiguous: this prefix is assembled only while
      // reading an already persisted product image. Inline parsing also keeps Playwright's
      // serialized page function free of transpiler-injected local function-name helpers.
      const pngPrefix = ["data:", "image/png;base64,"].join("");
      if (src?.startsWith(pngPrefix)) {
        try {
          const header = window.atob(src.slice(pngPrefix.length, pngPrefix.length + 32));
          if (header.length >= 24 && header.slice(1, 4) === "PNG") {
            const parsedWidth = (
              ((header.charCodeAt(16) << 24) >>> 0)
              + (header.charCodeAt(17) << 16)
              + (header.charCodeAt(18) << 8)
              + header.charCodeAt(19)
            );
            const parsedHeight = (
              ((header.charCodeAt(20) << 24) >>> 0)
              + (header.charCodeAt(21) << 16)
              + (header.charCodeAt(22) << 8)
              + header.charCodeAt(23)
            );
            if (parsedWidth > 0 && parsedHeight > 0) {
              pixelWidth = parsedWidth;
              pixelHeight = parsedHeight;
            }
          }
        } catch {
          // Non-PNG and malformed persisted sources still retain document-space dimensions.
        }
      }
      let signature: string | null = null;
      let srcSha256: `sha256:${string}` | null = null;
      if (src) {
        // PNG length and footer alone can collide across two edits. Sample a fixed number of
        // positions so autosave polling observes content changes without hashing the full data URL
        // on Studio's measured main thread.
        let sampledHash = 2_166_136_261;
        const sampleStride = Math.max(1, Math.floor(src.length / 97));
        for (let index = 0; index < src.length; index += sampleStride) {
          sampledHash ^= src.charCodeAt(index);
          sampledHash = Math.imul(sampledHash, 16_777_619) >>> 0;
        }
        signature = `${src.length}:${sampledHash.toString(16)}:${src.slice(-24)}`;
        const digest = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(src),
        );
        srcSha256 = `sha256:${[...new Uint8Array(digest)]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("")}`;
        const sourceCache = browserWindow.__studioNativeRasterDurableImageSources
          ?? new Map<string, string>();
        sourceCache.set(srcSha256, src);
        while (sourceCache.size > 8) {
          const oldestKey = sourceCache.keys().next().value;
          if (!oldestKey) break;
          sourceCache.delete(oldestKey);
        }
        browserWindow.__studioNativeRasterDurableImageSources = sourceCache;
      }
      return {
        id: typeof element.id === "string" ? element.id : "",
        type: typeof element.type === "string" ? element.type : "unknown",
        hidden: element.hidden === true,
        name: typeof element.name === "string" ? element.name : null,
        pointCount: Math.floor(points.length / 2),
        firstPoint: points.length >= 2 ? { x: points[0]!, y: points[1]! } : null,
        lastPoint: points.length >= 2
          ? { x: points.at(-2)!, y: points.at(-1)! }
          : null,
        srcSignature: signature,
        srcSha256,
        width: typeof element.width === "number" ? element.width : null,
        height: typeof element.height === "number" ? element.height : null,
        pixelWidth,
        pixelHeight,
        smartFilterCount: Array.isArray(element.smartFilters) ? element.smartFilters.length : 0,
        filterMaskPresent: Boolean(
          typeof element.filterMaskSrc === "string"
          || (element.filterMask && typeof element.filterMask === "object"),
        ),
        filterFieldSignature: JSON.stringify({
          brightness: element.brightness ?? null,
          contrast: element.contrast ?? null,
          hue: element.hue ?? null,
          saturation: element.saturation ?? null,
          blurRadius: element.blurRadius ?? null,
          motionBlurDistance: element.motionBlurDistance ?? null,
        }),
      };
    }))).filter((element) => element !== null);
    return {
      key: latest.key,
      savedAt: String(latest.payload.savedAt ?? ""),
      pageId: typeof page.id === "string" ? page.id : currentPageId ?? "",
      elements,
      drawCount: elements.filter((element) => element.type === "draw").length,
      imageCount: elements.filter((element) => element.type === "image").length,
      hiddenDrawCount: elements.filter((element) =>
        element.type === "draw" && element.hidden
      ).length,
      visibleDrawCount: elements.filter((element) =>
        element.type === "draw" && !element.hidden
      ).length,
    };
  }, { key: durable.key, raw: durable.raw });
}

export async function waitForDocumentSnapshot(
  page: Page,
  predicate: (snapshot: DocumentSnapshot) => boolean,
  description: string,
  timeoutMs = tier === "deep" ? 18_000 : 12_000,
): Promise<DocumentSnapshot> {
  const startedAt = Date.now();
  let latest: DocumentSnapshot | null = null;
  while (Date.now() - startedAt < timeoutMs) {
    latest = await readDocumentSnapshot(page);
    if (latest && predicate(latest)) return latest;
    await page.waitForTimeout(120);
  }
  const durableReadError = await readDurableStudioAutosaveError(page);
  throw new Error(
    `${description}; latest=${JSON.stringify(latest)}; durableReadError=${JSON.stringify(durableReadError)}`,
  );
}
