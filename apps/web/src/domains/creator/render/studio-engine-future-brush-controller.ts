/**
 * Future-only brush transaction coordinator.
 *
 * This boundary deliberately has no Canvas2D, WebGL, Konva or legacy-dab fallback. One complete
 * canonical command is lowered into the rich analytic WebGPU contract, submitted for presentation,
 * and only then offered to the RGBA16F tile authority. A WebGPU receipt proves queue submission,
 * not document authority or storage durability.
 */

import {
  hashStudioCanonicalBrushPlan,
  parseStudioCanonicalBrushPlan,
} from "../brush/canonical-brush-plan";
import {
  lowerStudioCanonicalBrushPlanToWebGpuDabs,
} from "../brush/canonical-brush-webgpu-lowering";
import {
  isStudioEngineVNextBrushProviderGpuPresentation,
  STUDIO_ENGINE_VNEXT_BRUSH_PROVIDER_GPU_BOUNDARY_VERSION,
} from "./studio-engine-vnext-brush-provider-gpu-boundary";
import { adaptLoweredStudioCanonicalBrushWebGpuDabs } from "./studio-engine-webgpu-brush-runtime";
import type {
  StudioCanonicalBrushWebGpuLoweringResult,
} from "../brush/canonical-brush-webgpu-lowering";
import type {
  StudioEngineTileCommitResult,
  StudioEngineTileDirtyRect,
} from "./studio-engine-tile-authority";
import type {
  StudioEngineVNextBrushProviderGpuBoundaryResult,
  StudioEngineVNextBrushProviderGpuExecutionBoundary,
  StudioEngineVNextBrushProviderGpuRequest,
} from "./studio-engine-vnext-brush-provider-gpu-boundary";
import type {
  StudioEngineWebGpuBrushExecutionResult,
  StudioEngineWebGpuBrushFrame,
  StudioEngineWebGpuBrushPlanAdaptationResult,
} from "./studio-engine-webgpu-brush-runtime";
import {
  MAX_DIRTY_RECTS,
  type StudioEngineFutureBrushGpuBoundary,
  type StudioEngineFutureBrushTileBoundary,
  type StudioEngineFutureBrushControllerOptions,
  type StudioEngineFutureBrushSubmissionResult,
  type StudioEngineFutureBrushCancelResult,
  type NormalizedSubmission,
  type PendingJob,
  type CachedReceipt,
  type NormalizationResult,
  positiveSafeInteger,
  nonNegativeSafeInteger,
  safeIdentifier,
  inspectExactRecord,
  inspectDenseArray,
  finiteRect,
  planCommandSequence,
  submissionIdentity,
  tileAuthorityCandidate,
  reject,
  gpuReceiptMatches,
  combinedReceipt,
} from "./studio-engine-future-brush-submission";

export {
  STUDIO_ENGINE_FUTURE_BRUSH_CONTROLLER_VERSION,
} from "./studio-engine-future-brush-submission";
export type {
  StudioEngineFutureBrushGpuBoundary,
  StudioEngineFutureBrushTileBoundary,
  StudioEngineFutureBrushControllerOptions,
  StudioEngineFutureBrushSubmission,
  StudioEngineFutureBrushTileRevision,
  StudioEngineFutureBrushReceipt,
  StudioEngineFutureBrushRejectionReason,
  StudioEngineFutureBrushSubmissionResult,
  StudioEngineFutureBrushCancelResult,
} from "./studio-engine-future-brush-submission";

/**
 * A single-lane transaction actor. GPU submission and tile commit for different commands can
 * never interleave, which gives command sequence, revision and cancellation checks one authority.
 */
