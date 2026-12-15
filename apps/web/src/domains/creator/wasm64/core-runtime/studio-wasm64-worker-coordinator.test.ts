import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBrowserNpuAccelerator } from "../../sab-npu-pipeline/studio-browser-npu-accelerator";
import {
  disposeSharedStudioNpuAccelerator,
  getSharedStudioNpuAccelerator,
} from "./studio-wasm64-worker-coordinator";

describe("getSharedStudioNpuAccelerator recovery and disposal", () => {
  afterEach(async () => {
    await disposeSharedStudioNpuAccelerator();
    vi.restoreAllMocks();
  });

  it("clears cached NPU init promise on rejection so subsequent calls recover", async () => {
    const destroy = vi.fn();
    const recoveredInstance = await StudioBrowserNpuAccelerator.create({
      ml: { createContext: vi.fn(async () => ({ deviceType: "npu", destroy })) },
    });
    const createSpy = vi
      .spyOn(StudioBrowserNpuAccelerator, "create")
      .mockRejectedValueOnce(new Error("transient NPU init failure"))
      .mockResolvedValueOnce(recoveredInstance);

    await expect(getSharedStudioNpuAccelerator()).rejects.toThrow(
      "transient NPU init failure",
    );

    const firstRecovered = await getSharedStudioNpuAccelerator();
    const secondRecovered = await getSharedStudioNpuAccelerator();
    expect(firstRecovered).toBe(recoveredInstance);
    expect(secondRecovered).toBe(recoveredInstance);
    expect(createSpy).toHaveBeenCalledTimes(2);

    await disposeSharedStudioNpuAccelerator();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(recoveredInstance.disposed).toBe(true);
  });
});
