/**
 * 선택 테두리 그리기 계산을 한 번 쓰는 모듈 Worker 로 돌린다. 준비 신호를 받은 뒤 요청을 보내고, 취소하면
 * Worker 를 끝낸다. Worker 를 쓸 수 없으면 메인 스레드에서 대신 돌리지 않고 거절한다(큰 그림에서 화면이 멈추지 않게).
 */
import {
  assertStudioSelectionBorderDrawWorkerRequest,
  isStudioSelectionBorderDrawCoverage,
  STUDIO_SELECTION_BORDER_DRAW_WORKER_PROTOCOL_VERSION,
  type StudioSelectionBorderDrawWorkerRequest,
  type StudioSelectionBorderDrawWorkerResponseMessage,
  type StudioSelectionBorderDrawWorkerRunMessage,
} from "./studio-selection-border-draw-worker-protocol";

export interface StudioSelectionBorderDrawWorkerLike {
  onmessage: ((event: MessageEvent<StudioSelectionBorderDrawWorkerResponseMessage>) => void) | null;
  onerror: ((event: { readonly error?: unknown; readonly message?: string; preventDefault?(): void }) => void) | null;
  postMessage(message: StudioSelectionBorderDrawWorkerRunMessage, transfer: Transferable[]): void;
  terminate(): void;
}

export type StudioSelectionBorderDrawWorkerFactory = () => StudioSelectionBorderDrawWorkerLike | null;

const READY_TIMEOUT_MS = 3_000;

/** Vite 가 이 URL 형태를 정적으로 찾아 별도 모듈 Worker 청크를 만든다. */
export function createStudioSelectionBorderDrawModuleWorker(): StudioSelectionBorderDrawWorkerLike | null {
  if (typeof Worker !== "function") return null;
  return new Worker(new URL("./studio-selection-border-draw.worker.ts", import.meta.url), {
    type: "module",
    name: "toonstudio-selection-border-draw",
  }) as unknown as StudioSelectionBorderDrawWorkerLike;
}

function abortError(): Error {
  if (typeof DOMException === "function") return new DOMException("선택 테두리 그리기를 취소했어요.", "AbortError");
  const error = new Error("선택 테두리 그리기를 취소했어요.");
  error.name = "AbortError";
  return error;
}

export async function runStudioSelectionBorderDrawWorker(
  request: StudioSelectionBorderDrawWorkerRequest,
  options: { readonly signal?: AbortSignal; readonly workerFactory?: StudioSelectionBorderDrawWorkerFactory } = {},
): Promise<Uint8ClampedArray> {
  const { signal } = options;
  if (signal?.aborted) throw abortError();
  assertStudioSelectionBorderDrawWorkerRequest(request);
  let created: StudioSelectionBorderDrawWorkerLike | null;
  try {
    created = (options.workerFactory ?? createStudioSelectionBorderDrawModuleWorker)();
  } catch {
    created = null;
  }
  if (!created) throw new Error("선택 테두리 그리기 Worker를 만들 수 없어요.");
  const active = created;
  const version = STUDIO_SELECTION_BORDER_DRAW_WORKER_PROTOCOL_VERSION;
  return new Promise<Uint8ClampedArray>((resolve, reject) => {
    let settled = false;
    let posted = false;
    let readyTimer: ReturnType<typeof setTimeout> | null = null;
    const finish = (settle: () => void) => {
      if (settled) return;
      settled = true;
      if (readyTimer !== null) clearTimeout(readyTimer);
      signal?.removeEventListener("abort", onAbort);
      active.onmessage = null;
      active.onerror = null;
      active.terminate();
      settle();
    };
    const fail = (message: string) => finish(() => reject(new Error(message)));
    const onAbort = () => finish(() => reject(abortError()));

    active.onmessage = (event) => {
      const response = event.data;
      if (response.version !== version) return fail("선택 테두리 그리기 Worker가 알 수 없는 응답을 반환했어요.");
      if (response.type === "studio-selection-border-draw/ready") {
        if (posted) return;
        if (readyTimer !== null) clearTimeout(readyTimer);
        readyTimer = null;
        try {
          active.postMessage({ type: "studio-selection-border-draw/run", version, request }, []);
          posted = true;
        } catch {
          fail("선택 테두리 그리기 Worker에 요청을 전달하지 못했어요.");
        }
        return;
      }
      if (!posted) return fail("선택 테두리 그리기 Worker가 준비 전에 결과를 반환했어요.");
      if (response.type === "studio-selection-border-draw/failure") return fail(response.error.message);
      if (!isStudioSelectionBorderDrawCoverage(response.coverage, request)) {
        return fail("선택 테두리 그리기 Worker 결과 크기가 맞지 않아요.");
      }
      finish(() => resolve(response.coverage));
    };
    active.onerror = (event) => {
      event.preventDefault?.();
      fail(event.message || "선택 테두리 그리기 Worker 실행 중 오류가 발생했어요.");
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    readyTimer = setTimeout(() => fail("선택 테두리 그리기 Worker 준비 시간이 초과됐어요."), READY_TIMEOUT_MS);
  });
}
