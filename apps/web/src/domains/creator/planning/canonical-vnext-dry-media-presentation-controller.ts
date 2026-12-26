/**
 * Receipt-gated orchestration contract for the first canonical vNext dry-media presentation slice.
 *
 * This controller intentionally does not install itself in Studio. It connects the already-tested
 * shared RGBA16F presentation owner to the strict textured-brush runtime, while keeping the product
 * shell responsible for atomic last-good visibility and DrawEl persistence. The narrow boundary is
 * useful before a host is mounted because it makes every authority transition and quality gate
 * testable without introducing a half-wired renderer into the pointer path.
 */

import {
  STUDIO_CANONICAL_VNEXT_DRY_MEDIA_CATALOG_ID,
  STUDIO_CANONICAL_VNEXT_DRY_MEDIA_PRESENTATION_CONTROLLER_VERSION,
  hasSameFinalOutputLineage,
  validateStudioCanonicalVNextDryMediaCompiledFrame,
  type StudioCanonicalVNextDryMediaCompiledFrame,
  type StudioCanonicalVNextDryMediaQualityRejectionReason,
  type StudioCanonicalVNextDryMediaVisibleFrameReceipt,
} from "./dry-media-frame-lineage-validators";

import type { StudioEngineWebGpuTexturedBrushPlan } from "../render/studio-engine-webgpu-textured-brush-plan";
import type {
  StudioEngineWebGpuPresentationFrameLease,
  StudioEngineWebGpuPresentationFrameRequest,
  StudioEngineWebGpuPresentationProducerReceipt,
  StudioEngineWebGpuPresentationReceipt,
  StudioEngineWebGpuPresentationResult,
  StudioEngineWebGpuPresentationSurface,
  StudioEngineWebGpuPresentationSurfaceStats,
} from "../render/studio-engine-webgpu-presentation-surface";
import type {
  StudioEngineWebGpuTexturedBrushExecutionResult,
  StudioEngineWebGpuTexturedBrushFrame,
} from "../render/studio-engine-webgpu-textured-brush-runtime";
import type { StudioCanonicalBrushPlan } from "../brush/canonical-brush-plan";

export {
  STUDIO_CANONICAL_VNEXT_DRY_MEDIA_CATALOG_ID,
  STUDIO_CANONICAL_VNEXT_DRY_MEDIA_PRESENTATION_CONTROLLER_VERSION,
  validateStudioCanonicalVNextDryMediaCompiledFrame,
  type StudioCanonicalVNextDryMediaCompiledFrame,
  type StudioCanonicalVNextDryMediaQualityRejectionReason,
  type StudioCanonicalVNextDryMediaVisibleFrameReceipt,
};

export interface StudioCanonicalVNextDryMediaPresentationSurfaceBoundary {
  stats(): StudioEngineWebGpuPresentationSurfaceStats;
  beginFrame(
    request: StudioEngineWebGpuPresentationFrameRequest,
  ): ReturnType<StudioEngineWebGpuPresentationSurface["beginFrame"]>;
  abortFrame(
    frame: StudioEngineWebGpuPresentationFrameLease,
  ): ReturnType<StudioEngineWebGpuPresentationSurface["abortFrame"]>;
  presentFrame(
    frame: StudioEngineWebGpuPresentationFrameLease,
    producerReceipt: StudioEngineWebGpuPresentationProducerReceipt,
  ): Promise<StudioEngineWebGpuPresentationResult>;
  authorizesVisibility(receipt: StudioEngineWebGpuPresentationReceipt): boolean;
}

export interface StudioCanonicalVNextDryMediaTexturedRuntimeBoundary {
  execute(
    frame: StudioEngineWebGpuTexturedBrushFrame,
    signal?: AbortSignal,
  ): Promise<StudioEngineWebGpuTexturedBrushExecutionResult>;
}

export type StudioCanonicalVNextDryMediaPresentationUnavailableReason =
  | StudioCanonicalVNextDryMediaQualityRejectionReason
  | "cancelled"
  | "controller-busy"
  | "presentation-begin-rejected"
  | "presentation-not-authorized"
  | "presentation-rejected"
  | "runtime-rejected"
  | "surface-not-ready";

export type StudioCanonicalVNextDryMediaVisibleFrameResult =
  | Readonly<{
      status: "presented";
      receipt: StudioCanonicalVNextDryMediaVisibleFrameReceipt;
    }>
  | Readonly<{
      status: "unavailable";
      reason: StudioCanonicalVNextDryMediaPresentationUnavailableReason;
      detail?: string;
    }>;

