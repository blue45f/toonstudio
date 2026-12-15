// @vitest-environment jsdom

import { cleanup, render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  StudioCanonicalVNextDryMediaCanvas,
  type StudioCanonicalVNextDryMediaCanvasAuthority,
} from "./StudioCanonicalVNextDryMediaCanvas";

import type { DrawEl } from "./studio-element-model";
import type { StudioEngineWebGpuPresentationLayout } from "./render/studio-engine-webgpu-presentation-surface";

const harness = vi.hoisted(() => {
  let releasePresentation: (() => void) | null = null;
  return {
    compileCalls: [] as Array<{ element: unknown; signal?: AbortSignal }>,
    configureCalls: [] as unknown[],
    createSurfaceCalls: 0,
    createRuntimeCalls: 0,
    destroyedDevices: 0,
    releasedLeases: 0,
    nativeDevices: new Set<GPUDevice>(),
    failRuntimeCreates: 0,
    disposedSurfaces: 0,
    disposedRuntimes: 0,
    onDeviceLost: null as ((info: GPUDeviceLostInfo) => void) | null,
    deferPresentation: false,
    deferDeviceCreation: false,
    failSurfaceCreates: 0,
    failPresentations: 0,
    compileRejection: null as string | null,
    configurationFailure: null as string | null,
    snapshotDraws: 0,
    documentParityStatus: "matched" as "matched" | "mismatch" | "unavailable",
    pendingDeviceResolvers: [] as Array<() => void>,
    createDevice() {
      const device = {
        destroy() {
          harness.destroyedDevices += 1;
        },
      } as GPUDevice;
      this.nativeDevices.add(device);
      return device;
    },
    requestDevice() {
      if (!this.deferDeviceCreation) {
        return Promise.resolve(this.createDevice());
      }
      return new Promise<GPUDevice>((resolve) => {
        this.pendingDeviceResolvers.push(() => resolve(this.createDevice()));
      });
    },
    releaseDevices() {
      for (const release of this.pendingDeviceResolvers.splice(0)) release();
    },
    releasePresentation() {
      releasePresentation?.();
      releasePresentation = null;
    },
    async waitForPresentation(signal?: AbortSignal) {
      if (!this.deferPresentation) return;
      await new Promise<void>((resolve) => {
        releasePresentation = resolve;
      });
      if (signal?.aborted) return;
    },
    reset() {
      this.compileCalls.length = 0;
      this.configureCalls.length = 0;
      this.createSurfaceCalls = 0;
      this.createRuntimeCalls = 0;
      this.destroyedDevices = 0;
      this.releasedLeases = 0;
      this.nativeDevices.clear();
      this.failRuntimeCreates = 0;
      this.disposedSurfaces = 0;
      this.disposedRuntimes = 0;
      this.onDeviceLost = null;
      this.deferPresentation = false;
      this.deferDeviceCreation = false;
      this.failSurfaceCreates = 0;
      this.failPresentations = 0;
      this.compileRejection = null;
      this.configurationFailure = null;
      this.snapshotDraws = 0;
      this.documentParityStatus = "matched";
      this.pendingDeviceResolvers.length = 0;
      releasePresentation = null;
    },
  };
});

vi.mock("./render/studio-gpu-fabric", () => ({
  async acquireStudioGpuDevice() {
    return {
      device: await harness.requestDevice(),
      epoch: 7,
      lost: false,
      release() {
        harness.releasedLeases += 1;
      },
    };
  },
}));

vi.mock("./planning/canonical-dry-media-document-parity", () => ({
  measureStudioDryMediaDocumentParity(input: { element: DrawEl; layoutKey: string }) {
    return harness.documentParityStatus === "unavailable"
      ? { status: "unavailable", reason: "readback-unavailable" }
      : {
          status: harness.documentParityStatus, element: input.element, layoutKey: input.layoutKey,
          width: 2, height: 1, comparedPixels: 2,
          mismatchedPixels: harness.documentParityStatus === "matched" ? 0 : 1,
          maxChannelDelta: harness.documentParityStatus === "matched" ? 0 : 149,
          colorSpace: "srgb", alphaEncoding: "straight-rgba8", channelTolerance: 0,
        };
  },
}));

