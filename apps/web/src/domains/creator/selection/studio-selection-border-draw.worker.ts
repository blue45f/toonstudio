import { executeStudioSelectionBorderDrawRequest } from "./studio-selection-border-draw-worker-runtime";
import {
  STUDIO_SELECTION_BORDER_DRAW_WORKER_PROTOCOL_VERSION,
  studioSelectionBorderDrawResponseTransfers,
  type StudioSelectionBorderDrawWorkerResponseMessage,
  type StudioSelectionBorderDrawWorkerRunMessage,
} from "./studio-selection-border-draw-worker-protocol";

interface StudioSelectionBorderDrawWorkerScope {
  onmessage: ((event: MessageEvent<StudioSelectionBorderDrawWorkerRunMessage>) => void) | null;
  postMessage(message: StudioSelectionBorderDrawWorkerResponseMessage, transfer: Transferable[]): void;
}

const workerScope = globalThis as unknown as StudioSelectionBorderDrawWorkerScope;
const version = STUDIO_SELECTION_BORDER_DRAW_WORKER_PROTOCOL_VERSION;

workerScope.postMessage({ type: "studio-selection-border-draw/ready", version }, []);

workerScope.onmessage = (event) => {
  const message = event.data;
  if (message.type !== "studio-selection-border-draw/run" || message.version !== version) return;
  let response: StudioSelectionBorderDrawWorkerResponseMessage;
  try {
    response = { type: "studio-selection-border-draw/success", version, coverage: executeStudioSelectionBorderDrawRequest(message.request) };
  } catch (error) {
    response = {
      type: "studio-selection-border-draw/failure",
      version,
      error: error instanceof Error
        ? { name: error.name || "Error", message: error.message || "선택 테두리 그리기에 실패했어요." }
        : { name: "Error", message: "선택 테두리 그리기에 실패했어요." },
    };
  }
  workerScope.postMessage(response, studioSelectionBorderDrawResponseTransfers(response));
};
