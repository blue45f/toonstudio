/**
 * First local Scene Layer Lift provider slice.
 *
 * Two subject profiles share this adapter:
 *
 * - `person-character-foreground-beta-v1` (default): one person/character
 *   foreground proposal, typically backed by the MediaPipe ImageSegmenter.
 * - `general-subject-foreground-beta-v1`: one general subject (props,
 *   objects, pets, illustrated subjects) foreground proposal, backed by the
 *   product ONNX provider (U-2-Netp). This profile exists because the
 *   person-only beta could not lift non-person subjects at all; its receipts
 *   bind the general capability and the `foreground` role so provenance
 *   never claims a character the model did not look for.
 *
 * Neither profile claims background reconstruction or editable text.
 */

import { sha256HexPortable } from "../studio-sha256";
import {
  STUDIO_SCENE_LAYER_LIFT_BUDGETS,
  STUDIO_SCENE_LAYER_LIFT_CONTRACT_VERSION,
  STUDIO_SCENE_LAYER_LIFT_LOCAL_PROVIDER_RECEIPT_KIND,
  STUDIO_SCENE_LAYER_LIFT_RESULT_KIND,
  calculateStudioSceneLayerLiftProviderReceiptSha256,
  isStudioSceneLayerLiftTrustedSuccess,
  parseStudioSceneLayerLiftRequest,
  parseStudioSceneLayerLiftResult,
  type StudioSceneLayerLiftLocalProviderReceiptUnsigned,
  type StudioSceneLayerLiftRequest,
  type StudioSceneLayerLiftSha256,
  type StudioSceneLayerLiftSuccess,
} from "./studio-layer-lift-contract";
import {
  buildStudioLayerLiftForegroundDiagnostics,
  foregroundConfidence,
} from "./studio-layer-lift-local-provider-diagnostics";
import {
  prepareStudioLayerLiftMask,
  type StudioLayerLiftPreparedMask,
} from "./studio-layer-lift-mask";
import {
  type StudioLayerLiftSubjectProfile,
  subjectProfileFor,
  TEXT_ENCODER,
  type StudioLayerLiftLocalForegroundInferenceOutput,
  type StudioLayerLiftLocalForegroundInferenceEngine,
  type StudioLayerLiftLocalForegroundInferenceLoader,
  type CreateStudioLayerLiftLocalForegroundProviderOptions,
  type StudioLayerLiftLocalForegroundAnalyzeOptions,
  type StudioLayerLiftLocalForegroundProvider,
  type ApplyStudioLayerLiftLocalForegroundCorrectionInput,
  StudioLayerLiftLocalForegroundProviderError,
  type NormalizedAnalyzeOptions,
  type CanonicalModelBinding,
  providerError,
  defaultNow,
  safeElapsedMilliseconds,
  normalizeAnalyzeOptions,
  assertSupportedCapability,
  canonicalModelBinding,
  createAbortError,
  runWithDeadline,
} from "./studio-layer-lift-local-provider-contracts";

export {
  STUDIO_LAYER_LIFT_LOCAL_FOREGROUND_CAPABILITY,
  STUDIO_LAYER_LIFT_GENERAL_FOREGROUND_CAPABILITY,
  STUDIO_LAYER_LIFT_LOCAL_FOREGROUND_DEFAULT_TIMEOUT_MS,
  STUDIO_LAYER_LIFT_LOCAL_FOREGROUND_MAX_TIMEOUT_MS,
  StudioLayerLiftLocalForegroundProviderError,
} from "./studio-layer-lift-local-provider-contracts";
export type {
  StudioLayerLiftLocalForegroundSubjectKind,
  StudioLayerLiftLocalForegroundCapability,
  StudioLayerLiftLocalForegroundModelIdentity,
  StudioLayerLiftLocalForegroundInferenceInput,
  StudioLayerLiftLocalForegroundInferenceOutput,
  StudioLayerLiftLocalForegroundInferenceEngine,
  StudioLayerLiftLocalForegroundInferenceLoader,
  CreateStudioLayerLiftLocalForegroundProviderOptions,
  StudioLayerLiftLocalForegroundAnalyzeOptions,
  StudioLayerLiftLocalForegroundProvider,
  ApplyStudioLayerLiftLocalForegroundCorrectionInput,
  StudioLayerLiftLocalForegroundProviderErrorCode,
} from "./studio-layer-lift-local-provider-contracts";

function isAbortError(cause: unknown): boolean {
  return (
    cause instanceof StudioLayerLiftLocalForegroundProviderError
      ? cause.code === "aborted"
      : cause instanceof Error && cause.name === "AbortError"
  );
}