vi.mock("./planning/canonical-vnext-dry-media-product-adapter", () => ({
  async compileStudioCanonicalVNextDryMediaProductFrame(request: {
    element: DrawEl;
    signal?: AbortSignal;
  }) {
    harness.compileCalls.push(request);
    if (harness.compileRejection) return {
      status: "unavailable" as const,
      reason: "quality-gate-rejected" as const,
      detail: harness.compileRejection,
    };
    return {
      status: "ready" as const,
      dynamicPlanDigest: "sha256:dynamic-plan",
      sourceDabCount: 32,
      texturedDabCount: 160,
      laneCount: 5 as const,
      frame: {
        canonicalPlanHash: "canonical-plan-hash",
      },
    };
  },
}));

vi.mock("./planning/canonical-vnext-dry-media-presentation-controller", () => ({
  StudioCanonicalVNextDryMediaPresentationController: class {
    async presentFinalLiveAndCommit(frame: unknown, signal?: AbortSignal) {
      await harness.waitForPresentation(signal);
      if (signal?.aborted) {
        return { status: "unavailable" as const, reason: "cancelled" };
      }
      if (harness.failPresentations > 0) {
        harness.failPresentations -= 1;
        return { status: "unavailable" as const, reason: "runtime-rejected" };
      }
      return {
        status: "completed" as const,
        receipt: {
          kind: "studio-canonical-vnext-dry-media-final-parity-receipt",
          frame,
          sameCanonicalPlan: true,
          sameCanonicalPlanHash: true,
          samePersistedSeed: true,
          sameTexturedPlan: true,
          live: { texturedPlanFingerprint: "sha256:identical" },
          commit: { texturedPlanFingerprint: "sha256:identical" },
        },
      };
    }
  },
}));

vi.mock("./render/studio-engine-webgpu-presentation-surface", () => ({
  createStudioEngineWebGpuPresentationSurface(options: {
    onDeviceLost: (info: GPUDeviceLostInfo) => void;
    device: GPUDevice;
    canvas: HTMLCanvasElement;
  }) {
    // Match the native boundary's identity requirement; a GPUDevice Proxy is not accepted.
    if (!harness.nativeDevices.has(options.device)) throw new TypeError("Invalid native GPUDevice");
    harness.createSurfaceCalls += 1;
    if (harness.failSurfaceCreates > 0) {
      harness.failSurfaceCreates -= 1;
      return {
        status: "rejected" as const,
        reason: "invalid-canvas" as const,
      };
    }
    harness.onDeviceLost = options.onDeviceLost;
    return {
      status: "ready" as const,
      surface: {
        configure(layout: StudioEngineWebGpuPresentationLayout) {
          harness.configureCalls.push(layout);
          if (harness.configurationFailure) {
            return { status: "rejected" as const, reason: harness.configurationFailure };
          }
          options.canvas.width = Math.round(layout.cssWidth * layout.dpr);
          options.canvas.height = Math.round(layout.cssHeight * layout.dpr);
          return { status: "ready" as const, configuration: {
            ...layout,
            physicalWidth: options.canvas.width, physicalHeight: options.canvas.height,
            documentToSurface: { m11: 1, m12: 0, m21: 0, m22: 1, dx: 0, dy: 0 },
          } };
        },
        dispose() {
          harness.disposedSurfaces += 1;
        },
      },
    };
  },
}));

vi.mock("./render/studio-engine-webgpu-textured-brush-runtime", () => ({
  createStudioEngineWebGpuTexturedBrushRuntime() {
    harness.createRuntimeCalls += 1;
    if (harness.failRuntimeCreates > 0) {
      harness.failRuntimeCreates -= 1;
      return { status: "rejected" as const, reason: "unavailable" as const };
    }
    return {
      status: "ready" as const,
      runtime: {
        dispose() {
          harness.disposedRuntimes += 1;
        },
      },
    };
  },
}));

const element = {
  id: "selected-pastel",
  type: "draw",
  kind: "freehand",
  mode: "pen",
  points: [10, 10, 30, 30],
  pressures: [0.25, 0.8],
  stroke: "#334155",
  strokeWidth: 18,
  brush: "dry-media",
  brushCatalogId: "pastel-paper-soft",
} as DrawEl;

