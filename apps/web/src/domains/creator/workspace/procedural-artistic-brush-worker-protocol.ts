import {
  STUDIO_PROCEDURAL_ARTISTIC_BRUSH_LIMITS,
  STUDIO_PROCEDURAL_ARTISTIC_BRUSH_PROVIDER_REVISION,
  estimateStudioProceduralArtisticBrushRasterMemory,
  type StudioProceduralArtisticBrushArtifact,
  type StudioProceduralArtisticBrushFailureReason,
  type StudioProceduralArtisticBrushReceipt,
  type StudioProceduralArtisticBrushResult,
} from "./procedural-artistic-brush-provider";
import {
  STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION,
  STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_TECHNIQUES,
  type StudioProceduralArtisticBrushWorkerTechnique,
  type StudioProceduralArtisticBrushWorkerRequest,
  type StudioProceduralArtisticBrushWorkerRenderMessage,
  type StudioProceduralArtisticBrushWorkerCapabilityProbe,
  type StudioProceduralArtisticBrushWorkerResultMessage,
  type StudioProceduralArtisticBrushWorkerOutboundMessage,
  REQUEST_KEYS,
  PLAN_KEYS,
  ARTIFACT_KEYS,
  RECEIPT_KEYS,
  HASH_PATTERN,
  FAILURE_REASONS,
  CAPABILITIES,
  plainRecord,
  exactKeys,
  positiveInteger,
  finite,
  uint32,
  safeIdentifier,
  boundedDetail,
  snapshotSamples,
  snapshotParameters,
  validTechniqueParameters,
  expectedFillPresetId,
  techniqueCapability,
} from "./procedural-artistic-brush-worker-validators";

export {
  STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION,
  STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_TECHNIQUES,
} from "./procedural-artistic-brush-worker-validators";
export type {
  StudioProceduralArtisticBrushWorkerTechnique,
  StudioProceduralArtisticBrushWorkerRequest,
  StudioProceduralArtisticBrushWorkerRenderMessage,
  StudioProceduralArtisticBrushWorkerCapabilityProbe,
  StudioProceduralArtisticBrushWorkerReadyMessage,
  StudioProceduralArtisticBrushWorkerUnavailableReason,
  StudioProceduralArtisticBrushWorkerUnavailableMessage,
  StudioProceduralArtisticBrushWorkerResultMessage,
  StudioProceduralArtisticBrushWorkerExecutionFailureReason,
  StudioProceduralArtisticBrushWorkerFailureMessage,
  StudioProceduralArtisticBrushWorkerOutboundMessage,
} from "./procedural-artistic-brush-worker-validators";

function snapshotRequest(
  value: unknown,
): StudioProceduralArtisticBrushWorkerRequest | null {
  if (!exactKeys(value, REQUEST_KEYS)) return null;
  const {
    kind,
    version,
    requestSequence,
    engineEpoch,
    strokeId,
    stage,
    seed,
    width,
    height,
    pixelRatio,
    plan,
  } = value;
  if (
    kind !== "studio-procedural-artistic-brush/request"
    || version !== STUDIO_PROCEDURAL_ARTISTIC_BRUSH_PROVIDER_REVISION
    || !positiveInteger(requestSequence)
    || !positiveInteger(engineEpoch)
    || !safeIdentifier(
      strokeId,
      STUDIO_PROCEDURAL_ARTISTIC_BRUSH_LIMITS.maxPresetIdCodeUnits,
    )
    || stage !== "settled"
    || !uint32(seed)
    || estimateStudioProceduralArtisticBrushRasterMemory(
      width,
      height,
    ) === null
    || !finite(pixelRatio)
    || pixelRatio <= 0
    || pixelRatio > 16
    || !exactKeys(plan, PLAN_KEYS)
  ) return null;
  const { technique, presetId, samples, parameters } = plan;
  if (
    typeof technique !== "string"
    || !STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_TECHNIQUES.includes(
      technique as StudioProceduralArtisticBrushWorkerTechnique,
    )
    || !safeIdentifier(
      presetId,
      STUDIO_PROCEDURAL_ARTISTIC_BRUSH_LIMITS.maxPresetIdCodeUnits,
    )
  ) return null;
  const normalizedTechnique =
    technique as StudioProceduralArtisticBrushWorkerTechnique;
  const normalizedSamples = snapshotSamples(samples);
  const normalizedParameters = snapshotParameters(parameters);
  const fillPresetId = expectedFillPresetId(normalizedTechnique);
  if (
    !normalizedSamples
    || !normalizedParameters
    || !validTechniqueParameters(
      normalizedTechnique,
      normalizedParameters,
    )
    || (
      fillPresetId !== null
      && presetId !== fillPresetId
    )
    || estimateStudioProceduralArtisticBrushRasterMemory(
      width,
      height,
      normalizedTechnique,
    ) === null
  ) return null;
  return Object.freeze({
    kind: "studio-procedural-artistic-brush/request",
    version: STUDIO_PROCEDURAL_ARTISTIC_BRUSH_PROVIDER_REVISION,
    requestSequence,
    engineEpoch,
    strokeId,
    stage: "settled",
    seed,
    width: width as number,
    height: height as number,
    pixelRatio,
    plan: Object.freeze({
      technique: normalizedTechnique,
      presetId,
      samples: normalizedSamples,
      parameters: normalizedParameters,
    }),
  });
}

