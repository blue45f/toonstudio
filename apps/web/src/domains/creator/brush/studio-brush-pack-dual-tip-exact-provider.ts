/**
 * Upper brush-pack provider boundary for exact dual-tip execution.
 *
 * The CPU f32 oracle may plan and validate the packed deposition stream, but it has no pixel or
 * save authority in this WebGPU-selected provider. CPU pixel execution is exposed through a
 * separate API that callers must select before work begins. Version 1 independent-mask plans are
 * intentionally absent from this product route.
 */

import {
  STUDIO_BRUSH_PACK_DUAL_TIP_CPU_REFERENCE_EVIDENCE_VERSION,
  STUDIO_BRUSH_PACK_DUAL_TIP_EXACT_PROVIDER_VERSION,
  STUDIO_BRUSH_PACK_DUAL_TIP_EXACT_REPLAY_VERSION,
  STUDIO_BRUSH_PACK_DUAL_TIP_EXPLICIT_CPU_RECEIPT_VERSION,
  decodeReplayAsset,
  exactReplay,
  parseStudioBrushPackDualTipExactReplay,
  positiveSafeInteger,
  referenceEvidence,
  serializeStudioBrushPackDualTipExactReplay,
  validExecution,
  validOracleArtifact,
  type StudioBrushPackDualTipCpuReferenceEvidence,
  type StudioBrushPackDualTipExactExecution,
  type StudioBrushPackDualTipExactReplay,
  type StudioBrushPackDualTipExactReplayAsset,
} from "./studio-brush-pack-dual-tip-replay";
import {
  materializeStudioBrushPackDualTipR8,
  renderStudioBrushPackDualTipIfConfigured,
} from "./studio-brush-pack-runtime";

import type {
  StudioBrushPackDualTipRenderInput,
  StudioBrushPackSelection,
} from "./studio-brush-pack-runtime";
import type {
  StudioDualTipArtifact,
  StudioDualTipPackedCommands,
  StudioDualTipReceipt,
} from "../workspace/dual-brush-tip-engine";
import type {
  StudioDynamicDualTipExactPlanV2,
  StudioDynamicDualTipExactR8AssetInputV2,
  StudioDynamicDualTipExactWebGpuExecutionResultV2,
  StudioDynamicDualTipExactWebGpuReceiptV2,
  StudioDynamicDualTipExactWebGpuRuntimeV2,
} from "../workspace/dynamic-dual-tip-webgpu-runtime-creator";

export {
  STUDIO_BRUSH_PACK_DUAL_TIP_CPU_REFERENCE_EVIDENCE_VERSION,
  STUDIO_BRUSH_PACK_DUAL_TIP_EXACT_PROVIDER_VERSION,
  STUDIO_BRUSH_PACK_DUAL_TIP_EXACT_REPLAY_VERSION,
  STUDIO_BRUSH_PACK_DUAL_TIP_EXPLICIT_CPU_RECEIPT_VERSION,
  parseStudioBrushPackDualTipExactReplay,
  serializeStudioBrushPackDualTipExactReplay,
};
export type {
  StudioBrushPackDualTipCpuReferenceEvidence,
  StudioBrushPackDualTipExactExecution,
  StudioBrushPackDualTipExactReplay,
  StudioBrushPackDualTipExactReplayAsset,
};

type ExactRuntimeModule = typeof import("../workspace/dynamic-dual-tip-webgpu-runtime-creator");

export interface StudioBrushPackDualTipExactProviderOptions {
  readonly device: GPUDevice | null;
  readonly width: number;
  readonly height: number;
  readonly initialDeviceEpoch?: number;
  readonly maximumDepositions?: number;
  readonly maximumResidentAssetBytes?: number;
  readonly ownsDevice?: boolean;
  readonly moduleLoader?: () => Promise<ExactRuntimeModule>;
}

export type StudioBrushPackDualTipExactUnavailableReason =
  | "webgpu-unavailable"
  | "module-load-failed"
  | "runtime-initialization-failed"
  | "unsupported-plan"
  | "resident-asset-budget"
  | "request-limit"
  | "device-lost"
  | "provider-failed"
  | "disposed";

export interface StudioBrushPackDualTipExplicitCpuReceipt {
  readonly kind: "studio-brush-pack-dual-tip-explicit-cpu-receipt";
  readonly version: typeof STUDIO_BRUSH_PACK_DUAL_TIP_EXPLICIT_CPU_RECEIPT_VERSION;
  readonly providerVersion: typeof STUDIO_BRUSH_PACK_DUAL_TIP_EXACT_PROVIDER_VERSION;
  readonly executionRoute: "cpu-f32-oracle-explicit";
  readonly providerSelection: "explicit-before-execution";
  readonly authority: "cpu-f32-oracle";
  readonly cpuReceipt: StudioDualTipReceipt;
  readonly complete: true;
}

