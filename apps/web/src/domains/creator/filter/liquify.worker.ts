import { planStudioLiquifySessionRun } from "../liquify/studio-liquify-session-field";
import { applyLiquifyDisplacement, buildLiquifyDisplacementField } from "../studio-liquify";
import { warmStudioWasmDrawingToolsRuntime } from "../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";
import {
  STUDIO_LIQUIFY_WORKER_PROTOCOL_VERSION,
  assertStudioLiquifyRequest,
  studioLiquifySuccessTransfers,
  type StudioLiquifyWorkerFailureMessage,
  type StudioLiquifyWorkerResponseMessage,
  type StudioLiquifyWorkerRunMessage,
  type StudioLiquifyWorkerSuccessMessage,
} from "./liquify-worker-protocol";

if (
  "WorkerGlobalScope" in globalThis
  && typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== "undefined"
) {
  void warmStudioWasmDrawingToolsRuntime();
}

interface StudioLiquifyWorkerScope {
  onmessage: ((event: MessageEvent<StudioLiquifyWorkerRunMessage>) => void) | null;
  postMessage(message: StudioLiquifyWorkerResponseMessage, transfer: Transferable[]): void;
}

const workerScope = globalThis as unknown as StudioLiquifyWorkerScope;

workerScope.postMessage({
  type: "studio-liquify/ready",
  version: STUDIO_LIQUIFY_WORKER_PROTOCOL_VERSION,
}, []);

function serializeWorkerError(error: unknown): StudioLiquifyWorkerFailureMessage["error"] {
  if (error instanceof Error) {
    return { name: error.name || "Error", message: error.message || "리퀴파이 Worker 실행에 실패했어요." };
  }
  return { name: "Error", message: "리퀴파이 Worker 실행에 실패했어요." };
}

// 기본 client가 capacity 1로 직렬화하므로 이 런타임은 ready를 한 번만 보낸 뒤 순차 run 요청을
// 계속 받는다. 요청별 상태는 아래 handler 지역 변수에만 두어 stroke 간 픽셀/field가 섞이지 않는다.
workerScope.onmessage = (event) => {
  const message = event.data;
  if (
    !message ||
    typeof message !== "object" ||
    message.type !== "studio-liquify/run" ||
    message.version !== STUDIO_LIQUIFY_WORKER_PROTOCOL_VERSION
  ) {
    return;
  }

  try {
    assertStudioLiquifyRequest(message.request);
    const { request } = message;
    const { src, dst } = request;
    const canvasWidth = request.region?.canvasWidth ?? src.width;
    const canvasHeight = request.region?.canvasHeight ?? src.height;
    const isStroke = "stroke" in request;
    const field = isStroke
      ? buildLiquifyDisplacementField(
          request.stroke.points,
          request.stroke.radiusPx,
          request.stroke.strength,
          canvasWidth,
          canvasHeight,
          request.stroke.options,
        )
      : request.field;
    // 세션 필드 합성·보정도 이 Worker 안에서 한다(메인 스레드는 필드 계산을 하지 않는다).
    const plan = planStudioLiquifySessionRun({
      field,
      isStroke,
      returnField: isStroke && request.returnField === true,
      ...(isStroke && request.accumulate ? { accumulate: request.accumulate } : {}),
      ...(!isStroke && request.refine ? { refine: request.refine } : {}),
      canvasWidth,
      canvasHeight,
    });
    if (plan.applyField) applyLiquifyDisplacement(src, dst, plan.applyField, {
      ...(request.region === undefined ? {} : { region: request.region }),
    });
    const response: StudioLiquifyWorkerSuccessMessage = {
      type: "studio-liquify/success",
      version: STUDIO_LIQUIFY_WORKER_PROTOCOL_VERSION,
      applied: plan.applyField !== null,
      dst,
      // 세션 필드는 이 요청 지역 값이라 소유권을 그대로 넘겨도 다른 요청과 섞이지 않는다.
      ...(plan.sessionField ? { field: plan.sessionField } : {}),
      ...(plan.composed === undefined ? {} : { fieldComposed: plan.composed }),
      ...(plan.hasDisplacement === undefined ? {} : { fieldHasDisplacement: plan.hasDisplacement }),
    };
    workerScope.postMessage(response, studioLiquifySuccessTransfers(response));
  } catch (error) {
    const response: StudioLiquifyWorkerFailureMessage = {
      type: "studio-liquify/failure",
      version: STUDIO_LIQUIFY_WORKER_PROTOCOL_VERSION,
      error: serializeWorkerError(error),
    };
    workerScope.postMessage(response, []);
  }
};