const baseProps = {
  element,
  layoutKey: "page:layout:1",
  visible: false,
  surfaceBounds: { left: 20, top: 30, width: 640, height: 480 },
  documentWidth: 800,
  documentHeight: 1_200,
  documentScale: 1.25,
  flipX: false,
};

beforeEach(() => {
  harness.reset();
  Object.defineProperty(navigator, "gpu", {
    configurable: true,
    value: {
      getPreferredCanvasFormat: () => "bgra8unorm",
      requestAdapter: async () => ({
        requestDevice: () => harness.requestDevice(),
      }),
    },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    ((contextId: string) => contextId === "webgpu"
      ? ({} as GPUCanvasContext)
      : contextId === "2d"
        ? ({
            clearRect: () => undefined,
            drawImage: () => {
              harness.snapshotDraws += 1;
            },
          } as unknown as CanvasRenderingContext2D)
        : null) as
      typeof HTMLCanvasElement.prototype.getContext,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  Reflect.deleteProperty(navigator, "gpu");
});

describe("StudioCanonicalVNextDryMediaCanvas authority handoff", () => {
  it("keeps ordinary document selection quiet when candidate tip geometry is unsupported", async () => {
    harness.compileRejection = "tangent-alignment-required";
    const onAuthorityChange = vi.fn();
    const view = render(<StudioCanonicalVNextDryMediaCanvas {...baseProps} onAuthorityChange={onAuthorityChange} />);
    await waitFor(() => expect(onAuthorityChange).toHaveBeenLastCalledWith(expect.objectContaining({
      status: "unavailable", reason: "compile:quality-gate-rejected:tangent-alignment-required",
      retainsLastGoodFrame: false, lastPresented: null,
    })));
    expect(onAuthorityChange.mock.calls.some(([authority]) => authority?.status === "authorized")).toBe(false);
    expect(onAuthorityChange.mock.calls.at(-1)![0].documentParity).toBeUndefined();
    expect(view.queryByRole("alert")).toBeNull();
    const canvas = view.container.querySelector<HTMLCanvasElement>("[data-studio-canonical-vnext-dry-media]");
    expect(canvas?.style.visibility).toBe("hidden");
    expect(canvas?.dataset.studioCanonicalVnextDryMediaDocumentParity).toBeUndefined();
    await waitFor(() => expect(harness.disposedSurfaces).toBe(1));
    expect(harness.disposedRuntimes).toBe(1);
  });

  it.each(["element", "layout", "paper"] as const)("does not attach old comparison metrics to a changed %s while explicit reselection is required", async (changed) => {
    harness.documentParityStatus = "mismatch";
    const onAuthorityChange = vi.fn();
    const view = render(<StudioCanonicalVNextDryMediaCanvas {...baseProps} onAuthorityChange={onAuthorityChange} />);
    await waitFor(() => expect(onAuthorityChange).toHaveBeenLastCalledWith(expect.objectContaining({
      status: "unavailable", documentParity: expect.objectContaining({ status: "mismatch" }),
    })));
    view.rerender(<StudioCanonicalVNextDryMediaCanvas
      {...baseProps}
      element={changed === "element" ? { ...element, strokeWidth: 22 } : element}
      layoutKey={changed === "element" ? baseProps.layoutKey : `changed:${changed}`}
      paperSurface={changed === "paper" ? { kind: "rough", seed: 77 } : undefined}
      onAuthorityChange={onAuthorityChange}
    />);
    await waitFor(() => expect(onAuthorityChange).toHaveBeenLastCalledWith(expect.objectContaining({
      status: "unavailable", reason: "document-parity:reselection-required",
      retainsLastGoodFrame: false, lastPresented: null,
    })));
    expect(onAuthorityChange.mock.calls.at(-1)![0].documentParity).toBeUndefined();
    expect(view.queryByRole("alert")).toBeNull();
    expect(view.container.querySelector("[data-studio-canonical-vnext-dry-media-document-parity]"))
      .toBeNull();
    expect(harness.compileCalls).toHaveLength(1);
  });

  it.each(["mismatch", "unavailable"] as const)("retains ordinary pixels silently after document parity %s despite successful GPU lineage", async (status) => {
    harness.documentParityStatus = status;
    const onAuthorityChange = vi.fn();
    const view = render(<StudioCanonicalVNextDryMediaCanvas {...baseProps} onAuthorityChange={onAuthorityChange} />);
    await waitFor(() => expect(onAuthorityChange).toHaveBeenLastCalledWith(expect.objectContaining({
      status: "unavailable", retainsLastGoodFrame: false, lastPresented: null,
      documentParity: expect.objectContaining({ status }),
    })));
    expect(onAuthorityChange.mock.calls.some(([authority]) => authority?.status === "authorized")).toBe(false);
    expect(view.queryByRole("alert")).toBeNull();
    const snapshot = view.container.querySelector<HTMLCanvasElement>("[data-studio-canonical-vnext-dry-media-last-good]");
    expect(snapshot?.width).toBe(0);
    const canvas = view.container.querySelector<HTMLCanvasElement>("[data-studio-canonical-vnext-dry-media]");
    expect(canvas?.style.visibility).toBe("hidden");
    expect(JSON.parse(canvas!.dataset.studioCanonicalVnextDryMediaDocumentParity!)).toMatchObject({ status });
    await waitFor(() => expect(harness.disposedSurfaces).toBe(1));
    expect(harness.disposedRuntimes).toBe(1);
  });

  it("keeps the canvas hidden until exact parity authorizes the same DrawEl", async () => {
    const authorities: Array<StudioCanonicalVNextDryMediaCanvasAuthority | null> = [];
    const onAuthorityChange = (
      authority: StudioCanonicalVNextDryMediaCanvasAuthority | null,
    ) => authorities.push(authority);
    const view = render(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        onAuthorityChange={onAuthorityChange}
      />,
    );
    const canvas = view.container.querySelector<HTMLCanvasElement>(
      "canvas[data-studio-canonical-vnext-dry-media='true']",
    );

    expect(canvas?.style.visibility).toBe("hidden");
    await waitFor(() => expect(authorities.at(-1)).not.toBeNull());
    const authority = authorities.at(-1);
    expect(authority).toMatchObject({
      element,
      layoutKey: baseProps.layoutKey,
      status: "authorized",
      canonicalPlanHash: "canonical-plan-hash",
      dynamicPlanDigest: "sha256:dynamic-plan",
      sourceDabCount: 32,
      texturedDabCount: 160,
      laneCount: 5,
      documentParity: { status: "matched", mismatchedPixels: 0, channelTolerance: 0 },
    });
    expect(authority?.status).toBe("authorized");
    if (authority?.status !== "authorized") throw new Error("authority missing");
    expect(authority.parityReceipt.live.texturedPlanFingerprint).toBe(
      authority.parityReceipt.commit.texturedPlanFingerprint,
    );
    expect(harness.createSurfaceCalls).toBe(1);
    expect(harness.createRuntimeCalls).toBe(1);
    expect(harness.configureCalls).toHaveLength(1);
    expect(harness.snapshotDraws).toBe(1);

    view.rerender(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        visible
        onAuthorityChange={onAuthorityChange}
      />,
    );
    expect(canvas?.style.visibility).toBe("visible");
  });

  it("retains the surface rejection reason and does not compile or authorize it", async () => {
    harness.configurationFailure = "surface-limit";
    const onAuthorityChange = vi.fn();
    const view = render(
      <StudioCanonicalVNextDryMediaCanvas {...baseProps} onAuthorityChange={onAuthorityChange} />,
    );
    await waitFor(() => expect(onAuthorityChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "unavailable", reason: "surface-config:surface-limit" }),
    ));
    expect(harness.compileCalls).toHaveLength(0);
    expect(view.container.querySelector("[data-studio-canonical-vnext-dry-media-reason]"))
      .toMatchObject({ dataset: expect.objectContaining({ studioCanonicalVnextDryMediaReason: "surface-config:surface-limit" }) });
    expect(harness.disposedSurfaces).toBe(1);
  });

  it("never promotes a stale in-flight frame after the candidate is released", async () => {
    const authorities: Array<StudioCanonicalVNextDryMediaCanvasAuthority | null> = [];
    const onAuthorityChange = (
      authority: StudioCanonicalVNextDryMediaCanvasAuthority | null,
    ) => authorities.push(authority);
    const view = render(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        onAuthorityChange={onAuthorityChange}
      />,
    );
    await waitFor(() => expect(authorities.at(-1)).not.toBeNull());
    view.rerender(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        visible
        onAuthorityChange={onAuthorityChange}
      />,
    );
    const canvas = view.container.querySelector<HTMLCanvasElement>(
      "canvas[data-studio-canonical-vnext-dry-media='true']",
    );
    expect(canvas?.style.visibility).toBe("visible");

    harness.deferPresentation = true;
    view.rerender(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        layoutKey="page:layout:2"
        visible={false}
        surfaceBounds={{ ...baseProps.surfaceBounds, width: 520 }}
        onAuthorityChange={onAuthorityChange}
      />,
    );
    // The layout change relinquishes the layout:1 authority synchronously; nothing for layout:2
    // may be published until its own frame is receipted.
    expect(authorities.at(-1)).toBeNull();
    expect(
      authorities.some((authority) => authority?.layoutKey === "page:layout:2"),
    ).toBe(false);
    expect(canvas?.style.visibility).toBe("hidden");

    view.rerender(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        element={null}
        layoutKey="no-candidate"
        visible={false}
        surfaceBounds={{ ...baseProps.surfaceBounds, width: 520 }}
        onAuthorityChange={onAuthorityChange}
      />,
    );
    harness.releasePresentation();
    await Promise.resolve();
    expect(authorities.at(-1)).toBeNull();
    expect(
      authorities.some((authority) => authority?.layoutKey === "page:layout:2"),
    ).toBe(false);
    await waitFor(() => {
      expect(harness.disposedSurfaces).toBe(1);
      expect(harness.disposedRuntimes).toBe(1);
      expect(harness.destroyedDevices).toBe(1);
    });
  });

  it("keeps the last receipted WebGPU frame and never retries automatically after device loss", async () => {
    const authorities: Array<StudioCanonicalVNextDryMediaCanvasAuthority | null> = [];
    const onAuthorityChange = (
      authority: StudioCanonicalVNextDryMediaCanvasAuthority | null,
    ) => authorities.push(authority);
    const view = render(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        onAuthorityChange={onAuthorityChange}
      />,
    );
    await waitFor(() => expect(authorities.at(-1)).not.toBeNull());
    view.rerender(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        visible
        onAuthorityChange={onAuthorityChange}
      />,
    );
    const canvas = view.container.querySelector<HTMLCanvasElement>(
      "canvas[data-studio-canonical-vnext-dry-media='true']",
    );
    const snapshot = view.container.querySelector<HTMLCanvasElement>(
      "canvas[data-studio-canonical-vnext-dry-media-last-good='true']",
    );
    expect(canvas?.style.visibility).toBe("visible");
    const authorizationCount = authorities.filter(
      (authority) => authority?.status === "authorized",
    ).length;

    harness.onDeviceLost?.({
      reason: "unknown",
      message: "simulated loss",
    } as GPUDeviceLostInfo);
    await waitFor(() => expect(authorities.at(-1)).toMatchObject({
      status: "unavailable",
      reason: "device-lost",
      retainsLastGoodFrame: true,
      retryPolicy: "explicit-next-selection-only",
    }));
    expect(canvas?.style.visibility).toBe("hidden");
    expect(snapshot?.style.visibility).toBe("visible");
    expect(view.getByRole("alert").textContent).toContain(
      "다른 렌더러로 자동 전환하지 않았어요",
    );
    await new Promise((resolve) => setTimeout(resolve, 220));
    expect(harness.createSurfaceCalls).toBe(1);
    expect(authorities.filter(
      (authority) => authority?.status === "authorized",
    )).toHaveLength(authorizationCount);
    expect(harness.disposedSurfaces).toBe(1);
    expect(harness.disposedRuntimes).toBe(1);
    expect(harness.destroyedDevices).toBe(1);
  });

  // Same-DrawEl/same-layout retention after a failure is exercised by the device-loss test above:
  // in production every geometry input (bounds, scale, flip, DPR) is folded into `layoutKey`, so a
  // re-run of the epoch with an unchanged key only happens through device loss.
  it("ends a failed presentation epoch after a layout change as unavailable without revealing another renderer or a stale frame", async () => {
    const authorities: Array<StudioCanonicalVNextDryMediaCanvasAuthority | null> = [];
    const view = render(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        visible
        onAuthorityChange={(authority) => authorities.push(authority)}
      />,
    );
    await waitFor(() => expect(authorities.at(-1)).toMatchObject({
      status: "authorized",
      layoutKey: baseProps.layoutKey,
    }));
    const snapshot = view.container.querySelector<HTMLCanvasElement>(
      "canvas[data-studio-canonical-vnext-dry-media-last-good='true']",
    );
    expect(snapshot).not.toBeNull();
    expect(snapshot!.width).toBeGreaterThan(0);
    harness.failPresentations = 1;

    // Resize: same DrawEl, new layout, and the fresh presentation fails. The old bitmap was
    // receipted for 640px-wide bounds — it must not be shown at 520px.
    view.rerender(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        layoutKey="page:layout:2"
        surfaceBounds={{ ...baseProps.surfaceBounds, width: 520 }}
        onAuthorityChange={(authority) => authorities.push(authority)}
        visible
      />,
    );

    await waitFor(() => expect(authorities.at(-1)).toMatchObject({
      status: "unavailable",
      reason: "presentation:runtime-rejected",
      retainsLastGoodFrame: false,
      lastPresented: null,
      layoutKey: "page:layout:2",
    }));
    // The layout change itself relinquished the stale authority before the new epoch ran.
    expect(authorities).toContain(null);
    expect(snapshot!.width).toBe(0);
    expect(snapshot!.style.visibility).toBe("hidden");
    expect(view.container.querySelector<HTMLCanvasElement>(
      "canvas[data-studio-canonical-vnext-dry-media='true']",
    )?.style.visibility).toBe("hidden");
    expect(view.getByRole("alert").textContent).toContain(
      "다른 렌더러로 자동 전환하지 않았어요",
    );
  });

  it("fails closed on initial create and retries only after an explicit reselection", async () => {
    harness.failSurfaceCreates = 1;
    const authorities: Array<StudioCanonicalVNextDryMediaCanvasAuthority | null> = [];
    const view = render(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        onAuthorityChange={(authority) => authorities.push(authority)}
      />,
    );

    await waitFor(() => expect(authorities.at(-1)).toMatchObject({
      status: "unavailable",
      reason: "webgpu-unavailable",
      retainsLastGoodFrame: false,
      retryPolicy: "explicit-next-selection-only",
    }));
    expect(harness.createSurfaceCalls).toBe(1);
    expect(harness.createRuntimeCalls).toBe(0);
    expect(harness.destroyedDevices).toBe(1);
    expect(
      view.container.querySelector("canvas")?.dataset
        .studioCanonicalVnextDryMediaState,
    ).not.toBe("authorized");

    view.rerender(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        element={null}
        layoutKey="no-candidate"
        onAuthorityChange={(authority) => authorities.push(authority)}
      />,
    );
    view.rerender(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        onAuthorityChange={(authority) => authorities.push(authority)}
      />,
    );
    await waitFor(() => expect(authorities.at(-1)).toMatchObject({
      status: "authorized",
    }));
    expect(harness.createSurfaceCalls).toBe(2);
    expect(harness.createRuntimeCalls).toBe(1);
  });

  it("does not leak a stale pending create across the StrictMode remount cycle", async () => {
    harness.deferDeviceCreation = true;
    const authorities: Array<StudioCanonicalVNextDryMediaCanvasAuthority | null> = [];
    const view = render(
      <StrictMode>
        <StudioCanonicalVNextDryMediaCanvas
          {...baseProps}
          onAuthorityChange={(authority) => authorities.push(authority)}
        />
      </StrictMode>,
    );

    await waitFor(() => {
      expect(harness.pendingDeviceResolvers).toHaveLength(2);
    });
    harness.releaseDevices();
    await waitFor(() => {
      expect(authorities.at(-1)).not.toBeNull();
      expect(harness.createSurfaceCalls).toBe(2);
      expect(harness.disposedSurfaces).toBe(1);
      expect(harness.disposedRuntimes).toBe(1);
      expect(harness.destroyedDevices).toBe(1);
    });
    expect(
      view.container.querySelectorAll(
        "canvas[data-studio-canonical-vnext-dry-media='true']",
      ),
    ).toHaveLength(1);
  });

  it("releases the large RGBA16F work surface when no candidate remains", async () => {
    const authorities: Array<StudioCanonicalVNextDryMediaCanvasAuthority | null> = [];
    const view = render(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        onAuthorityChange={(authority) => authorities.push(authority)}
      />,
    );
    await waitFor(() => expect(authorities.at(-1)).not.toBeNull());

    view.rerender(
      <StudioCanonicalVNextDryMediaCanvas
        {...baseProps}
        element={null}
        layoutKey="no-candidate"
        visible={false}
        onAuthorityChange={(authority) => authorities.push(authority)}
      />,
    );
    expect(authorities.at(-1)).toBeNull();
    await waitFor(() => {
      expect(harness.disposedSurfaces).toBe(1);
      expect(harness.disposedRuntimes).toBe(1);
      expect(harness.destroyedDevices).toBe(1);
    });
  });
});


