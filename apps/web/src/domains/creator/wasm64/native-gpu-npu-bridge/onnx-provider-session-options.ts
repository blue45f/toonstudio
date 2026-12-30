import type { InferenceSession } from "onnxruntime-web";

/** 단일 캐스케이드 프로바이더용 ONNX Runtime Web SessionOptions를 구성한다. */
export function buildSessionOptionsForProvider(
  provider: "webnn-npu" | "webgpu" | "wasm",
): InferenceSession.SessionOptions {
  if (provider === "webnn-npu") {
    return {
      executionProviders: [
        {
          name: "webnn",
          deviceType: "npu",
          powerPreference: "default",
        },
      ],
      graphOptimizationLevel: "all",
      executionMode: "sequential",
    };
  }
  if (provider === "webgpu") {
    return {
      executionProviders: [{ name: "webgpu", validationMode: "basic" }],
      graphOptimizationLevel: "all",
      executionMode: "sequential",
    };
  }
  return {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
    executionMode: "sequential",
  };
}
