import { describe, expect, it, vi } from "vitest";

import {
  probeBestNpuBackendTier,
  StudioBrowserNpuAccelerator,
} from "./studio-browser-npu-accelerator";

describe("StudioBrowserNpuAccelerator WebNN MLContext lifecycle", () => {
  it("destroys probed WebNN MLContext immediately during standalone tier probe", async () => {
    const destroy = vi.fn();
    const createContext = vi.fn(async () => ({ deviceType: "npu", destroy }));

    const tier = await probeBestNpuBackendTier({ ml: { createContext } });
    expect(tier).toBe("webnn-npu");
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("retains the created WebNN MLContext and destroys it once on dispose", async () => {
    const destroy = vi.fn();
    const context = { deviceType: "npu", destroy };
    const createContext = vi.fn(async () => context);

    const accelerator = await StudioBrowserNpuAccelerator.create({
      ml: { createContext },
    });

    expect(accelerator.tier).toBe("webnn-npu");
    expect(accelerator.webNnContext).toBe(context);
    expect(accelerator.disposed).toBe(false);
    expect(destroy).not.toHaveBeenCalled();

    accelerator.dispose();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(accelerator.webNnContext).toBeNull();
    expect(accelerator.disposed).toBe(true);

    // Idempotent second dispose does not re-invoke destroy.
    accelerator.dispose();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("swallows teardown errors from MLContext.destroy and falls back cleanly on WebNN rejection", async () => {
    const throwingContext = {
      deviceType: "npu",
      destroy: vi.fn(() => {
        throw new Error("driver already reset");
      }),
    };
    const accelerator = await StudioBrowserNpuAccelerator.create({
      ml: { createContext: vi.fn(async () => throwingContext) },
    });
    expect(() => accelerator.dispose()).not.toThrow();
    expect(accelerator.webNnContext).toBeNull();
    expect(accelerator.disposed).toBe(true);

    const gpuDestroy = vi.fn();
    const fallback = await StudioBrowserNpuAccelerator.create({
      ml: {
        createContext: vi.fn(async () => {
          throw new Error("npu unsupported");
        }),
      },
      gpu: {
        requestAdapter: vi.fn(async () => ({
          requestDevice: vi.fn(async () => ({ destroy: gpuDestroy })),
        })),
      },
    });
    expect(fallback.tier).toBe("webgpu-compute");
    expect(fallback.webNnContext).toBeNull();
    expect(gpuDestroy).toHaveBeenCalledTimes(1);
    fallback.dispose();
  });
});