describe("Studio canonical canvas shared native GPU ownership", () => {
  beforeEach(() => {
    vi.stubEnv("MODE", "production");
  });

  it("passes the native device to presentation and releases its lease once on unmount", async () => {
    const onAuthorityChange = vi.fn();
    const view = render(<StudioCanonicalVNextDryMediaCanvas {...baseProps} onAuthorityChange={onAuthorityChange} />);
    await waitFor(() => expect(onAuthorityChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: "authorized" })));
    expect(harness.releasedLeases).toBe(0);
    view.unmount();
    await waitFor(() => expect(harness.releasedLeases).toBe(1));
    expect(harness.disposedSurfaces).toBe(1);
    expect(harness.disposedRuntimes).toBe(1);
    expect(harness.destroyedDevices).toBe(0);
  });

  it.each(["context", "surface", "runtime"] as const)("releases the shared lease when %s setup fails", async (failure) => {
    if (failure === "context") vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    if (failure === "surface") harness.failSurfaceCreates = 1;
    if (failure === "runtime") harness.failRuntimeCreates = 1;
    const onAuthorityChange = vi.fn();
    const view = render(<StudioCanonicalVNextDryMediaCanvas {...baseProps} onAuthorityChange={onAuthorityChange} />);
    await waitFor(() => expect(onAuthorityChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: "unavailable" })));
    view.unmount();
    expect(harness.releasedLeases).toBe(1);
    expect(harness.disposedSurfaces).toBe(failure === "runtime" ? 1 : 0);
    expect(harness.destroyedDevices).toBe(0);
  });

  it("releases a shared acquisition that resolves after unmount without destroying peers' device", async () => {
    harness.deferDeviceCreation = true;
    const view = render(<StudioCanonicalVNextDryMediaCanvas {...baseProps} onAuthorityChange={vi.fn()} />);
    await waitFor(() => expect(harness.pendingDeviceResolvers).toHaveLength(1));
    view.unmount();
    harness.releaseDevices();
    await waitFor(() => expect(harness.releasedLeases).toBe(1));
    expect(harness.destroyedDevices).toBe(0);
  });

  it("releases the shared lease on device loss and does not release it again at unmount", async () => {
    const onAuthorityChange = vi.fn();
    const view = render(<StudioCanonicalVNextDryMediaCanvas {...baseProps} onAuthorityChange={onAuthorityChange} />);
    await waitFor(() => expect(onAuthorityChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: "authorized" })));
    harness.onDeviceLost?.({ reason: "unknown", message: "lost" } as GPUDeviceLostInfo);
    await waitFor(() => expect(harness.releasedLeases).toBe(1));
    view.unmount();
    expect(harness.releasedLeases).toBe(1);
    expect(harness.destroyedDevices).toBe(0);
  });
});
