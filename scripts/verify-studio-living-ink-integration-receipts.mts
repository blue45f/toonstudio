import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { decodePng } from "image-js";

export const STUDIO_LIVING_INK_INTEGRATION_REPORT_SCHEMA_VERSION = 7 as const;

export const FIXED_PIGMENT_INVARIANT_GATE =
  "scripts/verify-studio-living-ink-execution.mjs#fixedInvariant.exact-and-maximumRgbDifference-zero" as const;

export const SCRATCH =
  process.env.TOONSPECTRUM_LIVING_INK_INTEGRATION_DIR
  ?? process.env.TOONSPECTRUM_VERIFY_DIR
  ?? join(tmpdir(), "toonstudio-studio-living-ink-integration");
export const LOG_PATH = join(SCRATCH, "studio-living-ink-integration.log");
export const REPORT_PATH = join(SCRATCH, "studio-living-ink-integration.json");
export const AUTOSAVE_PREFIX = "toonstudio-studio-autosave";
export const CLEAN_SESSION_KEY = "toonstudio-living-ink-integration-cleaned";
export const QUICKSTART_KEY = "toonstudio-studio-quick-start-dismissed";
export const MOBILE_HINT_KEY = "toonstudio-studio-mobile-hint-dismissed";
export const MOBILE_DRAW_SETTINGS_ID = "studio-mobile-draw-settings";
export const APP_SETTINGS_KEY = "toonstudio-studio-app-settings";
const HASH_PATTERN = /^sha256:[a-f0-9]{64}$/u;
const ROUTE_PATTERN = /^studio-stroke-surface-route-v1:\d+:\d+:[^:]+:living-ink$/u;
const MINIMUM_AUTHORITATIVE_SAMPLES = 65;
const MAX_PHYSICAL_FIRST_PIXEL_MS = 1_500;
const MAX_PHYSICAL_CANONICAL_HANDOFF_MS = 5_000;
export const BRUSH = Object.freeze({ id: "watercolor", name: "수채 번짐" });
export const OPTIONAL_STATIC_PREVIEW_API_PATHS = [
  "/api/auth/session",
  "/api/kmas/merge-on-access",
  "/api/studio-ai/status",
  "/api/analytics/traffic/",
] as const;
export interface BrowserDiagnostics {
  readonly consoleErrors: string[];
  readonly consoleWarnings: string[];
  readonly pageErrors: string[];
  readonly requestFailures: string[];
  readonly fiveHundredResponses: string[];
}
interface WorkerRequestEvidence {
  readonly requestId: number | null;
  readonly type: string;
  readonly operationKind: string | null;
  readonly operationSequence: number | null;
  readonly markCount: number;
  readonly quality: string | null;
}

interface WorkerFrameEvidence {
  readonly sequence: number;
  readonly requestId: number | null;
  readonly operationKind: string | null;
  readonly revision: number | null;
  readonly displaySha256: string | null;
  readonly operationSha256: string | null;
  readonly backend: string | null;
  readonly gpuError: number | null;
}

export interface PointerContactEvidence {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly down: readonly [number, number];
  readonly moves: readonly (readonly [number, number])[];
  readonly up: readonly [number, number] | null;
  readonly coalescedCalls: number;
  readonly coalescedSamples: number;
  readonly downAtMs: number;
  readonly upAtMs: number | null;
}

interface ProductPresentationEvidence {
  readonly sequence: number;
  readonly atMs: number;
  readonly routeKey: string | null;
  readonly displaySha256: string | null;
  readonly revision: number | null;
}

interface ProductCanonicalHandoffEvidence {
  readonly sequence: number;
  readonly atMs: number;
  readonly pngSha256: string | null;
}

interface ControlStateEvidence {
  readonly sequence: number;
  readonly state: string;
  readonly waterDisabled: boolean;
  readonly fixDisabled: boolean;
  readonly clearDisabled: boolean;
}

interface ControlPresenceEvidence {
  readonly sequence: number;
  readonly present: boolean;
}

interface OverlaySurfaceEvidence {
  readonly sequence: number;
  readonly connected: boolean;
  readonly width: number;
  readonly height: number;
  readonly left: string;
  readonly top: string;
  readonly cssWidth: string;
  readonly cssHeight: string;
}