export type StudioCanonicalVNextDryMediaFinalParityResult =
  | Readonly<{
      status: "completed";
      receipt: Readonly<{
        kind: "studio-canonical-vnext-dry-media-final-parity-receipt";
        version:
          typeof STUDIO_CANONICAL_VNEXT_DRY_MEDIA_PRESENTATION_CONTROLLER_VERSION;
        canonicalPlan: StudioCanonicalBrushPlan;
        canonicalPlanHash: string;
        seed: number;
        texturedPlan: StudioEngineWebGpuTexturedBrushPlan;
        sameCanonicalPlan: true;
        sameCanonicalPlanHash: true;
        samePersistedSeed: true;
        sameTexturedPlan: true;
        sameTexturedPlanFingerprint: true;
        sameOutputLineage: true;
        samePresentationConfiguration: true;
        live: StudioCanonicalVNextDryMediaVisibleFrameReceipt;
        commit: StudioCanonicalVNextDryMediaVisibleFrameReceipt;
        specialistSurfaceVisible: true;
        retainedCanvasAuthority: "recoverable-last-good";
        persistentAuthority: "draw-el-vector";
        rasterPromotion: "not-promoted";
      }>;
    }>
  | Extract<
      StudioCanonicalVNextDryMediaVisibleFrameResult,
      { readonly status: "unavailable" }
    >;

function unavailableResult(
  reason: StudioCanonicalVNextDryMediaPresentationUnavailableReason,
  detail?: string,
): Extract<
  StudioCanonicalVNextDryMediaVisibleFrameResult,
  { readonly status: "unavailable" }
> {
  return Object.freeze({
    status: "unavailable",
    reason,
    ...(detail ? { detail } : {}),
  });
}

export class StudioCanonicalVNextDryMediaPresentationController {
  readonly #surface: StudioCanonicalVNextDryMediaPresentationSurfaceBoundary;
  readonly #runtime: StudioCanonicalVNextDryMediaTexturedRuntimeBoundary;
  #requestSequence = 0;
  #busy = false;

  public constructor(input: Readonly<{
    surface: StudioCanonicalVNextDryMediaPresentationSurfaceBoundary;
    runtime: StudioCanonicalVNextDryMediaTexturedRuntimeBoundary;
  }>) {
    if (
      !input?.surface
      || typeof input.surface.stats !== "function"
      || typeof input.surface.beginFrame !== "function"
      || typeof input.surface.abortFrame !== "function"
      || typeof input.surface.presentFrame !== "function"
      || typeof input.surface.authorizesVisibility !== "function"
      || !input.runtime
      || typeof input.runtime.execute !== "function"
    ) throw new TypeError("Invalid dry-media presentation controller boundaries.");
    this.#surface = input.surface;
    this.#runtime = input.runtime;
  }

  public presentPointerPreview(
    frame: StudioCanonicalVNextDryMediaCompiledFrame,
    signal?: AbortSignal,
  ): Promise<StudioCanonicalVNextDryMediaVisibleFrameResult> {
    return this.#present(frame, "pointer-preview", signal);
  }

  /**
   * Executes the same immutable compiled frame twice and checks GPU final-live/commit lineage.
   * This is NOT a comparison against the ordinary document compositor, nor proof of equivalent
   * paper/material pixels. The product host must obtain a separate measured document-parity
   * receipt before replacing DrawEl's ordinary renderer. DrawEl remains the durable authority.
   */
  public async presentFinalLiveAndCommit(
    frame: StudioCanonicalVNextDryMediaCompiledFrame,
    signal?: AbortSignal,
  ): Promise<StudioCanonicalVNextDryMediaFinalParityResult> {
    const live = await this.#present(frame, "final-live", signal);
    if (live.status !== "presented") return live;
    const commit = await this.#present(frame, "commit", signal);
    if (commit.status !== "presented") return commit;
    if (
      live.receipt.canonicalPlan !== frame.canonicalPlan
      || commit.receipt.canonicalPlan !== frame.canonicalPlan
      || live.receipt.texturedPlan !== frame.texturedPlan
      || commit.receipt.texturedPlan !== frame.texturedPlan
      || live.receipt.canonicalPlanHash !== commit.receipt.canonicalPlanHash
      || live.receipt.seed !== commit.receipt.seed
      || !hasSameFinalOutputLineage(live.receipt, commit.receipt)
    ) return unavailableResult("presentation-not-authorized", "final-parity");
    return Object.freeze({
      status: "completed",
      receipt: Object.freeze({
        kind: "studio-canonical-vnext-dry-media-final-parity-receipt",
        version:
          STUDIO_CANONICAL_VNEXT_DRY_MEDIA_PRESENTATION_CONTROLLER_VERSION,
        canonicalPlan: frame.canonicalPlan,
        canonicalPlanHash: frame.canonicalPlanHash,
        seed: frame.canonicalPlan.seed,
        texturedPlan: frame.texturedPlan,
        sameCanonicalPlan: true,
        sameCanonicalPlanHash: true,
        samePersistedSeed: true,
        sameTexturedPlan: true,
        sameTexturedPlanFingerprint: true,
        sameOutputLineage: true,
        samePresentationConfiguration: true,
        live: live.receipt,
        commit: commit.receipt,
        specialistSurfaceVisible: true,
        retainedCanvasAuthority: "recoverable-last-good",
        persistentAuthority: "draw-el-vector",
        rasterPromotion: "not-promoted",
      }),
    });
  }