export class StudioEngineFutureBrushController {
  private readonly sessionEpoch: number;
  private readonly strokeEpoch: number;
  private readonly resizeEpoch: number;
  private readonly deviceEpoch: number;
  private readonly webGpu: StudioEngineFutureBrushGpuBoundary;
  private readonly specialistGpu:
    | StudioEngineVNextBrushProviderGpuExecutionBoundary
    | null;
  private readonly tileAuthority: StudioEngineFutureBrushTileBoundary;
  private readonly maximumDabs: number | undefined;
  private readonly lower: NonNullable<StudioEngineFutureBrushControllerOptions["lower"]>;
  private readonly adapt: NonNullable<StudioEngineFutureBrushControllerOptions["adapt"]>;

  private lastCommittedCommandSequence: number;
  private lastGpuRequestSequence: number;
  private tail: Promise<void> = Promise.resolve();
  private receipts = new Map<number, CachedReceipt>();
  private pending = new Map<number, Set<PendingJob>>();
  private disposed = false;
  private deviceLost = false;

  public constructor(options: StudioEngineFutureBrushControllerOptions) {
    const initialCommandSequence = options.initialCommandSequence ?? 0;
    const initialGpuRequestSequence = options.initialGpuRequestSequence ?? 0;
    if (
      !positiveSafeInteger(options.sessionEpoch)
      || !positiveSafeInteger(options.strokeEpoch)
      || !positiveSafeInteger(options.resizeEpoch)
      || !positiveSafeInteger(options.deviceEpoch)
      || !nonNegativeSafeInteger(initialCommandSequence)
      || !nonNegativeSafeInteger(initialGpuRequestSequence)
      || (
        options.maximumDabs !== undefined
        && !positiveSafeInteger(options.maximumDabs)
      )
      || !options.webGpu
      || typeof options.webGpu.execute !== "function"
      || (
        options.specialistGpu !== undefined
        && (
          !options.specialistGpu
          || typeof options.specialistGpu.execute !== "function"
        )
      )
      || !options.tileAuthority
      || typeof options.tileAuthority.commit !== "function"
      || (options.lower !== undefined && typeof options.lower !== "function")
      || (options.adapt !== undefined && typeof options.adapt !== "function")
    ) {
      throw new TypeError("Future brush controller options are invalid.");
    }
    this.sessionEpoch = options.sessionEpoch;
    this.strokeEpoch = options.strokeEpoch;
    this.resizeEpoch = options.resizeEpoch;
    this.deviceEpoch = options.deviceEpoch;
    this.webGpu = options.webGpu;
    this.specialistGpu = options.specialistGpu ?? null;
    this.tileAuthority = options.tileAuthority;
    this.maximumDabs = options.maximumDabs;
    this.lower = options.lower ?? lowerStudioCanonicalBrushPlanToWebGpuDabs;
    this.adapt = options.adapt ?? adaptLoweredStudioCanonicalBrushWebGpuDabs;
    this.lastCommittedCommandSequence = initialCommandSequence;
    this.lastGpuRequestSequence = initialGpuRequestSequence;
  }

  public submit(input: unknown): Promise<StudioEngineFutureBrushSubmissionResult> {
    const normalized = this.normalize(input);
    if (!normalized.ok) return Promise.resolve(normalized.result);
    const job: PendingJob = {
      commandSequence: normalized.value.plan.commandSequence,
      canceled: false,
      stage: "queued",
      specialistAbort: null,
    };
    this.register(job);
    const run = this.tail.then(
      () => this.submitSerial(normalized.value, job),
      () => this.submitSerial(normalized.value, job),
    );
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run.finally(() => this.unregister(job));
  }

  public cancel(commandSequence: number): StudioEngineFutureBrushCancelResult {
    if (!positiveSafeInteger(commandSequence)) {
      return Object.freeze({ status: "not-found", commandSequence });
    }
    if (this.disposed) return Object.freeze({ status: "disposed", commandSequence });
    if (this.receipts.has(commandSequence)) {
      return Object.freeze({ status: "already-committed", commandSequence });
    }
    const jobs = this.pending.get(commandSequence);
    if (!jobs || jobs.size === 0) {
      return Object.freeze({ status: "not-found", commandSequence });
    }
    if ([...jobs].some((job) => job.stage === "tile")) {
      return Object.freeze({ status: "too-late", commandSequence });
    }
    for (const job of jobs) {
      job.canceled = true;
      job.specialistAbort?.abort(new Error("Specialist GPU request cancelled."));
    }
    return Object.freeze({ status: "canceled", commandSequence });
  }

