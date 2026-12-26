import { smudgeStroke } from "./workspace/smudge";
import { warmStudioWasmDrawingToolsRuntime } from "./wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";
import {
  STUDIO_SMUDGE_WORKER_PROTOCOL_VERSION,
  studioSmudgeRequestStrokeOptions,
  studioSmudgeSuccessTransfers,
  type StudioSmudgeWorkerFailureMessage,
  type StudioSmudgeWorkerResponseMessage,
  type StudioSmudgeWorkerRunMessage,
  type StudioSmudgeWorkerSuccessMessage,
} from "./workspace/smudge-worker-protocol";

if (
  "WorkerGlobalScope" in globalThis
  && typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== "undefined"
) {
  void warmStudioWasmDrawingToolsRuntime();
}

interface StudioSmudgeWorkerScope {
  onmessage: ((event: MessageEvent<StudioSmudgeWorkerRunMessage>) => void) | null;
  postMessage(message: StudioSmudgeWorkerResponseMessage, transfer: Transferable[]): void;
}

const workerScope = globalThis as unknown as StudioSmudgeWorkerScope;

workerScope.postMessage({
  type: "studio-smudge/ready",
  version: STUDIO_SMUDGE_WORKER_PROTOCOL_VERSION,
}, []);

function serializeWorkerError(error: unknown): StudioSmudgeWorkerFailureMessage["error"] {
  if (error instanceof Error) {
    return { name: error.name || "Error", message: error.message || "문지르기 Worker 실행에 실패했어요." };
  }
  return { name: "Error", message: "문지르기 Worker 실행에 실패했어요." };
}

workerScope.onmessage = (event) => {
  const message = event.data;
  if (
    message.type !== "studio-smudge/run" ||
    message.version !== STUDIO_SMUDGE_WORKER_PROTOCOL_VERSION
  ) {
    return;
  }

  try {
    const { data, w, h, points, radiusPx, strength } = message.request;
    const result = smudgeStroke(
      data, w, h, points, radiusPx, strength, studioSmudgeRequestStrokeOptions(message.request),
    );
    const response: StudioSmudgeWorkerSuccessMessage = {
      type: "studio-smudge/success",
      version: STUDIO_SMUDGE_WORKER_PROTOCOL_VERSION,
      data: result,
    };
    workerScope.postMessage(response, studioSmudgeSuccessTransfers(response));
  } catch (error) {
    const response: StudioSmudgeWorkerFailureMessage = {
      type: "studio-smudge/failure",
      version: STUDIO_SMUDGE_WORKER_PROTOCOL_VERSION,
      error: serializeWorkerError(error),
    };
    workerScope.postMessage(response, []);
  }
};
