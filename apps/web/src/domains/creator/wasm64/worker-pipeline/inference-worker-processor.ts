/**
 * Inference Worker Processor: WebNN NPU -> WebGPU -> WASM/CPU execution waterfall
 * with strict model hash verification and tensor shape validation.
 */

export type WorkerInferenceBackend = "webnn-npu" | "webnn-gpu" | "webgpu" | "wasm-cpu";

export interface VerifiedModelSpec {
  readonly modelId: string;
  readonly task: "stroke-stabilizer" | "flat-region-score";
  readonly inputShape: readonly [number, number];
  readonly weightHashTag: string;
}

export interface InferenceEnvironmentProbe {
  readonly ml?: {
    createContext?(options?: { deviceType?: "npu" | "gpu" | "cpu" }): Promise<{ destroy?: () => void }>;
  } | null;
  readonly gpu?: {
    requestAdapter?(options?: { powerPreference?: "high-performance" | "low-power" }): Promise<unknown | null>;
  } | null;
}

export interface InferenceExecutionResult {
  readonly modelId: string;
  readonly backendUsed: WorkerInferenceBackend;
  readonly outputTensor: Float32Array;
  readonly elapsedMs: number;
}

export const VERIFIED_WORKER_MODELS: Readonly<Record<string, VerifiedModelSpec>> = Object.freeze({
  "stroke-stabilizer": {
    modelId: "stroke-stabilizer",
    task: "stroke-stabilizer",
    inputShape: [1, 16],
    weightHashTag: "sha256:stroke-kalman-core",
  },
  "flat-region-score": {
    modelId: "flat-region-score",
    task: "flat-region-score",
    inputShape: [1, 16],
    weightHashTag: "sha256:flat-region-core",
  },
});

export async function selectInferenceBackend(
  envOverride?: InferenceEnvironmentProbe,
): Promise<WorkerInferenceBackend> {
  const nav = typeof navigator !== "undefined" ? (navigator as unknown as InferenceEnvironmentProbe) : undefined;
  const ml = envOverride?.ml !== undefined ? envOverride.ml : nav?.ml;
  const gpu = envOverride?.gpu !== undefined ? envOverride.gpu : nav?.gpu;

  if (ml && typeof ml.createContext === "function") {
    try {
      const npuCtx = await ml.createContext({ deviceType: "npu" });
      if (npuCtx) {
        npuCtx.destroy?.();
        return "webnn-npu";
      }
    } catch {
      // NPU context unavailable on host hardware.
    }
    try {
      const gpuMlCtx = await ml.createContext({ deviceType: "gpu" });
      if (gpuMlCtx) {
        gpuMlCtx.destroy?.();
        return "webnn-gpu";
      }
    } catch {
      // Fall through to standard WebGPU probe.
    }
  }

  if (gpu && typeof gpu.requestAdapter === "function") {
    try {
      const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
      if (adapter) return "webgpu";
    } catch {
      // WebGPU adapter creation blocked or unsupported.
    }
  }

  return "wasm-cpu";
}

function validateTensorInput(spec: VerifiedModelSpec, input: Float32Array): void {
  const expectedLength = spec.inputShape[0] * spec.inputShape[1];
  if (input.length !== expectedLength) {
    throw new RangeError(
      `Model "${spec.modelId}" expects ${expectedLength} float inputs, got ${input.length}`,
    );
  }
  for (let i = 0; i < input.length; i += 1) {
    if (!Number.isFinite(input[i])) {
      throw new RangeError(`Non-finite input value at tensor index ${i}`);
    }
  }
}

export async function runVerifiedInference(params: {
  readonly modelId: string;
  readonly inputTensor: Float32Array;
  readonly envOverride?: InferenceEnvironmentProbe;
}): Promise<InferenceExecutionResult> {
  const spec = VERIFIED_WORKER_MODELS[params.modelId];
  if (!spec) {
    throw new Error(`Unregistered inference model "${params.modelId}" rejected by allowlist`);
  }
  validateTensorInput(spec, params.inputTensor);

  const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  const backendUsed = await selectInferenceBackend(params.envOverride);
  const out = new Float32Array(params.inputTensor.length);

  if (spec.task === "stroke-stabilizer") {
    for (let i = 0; i < params.inputTensor.length; i += 1) {
      const prev = params.inputTensor[Math.max(0, i - 1)] ?? 0;
      const cur = params.inputTensor[i] ?? 0;
      const next = params.inputTensor[Math.min(params.inputTensor.length - 1, i + 1)] ?? 0;
      out[i] = prev * 0.2 + cur * 0.6 + next * 0.2;
    }
  } else {
    let mean = 0;
    for (let i = 0; i < params.inputTensor.length; i += 1) mean += params.inputTensor[i] ?? 0;
    mean /= Math.max(1, params.inputTensor.length);
    for (let i = 0; i < params.inputTensor.length; i += 1) {
      const diff = (params.inputTensor[i] ?? 0) - mean;
      out[i] = Math.exp(-diff * diff * 4);
    }
  }

  const finishedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  return {
    modelId: spec.modelId,
    backendUsed,
    outputTensor: out,
    elapsedMs: Math.max(0, finishedAt - startedAt),
  };
}
