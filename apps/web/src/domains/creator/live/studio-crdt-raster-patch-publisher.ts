import {
  STUDIO_RASTER_CRDT_VERSION,
  STUDIO_RASTER_KERNEL,
  STUDIO_RASTER_MAX_ASSET_BYTES,
  STUDIO_RASTER_MAX_OPERATION_REFERENCED_BYTES,
  STUDIO_RASTER_MAX_PATCHES_PER_OPERATION,
  assertStudioRasterAssetReference,
  createStudioRasterOperationLog,
  type StudioRasterAssetReference,
  type StudioRasterTilePatch,
} from "@/shared/lib/studio-crdt-raster-ops";
import { canonicalStudioRasterJson } from "@toonstudio/contracts/studio-crdt-raster-json";
import {
  STUDIO_RASTER_PATCH_PUBLISH_MAX_CONCURRENCY,
  STUDIO_RASTER_PATCH_PUBLISH_DEFAULT_CONCURRENCY,
  type StudioRasterPatchPublishInput,
  type StudioRasterPatchEncoderInput,
  type StudioRasterEncodedPatch,
  type StudioRasterPatchEncoder,
  type StudioRasterPatchCompensator,
  type StudioRasterPatchPublisherDependencies,
  type StudioRasterPatchPublisherOptions,
  type StudioRasterPatchPublishResult,
  StudioRasterPatchPublicationError,
  type RawPayload,
  type EncodedPayload,
  fail,
  throwIfAborted,
  assertLayerWritable,
  exactKeys,
  assertMetadata,
  assertRect,
  copyInputPixels,
  splitAtTileBoundaries,
  equalBytes,
  defaultSha256,
  checkedSha256,
  assertPngDimensions,
} from "./studio-crdt-raster-patch-validation";

export {
  STUDIO_RASTER_PATCH_PUBLISH_MAX_CONCURRENCY,
  STUDIO_RASTER_PATCH_PUBLISH_DEFAULT_CONCURRENCY,
  STUDIO_RASTER_PATCH_PUBLISH_MAX_INPUT_BYTES,
  StudioRasterPatchPublicationError,
} from "./studio-crdt-raster-patch-validation";
export type {
  StudioRasterPatchPublishIntent,
  StudioRasterPixelRect,
  StudioRasterRgbaPixels,
  StudioRasterPatchPublishInput,
  StudioRasterPatchEncoderInput,
  StudioRasterEncodedPatch,
  StudioRasterPatchEncoder,
  StudioRasterPatchUploadInput,
  StudioRasterPatchUploader,
  StudioRasterPatchCompensationInput,
  StudioRasterPatchCompensator,
  StudioRasterOperationAppender,
  StudioRasterLayerWriteGuardInput,
  StudioRasterLayerWriteGuard,
  StudioRasterPatchPublisherDependencies,
  StudioRasterPatchPublisherOptions,
  StudioRasterPatchPublishSkippedResult,
  StudioRasterPatchPublishAppendedResult,
  StudioRasterPatchPublishResult,
  StudioRasterPatchPublicationErrorCode,
} from "./studio-crdt-raster-patch-validation";

async function mapConcurrent<T, R>(
  values: readonly T[],
  concurrency: number,
  controller: AbortController,
  task: (value: T, index: number, signal: AbortSignal) => Promise<R>
): Promise<R[]> {
  if (values.length === 0) return [];
  const results = new Array<R>(values.length);
  let nextIndex = 0;
  let failed = false;
  let failure: unknown;
  const worker = async () => {
    while (!failed) {
      throwIfAborted(controller.signal);
      const index = nextIndex;
      if (index >= values.length) return;
      nextIndex += 1;
      try {
        results[index] = await task(values[index]!, index, controller.signal);
      } catch (error) {
        if (!failed) {
          failed = true;
          failure = error;
          controller.abort(error);
        }
      }
    }
  };
  const workers = Array.from(
    { length: Math.min(concurrency, values.length) },
    () => worker()
  );
  await Promise.allSettled(workers);
  if (failed) throw failure;
  throwIfAborted(controller.signal);
  return results;
}

function positiveBoundedInteger(value: number | undefined, fallback: number, maximum: number, label: string): number {
  const resolved = value ?? fallback;
  if (!Number.isSafeInteger(resolved) || resolved < 1 || resolved > maximum) {
    fail("invalid-option", { label });
  }
  return resolved;
}

function exactReference(sha256: string, byteLength: number, width: number, height: number): StudioRasterAssetReference {
  return Object.freeze({
    scope: "work" as const,
    assetId: sha256,
    sha256,
    byteLength,
    mediaType: "image/png" as const,
    width,
    height,
  });
}