  async #present(
    frame: StudioCanonicalVNextDryMediaCompiledFrame,
    phase: StudioCanonicalVNextDryMediaVisibleFrameReceipt["phase"],
    signal?: AbortSignal,
  ): Promise<StudioCanonicalVNextDryMediaVisibleFrameResult> {
    if (signal?.aborted) return unavailableResult("cancelled");
    if (this.#busy) return unavailableResult("controller-busy");
    const validated = validateStudioCanonicalVNextDryMediaCompiledFrame(frame);
    if (validated.status !== "ready") return unavailableResult(validated.reason);
    const stats = this.#surface.stats();
    if (
      stats.status !== "ready"
      || !stats.configured
      || stats.presentationEpoch <= 0
      || stats.resizeEpoch <= 0
      || stats.viewportEpoch <= 0
      || stats.flipEpoch <= 0
    ) return unavailableResult("surface-not-ready");
    this.#busy = true;
    let lease: StudioEngineWebGpuPresentationFrameLease | null = null;
    try {
      this.#requestSequence = Math.max(
        this.#requestSequence + 1,
        stats.lastAcceptedRequestSequence + 1,
      );
      const begun = this.#surface.beginFrame({
        requestSequence: this.#requestSequence,
        deviceEpoch: stats.deviceEpoch,
        presentationEpoch: stats.presentationEpoch,
        resizeEpoch: stats.resizeEpoch,
        viewportEpoch: stats.viewportEpoch,
        flipEpoch: stats.flipEpoch,
        sourceFrameFingerprint: validated.fingerprint,
      });
      if (begun.status !== "ready") {
        return unavailableResult("presentation-begin-rejected", begun.reason);
      }
      lease = begun.frame;
      const rendered = await this.#runtime.execute({
        requestSequence: this.#requestSequence,
        deviceEpoch: stats.deviceEpoch,
        plan: frame.texturedPlan,
        presentationLease: lease,
      }, signal);
      if (rendered.status !== "completed") {
        this.#surface.abortFrame(lease);
        lease = null;
        return unavailableResult(
          signal?.aborted ? "cancelled" : "runtime-rejected",
          rendered.status === "rejected" ? rendered.reason : rendered.status,
        );
      }
      if (
        rendered.receipt.complete !== true
        || rendered.receipt.renderTarget !== "presentation"
        || rendered.receipt.sourceFrameFingerprint !== validated.fingerprint
        || rendered.receipt.workSurfaceEpoch !== lease.workSurface.workSurfaceEpoch
      ) {
        this.#surface.abortFrame(lease);
        lease = null;
        return unavailableResult("runtime-rejected", "receipt-mismatch");
      }
      const presented = await this.#surface.presentFrame(
        lease,
        rendered.receipt,
      );
      if (presented.status !== "presented") {
        /*
         * A producer rejection must not strand an active work-surface lease. Concrete surfaces
         * normally consume a valid receipt, but injected/runtime-version-skew boundaries can reject
         * before consumption. Abort is intentionally idempotent/fail-closed from this controller's
         * perspective, and retained Canvas pixels stay visible.
         */
        this.#surface.abortFrame(lease);
        lease = null;
        return unavailableResult(
          "presentation-rejected",
          presented.reason,
        );
      }
      lease = null;
      if (!this.#surface.authorizesVisibility(presented.receipt)) {
        return unavailableResult("presentation-not-authorized");
      }
      return Object.freeze({
        status: "presented",
        receipt: Object.freeze({
          kind: "studio-canonical-vnext-dry-media-visible-frame-receipt",
          version:
            STUDIO_CANONICAL_VNEXT_DRY_MEDIA_PRESENTATION_CONTROLLER_VERSION,
          phase,
          canonicalPlan: frame.canonicalPlan,
          canonicalPlanHash: frame.canonicalPlanHash,
          seed: frame.canonicalPlan.seed,
          texturedPlan: frame.texturedPlan,
          texturedPlanFingerprint: validated.fingerprint,
          runtime: rendered.receipt,
          presentation: presented.receipt,
          specialistSurfaceVisible: true,
          retainedCanvasAuthority: "recoverable-last-good",
          persistentAuthority: "draw-el-vector",
          rasterPromotion: "not-promoted",
        }),
      });
    } catch (error) {
      if (lease) this.#surface.abortFrame(lease);
      return unavailableResult(
        signal?.aborted ? "cancelled" : "runtime-rejected",
        error instanceof Error ? error.message : undefined,
      );
    } finally {
      this.#busy = false;
    }
  }
}