export function snapshotStudioProceduralArtisticBrushWorkerRenderMessage(
  value: unknown,
): StudioProceduralArtisticBrushWorkerRenderMessage | null {
  if (
    !exactKeys(value, ["type", "version", "requestId", "request"])
    || value.type !== "studio-procedural-artistic-brush/render"
    || value.version
      !== STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION
    || !positiveInteger(value.requestId)
  ) return null;
  const request = snapshotRequest(value.request);
  if (!request) return null;
  return Object.freeze({
    type: "studio-procedural-artistic-brush/render",
    version: STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION,
    requestId: value.requestId,
    request,
  });
}

function snapshotCapabilities(
  value: unknown,
): readonly StudioProceduralArtisticBrushReceipt["capabilitiesUsed"][number][]
  | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const output: StudioProceduralArtisticBrushReceipt[
    "capabilitiesUsed"
  ][number][] = [];
  const seen = new Set<string>();
  for (const candidate of value) {
    if (
      typeof candidate !== "string"
      || !CAPABILITIES.has(
        candidate as StudioProceduralArtisticBrushReceipt[
          "capabilitiesUsed"
        ][number],
      )
      || seen.has(candidate)
    ) return null;
    seen.add(candidate);
    output.push(candidate as StudioProceduralArtisticBrushReceipt[
      "capabilitiesUsed"
    ][number]);
  }
  return Object.freeze(output);
}

