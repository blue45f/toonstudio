/**
 * transformers.js의 `env.fetch`로 설치하는 가상 경로 매퍼(REA 15회차). 브라우저 전역을 쓰지 않는 순수 모듈이라
 * 워커가 쓰고 시험은 node에서 돈다.
 *
 * - transformers는 `/__toonstudio-whisper__/whisper-base/<원본 경로>`를 요청한다. 등록한 7개 경로만 같은 출처 정적
 *   자산(Vite `?url`, 해시 이름)으로 바꾸고, 그 밖의 경로는 네트워크 없이 404를 돌려준다(선택 파일은 null로 처리된다).
 * - 응답 본문은 지연 스트림이다. 처음 읽을 때에만 받기 시작하므로, 본문을 읽지 않는 메타데이터 조회는 비용이 없다.
 * - 받은 바이트의 길이와 SHA-256을 끝에서 확인하고, 통과해야만 스트림을 닫는다. 어긋나면 스트림이 오류로 끝나
 *   소비자의 `arrayBuffer()`가 거절되고 일부 바이트도 쓰이지 않는다.
 * - transformers는 `getFile` 예외를 "파일 없음"으로 바꾸므로 실패 원인은 여기서 따로 기록한다(처음 것 하나).
 * - 30초 동안 응답이나 바이트가 오지 않으면 멈춘 것으로 보고 끊는다(REA 9 깊이 모델 로더와 같은 규칙).
 * - 파이프라인을 한 번 불러올 때마다 새로 만든다(진행률과 실패 기록이 0에서 다시 시작한다).
 */
import {
  motionWebtoonWhisperRequestPath,
  type MotionWebtoonWhisperFileId,
  type MotionWebtoonWhisperFileSpec,
} from "./motion-webtoon-whisper-model";

import type { StudioPortableSha256 } from "../../studio-sha256";

export type MotionWebtoonWhisperAssetFailure =
  | { readonly code: "modelLoad"; readonly status?: number }
  | { readonly code: "modelIntegrity" };

export interface MotionWebtoonWhisperAssetTimers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface MotionWebtoonWhisperAssetFetchOptions {
  readonly files: readonly MotionWebtoonWhisperFileSpec[];
  /** `?url` 결과(같은 출처, 해시 이름). */
  readonly urls: Readonly<Record<MotionWebtoonWhisperFileId, string>>;
  /** 상대 경로를 풀 기준(워커의 self.location.origin). */
  readonly origin: string;
  readonly fetchImpl: (url: string, init: RequestInit) => Promise<Response>;
  readonly createSha256: () => StudioPortableSha256;
  /** 응답·바이트가 이 시간(밀리초) 동안 오지 않으면 끊는다. 기본 30초. */
  readonly stallMs?: number;
  /** 시험용 타이머. 기본은 setTimeout·clearTimeout. */
  readonly timers?: MotionWebtoonWhisperAssetTimers;
  /** 네트워크로 받은 바이트 누적과 전체 바이트. */
  readonly onProgress?: (loaded: number, total: number) => void;
  /** 인코더와 디코더를 모두 검증했을 때 한 번. */
  readonly onModelFilesVerified?: () => void;
}

export interface MotionWebtoonWhisperAssetFetch {
  /** transformers `env.fetch`로 설치한다. */
  readonly fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  /** 처음 기록된 실패(없으면 null). */
  failure(): MotionWebtoonWhisperAssetFailure | null;
  /** 요청받은 경로(시험·진단용). */
  requestedPaths(): readonly string[];
  /** 진행 중인 내려받기를 모두 끊는다. */
  abortAll(): void;
  /** 초기화 후 메모리에 임시 보관한 JSON 바이트를 비운다. */
  releaseMemory(): void;
}

export const MOTION_WEBTOON_WHISPER_ASSET_STALL_MS = 30_000;

const DEFAULT_TIMERS: MotionWebtoonWhisperAssetTimers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** 모델 파일 검증이 끝나야 세션 단계로 넘어간다고 보는 파일. */
const MODEL_FILE_IDS: ReadonlySet<MotionWebtoonWhisperFileId> = new Set<MotionWebtoonWhisperFileId>(["encoder", "decoder"]);

