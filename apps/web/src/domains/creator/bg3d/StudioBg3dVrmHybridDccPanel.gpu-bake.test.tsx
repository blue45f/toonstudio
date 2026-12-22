// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { disposeStudioWebGpuComputeDevicePool, type StudioWebGpuPoolBufferLike } from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import type { StudioVrmXpbdGarmentGpuDeviceLike } from "../vrm/studio-vrm-webgpu-xpbd-garment-compute";
import { StudioBg3dVrmHybridDccPanel } from "./StudioBg3dVrmHybridDccPanel";

function createSafeMockGpuDevice(): StudioVrmXpbdGarmentGpuDeviceLike {
  const byHandle = new WeakMap<StudioWebGpuPoolBufferLike, { label: string; size: number; data: Uint8Array }>();
  return {
    lost: new Promise(() => undefined),
    limits: {
      maxStorageBuffersPerShaderStage: 8, maxStorageBufferBindingSize: 128 * 1024 * 1024, maxBufferSize: 256 * 1024 * 1024,
      maxComputeWorkgroupSizeX: 256, maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupsPerDimension: 65_535,
    },
    queue: {
      writeBuffer(buffer, bufferOffset, data) {
        const rec = byHandle.get(buffer);
        if (!rec) return;
        const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        rec.data.set(bytes.subarray(0, Math.min(bytes.length, rec.size - bufferOffset)), bufferOffset);
      },
      submit() { /* noop */ },
    },
    createShaderModule: (d) => ({ label: d.label }),
    createComputePipeline: (d) => ({ label: d.label, getBindGroupLayout: () => ({}) }),
    createBuffer(d) {
      const rec = { label: d.label, size: d.size, data: new Uint8Array(d.size) };
      const handle: StudioWebGpuPoolBufferLike = {
        size: d.size,
        usage: d.usage,
        async mapAsync() { /* noop */ },
        getMappedRange(offset = 0, size = rec.size - offset) { return rec.data.slice(offset, offset + size).buffer; },
        unmap() { /* noop */ },
        destroy() { /* noop */ },
      };
      byHandle.set(handle, rec);
      return handle;
    },
    createBindGroup: (d) => ({ label: d.label }),
    createCommandEncoder() {
      return {
        beginComputePass: () => ({ setPipeline: () => undefined, setBindGroup: () => undefined, dispatchWorkgroups: () => undefined, end: () => undefined }),
        copyBufferToBuffer(src, srcOff, dst, dstOff, size) {
          const s = byHandle.get(src);
          const d = byHandle.get(dst);
          if (!s || !d) return;
          if (d.label.includes("readback-pos")) {
            const count = size / 16;
            const vec4 = new Float32Array(count * 4);
            for (let i = 0; i < count; i += 1) vec4.set([2.0 + i * 0.001, 1.4, 2.0, 1], i * 4);
            d.data.set(new Uint8Array(vec4.buffer).subarray(0, size), dstOff);
            return;
          }
          d.data.set(s.data.subarray(srcOff, srcOff + size), dstOff);
        },
        finish: () => ({}),
      };
    },
  };
}

afterEach(cleanup);

describe("StudioBg3dVrmHybridDccPanel XPBD WebGPU 베이크 연결", () => {
  it("기본 닫힘 details 내부에 min-h-11 실행 버튼을 두고 GPU 미지원 시 ADR-0018 오류를 표시한다", async () => {
    const onGpuBakeResult = vi.fn();
    render(<StudioBg3dVrmHybridDccPanel gpuDevice={null} onGpuBakeResult={onGpuBakeResult} />);

    const details = screen.getByTestId("bg3d-vrm-xpbd-gpu-bake-details") as HTMLDetailsElement;
    expect(details.open).toBe(false);

    const runBtn = screen.getByTestId("bg3d-vrm-xpbd-gpu-bake-run");
    expect(runBtn.textContent).toBe("의상 포즈 WebGPU 베이크 실행");
    expect(runBtn.className).toContain("min-h-11");

    fireEvent.click(runBtn);
    const result = await screen.findByTestId("bg3d-vrm-xpbd-gpu-bake-result");
    expect(result.textContent).toContain("상태: unavailable");
    expect(result.textContent).toContain("자동 전환 없음");
    expect(screen.getByTestId("bg3d-vrm-xpbd-gpu-bake-error")).toBeTruthy();
    expect(onGpuBakeResult).toHaveBeenCalledOnce();
  });

  it("풀링된 GPUDevice에서 2회 베이크 시 상태 ready · 웜 할당 0건 · 관통 정점 0개를 표시한다", async () => {
    const device = createSafeMockGpuDevice();
    render(<StudioBg3dVrmHybridDccPanel gpuDevice={device} />);

    const runBtn = screen.getByTestId("bg3d-vrm-xpbd-gpu-bake-run");
    fireEvent.click(runBtn);
    expect(await screen.findByText(/상태: ready/u)).toBeTruthy();

    fireEvent.click(runBtn);
    expect(await screen.findByText(/웜 할당 0건/u)).toBeTruthy();
    const result = screen.getByTestId("bg3d-vrm-xpbd-gpu-bake-result");
    expect(result.textContent).toContain("관통 정점 0개");
    expect(result.textContent).toContain("ms");
    disposeStudioWebGpuComputeDevicePool(device);
  });
});