export type StudioBrushPackDualTipExplicitCpuResult =
  | Readonly<{ status: "not-configured" }>
  | Readonly<{ status: "rejected"; reason: "cpu-oracle-rejected" }>
  | Readonly<{
      status: "cpu-explicit";
      artifact: StudioDualTipArtifact;
      receipt: StudioBrushPackDualTipExplicitCpuReceipt;
    }>;

export interface StudioBrushPackDualTipExactCompletionReceipt {
  readonly kind: "studio-brush-pack-dual-tip-exact-completion-receipt";
  readonly version: typeof STUDIO_BRUSH_PACK_DUAL_TIP_EXACT_PROVIDER_VERSION;
  readonly executionRoute: "webgpu-exact-packed-deposition-v2";
  readonly gpu: StudioDynamicDualTipExactWebGpuReceiptV2;
  /** QA/reference evidence only. It cannot authorize pixels, save output, or recovery. */
  readonly cpuReferenceEvidence: StudioBrushPackDualTipCpuReferenceEvidence;
  readonly replayFingerprint: `sha256:${string}`;
  readonly complete: true;
}

export type StudioBrushPackDualTipExactProviderResult =
  | Readonly<{ status: "not-configured" }>
  | Readonly<{
      status: "rejected";
      reason: "invalid-execution" | "cpu-oracle-rejected" | "invalid-replay";
    }>
  | Readonly<{ status: "cancelled" }>
  | Readonly<{
      status: "webgpu-exact";
      plan: StudioDynamicDualTipExactPlanV2;
      replay: StudioBrushPackDualTipExactReplay;
      receipt: StudioBrushPackDualTipExactCompletionReceipt;
    }>
  | Readonly<{
      status: "unavailable";
      reason: StudioBrushPackDualTipExactUnavailableReason;
      referenceEvidence: StudioBrushPackDualTipCpuReferenceEvidence;
    }>;

export type StudioBrushPackDualTipExactProviderCreationResult =
  | Readonly<{
      status: "ready";
      provider: StudioBrushPackDualTipExactProvider;
      webGpu: "ready";
    }>
  | Readonly<{
      status: "unavailable";
      reason:
        | "webgpu-unavailable"
        | "module-load-failed"
        | "runtime-initialization-failed";
    }>
  | Readonly<{ status: "rejected"; reason: "invalid-options" }>;

/** Explicit CPU provider API. Callers must choose this route before the operation begins. */
export function executeStudioBrushPackDualTipWithExplicitCpuProvider(
  selection: StudioBrushPackSelection,
  input: StudioBrushPackDualTipRenderInput,
): StudioBrushPackDualTipExplicitCpuResult {
  const cpu = renderStudioBrushPackDualTipIfConfigured(selection, input);
  if (cpu === null) return Object.freeze({ status: "not-configured" });
  if (!cpu.ok) {
    return Object.freeze({ status: "rejected", reason: "cpu-oracle-rejected" });
  }
  return Object.freeze({
    status: "cpu-explicit",
    artifact: cpu.artifact,
    receipt: Object.freeze({
      kind: "studio-brush-pack-dual-tip-explicit-cpu-receipt",
      version: STUDIO_BRUSH_PACK_DUAL_TIP_EXPLICIT_CPU_RECEIPT_VERSION,
      providerVersion: STUDIO_BRUSH_PACK_DUAL_TIP_EXACT_PROVIDER_VERSION,
      executionRoute: "cpu-f32-oracle-explicit",
      providerSelection: "explicit-before-execution",
      authority: "cpu-f32-oracle",
      cpuReceipt: cpu.artifact.receipt,
      complete: true,
    }),
  });
}

export class StudioBrushPackDualTipExactProvider {
  readonly #width: number;
  readonly #height: number;
  readonly #module: ExactRuntimeModule;
  readonly #runtime: StudioDynamicDualTipExactWebGpuRuntimeV2;
  #unavailableReason: StudioBrushPackDualTipExactUnavailableReason = "provider-failed";
  #gpuEnabled = true;
  #disposed = false;

  public constructor(
    width: number,
    height: number,
    module: ExactRuntimeModule,
    runtime: StudioDynamicDualTipExactWebGpuRuntimeV2,
  ) {
    this.#width = width;
    this.#height = height;
    this.#module = module;
    this.#runtime = runtime;
  }