function assertExactUploadReceipt(
  receipt: StudioRasterAssetReference,
  expected: StudioRasterAssetReference,
  index: number
): void {
  assertStudioRasterAssetReference(receipt, `uploadReceipts[${index}]`);
  if (canonicalStudioRasterJson(receipt) !== canonicalStudioRasterJson(expected)) {
    fail("upload-receipt-mismatch");
  }
}

const STUDIO_RASTER_COMPENSATION_TIMEOUT_MS = 3_000;

async function compensateVerifiedUploadReceipts(
  receipts: readonly StudioRasterAssetReference[],
  compensate: StudioRasterPatchCompensator | undefined,
  concurrency: number
): Promise<void> {
  if (!compensate || receipts.length === 0) return;
  const controller = new AbortController();
  let nextIndex = 0;
  const worker = async () => {
    while (!controller.signal.aborted) {
      const index = nextIndex;
      if (index >= receipts.length) return;
      nextIndex += 1;
      try {
        await compensate({ reference: receipts[index]!, signal: controller.signal });
      } catch {
        // Compensation must never replace the original encode/upload/append failure. The server
        // also refuses ownership or durable-reference races, so retaining a body is the safe path.
      }
    }
  };
  const settled = Promise.all(Array.from(
    { length: Math.min(concurrency, receipts.length) },
    () => worker()
  )).then(() => undefined);
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timeoutId = setTimeout(() => {
      controller.abort(new StudioRasterPatchPublicationError("cleanup-timeout"));
      resolve();
    }, STUDIO_RASTER_COMPENSATION_TIMEOUT_MS);
  });
  await Promise.race([settled, timeout]);
  if (timeoutId !== undefined) clearTimeout(timeoutId);
  controller.abort();
}

/**
 * Publishes one semantic pixel edit as immutable, tile-bounded PNG assets and one CRDT operation.
 * The grow-only document is appended exactly once and only after every receipt has been verified.
 * A later failure invokes only receipt-bound best-effort compensation; the server remains the
 * authority on whether an uploaded identity is still unreferenced and owned by this actor.
 */
