import { describe, expect, it } from "vitest";

import { readStudioCanvasViewportStack } from "../canvas/read-studio-canvas-viewport-stack";
import {
  fingerprintStudioEngineWebGpuTexturedBrushPlanSemantics,
} from "../render/studio-engine-webgpu-textured-brush-plan";
import {
  StudioCanonicalVNextDryMediaPresentationController,
  validateStudioCanonicalVNextDryMediaCompiledFrame,
  type StudioCanonicalVNextDryMediaPresentationSurfaceBoundary,
  type StudioCanonicalVNextDryMediaTexturedRuntimeBoundary,
} from "./canonical-vnext-dry-media-presentation-controller";
import {
  readStudioPageCompositionSource,
} from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

import {
  compiledFrame,
  withTexturedDabs,
  qualityDabs,
  boundaries,
} from "./dry-media-presentation.test-fixture";

describe("canonical vNext dry-media presentation controller", () => {
  it("stays unmounted until a product host can atomically gate fallback visibility", () => {
    const page = readStudioPageCompositionSource();
    const viewport = readStudioCanvasViewportStack(import.meta.url, "../canvas/");
    expect(page).not.toContain("StudioCanonicalVNextDryMediaPresentationController");
    expect(viewport).not.toContain("StudioCanonicalVNextDryMediaPresentationController");
  });

  it("admits only visibly textured, directional, pressure-responsive continuous material", () => {
    const frame = compiledFrame();
    expect(validateStudioCanonicalVNextDryMediaCompiledFrame(frame)).toEqual({
      status: "ready",
      fingerprint: frame.texturedPlan.semanticFingerprint,
    });
    const uniformBytes = new Uint8Array(
      frame.texturedPlan.assets[0]!.bytes.length,
    ).fill(255);
    const uniformPlan = {
      ...frame.texturedPlan,
      assets: [{
        ...frame.texturedPlan.assets[0]!,
        bytes: uniformBytes,
      }],
    };
    const uniformFingerprint =
      fingerprintStudioEngineWebGpuTexturedBrushPlanSemantics(uniformPlan);
    expect(uniformFingerprint).not.toBeNull();
    expect(validateStudioCanonicalVNextDryMediaCompiledFrame({
      ...frame,
      texturedPlan: {
        ...uniformPlan,
        semanticFingerprint: uniformFingerprint!,
      },
    })).toEqual({
      status: "rejected",
      reason: "nonuniform-tip-required",
    });
  });

  it("quality-gates long curves and short flicks without round joints or missing endpoints", () => {
    const base = compiledFrame();
    const longCurve = withTexturedDabs(
      base,
      qualityDabs(320, (index) => [
        index * 2.1,
        Math.sin(index / 26) * 14 + Math.sin(index / 71) * 5,
      ]),
    );
    const slowCurve = withTexturedDabs(
      base,
      qualityDabs(180, (index) => [
        index * 0.42,
        Math.sin(index / 33) * 4,
      ]),
    );
    const shortFlick = withTexturedDabs(
      base,
      qualityDabs(2, (index) => [index * 2.8, index * -0.9]),
    );

    for (const frame of [longCurve, slowCurve, shortFlick]) {
      expect(validateStudioCanonicalVNextDryMediaCompiledFrame(frame)).toEqual({
        status: "ready",
        fingerprint: frame.texturedPlan.semanticFingerprint,
      });
      expect(frame.texturedPlan.dabs.every((dab) => {
        const [xx, xy, yx, yy] = dab.tip.localToDocument;
        const axes = [Math.hypot(xx, xy), Math.hypot(yx, yy)];
        return Math.max(...axes) / Math.min(...axes) > 2;
      })).toBe(true);
      let accumulatedAlpha = 0;
      for (const dab of frame.texturedPlan.dabs) {
        const nextAlpha =
          dab.color.components[3] + accumulatedAlpha * (1 - dab.color.components[3]);
        expect(nextAlpha + Number.EPSILON).toBeGreaterThanOrEqual(accumulatedAlpha);
        accumulatedAlpha = nextAlpha;
      }
    }
  });

  it("rejects destructive overlap, tangent drift and uncovered flick endpoints", () => {
    const base = compiledFrame();
    const destructive = withTexturedDabs(
      base,
      base.texturedPlan.dabs.map((dab, index) => index === 1
        ? {
            ...dab,
            composite: {
              porterDuff: "destination-out" as const,
              blendMode: "normal" as const,
            },
          }
        : dab),
    );
    expect(validateStudioCanonicalVNextDryMediaCompiledFrame(destructive)).toEqual({
      status: "rejected",
      reason: "source-over-required",
    });

    const tangentDrift = withTexturedDabs(
      base,
      base.texturedPlan.dabs.map((dab) => {
        const basis = dab.tip.localToDocument;
        return {
          ...dab,
          tip: {
            ...dab.tip,
            localToDocument: [
              -basis[1],
              basis[0],
              -basis[3],
              basis[2],
            ] as const,
          },
        };
      }),
    );
    expect(validateStudioCanonicalVNextDryMediaCompiledFrame(tangentDrift)).toEqual({
      status: "rejected",
      reason: "tangent-alignment-required",
    });

    const uncoveredEndpoint = withTexturedDabs(
      base,
      base.texturedPlan.dabs.map((dab, index) => index === 0
        ? { ...dab, x: dab.x + 100, y: dab.y + 100 }
        : dab),
    );
    expect(validateStudioCanonicalVNextDryMediaCompiledFrame(uncoveredEndpoint)).toEqual({
      status: "rejected",
      reason: "endpoint-coverage-required",
    });
  });

  it("presents final-live and commit from the exact same canonical and textured plan objects", async () => {
    const frame = compiledFrame();
    const { surface, runtime, executions, abortFrame } = boundaries();
    const controller = new StudioCanonicalVNextDryMediaPresentationController({
      surface,
      runtime,
    });
    const result = await controller.presentFinalLiveAndCommit(frame);

    expect(result.status).toBe("completed");
    expect(executions).toHaveLength(2);
    expect(executions[0]!.plan).toBe(frame.texturedPlan);
    expect(executions[1]!.plan).toBe(frame.texturedPlan);
    expect(executions.map(({ requestSequence }) => requestSequence)).toEqual([1, 2]);
    expect(abortFrame).not.toHaveBeenCalled();
    if (result.status !== "completed") return;
    expect(result.receipt).toMatchObject({
      sameCanonicalPlan: true,
      sameCanonicalPlanHash: true,
      samePersistedSeed: true,
      sameTexturedPlan: true,
      sameTexturedPlanFingerprint: true,
      sameOutputLineage: true,
      samePresentationConfiguration: true,
      specialistSurfaceVisible: true,
      retainedCanvasAuthority: "recoverable-last-good",
      persistentAuthority: "draw-el-vector",
      rasterPromotion: "not-promoted",
    });
    expect(result.receipt.live.canonicalPlan).toBe(frame.canonicalPlan);
    expect(result.receipt.commit.canonicalPlan).toBe(frame.canonicalPlan);
    expect(result.receipt.live.texturedPlan).toBe(frame.texturedPlan);
    expect(result.receipt.commit.texturedPlan).toBe(frame.texturedPlan);
    expect(result.receipt.live.texturedPlanFingerprint).toBe(
      result.receipt.commit.texturedPlanFingerprint,
    );
    expect(result.receipt.live.runtime.contentFingerprint).toBe(
      result.receipt.commit.runtime.contentFingerprint,
    );
    expect(result.receipt.live.presentation.contentFingerprint).toBe(
      result.receipt.commit.presentation.contentFingerprint,
    );
  });

  it("retains Canvas when final-live and commit output lineage diverges", async () => {
    const frame = compiledFrame();
    const {
      surface,
      runtime: baseRuntime,
    } = boundaries();
    let executionCount = 0;
    const runtime: StudioCanonicalVNextDryMediaTexturedRuntimeBoundary = {
      async execute(request, signal) {
        const result = await baseRuntime.execute(request, signal);
        executionCount += 1;
        if (result.status !== "completed" || executionCount !== 2) return result;
        return {
          status: "completed",
          receipt: {
            ...result.receipt,
            contentFingerprint: `sha256:${"f".repeat(64)}`,
          },
        };
      },
    };
    const controller = new StudioCanonicalVNextDryMediaPresentationController({
      surface,
      runtime,
    });

    await expect(controller.presentFinalLiveAndCommit(frame)).resolves.toEqual({
      status: "unavailable",
      reason: "presentation-not-authorized",
      detail: "final-parity",
    });
  });

  it("retains Canvas when the presentation configuration drifts before commit", async () => {
    const frame = compiledFrame();
    const {
      surface: baseSurface,
      runtime,
    } = boundaries();
    let presentationCount = 0;
    const surface: StudioCanonicalVNextDryMediaPresentationSurfaceBoundary = {
      ...baseSurface,
      async presentFrame(frameLease, producerReceipt) {
        const result = await baseSurface.presentFrame(
          frameLease,
          producerReceipt,
        );
        presentationCount += 1;
        if (result.status !== "presented" || presentationCount !== 2) return result;
        return {
          status: "presented",
          receipt: {
            ...result.receipt,
            viewportEpoch: result.receipt.viewportEpoch + 1,
          },
        };
      },
    };
    const controller = new StudioCanonicalVNextDryMediaPresentationController({
      surface,
      runtime,
    });

    await expect(controller.presentFinalLiveAndCommit(frame)).resolves.toEqual({
      status: "unavailable",
      reason: "presentation-not-authorized",
      detail: "final-parity",
    });
  });

  it("aborts the frame and retains Canvas when the specialist runtime rejects", async () => {
    const frame = compiledFrame();
    const { surface, abortFrame } = boundaries();
    const runtime: StudioCanonicalVNextDryMediaTexturedRuntimeBoundary = {
      async execute() {
        return { status: "rejected", reason: "presentation-lease-required" };
      },
    };
    const controller = new StudioCanonicalVNextDryMediaPresentationController({
      surface,
      runtime,
    });
    await expect(controller.presentPointerPreview(frame)).resolves.toEqual({
      status: "unavailable",
      reason: "runtime-rejected",
      detail: "presentation-lease-required",
    });
    expect(abortFrame).toHaveBeenCalledTimes(1);
  });

  it("aborts a still-owned lease when presentation rejects after rendering", async () => {
    const frame = compiledFrame();
    const {
      surface,
      runtime,
      abortFrame,
    } = boundaries();
    const rejectingSurface: StudioCanonicalVNextDryMediaPresentationSurfaceBoundary = {
      ...surface,
      async presentFrame() {
        return { status: "rejected", reason: "invalid-frame" };
      },
    };
    const controller = new StudioCanonicalVNextDryMediaPresentationController({
      surface: rejectingSurface,
      runtime,
    });

    await expect(controller.presentPointerPreview(frame)).resolves.toEqual({
      status: "unavailable",
      reason: "presentation-rejected",
      detail: "invalid-frame",
    });
    expect(abortFrame).toHaveBeenCalledTimes(1);
  });
});
