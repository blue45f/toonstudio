import { useCallback, useRef, useState } from "react";

import {
  abortStudioChunkedUploadSession,
  chunkRanges,
  completeStudioChunkedUploadSession,
  createStudioChunkedUploadSession,
  getStudioChunkedUploadSession,
  sha256Hex,
  STUDIO_CHUNKED_UPLOAD_CHUNK_SIZE_BYTES,
  STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES,
  uploadStudioChunkedUploadChunk,
  type StudioChunkedUploadSession,
} from "./studio-chunked-upload-api";

/**
 * 대용량 업로드 이어 올리기 훅.
 *
 * 세션을 만들고 빠진 청크만 순서대로 올린다. 실패하면 지수 백오프로 3회까지 다시
 * 시도하고, 페이지를 벗어나도 세션 ID만 있으면 GET으로 받은 청크를 확인해 이어
 * 올릴 수 있다. 전체 파일 해시는 미리 계산하지 않는다(512MB를 메모리에 올리지
 * 않기 위해). 청크별 해시는 X-Chunk-Sha256으로 서버가 검증하고, 완료 시 서버가
 * 돌려주는 최종 digest를 state.digest에 남긴다.
 */

export type StudioChunkedUploadStatus =
  | "idle"
  | "uploading"
  | "resuming"
  | "paused"
  | "complete"
  | "error";

export interface StudioChunkedUploadState {
  readonly status: StudioChunkedUploadStatus;
  readonly sessionId: string | null;
  readonly fileName: string;
  readonly totalBytes: number;
  readonly receivedChunks: number;
  readonly totalChunks: number;
  readonly percent: number;
  readonly uploadedBytes: number;
  readonly etaMs: number | null;
  readonly error: string | null;
  readonly digest: string | null;
}

const INITIAL_STATE: StudioChunkedUploadState = {
  status: "idle",
  sessionId: null,
  fileName: "",
  totalBytes: 0,
  receivedChunks: 0,
  totalChunks: 0,
  percent: 0,
  uploadedBytes: 0,
  etaMs: null,
  error: null,
  digest: null,
};

export interface UseChunkedUploadOptions {
  /** 재시도 간격(ms). 기본 [1000, 2000, 4000]. 테스트에서는 [0, 0, 0]을 쓴다. */
  readonly retryDelaysMs?: readonly number[];
}

