import { beforeEach, describe, expect, it, vi } from "vitest";

import { acquireStudioGpuPresentationDevice } from "./studio-gpu-presentation-device";

const fabricHarness = vi.hoisted(() => ({
  acquireStudioGpuDevice: vi.fn(),
}));

vi.mock("./studio-gpu-fabric", () => ({
  acquireStudioGpuDevice: fabricHarness.acquireStudioGpuDevice,
}));

function fakeGpu(input?: {
  readonly format?: GPUTextureFormat;
  readonly device?: GPUDevice;
}) {
  const device = input?.device ?? ({} as GPUDevice);
  const requestDevice = vi.fn(async () => device);
  const requestAdapter = vi.fn(async () => ({ requestDevice }));
  const getPreferredCanvasFormat = vi.fn(
    () => input?.format ?? "bgra8unorm",
  );
  return {
    gpu: {
      getPreferredCanvasFormat,
      requestAdapter,
    } as unknown as GPU,
    device,
    getPreferredCanvasFormat,
    requestAdapter,
    requestDevice,
  };
}

function fakeLease(device: GPUDevice, lost = false) {
  return {
    device,
    epoch: 7,
    lost,
    released: false,
    release: vi.fn(),
  };
}

beforeEach(() => {
  fabricHarness.acquireStudioGpuDevice.mockReset();
});