  /** Marks this device generation terminal. Recovery creates a new controller/runtime generation. */
  public notifyDeviceLost(): void {
    if (this.disposed || this.deviceLost) return;
    this.deviceLost = true;
    for (const jobs of this.pending.values()) {
      for (const job of jobs) {
        if (job.stage !== "tile" && job.stage !== "done") {
          job.canceled = true;
          job.specialistAbort?.abort(new Error("Specialist GPU device lost."));
        }
      }
    }
    try {
      const notification = this.specialistGpu?.notifyDeviceLoss?.(
        "future-brush-controller-device-lost",
      );
      if (notification) void Promise.resolve(notification).catch(() => undefined);
    } catch {
      // The specialist provider is already terminal.
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const jobs of this.pending.values()) {
      for (const job of jobs) {
        if (job.stage !== "done") {
          job.canceled = true;
          job.specialistAbort?.abort(new Error("Specialist GPU boundary disposed."));
        }
      }
    }
    this.receipts = new Map();
    try {
      this.webGpu.dispose?.();
    } catch {
      // The provider boundary is already terminal.
    }
    try {
      const disposal = this.specialistGpu?.dispose?.();
      if (disposal) void Promise.resolve(disposal).catch(() => undefined);
    } catch {
      // The specialist provider boundary is already terminal.
    }
    try {
      this.tileAuthority.dispose?.();
    } catch {
      // The document authority is already terminal.
    }
  }

