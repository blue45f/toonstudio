import { describe, expect, it } from "vitest";

import { buildSessionOptionsForProvider } from "./onnx-provider-session-options";

describe("buildSessionOptionsForProvider", () => {
  it("webnn-npu 프로바이더는 NPU 장치 타입과 sequential 최적화를 설정한다", () => {
    expect(buildSessionOptionsForProvider("webnn-npu")).toEqual({
      executionProviders: [
        {
          name: "webnn",
          deviceType: "npu",
          powerPreference: "default",
        },
      ],
      graphOptimizationLevel: "all",
      executionMode: "sequential",
    });
  });

  it("webgpu 프로바이더는 기본 검증 모드와 sequential 최적화를 설정한다", () => {
    expect(buildSessionOptionsForProvider("webgpu")).toEqual({
      executionProviders: [{ name: "webgpu", validationMode: "basic" }],
      graphOptimizationLevel: "all",
      executionMode: "sequential",
    });
  });

  it("wasm 프로바이더는 wasm EP와 sequential 최적화를 설정한다", () => {
    expect(buildSessionOptionsForProvider("wasm")).toEqual({
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
      executionMode: "sequential",
    });
  });
});