export interface BrowserMonitorSnapshot {
  readonly initSteps: readonly string[];
  readonly sequence: number;
  readonly livingInkInitializes: number;
  readonly livingInkReady: number;
  readonly requests: WorkerRequestEvidence[];
  readonly frames: WorkerFrameEvidence[];
  readonly workerErrors: readonly string[];
  readonly competingSpecialistMessages: readonly string[];
  readonly pointerContacts: PointerContactEvidence[];
  readonly presentations: ProductPresentationEvidence[];
  readonly canonicalHandoffs: ProductCanonicalHandoffEvidence[];
  readonly controlStates: ControlStateEvidence[];
  readonly controlPresenceStates: ControlPresenceEvidence[];
  readonly overlayDraws: number;
  readonly statusMessages: readonly string[];
  readonly overlaySurfaces: readonly OverlaySurfaceEvidence[];
}

interface StoredElementSnapshot {
  readonly id: string;
  readonly type: string;
  readonly hidden: boolean;
  readonly pointCount: number;
  readonly src: string | null;
  readonly livingInkReceipt: unknown;
}

export interface StoredDocumentSnapshot {
  readonly key: string | null;
  readonly raw: string | null;
  readonly savedAt: string | null;
  readonly elements: StoredElementSnapshot[];
}

interface LivingInkReceiptIdentity {
  readonly pageId: string;
  readonly routeKey: string;
  readonly canonicalPngSha256: string;
  readonly engineVersion: string;
  readonly sourceElementIds: readonly string[];
  readonly journalLength: number;
  readonly journalKinds: readonly string[];
  readonly displaySha256: string;
  readonly operationSha256: string;
  readonly fixedPigmentPolicy: string;
  readonly historyEntryCount: number;
}

export interface StudioLivingInkPositiveEvidence {
  readonly blankNativePageElementCount: 0;
  readonly brushId: "watercolor";
  readonly workerInitializeCount: number;
  readonly workerReadyCount: number;
  readonly depositOperationCount: number;
  readonly advanceOperationCount: number;
  readonly competingSpecialistMessageCount: number;
  readonly trustedPointerSampleCount: number;
  readonly coalescedApiCallCount: number;
  readonly coalescedSampleCount: number;
  readonly persistedSourcePointCount: number;
  readonly strictRouteKey: string | null;
  readonly presentationReceipt: ProductPresentationEvidence | null;
  readonly canonicalHandoffReceipt: ProductCanonicalHandoffEvidence | null;
  readonly overlayDrawCount: number;
  readonly presentationBeforeCanonicalHandoff: boolean;
  readonly canonicalPairElementCount: number;
  readonly hiddenSourceCount: number;
  readonly visibleCanonicalPngCount: number;
  readonly canonicalReceiptCount: number;
  readonly storedCanonicalPngHashMatched: boolean;
  readonly workerFinalHashMatched: boolean;
  readonly physicalFirstPixelLatencyMs: number;
  readonly physicalCanonicalHandoffLatencyMs: number;
  readonly untouchedPaperPatchChangedPixels: number;
  readonly untouchedPaperPatchMaxChannelDelta: number;
  readonly canonicalUntouchedAlphaSampleCount: number;
  readonly canonicalUntouchedNonTransparentPixels: number;
  readonly canonicalUntouchedMaxAlpha: number;
  readonly canonicalHandoffSelectedLayerCount: number;
  readonly canonicalHandoffViewportMaxDelta: number;
  readonly undoLayerCount: number;
  readonly undoStoredElementCount: number;
  readonly redoLayerCount: number;
  readonly reloadLayerCount: number;
  readonly redoReceiptPreserved: boolean;
  readonly reloadReceiptPreserved: boolean;
  readonly replayAcceptedFrameObserved: boolean;
  readonly replayPreAcceptanceControlStateCount: number;
  readonly replayControlsAbsentBeforeAcceptedFrame: boolean;
  readonly replayControlsFailClosedBeforeAcceptedFrame: boolean;
  readonly physicsReadyAfterAcceptedHash: boolean;
  readonly waterModeSelectableAfterReplay: boolean;
  readonly fixEnabledAfterReplay: boolean;
  readonly fixJournalCommitted: boolean;
  readonly fixCanonicalPngHashMatched: boolean;
  readonly fixUndoRestoredPriorReceipt: boolean;
  readonly fixRedoRestoredReceipt: boolean;
  readonly waterAfterFixJournalCommitted: boolean;
  readonly fixedWaterCanonicalPngHashMatched: boolean;
  /**
   * Composite PNGs legitimately evolve under clear-water sheen. The exact fixed-pigment invariant
   * is owned by the separate actual Worker/WebGL2 gate named here, which renders the fixed channel
   * before and after Water + advance and requires a zero-byte/zero-RGB difference.
   */
  readonly fixedPigmentInvariantGate: typeof FIXED_PIGMENT_INVARIANT_GATE;
  readonly fixedWaterUndoRestoredFixReceipt: boolean;
  readonly fixedWaterRedoRestoredReceipt: boolean;
  readonly fixedWaterReloadReceiptPreserved: boolean;
  readonly screenshotLive: string;
  readonly screenshotBlank: string;
  readonly screenshotCommitted: string;
  readonly screenshotReloaded: string;
  readonly screenshotFixed: string;
  readonly screenshotFixedAfterWater: string;
}