function snapshotReceipt(
  value: unknown,
): StudioProceduralArtisticBrushReceipt | null {
  if (!exactKeys(value, RECEIPT_KEYS)) return null;
  const capabilitiesUsed = snapshotCapabilities(value.capabilitiesUsed);
  const technique =
    typeof value.technique === "string"
    && STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_TECHNIQUES.includes(
      value.technique as StudioProceduralArtisticBrushWorkerTechnique,
    )
      ? value.technique as StudioProceduralArtisticBrushWorkerTechnique
      : null;
  if (
    value.kind !== "studio-procedural-artistic-brush/receipt"
    || value.version !== STUDIO_PROCEDURAL_ARTISTIC_BRUSH_PROVIDER_REVISION
    || !positiveInteger(value.requestSequence)
    || !positiveInteger(value.engineEpoch)
    || !safeIdentifier(
      value.strokeId,
      STUDIO_PROCEDURAL_ARTISTIC_BRUSH_LIMITS.maxPresetIdCodeUnits,
    )
    || !uint32(value.seed)
    || technique === null
    || !safeIdentifier(
      value.presetId,
      STUDIO_PROCEDURAL_ARTISTIC_BRUSH_LIMITS.maxPresetIdCodeUnits,
    )
    || !positiveInteger(value.width)
    || !positiveInteger(value.height)
    || !positiveInteger(value.outputBytes)
    || typeof value.inputFingerprint !== "string"
    || !HASH_PATTERN.test(value.inputFingerprint)
    || typeof value.pixelHash !== "string"
    || !HASH_PATTERN.test(value.pixelHash)
    || typeof value.replayFingerprint !== "string"
    || !HASH_PATTERN.test(value.replayFingerprint)
    || !exactKeys(value.adapter, ["id", "version", "compatibility"])
    || value.adapter.id !== "p5-brush-standalone-worker"
    || !safeIdentifier(
      value.adapter.version,
      STUDIO_PROCEDURAL_ARTISTIC_BRUSH_LIMITS.maxPresetIdCodeUnits,
    )
    || value.adapter.compatibility !== "p5.brush/standalone"
    || !exactKeys(
      value.execution,
      [
        "stage",
        "locality",
        "surface",
        "backend",
        "mainThreadFallback",
      ],
    )
    || value.execution.stage !== "settled"
    || value.execution.locality !== "dedicated-worker"
    || value.execution.surface !== "offscreen-canvas-webgl2"
    || value.execution.backend !== "webgl2"
    || value.execution.mainThreadFallback !== false
    || !exactKeys(
      value.authority,
      ["mainScene", "document", "history", "persistence", "output"],
    )
    || value.authority.mainScene !== false
    || value.authority.document !== false
    || value.authority.history !== false
    || value.authority.persistence !== false
    || value.authority.output !== "settled-raster-suggestion"
    || !capabilitiesUsed
    || !capabilitiesUsed.includes(techniqueCapability(technique))
    || (
      expectedFillPresetId(technique) !== null
      && value.presetId !== expectedFillPresetId(technique)
    )
    || value.complete !== true
  ) return null;
  return Object.freeze({
    kind: "studio-procedural-artistic-brush/receipt",
    version: STUDIO_PROCEDURAL_ARTISTIC_BRUSH_PROVIDER_REVISION,
    requestSequence: value.requestSequence,
    engineEpoch: value.engineEpoch,
    strokeId: value.strokeId,
    seed: value.seed,
    technique,
    presetId: value.presetId,
    width: value.width,
    height: value.height,
    outputBytes: value.outputBytes,
    inputFingerprint:
      value.inputFingerprint as `sha256:${string}`,
    pixelHash: value.pixelHash as `sha256:${string}`,
    replayFingerprint:
      value.replayFingerprint as `sha256:${string}`,
    adapter: Object.freeze({
      id: "p5-brush-standalone-worker",
      version: value.adapter.version,
      compatibility: "p5.brush/standalone",
    }),
    execution: Object.freeze({
      stage: "settled",
      locality: "dedicated-worker",
      surface: "offscreen-canvas-webgl2",
      backend: "webgl2",
      mainThreadFallback: false,
    }),
    authority: Object.freeze({
      mainScene: false,
      document: false,
      history: false,
      persistence: false,
      output: "settled-raster-suggestion",
    }),
    capabilitiesUsed,
    complete: true,
  });
}

function snapshotArtifact(
  value: unknown,
): StudioProceduralArtisticBrushArtifact | null {
  if (
    !exactKeys(value, ARTIFACT_KEYS)
    || value.kind !== "studio-procedural-artistic-brush/artifact"
    || value.version !== STUDIO_PROCEDURAL_ARTISTIC_BRUSH_PROVIDER_REVISION
    || !positiveInteger(value.width)
    || !positiveInteger(value.height)
    || value.encoding !== "rgba8-unorm"
    || value.colorSpace !== "srgb"
    || value.alpha !== "straight"
    || !(value.pixels instanceof Uint8ClampedArray)
    || value.pixels.byteOffset !== 0
    || value.pixels.byteLength !== value.pixels.buffer.byteLength
  ) return null;
  const receipt = snapshotReceipt(value.receipt);
  const expected = receipt
    ? estimateStudioProceduralArtisticBrushRasterMemory(
        value.width,
        value.height,
        receipt.technique,
      )
    : null;
  if (
    !expected
    || value.pixels.byteLength !== expected.outputBytes
    || !receipt
    || receipt.width !== value.width
    || receipt.height !== value.height
    || receipt.outputBytes !== value.pixels.byteLength
  ) return null;
  return Object.freeze({
    kind: "studio-procedural-artistic-brush/artifact",
    version: STUDIO_PROCEDURAL_ARTISTIC_BRUSH_PROVIDER_REVISION,
    width: value.width,
    height: value.height,
    encoding: "rgba8-unorm",
    colorSpace: "srgb",
    alpha: "straight",
    pixels: value.pixels,
    receipt,
  });
}

function snapshotResult(
  value: unknown,
): StudioProceduralArtisticBrushResult | null {
  if (!plainRecord(value) || value.consumed !== false) return null;
  if (value.status === "rejected") {
    if (
      !exactKeys(value, ["status", "consumed", "reason", "detail"])
      || typeof value.reason !== "string"
      || !FAILURE_REASONS.has(
        value.reason as StudioProceduralArtisticBrushFailureReason,
      )
      || !boundedDetail(value.detail)
    ) return null;
    return Object.freeze({
      status: "rejected",
      consumed: false,
      reason: value.reason as StudioProceduralArtisticBrushFailureReason,
      detail: value.detail,
    });
  }
  if (
    value.status !== "completed"
    || !exactKeys(value, ["status", "consumed", "artifact"])
  ) return null;
  const artifact = snapshotArtifact(value.artifact);
  if (!artifact) return null;
  return Object.freeze({
    status: "completed",
    consumed: false,
    artifact,
  });
}