export async function publishStudioRasterPatch(
  input: StudioRasterPatchPublishInput,
  dependencies: StudioRasterPatchPublisherDependencies,
  options: StudioRasterPatchPublisherOptions = {}
): Promise<StudioRasterPatchPublishResult> {
  assertMetadata(input);
  assertRect(input.rect, input.surface);
  if (!dependencies || typeof dependencies !== "object") {
    fail("invalid-dependencies");
  }
  if (
    typeof dependencies.encode !== "function" ||
    typeof dependencies.upload !== "function" ||
    typeof dependencies.append !== "function" ||
    (dependencies.compensate !== undefined && typeof dependencies.compensate !== "function") ||
    (dependencies.canWriteLayer !== undefined && typeof dependencies.canWriteLayer !== "function") ||
    (dependencies.sha256 !== undefined && typeof dependencies.sha256 !== "function")
  ) {
    fail("invalid-dependency-functions");
  }

  const concurrency = positiveBoundedInteger(
    options.concurrency,
    STUDIO_RASTER_PATCH_PUBLISH_DEFAULT_CONCURRENCY,
    STUDIO_RASTER_PATCH_PUBLISH_MAX_CONCURRENCY,
    "concurrency"
  );
  const maximumPatches = positiveBoundedInteger(
    options.maxPatchCount,
    STUDIO_RASTER_MAX_PATCHES_PER_OPERATION,
    STUDIO_RASTER_MAX_PATCHES_PER_OPERATION,
    "patchCount"
  );
  const maximumBytes = positiveBoundedInteger(
    options.maxTotalBytes,
    STUDIO_RASTER_MAX_OPERATION_REFERENCED_BYTES,
    STUDIO_RASTER_MAX_OPERATION_REFERENCED_BYTES,
    "totalBytes"
  );
  const controller = new AbortController();
  const verifiedUploadReceipts: StudioRasterAssetReference[] = [];
  const externalSignal = options.signal;
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal?.aborted) onExternalAbort();
  else externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    throwIfAborted(controller.signal);
    await assertLayerWritable(input, dependencies.canWriteLayer, controller.signal);
    const pixels = copyInputPixels(input);
    const crops = splitAtTileBoundaries(input, pixels, maximumPatches);
    throwIfAborted(controller.signal);
    if (crops.length === 0) {
      return Object.freeze({
        status: "skipped-transparent" as const,
        operation: null,
        log: null,
        assets: Object.freeze([]) as readonly [],
      });
    }

    const digest = dependencies.sha256 ?? defaultSha256;
    const rawDigests = await mapConcurrent(crops, concurrency, controller, (crop, _index, signal) =>
      checkedSha256(Uint8Array.from(crop.rgba), signal, digest)
    );
    const rawPayloadByIdentity = new Map<string, RawPayload>();
    const rawIdentityByCrop: string[] = [];
    const rawPayloads: RawPayload[] = [];
    for (let index = 0; index < crops.length; index += 1) {
      const crop = crops[index]!;
      const identity = `${crop.region.width}:${crop.region.height}:${rawDigests[index]}`;
      const existing = rawPayloadByIdentity.get(identity);
      if (existing && !equalBytes(existing.rgba, crop.rgba)) {
        fail("raw-sha256-collision");
      }
      if (!existing) {
        const payload: RawPayload = {
          identity,
          width: crop.region.width,
          height: crop.region.height,
          rgba: crop.rgba,
        };
        rawPayloadByIdentity.set(identity, payload);
        rawPayloads.push(payload);
      }
      rawIdentityByCrop.push(identity);
    }

    const encodedResults = await mapConcurrent(
      rawPayloads,
      concurrency,
      controller,
      async (payload, _index, signal) => {
        const encoded = await dependencies.encode({
          width: payload.width,
          height: payload.height,
          rgba: Uint8ClampedArray.from(payload.rgba),
          signal,
        });
        throwIfAborted(signal);
        if (
          !encoded || typeof encoded !== "object" ||
          !exactKeys(encoded, ["bytes", "mediaType"]) ||
          encoded.mediaType !== "image/png" || !(encoded.bytes instanceof Uint8Array)
        ) {
          fail("invalid-encoder-result");
        }
        const bytes = Uint8Array.from(encoded.bytes);
        if (bytes.byteLength < 1 || bytes.byteLength > STUDIO_RASTER_MAX_ASSET_BYTES) {
          fail("asset-byte-budget");
        }
        assertPngDimensions(bytes, payload.width, payload.height);
        const sha256 = await checkedSha256(bytes, signal, digest);
        return { payload, bytes, sha256 };
      }
    );

    const encodedByRawIdentity = new Map<string, EncodedPayload>();
    const encodedBySha256 = new Map<string, EncodedPayload>();
    const uniqueEncodedPayloads: EncodedPayload[] = [];
    let totalBytes = 0;
    for (const result of encodedResults) {
      const existing = encodedBySha256.get(result.sha256);
      if (existing) {
        if (
          existing.width !== result.payload.width || existing.height !== result.payload.height ||
          !equalBytes(existing.bytes, result.bytes)
        ) {
          fail("encoded-sha256-collision");
        }
        encodedByRawIdentity.set(result.payload.identity, existing);
        continue;
      }
      totalBytes += result.bytes.byteLength;
      if (totalBytes > maximumBytes) {
        fail("total-byte-budget");
      }
      const prepared: EncodedPayload = {
        sha256: result.sha256,
        width: result.payload.width,
        height: result.payload.height,
        bytes: result.bytes,
        reference: exactReference(
          result.sha256,
          result.bytes.byteLength,
          result.payload.width,
          result.payload.height
        ),
      };
      assertStudioRasterAssetReference(prepared.reference, "preparedAsset");
      encodedBySha256.set(result.sha256, prepared);
      encodedByRawIdentity.set(result.payload.identity, prepared);
      uniqueEncodedPayloads.push(prepared);
    }

    await mapConcurrent(
      uniqueEncodedPayloads,
      concurrency,
      controller,
      async (payload, index, signal) => {
        throwIfAborted(signal);
        const receipt = await dependencies.upload({
          reference: payload.reference,
          bytes: Uint8Array.from(payload.bytes),
          signal,
        });
        assertExactUploadReceipt(receipt, payload.reference, index);
        // Record the immutable expected receipt even when a sibling upload has just failed and
        // aborted this worker. The server may already have committed these exact bytes.
        verifiedUploadReceipts.push(payload.reference);
        throwIfAborted(signal);
        return payload.reference;
      }
    );

    const blendMode = input.intent === "erase" || input.intent === "clear"
      ? "destination-out"
      : "source-over";
    const patches: StudioRasterTilePatch[] = crops.map((crop, index) => {
      const payload = encodedByRawIdentity.get(rawIdentityByCrop[index]!);
      if (!payload) fail("internal-asset-mapping");
      return {
        tileX: crop.tileX,
        tileY: crop.tileY,
        region: crop.region,
        effect: { kind: "composite", blendMode, payload: payload.reference },
      };
    });
    const log = createStudioRasterOperationLog({
      version: STUDIO_RASTER_CRDT_VERSION,
      surface: input.surface,
      operations: [{
        version: STUDIO_RASTER_CRDT_VERSION,
        operationId: input.operationId,
        order: { logicalClock: input.logicalClock, actorId: input.actorId },
        pageId: input.pageId,
        layerId: input.layerId,
        intent: input.intent,
        kernel: STUDIO_RASTER_KERNEL,
        semanticParametersSha256: input.semanticParametersSha256,
        patches,
      }],
      undoOperations: [],
      undoAcknowledgements: [],
    });
    throwIfAborted(controller.signal);
    await assertLayerWritable(input, dependencies.canWriteLayer, controller.signal);
    await dependencies.append(log, controller.signal);
    return Object.freeze({
      status: "appended" as const,
      operation: log.operations[0]!,
      log,
      assets: Object.freeze(uniqueEncodedPayloads.map(({ reference }) => reference)),
    });
  } catch (error) {
    if (!controller.signal.aborted) controller.abort(error);
    await compensateVerifiedUploadReceipts(
      verifiedUploadReceipts,
      dependencies.compensate,
      concurrency
    );
    throw error;
  } finally {
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

export interface StudioRasterPngImageDataBuffer {
  readonly data: Uint8ClampedArray;
}

export interface StudioRasterPngCanvasContext {
  createImageData(width: number, height: number): StudioRasterPngImageDataBuffer;
  putImageData(imageData: StudioRasterPngImageDataBuffer, x: number, y: number): void;
}

export interface StudioRasterPngCanvas {
  getContext(contextId: "2d"): StudioRasterPngCanvasContext | null;
  convertToBlob?(options: { type: "image/png" }): Promise<Blob>;
  toBlob?(callback: (blob: Blob | null) => void, type: "image/png"): void;
}

export type StudioRasterPngCanvasFactory = (
  width: number,
  height: number
) => StudioRasterPngCanvas | null;

export type StudioRasterBrowserPngBackend = "offscreen-canvas" | "html-canvas";

export interface StudioRasterBrowserPngEncoderEnvironment {
  /** Exact backend selected before any pixels are copied. Defaults to the Worker-safe backend. */
  readonly backend?: StudioRasterBrowserPngBackend;
  /** `null` explicitly disables a backend; omitted selects the browser global when present. */
  readonly createOffscreenCanvas?: StudioRasterPngCanvasFactory | null;
  readonly createHtmlCanvas?: StudioRasterPngCanvasFactory | null;
}

function defaultOffscreenCanvasFactory(): StudioRasterPngCanvasFactory | null {
  if (typeof globalThis.OffscreenCanvas !== "function") return null;
  return (width, height) => new globalThis.OffscreenCanvas(width, height) as unknown as StudioRasterPngCanvas;
}

function defaultHtmlCanvasFactory(): StudioRasterPngCanvasFactory | null {
  if (typeof globalThis.document?.createElement !== "function") return null;
  return (width, height) => {
    const canvas = globalThis.document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas as unknown as StudioRasterPngCanvas;
  };
}

async function canvasToPngBlob(canvas: StudioRasterPngCanvas): Promise<Blob> {
  if (typeof canvas.convertToBlob === "function") {
    return canvas.convertToBlob({ type: "image/png" });
  }
  if (typeof canvas.toBlob !== "function") {
    fail("png-export-unavailable");
  }
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob!((blob) => {
        if (blob) resolve(blob);
        else reject(new StudioRasterPatchPublicationError("upload-incomplete"));
      }, "image/png");
    } catch (error) {
      reject(error);
    }
  });
}