export interface StudioLivingInkFailClosedEvidence {
  readonly corruption: "canonical-png-hash" | "final-receipt-hash" | "journal-sequence";
  readonly state: string;
  readonly visibleCanonicalPngCount: number;
  readonly hiddenSourceCount: number;
  readonly canonicalPngSha256Preserved: boolean;
  readonly canonicalPngBytesPreserved: boolean;
  readonly waterDisabled: boolean;
  readonly fixDisabled: boolean;
  readonly clearDisabled: boolean;
  readonly screenshot: string;
}

export interface StudioLivingInkMobileEvidence {
  readonly viewport: "390x844";
  readonly coarsePointer: boolean;
  readonly controlsVisible: boolean;
  readonly controlsWithinViewport: boolean;
  readonly minimumControlWidth: number;
  readonly minimumControlHeight: number;
  readonly state: string;
  readonly screenshot: string;
}

export interface StudioLivingInkIntegrationResult {
  readonly status: "failed" | "ok";
  readonly schemaVersion: typeof STUDIO_LIVING_INK_INTEGRATION_REPORT_SCHEMA_VERSION;
  readonly execution: "vite-production-preview-shipped-studio-native-pointer";
  readonly positive: StudioLivingInkPositiveEvidence | null;
  readonly corruptedReceipt: StudioLivingInkFailClosedEvidence | null;
  readonly corruptedJournal: StudioLivingInkFailClosedEvidence | null;
  readonly corruptedCanonicalPng: StudioLivingInkFailClosedEvidence | null;
  readonly mobile: StudioLivingInkMobileEvidence | null;
  readonly diagnostics: BrowserDiagnostics;
  readonly issues: string[];
  readonly evidenceDirectory: string;
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function array(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function integer(value: unknown, minimum = 0): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;
}

function string(value: unknown): value is string {
  return typeof value === "string";
}

export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function log(message: string): void {
  const line = `[${new Date().toISOString()}] ${message}`;
  appendFileSync(LOG_PATH, `${line}\n`);
  console.log(line);
}

export function pngDataUrlSha256(src: string | null): `sha256:${string}` | null {
  const encoded = src?.match(/^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/u)?.[1];
  if (!encoded) return null;
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.byteLength === 0) return null;
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

export function inspectCanonicalUntouchedAlpha(src: string | null): Readonly<{
  sampleCount: number;
  nonTransparentPixels: number;
  maxAlpha: number;
}> {
  const encoded = src?.match(/^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/u)?.[1];
  invariant(encoded, "stored canonical image is not a PNG data URL");
  const bytes = Buffer.from(encoded, "base64");
  const image = decodePng(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const data = image.getRawImage().data;
  const patchSize = Math.max(
    1,
    Math.min(32, Math.floor(image.width / 8), Math.floor(image.height / 8)),
  );
  const origins = [
    [0, 0],
    [image.width - patchSize, 0],
    [0, image.height - patchSize],
    [image.width - patchSize, image.height - patchSize],
  ] as const;
  let sampleCount = 0;
  let nonTransparentPixels = 0;
  let maxAlpha = 0;
  for (const [originX, originY] of origins) {
    for (let y = originY; y < originY + patchSize; y += 1) {
      for (let x = originX; x < originX + patchSize; x += 1) {
        sampleCount += 1;
        const alpha = image.channels === 4
          ? Number(data[(y * image.width + x) * image.channels + 3])
          : 255;
        if (alpha !== 0) nonTransparentPixels += 1;
        maxAlpha = Math.max(maxAlpha, alpha);
      }
    }
  }
  return Object.freeze({ sampleCount, nonTransparentPixels, maxAlpha });
}

export function compareScreenshotRgbPatch(
  beforePath: string,
  afterPath: string,
  patch: Readonly<{ x: number; y: number; width: number; height: number }>,
): Readonly<{ changedPixels: number; maxChannelDelta: number }> {
  const decode = (path: string) => {
    const buffer = readFileSync(path);
    const image = decodePng(new Uint8Array(
      buffer.buffer,
      buffer.byteOffset,
      buffer.byteLength,
    ));
    return {
      width: image.width,
      height: image.height,
      channels: image.channels,
      data: image.getRawImage().data,
    };
  };
  const before = decode(beforePath);
  const after = decode(afterPath);
  invariant(
    before.width === after.width
    && before.height === after.height
    && before.channels >= 3
    && after.channels >= 3,
    "Living Ink paper-patch screenshots have incompatible RGB geometry",
  );
  invariant(
    patch.x >= 0
    && patch.y >= 0
    && patch.x + patch.width <= before.width
    && patch.y + patch.height <= before.height,
    "Living Ink paper-patch sample falls outside the production screenshot",
  );
  let changedPixels = 0;
  let maxChannelDelta = 0;
  for (let y = patch.y; y < patch.y + patch.height; y += 1) {
    for (let x = patch.x; x < patch.x + patch.width; x += 1) {
      const beforeOffset = (y * before.width + x) * before.channels;
      const afterOffset = (y * after.width + x) * after.channels;
      let changed = false;
      for (let channel = 0; channel < 3; channel += 1) {
        const delta = Math.abs(
          Number(before.data[beforeOffset + channel])
          - Number(after.data[afterOffset + channel]),
        );
        if (delta > 0) changed = true;
        maxChannelDelta = Math.max(maxChannelDelta, delta);
      }
      if (changed) changedPixels += 1;
    }
  }
  return Object.freeze({ changedPixels, maxChannelDelta });
}

export function exactLivingInkReceipt(receipt: unknown): LivingInkReceiptIdentity | null {
  if (!record(receipt) || receipt.kind !== "studio-living-ink/document-receipt") return null;
  const final = receipt.finalExecutionReceipt;
  const journal = receipt.journal;
  const sourceElementIds = receipt.sourceElementIds;
  if (
    !record(final)
    || !array(journal)
    || !array(sourceElementIds)
    || !string(receipt.pageId)
    || !string(receipt.routeKey)
    || !string(receipt.canonicalPngSha256)
    || !string(receipt.engineVersion)
    || !string(final.displaySha256)
    || !string(final.operationSha256)
    || !string(final.fixedPigmentPolicy)
  ) return null;
  return {
    pageId: receipt.pageId,
    routeKey: receipt.routeKey,
    canonicalPngSha256: receipt.canonicalPngSha256,
    engineVersion: receipt.engineVersion,
    sourceElementIds: sourceElementIds.filter(string),
    journalLength: journal.length,
    journalKinds: journal.flatMap((operation) => (
      record(operation) && string(operation.kind) ? [operation.kind] : []
    )),
    displaySha256: final.displaySha256,
    operationSha256: final.operationSha256,
    fixedPigmentPolicy: final.fixedPigmentPolicy,
    historyEntryCount: integer(receipt.historyEntryCount) ? receipt.historyEntryCount : -1,
  };
}

export function canonicalPair(snapshot: StoredDocumentSnapshot): Readonly<{
  image: StoredElementSnapshot;
  receipt: LivingInkReceiptIdentity;
  sources: StoredElementSnapshot[];
}> | null {
  const images = snapshot.elements.flatMap((element) => {
    const receipt = exactLivingInkReceipt(element.livingInkReceipt);
    return element.type === "image" && receipt ? [{ image: element, receipt }] : [];
  });
  if (images.length !== 1) return null;
  const [{ image, receipt }] = images;
  const sources = receipt.sourceElementIds.flatMap((id) => {
    const source = snapshot.elements.find((element) => element.id === id);
    return source?.type === "draw" ? [source] : [];
  });
  return { image, receipt, sources };
}

/** Pure gate used by Vitest and CI to reject partial, mocked, or fail-open evidence. */
export function validateStudioLivingInkIntegrationResult(candidate: unknown): string[] {
  const issues: string[] = [];
  if (!record(candidate)) return ["integration result is not an object"];
  if (candidate.status !== "ok") issues.push("integration run did not report ok");
  if (candidate.schemaVersion !== STUDIO_LIVING_INK_INTEGRATION_REPORT_SCHEMA_VERSION) {
    issues.push("integration report schema version is invalid");
  }
  if (candidate.execution !== "vite-production-preview-shipped-studio-native-pointer") {
    issues.push("integration did not use the shipped native-pointer Studio route");
  }

  const positive = candidate.positive;
  if (!record(positive)) {
    issues.push("positive Living Ink product flow is missing");
  } else {
    if (
      positive.blankNativePageElementCount !== 0
      || positive.brushId !== BRUSH.id
      || !integer(positive.workerInitializeCount, 1)
      || !integer(positive.workerReadyCount, 1)
      || !integer(positive.depositOperationCount, 1)
      || !integer(positive.advanceOperationCount, 1)
      || positive.competingSpecialistMessageCount !== 0
      || !string(positive.strictRouteKey)
      || !ROUTE_PATTERN.test(positive.strictRouteKey)
    ) {
      issues.push("Living Ink did not exclusively own one strict pointer-down route");
    }
    if (
      !integer(positive.trustedPointerSampleCount, MINIMUM_AUTHORITATIVE_SAMPLES)
      || !integer(positive.coalescedApiCallCount, 1)
      || !integer(positive.coalescedSampleCount)
      || !integer(positive.persistedSourcePointCount, MINIMUM_AUTHORITATIVE_SAMPLES)
      || positive.persistedSourcePointCount < positive.trustedPointerSampleCount
    ) {
      issues.push("Living Ink lost authoritative/coalesced pointer samples");
    }
    const presentation = positive.presentationReceipt;
    const handoff = positive.canonicalHandoffReceipt;
    if (
      !record(presentation)
      || !integer(presentation.sequence, 1)
      || !finite(presentation.atMs)
      || presentation.routeKey !== positive.strictRouteKey
      || !string(presentation.displaySha256)
      || !HASH_PATTERN.test(presentation.displaySha256)
      || !integer(presentation.revision, 1)
      || !record(handoff)
      || !integer(handoff.sequence, 1)
      || !finite(handoff.atMs)
      || !string(handoff.pngSha256)
      || !HASH_PATTERN.test(handoff.pngSha256)
      || !integer(positive.overlayDrawCount, 1)
      || positive.presentationBeforeCanonicalHandoff !== true
      || presentation.sequence >= handoff.sequence
    ) {
      issues.push("overlay presentation receipt did not precede the canonical Konva PNG receipt");
    }
    if (
      positive.canonicalPairElementCount !== 2
      || positive.hiddenSourceCount !== 1
      || positive.visibleCanonicalPngCount !== 1
      || positive.canonicalReceiptCount !== 1
      || positive.storedCanonicalPngHashMatched !== true
      || positive.workerFinalHashMatched !== true
    ) {
      issues.push("pointerup did not create one hidden native source plus one canonical PNG");
    }
    if (
      positive.untouchedPaperPatchChangedPixels !== 0
      || positive.untouchedPaperPatchMaxChannelDelta !== 0
      || !integer(positive.canonicalUntouchedAlphaSampleCount, 1)
      || positive.canonicalUntouchedNonTransparentPixels !== 0
      || positive.canonicalUntouchedMaxAlpha !== 0
    ) {
      issues.push("canonical handoff changed untouched paper or emitted opaque off-stroke pixels");
    }
    if (
      positive.canonicalHandoffSelectedLayerCount !== 0
      || !finite(positive.canonicalHandoffViewportMaxDelta)
      || positive.canonicalHandoffViewportMaxDelta > 0.5
    ) {
      issues.push("canonical handoff selected the page image or shifted canvas viewport geometry");
    }
    if (
      !finite(positive.physicalFirstPixelLatencyMs)
      || positive.physicalFirstPixelLatencyMs < 0
      || positive.physicalFirstPixelLatencyMs > MAX_PHYSICAL_FIRST_PIXEL_MS
      || !finite(positive.physicalCanonicalHandoffLatencyMs)
      || positive.physicalCanonicalHandoffLatencyMs < 0
      || positive.physicalCanonicalHandoffLatencyMs > MAX_PHYSICAL_CANONICAL_HANDOFF_MS
    ) {
      issues.push("explicit physical mode exceeded first-pixel or canonical-handoff latency limits");
    }
    if (
      positive.undoLayerCount !== 0
      || positive.undoStoredElementCount !== 0
      || positive.redoLayerCount !== 2
      || positive.reloadLayerCount !== 2
      || positive.redoReceiptPreserved !== true
      || positive.reloadReceiptPreserved !== true
    ) {
      issues.push("Living Ink did not remain one atomic history/save-reload transaction");
    }
    if (
      positive.replayAcceptedFrameObserved !== true
      || positive.replayControlsFailClosedBeforeAcceptedFrame !== true
      || !integer(positive.replayPreAcceptanceControlStateCount)
      || (
        integer(positive.replayPreAcceptanceControlStateCount)
        && positive.replayPreAcceptanceControlStateCount < 1
        && positive.replayControlsAbsentBeforeAcceptedFrame !== true
      )
      || positive.physicsReadyAfterAcceptedHash !== true
      || positive.waterModeSelectableAfterReplay !== true
    ) {
      issues.push("water/fix/clear controls reactivated before an accepted replay receipt");
    }
    if (
      positive.fixEnabledAfterReplay !== true
      || positive.fixJournalCommitted !== true
      || positive.fixCanonicalPngHashMatched !== true
      || positive.fixUndoRestoredPriorReceipt !== true
      || positive.fixRedoRestoredReceipt !== true
      || positive.waterAfterFixJournalCommitted !== true
      || positive.fixedWaterCanonicalPngHashMatched !== true
      || positive.fixedPigmentInvariantGate !== FIXED_PIGMENT_INVARIANT_GATE
      || positive.fixedWaterUndoRestoredFixReceipt !== true
      || positive.fixedWaterRedoRestoredReceipt !== true
      || positive.fixedWaterReloadReceiptPreserved !== true
    ) {
      issues.push("Fix/Water did not remain canonical actions or the fixed-pigment authority gate is missing");
    }
  }

  for (const [key, expected] of [
    ["corruptedReceipt", "final-receipt-hash"],
    ["corruptedJournal", "journal-sequence"],
    ["corruptedCanonicalPng", "canonical-png-hash"],
  ] as const) {
    const evidence = candidate[key];
    if (!record(evidence)) {
      issues.push(`${expected} fail-closed evidence is missing`);
      continue;
    }
    if (
      evidence.corruption !== expected
      || evidence.state !== "failed"
      || evidence.visibleCanonicalPngCount !== 1
      || evidence.hiddenSourceCount !== 1
      || (expected === "canonical-png-hash"
        ? evidence.canonicalPngSha256Preserved !== false
        : evidence.canonicalPngSha256Preserved !== true)
      || evidence.canonicalPngBytesPreserved !== true
      || evidence.waterDisabled !== true
      || evidence.fixDisabled !== true
      || evidence.clearDisabled !== true
    ) {
      issues.push(`${expected} did not preserve flattened pixels and fail closed`);
    }
  }

  const mobile = candidate.mobile;
  if (!record(mobile)) {
    issues.push("mobile pointer-coarse evidence is missing");
  } else if (
    mobile.viewport !== "390x844"
    || mobile.coarsePointer !== true
    || mobile.controlsVisible !== true
    || mobile.controlsWithinViewport !== true
    || !finite(mobile.minimumControlWidth)
    || !finite(mobile.minimumControlHeight)
    || mobile.minimumControlWidth < 44
    || mobile.minimumControlHeight < 44
    || mobile.state !== "ready"
  ) {
    issues.push("mobile Living Ink controls are clipped, hidden, or below 44px");
  }

  const diagnostics = candidate.diagnostics;
  if (!record(diagnostics)) {
    issues.push("browser diagnostics are missing");
  } else {
    for (const key of [
      "consoleErrors",
      "consoleWarnings",
      "pageErrors",
      "requestFailures",
      "fiveHundredResponses",
    ] as const) {
      if (!array(diagnostics[key]) || diagnostics[key].length !== 0) {
        issues.push(`browser diagnostics contain ${key}`);
      }
    }
  }
  return issues;
}
