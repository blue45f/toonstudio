/**
 * Dedicated Inference Worker: executes verified local NPU/GPU/CPU inference tasks off the main thread.
 */

import { runVerifiedInference } from "./inference-worker-processor";

export type InferenceWorkerRequest = {
  readonly id: number;
  readonly epoch: number;
  readonly type: "infer";
  readonly modelId: string;
  readonly inputTensor: Float32Array;
};

const scope = globalThis as unknown as {
  addEventListener(type: "message", handler: (event: MessageEvent<InferenceWorkerRequest>) => void): void;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

async function handleInferenceMessage(msg: InferenceWorkerRequest): Promise<void> {
  try {
    const result = await runVerifiedInference({
      modelId: msg.modelId,
      inputTensor: msg.inputTensor,
    });
    scope.postMessage(
      {
        id: msg.id,
        epoch: msg.epoch,
        ok: true,
        backendUsed: result.backendUsed,
        outputTensor: result.outputTensor,
        elapsedMs: result.elapsedMs,
      },
      [result.outputTensor.buffer],
    );
  } catch (err) {
    scope.postMessage({
      id: msg.id,
      epoch: msg.epoch,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

if (typeof scope.addEventListener === "function") {
  scope.addEventListener("message", (event) => {
    void handleInferenceMessage(event.data);
  });
}