function sourceAlpha(request: StudioSceneLayerLiftRequest): Uint8Array {
  const alpha = new Uint8Array(request.source.pixelCount);
  for (let index = 0; index < alpha.length; index += 1) {
    alpha[index] = request.source.bytes[index * 4 + 3]!;
  }
  return alpha;
}

function prepareMask(
  request: StudioSceneLayerLiftRequest,
  inference: StudioLayerLiftLocalForegroundInferenceOutput,
  options: NormalizedAnalyzeOptions,
  profile: StudioLayerLiftSubjectProfile,
): StudioLayerLiftPreparedMask {
  let result: ReturnType<typeof prepareStudioLayerLiftMask>;
  try {
    result = prepareStudioLayerLiftMask({
      confidence: {
        width: inference.width,
        height: inference.height,
        confidence: inference.confidence,
      },
      sourceAlpha: {
        width: request.source.width,
        height: request.source.height,
        alpha: sourceAlpha(request),
      },
      options: {
        threshold: options.threshold,
        feather: options.feather,
      },
    });
  } catch {
    throw providerError("invalid-inference", "inference.unreadable");
  }
  if (!result.ok) {
    if (result.code === "empty-foreground") {
      throw providerError(
        "empty-foreground",
        "inference.emptyForeground",
        profile.emptyForegroundMessage,
      );
    }
    throw providerError("invalid-inference", `inference.${result.code}`);
  }
  return result.value;
}

function planeSha256(bytes: Uint8Array): StudioSceneLayerLiftSha256 {
  return `sha256:${sha256HexPortable(bytes)}`;
}

function foregroundLayerId(
  requestId: string,
  profile: StudioLayerLiftSubjectProfile,
): string {
  const readable = `${requestId}:${profile.layerIdSuffix}`;
  if (
    readable.length
      <= STUDIO_SCENE_LAYER_LIFT_BUDGETS.maximumIdentifierCharacters
  ) {
    return readable;
  }
  return `${profile.layerIdSuffix}:${sha256HexPortable(
    TEXT_ENCODER.encode(requestId),
  )}`;
}

function rawSuccess(
  request: StudioSceneLayerLiftRequest,
  prepared: StudioLayerLiftPreparedMask,
  model: CanonicalModelBinding,
  options: NormalizedAnalyzeOptions,
  durationMilliseconds: number,
  profile: StudioLayerLiftSubjectProfile,
): unknown {
  const layerId = foregroundLayerId(request.requestId, profile);
  const rgbaBytes = new Uint8Array(request.source.bytes);
  const maskBytes = new Uint8Array(request.source.pixelCount);
  for (let index = 0; index < request.source.pixelCount; index += 1) {
    rgbaBytes[index * 4 + 3] = prepared.foregroundAlpha.alpha[index]!;
    maskBytes[index] = Math.round(prepared.matte.alpha[index]! * 255);
  }
  const rgbaSha256 = planeSha256(rgbaBytes);
  const maskSha256 = planeSha256(maskBytes);
  const confidence = foregroundConfidence(prepared);
  const unsignedReceipt: StudioSceneLayerLiftLocalProviderReceiptUnsigned =
    Object.freeze({
      kind: STUDIO_SCENE_LAYER_LIFT_LOCAL_PROVIDER_RECEIPT_KIND,
      version: STUDIO_SCENE_LAYER_LIFT_CONTRACT_VERSION,
      providerId: model.providerId,
      providerVersion: model.providerVersion,
      execution: "local-device",
      networkUsed: false,
      requestId: request.requestId,
      sourceSha256: request.source.sha256,
      inputByteLength: request.source.byteLength,
      outputByteLength: rgbaBytes.byteLength + maskBytes.byteLength,
      maskByteLength: maskBytes.byteLength,
      layerCount: 1,
      durationMilliseconds,
      outcome: "success",
    });

  return {
    kind: STUDIO_SCENE_LAYER_LIFT_RESULT_KIND,
    version: STUDIO_SCENE_LAYER_LIFT_CONTRACT_VERSION,
    requestId: request.requestId,
    status: "success",
    source: {
      sourceId: request.source.sourceId,
      width: request.source.width,
      height: request.source.height,
      pixelCount: request.source.pixelCount,
      byteLength: request.source.byteLength,
      sha256: request.source.sha256,
    },
    layers: [{
      layerId,
      role: profile.layerRole,
      order: 0,
      label: profile.layerLabel,
      confidence,
      rgba: {
        width: request.source.width,
        height: request.source.height,
        pixelCount: request.source.pixelCount,
        encoding: "rgba8-srgb-straight",
        channels: 4,
        byteLength: rgbaBytes.byteLength,
        sha256: rgbaSha256,
        bytes: rgbaBytes,
      },
      mask: {
        width: request.source.width,
        height: request.source.height,
        pixelCount: request.source.pixelCount,
        encoding: "alpha8",
        channels: 1,
        byteLength: maskBytes.byteLength,
        sha256: maskSha256,
        bytes: maskBytes,
      },
    }],
    confidence,
    diagnostics: buildStudioLayerLiftForegroundDiagnostics(
      request,
      layerId,
      confidence,
      prepared,
      options,
      profile,
    ),
    receipt: {
      ...unsignedReceipt,
      receiptSha256:
        calculateStudioSceneLayerLiftProviderReceiptSha256(unsignedReceipt),
    },
  };
}