  private async submitSerial(
    input: NormalizedSubmission,
    job: PendingJob,
  ): Promise<StudioEngineFutureBrushSubmissionResult> {
    if (this.disposed) return reject("disposed");
    if (this.deviceLost) return reject("device-lost");
    if (job.canceled) return reject("canceled");

    const commandSequence = input.plan.commandSequence;
    const seen = this.receipts.get(commandSequence);
    if (seen) {
      return seen.identity === input.identity
        ? Object.freeze({ status: "duplicate", receipt: seen.receipt })
        : reject("command-sequence-conflict");
    }
    if (commandSequence <= this.lastCommittedCommandSequence) {
      return reject("stale-command-sequence");
    }
    if (commandSequence !== this.lastCommittedCommandSequence + 1) {
      return reject("command-sequence-gap");
    }
    if (input.resizeEpoch !== this.resizeEpoch) return reject("stale-resize-epoch");
    if (input.deviceEpoch !== this.deviceEpoch) return reject("stale-device-epoch");

    let lowering: StudioCanonicalBrushWebGpuLoweringResult;
    try {
      lowering = this.lower(input.plan, { maximumDabs: this.maximumDabs });
    } catch {
      return reject("lowering-rejected");
    }
    if (lowering.status === "rejected") return reject("lowering-rejected");

    let gpuResult: StudioEngineWebGpuBrushExecutionResult;
    if (lowering.status === "lowering-required") {
      if (!this.specialistGpu) {
        return reject("specialist-lowering-required", {
          specialistRequirements: Object.freeze([...lowering.requirements]),
        });
      }
      if (this.lastGpuRequestSequence >= Number.MAX_SAFE_INTEGER) {
        return reject("request-sequence-exhausted");
      }
      const requestSequence = this.lastGpuRequestSequence + 1;
      this.lastGpuRequestSequence = requestSequence;
      const specialistRequest = Object.freeze({
        kind: "studio-engine-vnext-brush-provider-gpu/request",
        version: STUDIO_ENGINE_VNEXT_BRUSH_PROVIDER_GPU_BOUNDARY_VERSION,
        requestSequence,
        sessionEpoch: input.plan.sessionEpoch,
        strokeEpoch: input.plan.strokeEpoch,
        deviceEpoch: input.deviceEpoch,
        resizeEpoch: input.resizeEpoch,
        mode: input.mode,
        rasterRect: input.rasterRect,
        strokeId: input.plan.strokeId,
        canonicalPlanHash: input.canonicalPlanHash,
        requirements: Object.freeze([...lowering.requirements]),
        canonicalPlan: input.plan,
      } satisfies StudioEngineVNextBrushProviderGpuRequest);
      const abortController = new AbortController();
      job.specialistAbort = abortController;
      job.stage = "gpu";
      let specialistResult: StudioEngineVNextBrushProviderGpuBoundaryResult;
      try {
        specialistResult = await this.specialistGpu.execute(
          specialistRequest,
          abortController.signal,
        );
      } catch {
        if (this.disposed) return reject("disposed");
        if (this.deviceLost) return reject("device-lost");
        if (job.canceled) return reject("canceled");
        return reject("gpu-rejected");
      } finally {
        job.specialistAbort = null;
      }
      if (this.disposed) return reject("disposed");
      if (this.deviceLost) return reject("device-lost");
      if (job.canceled) return reject("canceled");
      if (specialistResult.status === "rejected") {
        if (specialistResult.reason === "device-lost") {
          this.notifyDeviceLost();
          return reject("device-lost");
        }
        if (specialistResult.reason === "cancelled") return reject("canceled");
        if (
          specialistResult.reason === "provider-proof-mismatch"
          || specialistResult.reason === "invalid-provider-output"
        ) {
          return reject("gpu-receipt-mismatch");
        }
        return reject("gpu-rejected");
      }
      if (!isStudioEngineVNextBrushProviderGpuPresentation(
        specialistResult,
        specialistRequest,
      )) {
        return reject("gpu-receipt-mismatch");
      }
      gpuResult = Object.freeze({
        status: "presented",
        receipt: specialistResult.receipt,
      });
    } else {
      let adapted: StudioEngineWebGpuBrushPlanAdaptationResult;
      try {
        adapted = this.adapt(input.mode, lowering, this.maximumDabs);
      } catch {
        return reject("unsupported-webgpu-plan");
      }
      if (adapted.status === "lowering-required") {
        return reject("specialist-lowering-required", {
          specialistRequirements: Object.freeze([...adapted.requirements]),
        });
      }
      if (adapted.status !== "ready") return reject("unsupported-webgpu-plan");
      if (this.lastGpuRequestSequence >= Number.MAX_SAFE_INTEGER) {
        return reject("request-sequence-exhausted");
      }
      const requestSequence = this.lastGpuRequestSequence + 1;
      this.lastGpuRequestSequence = requestSequence;
      const frame: StudioEngineWebGpuBrushFrame = Object.freeze({
        requestSequence,
        resizeEpoch: input.resizeEpoch,
        rasterRect: input.rasterRect,
        update: adapted.plan,
      });

      job.stage = "gpu";
      try {
        gpuResult = await this.webGpu.execute(frame);
      } catch {
        return reject("gpu-rejected");
      }
      if (this.disposed) return reject("disposed");
      if (this.deviceLost) return reject("device-lost");
      if (job.canceled) return reject("canceled");
      if (gpuResult.status === "rejected") {
        if (gpuResult.reason === "device-lost") this.deviceLost = true;
        return reject(
          gpuResult.reason === "device-lost" ? "device-lost" : "gpu-rejected",
          { gpuReason: gpuResult.reason },
        );
      }
      if (!gpuReceiptMatches(gpuResult, frame, input.deviceEpoch)) {
        return reject("gpu-receipt-mismatch");
      }
    }

    job.stage = "tile";
    let tileResult: StudioEngineTileCommitResult;
    try {
      tileResult = await this.tileAuthority.commit({
        baseDocumentRevision: input.baseDocumentRevision,
        baseLayerRevision: input.baseLayerRevision,
        layerId: input.layerId,
        dirtyRects: input.dirtyRects,
        brushPlan: input.authorityCandidate,
      });
    } catch {
      return reject("tile-authority-rejected");
    }
    if (this.disposed) return reject("disposed");
    if (tileResult.status === "rejected") {
      return reject("tile-authority-rejected", { tileReason: tileResult.reason });
    }

    const receipt = combinedReceipt(input, gpuResult, tileResult.receipt);
    this.receipts.set(commandSequence, Object.freeze({
      identity: input.identity,
      receipt,
    }));
    this.lastCommittedCommandSequence = commandSequence;
    job.stage = "done";
    return Object.freeze({
      status: tileResult.status === "duplicate" ? "duplicate" : "committed",
      receipt,
    });
  }