function inputHref(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function joinParts(parts: readonly Uint8Array[], length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
}

export function createMotionWebtoonWhisperAssetFetch(options: MotionWebtoonWhisperAssetFetchOptions): MotionWebtoonWhisperAssetFetch {
  const timers = options.timers ?? DEFAULT_TIMERS;
  const stallMs = options.stallMs ?? MOTION_WEBTOON_WHISPER_ASSET_STALL_MS;
  const total = options.files.reduce((sum, spec) => sum + spec.bytes, 0);
  const specsByPath = new Map(options.files.map((spec) => [motionWebtoonWhisperRequestPath(spec), spec] as const));
  const memory = new Map<MotionWebtoonWhisperFileId, Uint8Array>();
  const verified = new Set<MotionWebtoonWhisperFileId>();
  const inFlight = new Set<AbortController>();
  const paths: string[] = [];
  let firstFailure: MotionWebtoonWhisperAssetFailure | null = null;
  let loaded = 0;
  let modelFilesAnnounced = false;

  const record = (failure: MotionWebtoonWhisperAssetFailure): void => {
    firstFailure ??= failure;
  };

  const markVerified = (spec: MotionWebtoonWhisperFileSpec): void => {
    verified.add(spec.id);
    if (modelFilesAnnounced) return;
    for (const id of MODEL_FILE_IDS) if (!verified.has(id)) return;
    modelFilesAnnounced = true;
    options.onModelFilesVerified?.();
  };

  const headersFor = (spec: MotionWebtoonWhisperFileSpec): Headers => new Headers({
    "content-type": spec.contentType,
    // 늘 넣는다. 없으면 transformers가 메타데이터를 따로 조회한다.
    "content-length": String(spec.bytes),
  });

  /** 처음 읽을 때 받기 시작해, 길이·SHA-256을 확인한 뒤에만 닫히는 스트림. */
  const lazyVerifiedStream = (spec: MotionWebtoonWhisperFileSpec): ReadableStream<Uint8Array> => {
    let started = false;
    let finished = false;
    let abort: AbortController | null = null;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let hasher: StudioPortableSha256 | null = null;
    let stall: unknown;
    let received = 0;
    const parts: Uint8Array[] = [];

    const disarm = (): void => {
      if (stall === undefined) return;
      timers.clear(stall);
      stall = undefined;
    };
    const arm = (): void => {
      disarm();
      const controller = abort;
      stall = timers.set(() => controller?.abort(), stallMs);
    };
    const settle = (): void => {
      finished = true;
      disarm();
      if (abort) inFlight.delete(abort);
    };
    const fail = (controller: ReadableStreamDefaultController<Uint8Array>, failure: MotionWebtoonWhisperAssetFailure): void => {
      record(failure);
      settle();
      controller.error(new Error(`motion-webtoon-whisper-asset:${failure.code}`));
    };

    const start = async (controller: ReadableStreamDefaultController<Uint8Array>): Promise<boolean> => {
      started = true;
      abort = new AbortController();
      inFlight.add(abort);
      arm();
      let response: Response;
      try {
        response = await options.fetchImpl(options.urls[spec.id], { signal: abort.signal, credentials: "same-origin" });
      } catch {
        fail(controller, { code: "modelLoad" });
        return false;
      }
      disarm();
      if (!response.ok) {
        fail(controller, { code: "modelLoad", status: response.status });
        return false;
      }
      if (!response.body) {
        fail(controller, { code: "modelLoad" });
        return false;
      }
      // 실제 응답의 content-length는 보지 않는다(전송 압축이면 다르다). 풀어낸 바이트를 센다.
      reader = response.body.getReader();
      hasher = options.createSha256();
      return true;
    };

    return new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          if (finished) return;
          if (!started && !(await start(controller))) return;
          const activeReader = reader;
          const activeHasher = hasher;
          if (!activeReader || !activeHasher) return;
          arm();
          let chunk: ReadableStreamReadResult<Uint8Array>;
          try {
            chunk = await activeReader.read();
          } catch {
            fail(controller, { code: "modelLoad" });
            return;
          }
          disarm();
          if (finished) return;
          if (chunk.done) {
            if (received !== spec.bytes || activeHasher.finalizeHex() !== spec.sha256) {
              fail(controller, { code: "modelIntegrity" });
              return;
            }
            if (spec.keepInMemory) memory.set(spec.id, joinParts(parts, received));
            settle();
            markVerified(spec);
            controller.close();
            return;
          }
          const value = chunk.value;
          received += value.byteLength;
          if (received > spec.bytes) {
            activeReader.cancel().catch(() => undefined);
            fail(controller, { code: "modelIntegrity" });
            return;
          }
          activeHasher.update(value);
          loaded += value.byteLength;
          options.onProgress?.(Math.min(loaded, total), total);
          if (spec.keepInMemory) parts.push(value.slice());
          controller.enqueue(value);
        },
        cancel(reason) {
          const activeReader = reader;
          const controller = abort;
          settle();
          controller?.abort();
          activeReader?.cancel(reason).catch(() => undefined);
        },
      },
      { highWaterMark: 0 },
    );
  };

  const fetchMapped = (input: string | URL | Request): Promise<Response> => {
    let path: string;
    try {
      path = new URL(inputHref(input), options.origin).pathname;
    } catch {
      return Promise.resolve(new Response(null, { status: 404 }));
    }
    paths.push(path);
    const spec = specsByPath.get(path);
    if (!spec) return Promise.resolve(new Response(null, { status: 404 }));
    const kept = spec.keepInMemory ? memory.get(spec.id) : undefined;
    const body = kept ? kept.slice() : lazyVerifiedStream(spec);
    return Promise.resolve(new Response(body, { status: 200, headers: headersFor(spec) }));
  };

  return {
    fetch: fetchMapped,
    failure: () => firstFailure,
    requestedPaths: () => [...paths],
    abortAll: () => {
      for (const controller of [...inFlight]) controller.abort();
    },
    releaseMemory: () => {
      memory.clear();
    },
  };
}
