import { computeStudioImageTraceGridJob } from "./workspace/image-trace-grid";
import {
  STUDIO_IMAGE_TRACE_WORKER_PROTOCOL_VERSION,
  studioImageTraceResponseTransfers,
  type StudioImageTraceWorkerFailureMessage,
  type StudioImageTraceWorkerResponseMessage,
  type StudioImageTraceWorkerRunMessage,
  type StudioImageTraceWorkerSuccessMessage,
} from "./workspace/image-trace-worker-protocol";
import { setStudioWasmDrawingToolsAccelerationEnabled } from "./wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";

interface StudioImageTraceWorkerScope {
  onmessage: ((event: MessageEvent<StudioImageTraceWorkerRunMessage>) => void) | null;
  postMessage(message: StudioImageTraceWorkerResponseMessage, transfer: Transferable[]): void;
}

const workerScope = globalThis as unknown as StudioImageTraceWorkerScope;

// 이 Worker는 동기 작업 한 번의 응답 직후 종료된다. 다음 작업을 위한 비동기
// WASM 예열은 사용할 기회가 없으며, 종료 때 모듈 요청이 중간에 끊길 수 있다.
// 이 전용 Worker의 런타임만 설정한다. 편집기와 장기 실행 Worker는 별도 인스턴스다.
setStudioWasmDrawingToolsAccelerationEnabled(false);

workerScope.postMessage({
  type: "studio-image-trace/ready",
  version: STUDIO_IMAGE_TRACE_WORKER_PROTOCOL_VERSION,
}, []);

function serializeWorkerError(error: unknown): StudioImageTraceWorkerFailureMessage["error"] {
  if (error instanceof Error) {
    return { name: error.name || "Error", message: error.message || "이미지 트레이스 Worker 실행에 실패했어요." };
  }
  return { name: "Error", message: "이미지 트레이스 Worker 실행에 실패했어요." };
}

workerScope.onmessage = (event) => {
  const message = event.data;
  if (
    message.type !== "studio-image-trace/run" ||
    message.version !== STUDIO_IMAGE_TRACE_WORKER_PROTOCOL_VERSION
  ) {
    return;
  }

  try {
    const { data, width, height, preset } = message.request;
    const job = computeStudioImageTraceGridJob(data, width, height, preset);
    if (!job) throw new Error("트레이싱할 픽셀 격자를 만들지 못했어요.");
    const response: StudioImageTraceWorkerSuccessMessage = {
      type: "studio-image-trace/success",
      version: STUDIO_IMAGE_TRACE_WORKER_PROTOCOL_VERSION,
      grid: job.grid,
      layers: job.layers,
    };
    workerScope.postMessage(response, studioImageTraceResponseTransfers(response));
  } catch (error) {
    const response: StudioImageTraceWorkerFailureMessage = {
      type: "studio-image-trace/failure",
      version: STUDIO_IMAGE_TRACE_WORKER_PROTOCOL_VERSION,
      error: serializeWorkerError(error),
    };
    workerScope.postMessage(response, []);
  }
};