  private normalize(input: unknown): NormalizationResult {
    const inspected = inspectExactRecord(input, [
      "mode",
      "resizeEpoch",
      "deviceEpoch",
      "rasterRect",
      "layerId",
      "baseDocumentRevision",
      "baseLayerRevision",
      "dirtyRects",
      "brushPlan",
    ]);
    if (!inspected.ok) {
      return { ok: false, result: reject("invalid-request"), commandSequence: null };
    }
    const value = inspected.value;
    const commandSequence = planCommandSequence(value.brushPlan);
    if (
      (value.mode !== "append" && value.mode !== "rebuild")
      || !positiveSafeInteger(value.resizeEpoch)
      || !positiveSafeInteger(value.deviceEpoch)
      || !safeIdentifier(value.layerId)
      || !nonNegativeSafeInteger(value.baseDocumentRevision)
      || !nonNegativeSafeInteger(value.baseLayerRevision)
      || commandSequence === null
    ) {
      return { ok: false, result: reject("invalid-request"), commandSequence };
    }
    const rasterRect = finiteRect(value.rasterRect);
    const rawDirtyRects = inspectDenseArray(value.dirtyRects, MAX_DIRTY_RECTS);
    if (!rasterRect || !rawDirtyRects || rawDirtyRects.length === 0) {
      return { ok: false, result: reject("invalid-request"), commandSequence };
    }
    const dirtyRects: StudioEngineTileDirtyRect[] = [];
    for (const raw of rawDirtyRects) {
      const rect = finiteRect(raw);
      if (!rect) return { ok: false, result: reject("invalid-request"), commandSequence };
      dirtyRects.push(rect);
    }
    const parsed = parseStudioCanonicalBrushPlan(value.brushPlan, {
      sessionEpoch: this.sessionEpoch,
      strokeEpoch: this.strokeEpoch,
      lastAcceptedCommandSequence: commandSequence - 1,
    });
    if (!parsed.ok) {
      return {
        ok: false,
        commandSequence,
        result: reject("invalid-canonical-plan", {
          canonicalReason: parsed.reason,
          canonicalPath: parsed.path,
        }),
      };
    }
    const partial = {
      mode: value.mode,
      resizeEpoch: value.resizeEpoch,
      deviceEpoch: value.deviceEpoch,
      rasterRect,
      layerId: value.layerId,
      baseDocumentRevision: value.baseDocumentRevision,
      baseLayerRevision: value.baseLayerRevision,
      dirtyRects: Object.freeze(dirtyRects),
      plan: parsed.value.plan,
      authorityCandidate: tileAuthorityCandidate(parsed.value.plan),
      canonicalPlanHash: hashStudioCanonicalBrushPlan(parsed.value.plan),
    } satisfies Omit<NormalizedSubmission, "identity">;
    return {
      ok: true,
      value: Object.freeze({
        ...partial,
        identity: submissionIdentity(partial),
      }),
    };
  }

  private register(job: PendingJob): void {
    const existing = this.pending.get(job.commandSequence);
    if (existing) {
      existing.add(job);
      return;
    }
    this.pending.set(job.commandSequence, new Set([job]));
  }

  private unregister(job: PendingJob): void {
    const existing = this.pending.get(job.commandSequence);
    if (!existing) return;
    existing.delete(job);
    if (existing.size === 0) this.pending.delete(job.commandSequence);
  }
}