function snapshotProbe(
  value: unknown,
): StudioProceduralArtisticBrushWorkerCapabilityProbe | null {
  if (
    !exactKeys(
      value,
      [
        "workerScope",
        "dedicatedWorker",
        "offscreenCanvas",
        "webgl2",
        "privateSurface",
        "mainThreadFallback",
        "webglVersion",
      ],
    )
    || value.workerScope !== "DedicatedWorkerGlobalScope"
    || value.dedicatedWorker !== true
    || value.offscreenCanvas !== true
    || value.webgl2 !== true
    || value.privateSurface !== true
    || value.mainThreadFallback !== false
    || typeof value.webglVersion !== "string"
    || value.webglVersion.length === 0
    || value.webglVersion.length > 160
  ) return null;
  return Object.freeze({
    workerScope: "DedicatedWorkerGlobalScope",
    dedicatedWorker: true,
    offscreenCanvas: true,
    webgl2: true,
    privateSurface: true,
    mainThreadFallback: false,
    webglVersion: value.webglVersion,
  });
}

export function snapshotStudioProceduralArtisticBrushWorkerOutboundMessage(
  value: unknown,
): StudioProceduralArtisticBrushWorkerOutboundMessage | null {
  if (
    !plainRecord(value)
    || value.version
      !== STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION
  ) return null;
  if (value.type === "studio-procedural-artistic-brush/ready") {
    if (!exactKeys(value, ["type", "version", "probe"])) return null;
    const probe = snapshotProbe(value.probe);
    return probe
      ? Object.freeze({
          type: "studio-procedural-artistic-brush/ready",
          version:
            STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION,
          probe,
        })
      : null;
  }
  if (value.type === "studio-procedural-artistic-brush/unavailable") {
    if (
      !exactKeys(value, ["type", "version", "reason", "detail"])
      || (
        value.reason !== "dedicated-worker-unavailable"
        && value.reason !== "offscreen-canvas-unavailable"
        && value.reason !== "webgl2-unavailable"
      )
      || !boundedDetail(value.detail)
    ) return null;
    return Object.freeze({
      type: "studio-procedural-artistic-brush/unavailable",
      version: STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION,
      reason: value.reason,
      detail: value.detail,
    });
  }
  if (value.type === "studio-procedural-artistic-brush/failure") {
    if (
      !exactKeys(
        value,
        ["type", "version", "requestId", "reason", "detail"],
      )
      || (
        value.requestId !== null
        && !positiveInteger(value.requestId)
      )
      || (
        value.reason !== "invalid-message"
        && value.reason !== "provider-creation-failed"
        && value.reason !== "execution-failed"
      )
      || !boundedDetail(value.detail)
    ) return null;
    return Object.freeze({
      type: "studio-procedural-artistic-brush/failure",
      version: STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION,
      requestId: value.requestId,
      reason: value.reason,
      detail: value.detail,
    });
  }
  if (
    value.type !== "studio-procedural-artistic-brush/result"
    || !exactKeys(
      value,
      [
        "type",
        "version",
        "requestId",
        "requestSequence",
        "engineEpoch",
        "result",
      ],
    )
    || !positiveInteger(value.requestId)
    || !positiveInteger(value.requestSequence)
    || !positiveInteger(value.engineEpoch)
  ) return null;
  const result = snapshotResult(value.result);
  if (!result) return null;
  return Object.freeze({
    type: "studio-procedural-artistic-brush/result",
    version: STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION,
    requestId: value.requestId,
    requestSequence: value.requestSequence,
    engineEpoch: value.engineEpoch,
    result,
  });
}

export function studioProceduralArtisticBrushWorkerResultTransfers(
  message: StudioProceduralArtisticBrushWorkerResultMessage,
): Transferable[] {
  if (message.result.status !== "completed") return [];
  const { pixels } = message.result.artifact;
  if (
    !(pixels.buffer instanceof ArrayBuffer)
    || pixels.byteOffset !== 0
    || pixels.byteLength !== pixels.buffer.byteLength
  ) return [];
  return [pixels.buffer];
}
