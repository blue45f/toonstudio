import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type {
  LayeredStageCharacterSheetRequest,
  LayeredStageGenerationResponse,
  LayeredStageStatus,
  RegionGenerationRequest,
} from "@toonstudio/contracts/layered-stage-pipeline";

import { createLayeredStageApiClient, type LayeredStageApiClient } from "./layered-stage-api";
import type { RegionRectBounds } from "./layered-stage-canvas-engine";

interface OperationContext {
  readonly documentId: string;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
}
export type LayeredStageOperation =
  | (OperationContext & {
      readonly kind: "region";
      readonly body: RegionGenerationRequest;
      readonly region: RegionRectBounds;
      readonly characterId: string | null;
    })
  | (OperationContext & {
      readonly kind: "character";
      readonly body: LayeredStageCharacterSheetRequest;
      readonly characterId: string;
    });

function pollDelay(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException("요청 확인이 중단되었어요.", "AbortError"));
    };
    const timer = globalThis.setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, 2000);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });
}

async function pollProcessingJob(
  initial: LayeredStageGenerationResponse,
  client: LayeredStageApiClient,
  signal: AbortSignal,
): Promise<LayeredStageGenerationResponse> {
  const polling = new AbortController();
  let rejectCancellation: (reason: unknown) => void = () => undefined;
  const cancelled = new Promise<never>((_resolve, reject) => { rejectCancellation = reject; });
  const abort = () => {
    rejectCancellation(new DOMException("요청 확인이 중단되었어요.", "AbortError"));
    polling.abort();
  };
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = globalThis.setTimeout(() => {
      // 사용자 취소와 구분해 같은 요청으로 복구할 수 있는 시간 초과를 먼저 전달한다.
      reject(new Error("서버에서 아직 처리 중이에요. 같은 요청 확인 버튼으로 이어서 확인할 수 있어요."));
      polling.abort();
    }, 10 * 60_000);
  });
  const pending = async () => {
    let response = initial;
    while (response.status === "processing") {
      await pollDelay(polling.signal);
      response = await client.job(response.jobId, polling.signal);
    }
    return response;
  };
  try { return await Promise.race([pending(), deadline, cancelled]); }
  finally {
    globalThis.clearTimeout(timer);
    signal.removeEventListener("abort", abort);
    polling.abort();
  }
}

export function useLayeredStageGeneration(input: {
  readonly actorId: string | null;
  readonly onResult: (operation: LayeredStageOperation, result: LayeredStageGenerationResponse, signal: AbortSignal) => Promise<void>;
  readonly client?: LayeredStageApiClient;
}) {
  const [defaultClient] = useState(() => createLayeredStageApiClient());
  const client = input.client ?? defaultClient;
  const [status, setStatus] = useState<LayeredStageStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusAttempt, setStatusAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LayeredStageGenerationResponse | null>(null);
  const [applicationFailed, setApplicationFailed] = useState(false);
  const [interrupted, setInterrupted] = useState(false);
  const [pending, setPending] = useState<LayeredStageOperation | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const actor = useRef(input.actorId);
  const controller = useRef<AbortController | null>(null);
  const onResult = useRef(input.onResult);
  useLayoutEffect(() => { onResult.current = input.onResult; }, [input.onResult]);
  useLayoutEffect(() => {
    mounted.current = true;
    if (actor.current !== input.actorId) {
      actor.current = input.actorId;
      controller.current = null;
      inFlight.current = false;
      setPending(null); setResult(null); setError(null); setBusy(false); setInterrupted(false); setApplicationFailed(false);
      setStatus(null); setStatusError(null); setStatusLoading(false);
    }
    return () => { mounted.current = false; controller.current?.abort(); };
  }, [input.actorId]);

  useEffect(() => {
    if (!input.actorId) {
      setStatus(null);
      setStatusError(null);
      return;
    }
    const statusController = new AbortController();
    setStatusLoading(true);
    void client.status(statusController.signal).then((next) => {
      if (statusController.signal.aborted) return;
      setStatus(next);
      setStatusError(null);
    }).catch((cause: unknown) => {
      if (statusController.signal.aborted) return;
      setStatus(null);
      setStatusError(cause instanceof Error ? cause.message : "생성 서버 상태를 확인하지 못했어요.");
    }).finally(() => { if (!statusController.signal.aborted) setStatusLoading(false); });
    return () => statusController.abort();
  }, [client, input.actorId, statusAttempt]);

  const run = async (operation: LayeredStageOperation, localResult?: LayeredStageGenerationResponse) => {
    if (!mounted.current || inFlight.current || !input.actorId || actor.current !== input.actorId) return;
    inFlight.current = true;
    const requestController = new AbortController();
    controller.current = requestController;
    setPending(operation);
    setInterrupted(false);
    setApplicationFailed(false);
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      let response = localResult ?? (operation.kind === "region"
        ? await client.region(operation.body, requestController.signal)
        : await client.character(operation.body, requestController.signal));
      // 진행 중 영수증은 같은 job만 조회한다. POST를 자동 재전송하지 않는다.
      if (response.status === "processing") response = await pollProcessingJob(response, client, requestController.signal);
      if (requestController.signal.aborted) return;
      setResult(response);
      if (response.assets.length > 0) {
        try { await onResult.current(operation, response, requestController.signal); }
        catch (cause) {
          if (!requestController.signal.aborted) setApplicationFailed(true);
          throw cause;
        }
      }
      if (requestController.signal.aborted) return;
      if (response.status === "failed") {
        setError(response.failures.map((failure) => failure.message).join(" ") || "이미지를 전달받지 못했어요.");
      } else if (response.status === "processing") {
        setError("서버에서 아직 처리 중이에요. 같은 요청 확인 버튼으로 이어서 확인할 수 있어요.");
      }
    } catch (cause) {
      if (!requestController.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "생성 결과를 적용하지 못했어요.");
      }
    } finally {
      if (controller.current === requestController) {
        inFlight.current = false;
        if (mounted.current) setBusy(false);
      }
    }
  };
  const retryable = pending !== null && (applicationFailed || interrupted || (result === null && error !== null) || result?.status === "processing"
    || result?.failures.some((failure) => failure.retryable) === true);
  const retryApplication = result !== null && result.assets.length > 0 && (applicationFailed || interrupted);
  return {
    status, statusError, statusLoading, busy, error, result,
    run,
    cancel: () => {
      if (!inFlight.current) return;
      controller.current?.abort();
      inFlight.current = false;
      setBusy(false);
      setInterrupted(true);
      setError("요청을 중단했어요. 서버에서 이미 처리한 결과는 같은 요청 확인·재시도로 복구할 수 있어요.");
    },
    retry: () => { if (pending && retryable && !busy) void run(pending, retryApplication ? result ?? undefined : undefined); },
    canRetryApplication: retryApplication && !busy,
    discardPending: () => {
      controller.current?.abort(); controller.current = null; inFlight.current = false;
      setPending(null); setResult(null); setError(null); setBusy(false); setInterrupted(false); setApplicationFailed(false);
    },
    canRetry: retryable && !busy,
    refreshStatus: () => setStatusAttempt((attempt) => attempt + 1),
  };
}
