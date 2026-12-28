import { acquireStudioGpuDevice } from "./studio-gpu-fabric";

export type StudioGpuCanvasFormat = "bgra8unorm" | "rgba8unorm";
export type StudioGpuPresentationDeviceStrategy =
  | "auto"
  | "shared"
  | "dedicated";

export interface StudioGpuPresentationDeviceOptions {
  /** Test/embed override. Omit to resolve the browser WebGPU entry point. */
  readonly gpu?: GPU | null;
  /**
   * `auto` uses the shared Studio GPU fabric in product builds and a dedicated device in Vitest.
   * Tests that exercise the production ownership path should request `shared` explicitly.
   */
  readonly strategy?: StudioGpuPresentationDeviceStrategy;
  /**
   * Optional loss callback for dedicated devices (`strategy: "dedicated"` or Vitest default).
   * Ignored after an explicit `release()`. Shared `fabric-lease` callers should subscribe via
   * `onStudioGpuDeviceLost` or the presentation surface/runtime handlers.
   */
  readonly onDeviceLost?: (info: GPUDeviceLostInfo) => void;
}

export interface StudioGpuPresentationDevice {
  /** Native WebIDL object; never wrap it before passing it to GPUCanvasContext. */
  readonly device: GPUDevice;
  readonly deviceEpoch: number;
  readonly canvasFormat: StudioGpuCanvasFormat;
  readonly ownership: "fabric-lease" | "dedicated";
  /** True after an unintended `device.lost`; stays false after an explicit `release()`. */
  readonly lost?: boolean;
  /** Idempotently releases this ownership; never destroy a borrowed physical device directly. */
  readonly release: () => void;
}

function browserGpu(): GPU | null {
  if (typeof navigator === "undefined") return null;
  return (navigator as Navigator & { readonly gpu?: GPU }).gpu ?? null;
}

function preferredCanvasFormat(gpu: GPU): StudioGpuCanvasFormat | null {
  try {
    if (typeof gpu.getPreferredCanvasFormat !== "function") return null;
    const format = gpu.getPreferredCanvasFormat();
    return format === "bgra8unorm" || format === "rgba8unorm" ? format : null;
  } catch {
    return null;
  }
}

function resolvedStrategy(
  strategy: StudioGpuPresentationDeviceStrategy | undefined,
): Exclude<StudioGpuPresentationDeviceStrategy, "auto"> {
  if (strategy === "shared" || strategy === "dedicated") return strategy;
  return import.meta.env.MODE === "test" ? "dedicated" : "shared";
}

function once(release: () => void): () => void {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    release();
  };
}

function safeDestroyDedicatedDevice(device: GPUDevice): void {
  try {
    device.destroy();
  } catch {
    // Teardown must stay fail-closed. Browsers/providers can surface an exception after a
    // device-loss or already-destroyed transition; React unmount/recovery must not crash the
    // Studio while cleaning up a dedicated compatibility device.
  }
}

async function acquireDedicatedDevice(
  gpu: GPU,
  canvasFormat: StudioGpuCanvasFormat,
  onDeviceLost?: (info: GPUDeviceLostInfo) => void,
): Promise<StudioGpuPresentationDevice | null> {
  try {
    const adapter = await gpu.requestAdapter({
      powerPreference: "high-performance",
    });
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    let lost = false;
    let releasedByCaller = false;
    const lostPromise = (device as { readonly lost?: Promise<GPUDeviceLostInfo> }).lost;
    if (lostPromise && typeof lostPromise.then === "function") {
      void lostPromise.then(
        (info) => {
          if (releasedByCaller) return;
          lost = true;
          if (!onDeviceLost) return;
          try {
            onDeviceLost(info);
          } catch {
            // Consumer callback failures must not surface as unhandled promise rejections.
          }
        },
        () => {
          if (releasedByCaller) return;
          lost = true;
        },
      );
    }
    return Object.freeze({
      device,
      deviceEpoch: 1,
      canvasFormat,
      ownership: "dedicated" as const,
      get lost() {
        return lost;
      },
      release: once(() => {
        releasedByCaller = true;
        safeDestroyDedicatedDevice(device);
      }),
    });
  } catch {
    return null;
  }
}

async function acquireSharedDevice(
  gpu: GPU,
  canvasFormat: StudioGpuCanvasFormat,
): Promise<StudioGpuPresentationDevice | null> {
  const lease = await acquireStudioGpuDevice({ gpu }).catch(() => null);
  if (!lease) return null;
  if (lease.lost) {
    lease.release();
    return null;
  }
  return Object.freeze({
    device: lease.device,
    deviceEpoch: lease.epoch,
    canvasFormat,
    ownership: "fabric-lease" as const,
    get lost() {
      return lease.lost;
    },
    release: once(() => lease.release()),
  });
}

/**
 * Acquires a presentation-capable GPUDevice without leaking ownership into React components.
 *
 * Product callers borrow the single StudioGpuFabric device and explicitly release their lease.
 * The device must remain the actual WebIDL object: a Proxy facade can call bound methods but
 * fails the native GPUCanvasContext.configure device brand check. The dedicated strategy uses
 * the same release contract and remains available for isolated harnesses.
 */
export async function acquireStudioGpuPresentationDevice(
  options?: StudioGpuPresentationDeviceOptions,
): Promise<StudioGpuPresentationDevice | null> {
  const gpu = options && "gpu" in options ? options.gpu ?? null : browserGpu();
  if (!gpu) return null;
  const canvasFormat = preferredCanvasFormat(gpu);
  if (!canvasFormat) return null;

  return resolvedStrategy(options?.strategy) === "dedicated"
    ? acquireDedicatedDevice(gpu, canvasFormat, options?.onDeviceLost)
    : acquireSharedDevice(gpu, canvasFormat);
}