function admitSuccess(value: unknown): StudioSceneLayerLiftSuccess {
  const parsed = parseStudioSceneLayerLiftResult(value);
  if (!parsed.ok) {
    throw providerError(
      "contract-rejected",
      `${parsed.reason}:${parsed.detail}`,
    );
  }
  if (
    parsed.value.status !== "success"
    || !isStudioSceneLayerLiftTrustedSuccess(parsed.value)
  ) {
    throw providerError("contract-rejected", "result.notTrustedSuccess");
  }
  return parsed.value;
}

async function inferForeground(
  loader: StudioLayerLiftLocalForegroundInferenceLoader,
  request: StudioSceneLayerLiftRequest,
  options: NormalizedAnalyzeOptions,
  signal: AbortSignal,
  now: () => number,
  startedAt: number,
  profile: StudioLayerLiftSubjectProfile,
): Promise<StudioSceneLayerLiftSuccess> {
  let engine: StudioLayerLiftLocalForegroundInferenceEngine;
  try {
    engine = await loader(signal);
  } catch (cause) {
    if (signal.aborted || isAbortError(cause)) throw createAbortError();
    throw providerError("inference-failed", "inference.load");
  }
  if (signal.aborted) throw createAbortError();

  let model: CanonicalModelBinding;
  try {
    model = canonicalModelBinding(engine.model, options, profile);
  } catch (cause) {
    if (cause instanceof StudioLayerLiftLocalForegroundProviderError) {
      throw cause;
    }
    throw providerError("invalid-model-identity", "model.unreadable");
  }

  let inference: StudioLayerLiftLocalForegroundInferenceOutput;
  try {
    inference = await engine.infer(Object.freeze({
      width: request.source.width,
      height: request.source.height,
      pixelCount: request.source.pixelCount,
      sourceSha256: request.source.sha256,
      rgba: new Uint8Array(request.source.bytes),
      signal,
    }));
  } catch (cause) {
    if (signal.aborted || isAbortError(cause)) throw createAbortError();
    throw providerError("inference-failed", "inference.run");
  }
  if (signal.aborted) throw createAbortError();

  let prepared: StudioLayerLiftPreparedMask;
  try {
    prepared = prepareMask(request, inference, options, profile);
  } catch (cause) {
    if (cause instanceof StudioLayerLiftLocalForegroundProviderError) {
      throw cause;
    }
    throw providerError("invalid-inference", "inference.unreadable");
  }
  if (signal.aborted) throw createAbortError();

  return admitSuccess(rawSuccess(
    request,
    prepared,
    model,
    options,
    safeElapsedMilliseconds(startedAt, now()),
    profile,
  ));
}

export function createStudioLayerLiftLocalForegroundProvider(
  createOptions: CreateStudioLayerLiftLocalForegroundProviderOptions,
): StudioLayerLiftLocalForegroundProvider {
  if (
    typeof createOptions !== "object"
    || createOptions === null
    || typeof createOptions.loadInference !== "function"
  ) {
    throw new TypeError("A local foreground inference loader is required.");
  }
  const loadInference = createOptions.loadInference;
  const now = createOptions.now ?? defaultNow;
  const profile = subjectProfileFor(createOptions.subjectKind);

  return Object.freeze({
    capability: profile.capability,
    async analyze(
      requestInput: unknown,
      analyzeOptions: StudioLayerLiftLocalForegroundAnalyzeOptions = {},
    ): Promise<StudioSceneLayerLiftSuccess> {
      if (analyzeOptions.signal?.aborted) throw createAbortError();
      const options = normalizeAnalyzeOptions(analyzeOptions);
      const parsedRequest = parseStudioSceneLayerLiftRequest(requestInput);
      if (!parsedRequest.ok) {
        throw providerError(
          "invalid-request",
          `${parsedRequest.reason}:${parsedRequest.detail}`,
        );
      }
      assertSupportedCapability(parsedRequest.value, profile);
      const startedAt = now();
      return runWithDeadline(
        (signal) => inferForeground(
          loadInference,
          parsedRequest.value,
          options,
          signal,
          now,
          startedAt,
          profile,
        ),
        analyzeOptions.signal,
        options.timeoutMs,
      );
    },
  });
}

