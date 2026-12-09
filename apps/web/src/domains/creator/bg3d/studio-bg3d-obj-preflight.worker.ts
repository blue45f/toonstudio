/// <reference lib="webworker" />

import {
  STUDIO_BG3D_OBJ_PREFLIGHT_WORKER_PROTOCOL_VERSION,
  isStudioBg3dObjPreflightWorkerRequest,
  studioBg3dObjPreflightWorkerResponseTransfers,
  type StudioBg3dObjPreflightWorkerFailureCode,
  type StudioBg3dObjPreflightWorkerRequest,
  type StudioBg3dObjPreflightWorkerResponse,
} from "./studio-bg3d-obj-preflight-worker-protocol";

const scope = self as unknown as DedicatedWorkerGlobalScope;
let activeIdentity: string | null = null;

function identityOf(request: StudioBg3dObjPreflightWorkerRequest): string {
  return `${request.generationId}:${request.requestId}`;
}

function failureCode(error: unknown, runtime: typeof import("./studio-bg3d-obj-preflight-worker-runtime") | null): StudioBg3dObjPreflightWorkerFailureCode {
  return runtime && error instanceof runtime.StudioBg3dObjPreflightWorkerRuntimeError
    ? error.code
    : "parse-failed";
}

function postProgress(
  request: StudioBg3dObjPreflightWorkerRequest,
  stage: "decoding" | "scanning",
  progress: number,
): void {
  const response: StudioBg3dObjPreflightWorkerResponse = {
    version: STUDIO_BG3D_OBJ_PREFLIGHT_WORKER_PROTOCOL_VERSION,
    kind: "progress",
    requestId: request.requestId,
    generationId: request.generationId,
    stage,
    progress,
  };
  scope.postMessage(response);
}

async function execute(request: StudioBg3dObjPreflightWorkerRequest): Promise<void> {
  let runtime: typeof import("./studio-bg3d-obj-preflight-worker-runtime") | null = null;
  try {
    runtime = await import("./studio-bg3d-obj-preflight-worker-runtime");
    postProgress(request, "decoding", 0.08);
    postProgress(request, "scanning", 0.32);
    const result = runtime.preflightStudioBg3dObjWorkerRequest(request);
    const response: StudioBg3dObjPreflightWorkerResponse = {
      version: STUDIO_BG3D_OBJ_PREFLIGHT_WORKER_PROTOCOL_VERSION,
      kind: "result",
      requestId: request.requestId,
      generationId: request.generationId,
      result,
    };
    scope.postMessage(response, studioBg3dObjPreflightWorkerResponseTransfers(response));
  } catch (error) {
    const response: StudioBg3dObjPreflightWorkerResponse = {
      version: STUDIO_BG3D_OBJ_PREFLIGHT_WORKER_PROTOCOL_VERSION,
      kind: "error",
      requestId: request.requestId,
      generationId: request.generationId,
      code: failureCode(error, runtime),
    };
    scope.postMessage(response);
  } finally {
    activeIdentity = null;
  }
}

scope.addEventListener("message", (event: MessageEvent<unknown>) => {
  const request = event.data;
  if (!isStudioBg3dObjPreflightWorkerRequest(request) || activeIdentity !== null) return;
  activeIdentity = identityOf(request);
  void execute(request);
});