describe("acquireStudioGpuPresentationDevice", () => {
  it("preserves the native device identity and releases a shared lease exactly once", async () => {
    const createBuffer = vi.fn(function createBuffer(this: GPUDevice) {
      return this;
    });
    const physicalDestroy = vi.fn();
    const physicalDevice = {
      createBuffer,
      destroy: physicalDestroy,
    } as unknown as GPUDevice;
    const { gpu, requestAdapter } = fakeGpu({ device: physicalDevice });
    const lease = fakeLease(physicalDevice);
    fabricHarness.acquireStudioGpuDevice.mockResolvedValue(lease);

    const acquired = await acquireStudioGpuPresentationDevice({
      gpu,
      strategy: "shared",
    });

    expect(acquired).toMatchObject({
      deviceEpoch: 7,
      canvasFormat: "bgra8unorm",
      ownership: "fabric-lease",
    });
    expect(acquired?.device).toBe(physicalDevice);
    expect(fabricHarness.acquireStudioGpuDevice).toHaveBeenCalledWith({ gpu });
    expect(requestAdapter).not.toHaveBeenCalled();
    expect(acquired?.device).toBe(physicalDevice);
    expect(acquired?.device.createBuffer({} as GPUBufferDescriptor)).toBe(
      physicalDevice,
    );

    acquired?.release();
    acquired?.release();
    expect(lease.release).toHaveBeenCalledTimes(1);
    expect(physicalDestroy).not.toHaveBeenCalled();
  });

  it("keeps the explicit dedicated strategy for isolated harnesses", async () => {
    const destroy = vi.fn();
    const physicalDevice = { destroy } as unknown as GPUDevice;
    const { gpu, requestAdapter, requestDevice } = fakeGpu({
      device: physicalDevice,
      format: "rgba8unorm",
    });

    const acquired = await acquireStudioGpuPresentationDevice({
      gpu,
      strategy: "dedicated",
    });

    expect(acquired).toEqual({
      device: physicalDevice,
      deviceEpoch: 1,
      canvasFormat: "rgba8unorm",
      ownership: "dedicated",
      lost: false,
      release: expect.any(Function),
    });
    expect(requestAdapter).toHaveBeenCalledWith({
      powerPreference: "high-performance",
    });
    expect(requestDevice).toHaveBeenCalledTimes(1);
    expect(fabricHarness.acquireStudioGpuDevice).not.toHaveBeenCalled();

    acquired?.release();
    acquired?.release();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("does not throw when a dedicated device rejects destroy during loss teardown", async () => {
    const destroy = vi.fn(() => {
      throw new Error("device already lost");
    });
    const physicalDevice = { destroy } as unknown as GPUDevice;
    const { gpu } = fakeGpu({ device: physicalDevice });

    const acquired = await acquireStudioGpuPresentationDevice({
      gpu,
      strategy: "dedicated",
    });

    expect(() => acquired?.release()).not.toThrow();
    expect(() => acquired?.release()).not.toThrow();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("uses the dedicated compatibility path automatically under Vitest", async () => {
    const physicalDevice = { destroy: vi.fn() } as unknown as GPUDevice;
    const { gpu, requestAdapter } = fakeGpu({ device: physicalDevice });

    const acquired = await acquireStudioGpuPresentationDevice({ gpu });

    expect(acquired?.ownership).toBe("dedicated");
    expect(requestAdapter).toHaveBeenCalledTimes(1);
    expect(fabricHarness.acquireStudioGpuDevice).not.toHaveBeenCalled();
  });

  it("rejects unsupported presentation formats before allocating a device", async () => {
    const { gpu, requestAdapter } = fakeGpu({ format: "r8unorm" });

    await expect(
      acquireStudioGpuPresentationDevice({ gpu, strategy: "shared" }),
    ).resolves.toBeNull();
    expect(requestAdapter).not.toHaveBeenCalled();
    expect(fabricHarness.acquireStudioGpuDevice).not.toHaveBeenCalled();
  });

  it("fails closed when the shared fabric is unavailable", async () => {
    const { gpu } = fakeGpu();
    fabricHarness.acquireStudioGpuDevice.mockRejectedValue(
      new Error("adapter unavailable"),
    );

    await expect(
      acquireStudioGpuPresentationDevice({ gpu, strategy: "shared" }),
    ).resolves.toBeNull();
  });

  it("releases a lease that is already marked lost", async () => {
    const physicalDevice = {} as GPUDevice;
    const { gpu } = fakeGpu({ device: physicalDevice });
    const lease = fakeLease(physicalDevice, true);
    fabricHarness.acquireStudioGpuDevice.mockResolvedValue(lease);

    await expect(
      acquireStudioGpuPresentationDevice({ gpu, strategy: "shared" }),
    ).resolves.toBeNull();
    expect(lease.release).toHaveBeenCalledTimes(1);
  });

  it("marks dedicated devices lost and notifies onDeviceLost on unintended device loss", async () => {
    let resolveLost!: (info: GPUDeviceLostInfo) => void;
    const lost = new Promise<GPUDeviceLostInfo>((resolve) => {
      resolveLost = resolve;
    });
    const destroy = vi.fn();
    const physicalDevice = { destroy, lost } as unknown as GPUDevice;
    const { gpu } = fakeGpu({ device: physicalDevice });
    const onDeviceLost = vi.fn();

    const acquired = await acquireStudioGpuPresentationDevice({
      gpu,
      strategy: "dedicated",
      onDeviceLost,
    });
    expect(acquired?.lost).toBe(false);

    const lossInfo = { reason: "unknown", message: "driver reset" } as GPUDeviceLostInfo;
    resolveLost(lossInfo);
    await Promise.resolve();
    await Promise.resolve();

    expect(acquired?.lost).toBe(true);
    expect(onDeviceLost).toHaveBeenCalledTimes(1);
    expect(onDeviceLost).toHaveBeenCalledWith(lossInfo);
  });

  it("isolates throwing onDeviceLost callbacks on dedicated devices", async () => {
    let resolveLost!: (info: GPUDeviceLostInfo) => void;
    const lost = new Promise<GPUDeviceLostInfo>((resolve) => {
      resolveLost = resolve;
    });
    const physicalDevice = { destroy: vi.fn(), lost } as unknown as GPUDevice;
    const { gpu } = fakeGpu({ device: physicalDevice });
    const onDeviceLost = vi.fn(() => {
      throw new Error("listener boom");
    });

    const acquired = await acquireStudioGpuPresentationDevice({
      gpu,
      strategy: "dedicated",
      onDeviceLost,
    });
    resolveLost({ reason: "unknown", message: "driver reset" } as GPUDeviceLostInfo);
    await Promise.resolve();
    await Promise.resolve();

    expect(acquired?.lost).toBe(true);
    expect(onDeviceLost).toHaveBeenCalledTimes(1);
  });

  it("does not mark lost or notify onDeviceLost after an explicit release", async () => {
    let resolveLost!: (info: GPUDeviceLostInfo) => void;
    const lost = new Promise<GPUDeviceLostInfo>((resolve) => {
      resolveLost = resolve;
    });
    const destroy = vi.fn(() => {
      resolveLost({ reason: "destroyed", message: "explicit release" } as GPUDeviceLostInfo);
    });
    const physicalDevice = { destroy, lost } as unknown as GPUDevice;
    const { gpu } = fakeGpu({ device: physicalDevice });
    const onDeviceLost = vi.fn();

    const acquired = await acquireStudioGpuPresentationDevice({
      gpu,
      strategy: "dedicated",
      onDeviceLost,
    });
    acquired?.release();
    await Promise.resolve();
    await Promise.resolve();

    expect(destroy).toHaveBeenCalledTimes(1);
    expect(acquired?.lost).toBe(false);
    expect(onDeviceLost).not.toHaveBeenCalled();
  });
});