  public async execute(
    selection: StudioBrushPackSelection,
    input: StudioBrushPackDualTipRenderInput,
    execution: StudioBrushPackDualTipExactExecution,
    signal?: AbortSignal,
  ): Promise<StudioBrushPackDualTipExactProviderResult> {
    if (!validExecution(execution)) {
      return Object.freeze({ status: "rejected", reason: "invalid-execution" });
    }
    const cpu = renderStudioBrushPackDualTipIfConfigured(selection, input);
    if (cpu === null) return Object.freeze({ status: "not-configured" });
    if (!cpu.ok) {
      return Object.freeze({ status: "rejected", reason: "cpu-oracle-rejected" });
    }
    if (!validOracleArtifact(cpu.artifact, cpu.artifact.commands)) {
      return Object.freeze({ status: "rejected", reason: "cpu-oracle-rejected" });
    }
    const materialized = materializeStudioBrushPackDualTipR8(selection);
    if (!materialized) {
      return Object.freeze({ status: "rejected", reason: "cpu-oracle-rejected" });
    }
    if (signal?.aborted) return Object.freeze({ status: "cancelled" });
    const evidence = referenceEvidence(execution, cpu.artifact);
    if (
      cpu.artifact.width !== this.#width
      || cpu.artifact.height !== this.#height
    ) {
      return this.#unavailable(
        "unsupported-plan",
        evidence,
      );
    }
    return this.#executePrepared(
      execution,
      cpu.artifact.commands,
      evidence,
      materialized.primary,
      materialized.secondary,
      signal,
    );
  }

  public async replay(
    value: unknown,
    request: Readonly<{ requestSequence: number; deviceEpoch: number }>,
    signal?: AbortSignal,
  ): Promise<StudioBrushPackDualTipExactProviderResult> {
    const replay = parseStudioBrushPackDualTipExactReplay(value);
    if (
      !replay
      || !positiveSafeInteger(request?.requestSequence)
      || !positiveSafeInteger(request?.deviceEpoch)
    ) return Object.freeze({ status: "rejected", reason: "invalid-replay" });
    const primary = decodeReplayAsset(replay.primaryAsset)!;
    const secondary = decodeReplayAsset(replay.secondaryAsset)!;
    const execution: StudioBrushPackDualTipExactExecution = {
      mode: replay.mode,
      requestSequence: request.requestSequence,
      deviceEpoch: request.deviceEpoch,
      strokeId: replay.strokeId,
      commandSequence: replay.commandSequence,
      porterDuff: replay.porterDuff,
    };
    if (
      replay.cpuReferenceEvidence.width !== this.#width
      || replay.cpuReferenceEvidence.height !== this.#height
    ) {
      return this.#unavailable(
        "unsupported-plan",
        replay.cpuReferenceEvidence,
      );
    }
    return this.#executePrepared(
      execution,
      replay.commands,
      replay.cpuReferenceEvidence,
      primary,
      secondary,
      signal,
      replay.exactPlanFingerprint,
    );
  }

  async #executePrepared(
    execution: StudioBrushPackDualTipExactExecution,
    commands: StudioDualTipPackedCommands,
    evidence: StudioBrushPackDualTipCpuReferenceEvidence,
    primaryAsset: StudioDynamicDualTipExactR8AssetInputV2,
    secondaryAsset: StudioDynamicDualTipExactR8AssetInputV2,
    signal?: AbortSignal,
    expectedFingerprint?: `sha256:${string}`,
  ): Promise<StudioBrushPackDualTipExactProviderResult> {
    if (!this.#gpuEnabled || this.#disposed) {
      return this.#unavailable(
        this.#disposed ? "disposed" : this.#unavailableReason,
        evidence,
      );
    }
    const planResult = this.#module
      .buildStudioDynamicDualTipExactPlanV2FromPackedCommands({
        mode: execution.mode,
        strokeId: execution.strokeId,
        commandSequence: execution.commandSequence,
        primaryAsset,
        secondaryAsset,
        commands,
        porterDuff: execution.porterDuff ?? "source-over",
      });
    if (
      planResult.status !== "ready"
      || (
        expectedFingerprint !== undefined
        && planResult.plan.fingerprint !== expectedFingerprint
      )
    ) {
      return this.#unavailable(
        "unsupported-plan",
        evidence,
      );
    }
    const replay = exactReplay(
      execution,
      primaryAsset,
      secondaryAsset,
      commands,
      evidence,
      planResult.plan,
    );
    let result: StudioDynamicDualTipExactWebGpuExecutionResultV2;
    try {
      result = await this.#runtime.execute({
        requestSequence: execution.requestSequence,
        deviceEpoch: execution.deviceEpoch,
        plan: planResult.plan,
      }, signal);
    } catch {
      this.#unavailableReason = "provider-failed";
      this.#gpuEnabled = false;
      return this.#unavailable("provider-failed", evidence);
    }
    if (result.status === "cancelled") {
      return Object.freeze({ status: "cancelled" });
    }
    if (result.status === "completed") {
      return Object.freeze({
        status: "webgpu-exact",
        plan: planResult.plan,
        replay,
        receipt: Object.freeze({
          kind: "studio-brush-pack-dual-tip-exact-completion-receipt",
          version: STUDIO_BRUSH_PACK_DUAL_TIP_EXACT_PROVIDER_VERSION,
          executionRoute: "webgpu-exact-packed-deposition-v2",
          gpu: result.receipt,
          cpuReferenceEvidence: evidence,
          replayFingerprint: planResult.plan.fingerprint,
          complete: true,
        }),
      });
    }
    let reason: StudioBrushPackDualTipExactUnavailableReason = "provider-failed";
    if (result.status === "device-lost") {
      reason = "device-lost";
    } else if (
      result.status === "rejected"
      && result.reason === "resident-asset-budget"
    ) {
      reason = "resident-asset-budget";
    } else if (
      result.status === "rejected"
      && result.reason === "request-limit"
    ) {
      reason = "request-limit";
    } else if (
      result.status === "rejected"
      && result.reason === "device-epoch"
    ) {
      reason = "device-lost";
    } else if (result.status === "disposed") {
      reason = "disposed";
    }
    if (
      reason === "device-lost"
      || reason === "provider-failed"
      || reason === "disposed"
    ) {
      this.#unavailableReason = reason;
      this.#gpuEnabled = false;
    }
    return this.#unavailable(reason, evidence);
  }

  #unavailable(
    reason: StudioBrushPackDualTipExactUnavailableReason,
    referenceEvidenceValue: StudioBrushPackDualTipCpuReferenceEvidence,
  ): StudioBrushPackDualTipExactProviderResult {
    return Object.freeze({
      status: "unavailable",
      reason,
      referenceEvidence: referenceEvidenceValue,
    });
  }

  public notifyDeviceLost(): void {
    if (this.#disposed) return;
    this.#unavailableReason = "device-lost";
    this.#gpuEnabled = false;
  }

  public dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#unavailableReason = "disposed";
    this.#gpuEnabled = false;
    this.#runtime.dispose();
  }
}