const DEFAULT_RETRY_DELAYS_MS = [1000, 2000, 4000] as const;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("업로드를 멈췄어요.", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function useChunkedUpload(options: UseChunkedUploadOptions = {}) {
  const retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const [state, setState] = useState<StudioChunkedUploadState>(INITIAL_STATE);
  const fileRef = useRef<{ blob: Blob; fileName: string; contentType: string } | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const pausedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);

  const updateFromSession = useCallback((session: StudioChunkedUploadSession) => {
    setState((current) => ({
      ...current,
      sessionId: session.sessionId,
      fileName: session.fileName,
      totalBytes: session.totalBytes,
      receivedChunks: session.receivedChunkIndexes.length,
      totalChunks: session.totalChunks,
      percent: session.percent,
      uploadedBytes: session.receivedBytes,
    }));
  }, []);

  const runUploadLoop = useCallback(
    async (runId: number, signal: AbortSignal) => {
      const file = fileRef.current;
      const sessionId = sessionIdRef.current;
      if (!file || !sessionId) return;
      const startedAt = Date.now();
      let uploadedBytes = 0;
      try {
        const session = await getStudioChunkedUploadSession(sessionId, signal);
        if (runId !== runIdRef.current || signal.aborted) return;
        updateFromSession(session);
        const received = new Set(session.receivedChunkIndexes);
        uploadedBytes = session.receivedBytes;
        const ranges = chunkRanges(session.totalBytes, session.chunkSizeBytes);
        for (const range of ranges) {
          if (runId !== runIdRef.current || signal.aborted) return;
          if (pausedRef.current) {
            setState((current) => ({ ...current, status: "paused", etaMs: null }));
            return;
          }
          if (received.has(range.index)) continue;
          const chunkBlob = file.blob.slice(range.start, range.end);
          const chunkBytes = new Uint8Array(await chunkBlob.arrayBuffer());
          const chunkHash = await sha256Hex(chunkBytes);
          let attempt = 0;
          for (;;) {
            if (runId !== runIdRef.current || signal.aborted) return;
            if (pausedRef.current) {
              setState((current) => ({ ...current, status: "paused", etaMs: null }));
              return;
            }
            try {
              const receipt = await uploadStudioChunkedUploadChunk(
                sessionId,
                range.index,
                chunkBlob,
                chunkHash,
                signal,
              );
              received.add(range.index);
              uploadedBytes += receipt.byteLength;
              const elapsedMs = Math.max(1, Date.now() - startedAt);
              const remainingBytes = session.totalBytes - uploadedBytes;
              const etaMs =
                uploadedBytes > 0
                  ? Math.round((remainingBytes / uploadedBytes) * elapsedMs)
                  : null;
              setState((current) => ({
                ...current,
                status: "uploading",
                receivedChunks: received.size,
                percent:
                  session.totalBytes > 0
                    ? Math.floor((uploadedBytes / session.totalBytes) * 100)
                    : 0,
                uploadedBytes,
                etaMs,
                error: null,
              }));
              break;
            } catch (error) {
              if (runId !== runIdRef.current) return;
              if (pausedRef.current) {
                setState((current) => ({ ...current, status: "paused", etaMs: null }));
                return;
              }
              if (signal.aborted) return;
              attempt += 1;
              if (attempt > retryDelaysMs.length) throw error;
              await sleep(retryDelaysMs[attempt - 1] ?? 1000, signal);
            }
          }
        }
        if (runId !== runIdRef.current || signal.aborted) return;
        const completed = await completeStudioChunkedUploadSession(sessionId, signal);
        if (runId !== runIdRef.current || signal.aborted) return;
        setState((current) => ({
          ...current,
          status: "complete",
          percent: 100,
          uploadedBytes: completed.byteLength,
          etaMs: null,
          digest: completed.digest,
          error: null,
        }));
      } catch (error) {
        if (runId !== runIdRef.current) return;
        if (pausedRef.current) {
          setState((current) => ({ ...current, status: "paused", etaMs: null }));
          return;
        }
        if (signal.aborted) return;
        setState((current) => ({
          ...current,
          status: "error",
          etaMs: null,
          error:
            error instanceof Error
              ? error.message
              : "업로드에 실패했어요. 다시 시도해주세요.",
        }));
      }
    },
    [retryDelaysMs, updateFromSession],
  );

  const start = useCallback(
    async (blob: Blob, fileName: string, contentType: string) => {
      if (blob.size <= 0) {
        setState((current) => ({
          ...current,
          status: "error",
          error: "빈 파일은 올릴 수 없어요.",
        }));
        return;
      }
      if (blob.size > STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES) {
        setState((current) => ({
          ...current,
          status: "error",
          error: `이어 올리기는 ${STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES / 1024 / 1024}MB까지 지원해요.`,
        }));
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      pausedRef.current = false;
      const runId = ++runIdRef.current;
      fileRef.current = { blob, fileName, contentType };
      setState({
        ...INITIAL_STATE,
        status: "uploading",
        fileName,
        totalBytes: blob.size,
        totalChunks: Math.ceil(
          blob.size / STUDIO_CHUNKED_UPLOAD_CHUNK_SIZE_BYTES,
        ),
      });
      try {
        const session = await createStudioChunkedUploadSession(
          { fileName, contentType, totalBytes: blob.size },
          controller.signal,
        );
        if (runId !== runIdRef.current || controller.signal.aborted) return;
        sessionIdRef.current = session.sessionId;
        updateFromSession(session);
        await runUploadLoop(runId, controller.signal);
      } catch (error) {
        if (controller.signal.aborted || runId !== runIdRef.current) return;
        setState((current) => ({
          ...current,
          status: "error",
          error:
            error instanceof Error
              ? error.message
              : "업로드를 시작하지 못했어요. 다시 시도해주세요.",
        }));
      }
    },
    [runUploadLoop, updateFromSession],
  );

  const resume = useCallback(async () => {
    if (!fileRef.current || !sessionIdRef.current) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    pausedRef.current = false;
    const runId = ++runIdRef.current;
    setState((current) => ({ ...current, status: "resuming", error: null }));
    await runUploadLoop(runId, controller.signal);
  }, [runUploadLoop]);

  const resumeSession = useCallback(
    async (sessionId: string, blob: Blob, fileName: string, contentType: string) => {
      fileRef.current = { blob, fileName, contentType };
      sessionIdRef.current = sessionId;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      pausedRef.current = false;
      const runId = ++runIdRef.current;
      setState((current) => ({
        ...current,
        status: "resuming",
        sessionId,
        fileName,
        error: null,
      }));
      await runUploadLoop(runId, controller.signal);
    },
    [runUploadLoop],
  );

  const pause = useCallback(() => {
    pausedRef.current = true;
    abortRef.current?.abort();
  }, []);

  const cancel = useCallback(async () => {
    const sessionId = sessionIdRef.current;
    abortRef.current?.abort();
    runIdRef.current += 1;
    fileRef.current = null;
    sessionIdRef.current = null;
    pausedRef.current = false;
    if (sessionId) {
      try {
        await abortStudioChunkedUploadSession(sessionId);
      } catch {
        // 중단 요청 실패는 무시한다. 세션은 24시간 뒤 만료돼 정리된다.
      }
    }
    setState(INITIAL_STATE);
  }, []);

  return { state, start, pause, resume, resumeSession, cancel };
}