/**
 * Re-admits a user-corrected alpha8 foreground mask as a new local provider
 * snapshot. The original model result stays immutable; composition receipts
 * can therefore bind to the exact mask the artist approved.
 */
export function applyStudioLayerLiftLocalForegroundCorrection(
  input: ApplyStudioLayerLiftLocalForegroundCorrectionInput,
): StudioSceneLayerLiftSuccess {
  const request = parseStudioSceneLayerLiftRequest(input.request);
  const parsedResult = parseStudioSceneLayerLiftResult(input.providerResult);
  if (
    !request.ok
    || !parsedResult.ok
    || parsedResult.value.status !== "success"
    || !isStudioSceneLayerLiftTrustedSuccess(parsedResult.value)
  ) {
    throw providerError("contract-rejected", "correction.authority");
  }
  const previous = parsedResult.value;
  if (
    previous.requestId !== request.value.requestId
    || previous.source.sourceId !== request.value.source.sourceId
    || previous.source.sha256 !== request.value.source.sha256
    || previous.layers.length !== 1
  ) {
    throw providerError("contract-rejected", "correction.binding");
  }
  if (
    !(input.mask instanceof Uint8Array)
    || input.mask instanceof Uint8ClampedArray
    || !(input.mask.buffer instanceof ArrayBuffer)
    || input.mask.byteOffset !== 0
    || input.mask.byteLength !== input.mask.buffer.byteLength
    || input.mask.byteLength !== request.value.source.pixelCount
  ) {
    throw providerError("invalid-inference", "correction.mask");
  }

  const maskBytes = new Uint8Array(input.mask);
  if (!maskBytes.some((value) => value > 0)) {
    throw providerError("empty-foreground", "correction.emptyForeground");
  }
  const rgbaBytes = new Uint8Array(request.value.source.bytes);
  for (let index = 0; index < maskBytes.length; index += 1) {
    rgbaBytes[index * 4 + 3] = Math.round(
      rgbaBytes[index * 4 + 3]! * maskBytes[index]! / 255,
    );
  }
  const previousLayer = previous.layers[0]!;
  const rgbaSha256 = planeSha256(rgbaBytes);
  const maskSha256 = planeSha256(maskBytes);
  const correctionConfigurationSha256 = sha256HexPortable(
    TEXT_ENCODER.encode(JSON.stringify([
      previous.receipt.providerId,
      previous.receipt.providerVersion,
      previous.receipt.receiptSha256,
      maskSha256,
      "user-mask-correction-v1",
    ])),
  );
  const unsignedReceipt: StudioSceneLayerLiftLocalProviderReceiptUnsigned =
    Object.freeze({
      kind: STUDIO_SCENE_LAYER_LIFT_LOCAL_PROVIDER_RECEIPT_KIND,
      version: STUDIO_SCENE_LAYER_LIFT_CONTRACT_VERSION,
      providerId: previous.receipt.providerId,
      providerVersion: `manual.${correctionConfigurationSha256.slice(0, 32)}`,
      execution: "local-device",
      networkUsed: false,
      requestId: request.value.requestId,
      sourceSha256: request.value.source.sha256,
      inputByteLength: request.value.source.byteLength,
      outputByteLength: rgbaBytes.byteLength + maskBytes.byteLength,
      maskByteLength: maskBytes.byteLength,
      layerCount: 1,
      durationMilliseconds: previous.receipt.durationMilliseconds,
      outcome: "success",
    });

  return admitSuccess({
    kind: STUDIO_SCENE_LAYER_LIFT_RESULT_KIND,
    version: STUDIO_SCENE_LAYER_LIFT_CONTRACT_VERSION,
    requestId: request.value.requestId,
    status: "success",
    source: {
      sourceId: request.value.source.sourceId,
      width: request.value.source.width,
      height: request.value.source.height,
      pixelCount: request.value.source.pixelCount,
      byteLength: request.value.source.byteLength,
      sha256: request.value.source.sha256,
    },
    layers: [{
      ...previousLayer,
      rgba: {
        ...previousLayer.rgba,
        sha256: rgbaSha256,
        bytes: rgbaBytes,
      },
      mask: {
        ...previousLayer.mask,
        sha256: maskSha256,
        bytes: maskBytes,
      },
    }],
    confidence: previous.confidence,
    diagnostics: previous.diagnostics,
    receipt: {
      ...unsignedReceipt,
      receiptSha256:
        calculateStudioSceneLayerLiftProviderReceiptSha256(unsignedReceipt),
    },
  });
}