export async function createStudioBrushPackDualTipExactProvider(
  options: StudioBrushPackDualTipExactProviderOptions,
): Promise<StudioBrushPackDualTipExactProviderCreationResult> {
  if (
    !options
    || !positiveSafeInteger(options.width)
    || !positiveSafeInteger(options.height)
    || (
      options.initialDeviceEpoch !== undefined
      && !positiveSafeInteger(options.initialDeviceEpoch)
    )
    || (
      options.maximumDepositions !== undefined
      && !positiveSafeInteger(options.maximumDepositions)
    )
    || (
      options.maximumResidentAssetBytes !== undefined
      && !positiveSafeInteger(options.maximumResidentAssetBytes)
    )
    || (
      options.moduleLoader !== undefined
      && typeof options.moduleLoader !== "function"
    )
  ) return Object.freeze({ status: "rejected", reason: "invalid-options" });
  if (!options.device) {
    return Object.freeze({ status: "unavailable", reason: "webgpu-unavailable" });
  }
  let module: ExactRuntimeModule;
  try {
    module = await (options.moduleLoader
      ?? (() => import("../workspace/dynamic-dual-tip-webgpu-runtime-creator")))();
  } catch {
    return Object.freeze({ status: "unavailable", reason: "module-load-failed" });
  }
  let runtime: ReturnType<
    ExactRuntimeModule["createStudioDynamicDualTipExactWebGpuRuntimeV2"]
  >;
  try {
    runtime = module.createStudioDynamicDualTipExactWebGpuRuntimeV2({
      device: options.device,
      width: options.width,
      height: options.height,
      ...(options.initialDeviceEpoch === undefined
        ? {}
        : { initialDeviceEpoch: options.initialDeviceEpoch }),
      ...(options.maximumDepositions === undefined
        ? {}
        : { maximumDepositions: options.maximumDepositions }),
      ...(options.maximumResidentAssetBytes === undefined
        ? {}
        : { maximumResidentAssetBytes: options.maximumResidentAssetBytes }),
      ...(options.ownsDevice === undefined
        ? {}
        : { ownsDevice: options.ownsDevice }),
    });
  } catch {
    return Object.freeze({
      status: "unavailable",
      reason: "runtime-initialization-failed",
    });
  }
  if (runtime.status !== "ready") {
    return Object.freeze({
      status: "unavailable",
      reason: "runtime-initialization-failed",
    });
  }
  return Object.freeze({
    status: "ready",
    provider: new StudioBrushPackDualTipExactProvider(
      options.width,
      options.height,
      module,
      runtime.runtime,
    ),
    webGpu: "ready",
  });
}