async function encodeWithCanvas(
  input: StudioRasterPatchEncoderInput,
  factory: StudioRasterPngCanvasFactory
): Promise<StudioRasterEncodedPatch> {
  throwIfAborted(input.signal);
  const canvas = factory(input.width, input.height);
  const context = canvas?.getContext("2d");
  if (!canvas || !context) fail("canvas-context-unavailable");
  const imageData = context.createImageData(input.width, input.height);
  if (!(imageData.data instanceof Uint8ClampedArray) || imageData.data.byteLength !== input.rgba.byteLength) {
    fail("invalid-canvas-image-data");
  }
  imageData.data.set(input.rgba);
  context.putImageData(imageData, 0, 0);
  const blob = await canvasToPngBlob(canvas);
  throwIfAborted(input.signal);
  if (blob.type.toLowerCase() !== "image/png") {
    fail("png-media-type-mismatch");
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  throwIfAborted(input.signal);
  assertPngDimensions(bytes, input.width, input.height);
  return { bytes, mediaType: "image/png" };
}

/** Browser PNG encoder bound to one canvas backend for its entire lifetime. */
export function createStudioRasterBrowserPngEncoder(
  environment: StudioRasterBrowserPngEncoderEnvironment = {}
): StudioRasterPatchEncoder {
  const backend = environment.backend ?? "offscreen-canvas";
  const factory = backend === "offscreen-canvas"
    ? environment.createOffscreenCanvas === undefined
      ? defaultOffscreenCanvasFactory()
      : environment.createOffscreenCanvas
    : environment.createHtmlCanvas === undefined
      ? defaultHtmlCanvasFactory()
      : environment.createHtmlCanvas;
  return async (input) => {
    if (typeof factory !== "function") {
      fail("canvas-unavailable", { backend });
    }
    return encodeWithCanvas(input, factory);
  };
}
