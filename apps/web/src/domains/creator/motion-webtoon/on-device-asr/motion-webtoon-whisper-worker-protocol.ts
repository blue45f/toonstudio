/**
 * 모션 웹툰 음성 인식 전용 워커의 메시지 형식(REA 15회차). 순수 모듈이라 메인 스레드 클라이언트와 워커가 함께 쓴다.
 *
 * - 워커는 모듈을 평가하자마자 `ready`를 한 번 보낸다(클라이언트의 준비 시간 제한 기준).
 * - 클라이언트는 `run`을 하나씩 보낸다(16 kHz 모노 float32 샘플을 Transferable로 넘긴다).
 * - 워커는 단계마다 `progress`(내려받기 바이트, 세션, 전사 창 수)를 보내고, 끝나면 `result`(전체 글과 구간) 또는
 *   `error`(오류 코드)를 보낸다. 오디오 파일 이름이나 주소는 넘기지 않는다.
 * - 버전이 다른 메시지는 받지 않는다(배포 사이에 섞인 워커 청크 방어).
 * - REA 9 깊이 워커(`onnx-depth/studio-depth-worker-protocol.ts`)와 같은 모양을 따른다.
 */
import {
  MOTION_WEBTOON_WHISPER_MAX_SAMPLES,
  MOTION_WEBTOON_WHISPER_SAMPLE_RATE,
  type MotionWebtoonWhisperLanguage,
} from "./motion-webtoon-whisper-model";

export const MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION = 1 as const;

/** 워커가 알리는 실패 사유. 화면 문구 키는 `studio.motionWebtoonAsr.error.<code>`다. */
export type MotionWebtoonWhisperWorkerErrorCode = "modelLoad" | "modelIntegrity" | "session" | "inference" | "memory";
/** 클라이언트가 더하는 사유: 시간 초과, 워커를 만들거나 돌릴 수 없음, 이미 돌고 있음. */
export type MotionWebtoonWhisperClientErrorCode = MotionWebtoonWhisperWorkerErrorCode | "timeout" | "worker" | "busy";

const WORKER_ERROR_CODES: ReadonlySet<unknown> = new Set<MotionWebtoonWhisperWorkerErrorCode>([
  "modelLoad", "modelIntegrity", "session", "inference", "memory",
]);
const CLIENT_ERROR_CODES: ReadonlySet<unknown> = new Set<MotionWebtoonWhisperClientErrorCode>([
  "modelLoad", "modelIntegrity", "session", "inference", "memory", "timeout", "worker", "busy",
]);
const LANGUAGES: ReadonlySet<unknown> = new Set<MotionWebtoonWhisperLanguage>(["ko", "en"]);

/** 결과 크기 상한(손상되거나 폭주한 응답을 화면에 넘기지 않는다). */
export const MOTION_WEBTOON_WHISPER_OUTPUT_LIMITS = Object.freeze({
  maxChunks: 10_000,
  maxChunkTextLength: 2_000,
  maxTextLength: 200_000,
});

/** 음성 인식 실패(취소는 이 오류가 아니라 AbortError다). 메시지는 영문 코드만 쓰고, 화면은 code로 문구를 고른다. */
export class MotionWebtoonWhisperError extends Error {
  readonly code: MotionWebtoonWhisperClientErrorCode;
  readonly status?: number;

  constructor(code: MotionWebtoonWhisperClientErrorCode, status?: number) {
    super(code);
    this.name = "MotionWebtoonWhisperError";
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}

/** 워커 안 로더의 실패. 워커 코어가 같은 코드로 클라이언트에 알린다. */
export class MotionWebtoonWhisperLoadError extends Error {
  readonly code: "modelLoad" | "modelIntegrity" | "session" | "memory";
  readonly status?: number;

  constructor(code: "modelLoad" | "modelIntegrity" | "session" | "memory", status?: number, options?: { readonly cause?: unknown }) {
    super(`motion-webtoon-whisper-load:${code}`, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "MotionWebtoonWhisperLoadError";
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}

/** 다른 청크의 사본에서 만든 오류도 구조로 알아본다(이름과 코드 집합). */
export function isMotionWebtoonWhisperError(value: unknown): value is MotionWebtoonWhisperError {
  return value instanceof Error
    && value.name === "MotionWebtoonWhisperError"
    && CLIENT_ERROR_CODES.has((value as { code?: unknown }).code);
}

export interface MotionWebtoonWhisperRunRequest {
  readonly type: "run";
  readonly protocol: typeof MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION;
  /** 음이 아닌 정수. */
  readonly id: number;
  readonly language: MotionWebtoonWhisperLanguage;
  readonly sampleRate: typeof MOTION_WEBTOON_WHISPER_SAMPLE_RATE;
  /** 16 kHz 모노 float32(1 ≤ 길이 ≤ 9,600,000). 전달 목록으로 넘긴다. */
  readonly samples: Float32Array;
}

export interface MotionWebtoonWhisperChunk {
  readonly start: number | null;
  readonly end: number | null;
  readonly text: string;
}

export interface MotionWebtoonWhisperTimings {
  readonly downloadMs: number;
  readonly sessionMs: number;
  readonly transcribeMs: number;
}

type P = typeof MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION;

export type MotionWebtoonWhisperWorkerResponse =
  | { readonly type: "ready"; readonly protocol: P }
  | { readonly type: "progress"; readonly protocol: P; readonly id: number; readonly stage: "download"; readonly loaded: number; readonly total: number }
  | { readonly type: "progress"; readonly protocol: P; readonly id: number; readonly stage: "session" }
  | { readonly type: "progress"; readonly protocol: P; readonly id: number; readonly stage: "transcribe"; readonly done: number; readonly total: number }
  | {
      readonly type: "result";
      readonly protocol: P;
      readonly id: number;
      readonly text: string;
      readonly chunks: readonly MotionWebtoonWhisperChunk[];
      readonly timings: MotionWebtoonWhisperTimings;
      /** ONNX Runtime WASM 스레드 수(교차 출처 격리가 없으면 1). */
      readonly threads: number;
    }
  | {
      readonly type: "error";
      readonly protocol: P;
      readonly id: number;
      readonly code: MotionWebtoonWhisperWorkerErrorCode;
      /** modelLoad의 HTTP 상태(있으면). */
      readonly status?: number;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isHttpStatus(value: unknown): value is number {
  return isNonNegativeInteger(value) && value >= 100 && value <= 599;
}

function isTimeOrNull(value: unknown): value is number | null {
  return value === null || isNonNegativeFinite(value);
}

export function isMotionWebtoonWhisperWorkerErrorCode(value: unknown): value is MotionWebtoonWhisperWorkerErrorCode {
  return WORKER_ERROR_CODES.has(value);
}

/** 워커가 받는 실행 요청인지(언어, 표본율, 샘플 길이까지 확인한다). */
export function isMotionWebtoonWhisperRunRequest(value: unknown): value is MotionWebtoonWhisperRunRequest {
  if (!isRecord(value) || value.type !== "run" || value.protocol !== MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION) return false;
  if (!isNonNegativeInteger(value.id) || !LANGUAGES.has(value.language)) return false;
  if (value.sampleRate !== MOTION_WEBTOON_WHISPER_SAMPLE_RATE) return false;
  return value.samples instanceof Float32Array
    && value.samples.length >= 1
    && value.samples.length <= MOTION_WEBTOON_WHISPER_MAX_SAMPLES;
}

function isChunk(value: unknown): value is MotionWebtoonWhisperChunk {
  return isRecord(value)
    && isTimeOrNull(value.start)
    && isTimeOrNull(value.end)
    && typeof value.text === "string"
    && value.text.length <= MOTION_WEBTOON_WHISPER_OUTPUT_LIMITS.maxChunkTextLength;
}

function isChunkList(value: unknown): value is readonly MotionWebtoonWhisperChunk[] {
  return Array.isArray(value)
    && value.length <= MOTION_WEBTOON_WHISPER_OUTPUT_LIMITS.maxChunks
    && value.every(isChunk);
}

function isTimings(value: unknown): value is MotionWebtoonWhisperTimings {
  return isRecord(value)
    && isNonNegativeFinite(value.downloadMs)
    && isNonNegativeFinite(value.sessionMs)
    && isNonNegativeFinite(value.transcribeMs);
}

function isProgress(value: Record<string, unknown>): boolean {
  if (!isNonNegativeInteger(value.id)) return false;
  switch (value.stage) {
    case "download":
      return isNonNegativeInteger(value.loaded) && isNonNegativeInteger(value.total);
    case "session":
      return true;
    case "transcribe":
      return isNonNegativeInteger(value.done) && isNonNegativeInteger(value.total);
    default:
      return false;
  }
}

/** 클라이언트가 받는 응답인지. 결과는 글 길이와 구간 수, 구간 모양까지 확인한다. */
export function isMotionWebtoonWhisperWorkerResponse(value: unknown): value is MotionWebtoonWhisperWorkerResponse {
  if (!isRecord(value) || value.protocol !== MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION) return false;
  switch (value.type) {
    case "ready":
      return true;
    case "progress":
      return isProgress(value);
    case "result":
      return isNonNegativeInteger(value.id)
        && typeof value.text === "string"
        && value.text.length <= MOTION_WEBTOON_WHISPER_OUTPUT_LIMITS.maxTextLength
        && isChunkList(value.chunks)
        && isTimings(value.timings)
        && isNonNegativeInteger(value.threads);
    case "error":
      return isNonNegativeInteger(value.id)
        && isMotionWebtoonWhisperWorkerErrorCode(value.code)
        && (value.status === undefined || isHttpStatus(value.status));
    default:
      return false;
  }
}

/**
 * 메모리 부족으로 보이는 실패인지. `onnx-depth/studio-depth.worker.ts`와 같은 규칙이다(.worker.ts를 import하면
 * 워커 본문이 실행되므로 규칙을 복사해 둔다).
 */
export function isMotionWebtoonWhisperMemoryFailure(cause: unknown): boolean {
  if (cause instanceof RangeError) return true;
  const text = cause instanceof Error ? `${cause.name} ${cause.message}` : String(cause);
  return /out of memory|memory access out of bounds|could not allocate|bad_alloc|allocation failed|OOM/iu.test(text);
}

function parseTimestamp(value: unknown): { ok: true; value: number | null } | { ok: false } {
  if (value === null) return { ok: true, value: null };
  return isNonNegativeFinite(value) ? { ok: true, value } : { ok: false };
}

/**
 * transformers.js 음성 인식 파이프라인 출력(`{ text, chunks: [{ timestamp: [start, end], text }] }`)을 검사해
 * 구간 목록으로 바꾼다. 형식이 다르면 null이다(워커는 inference로 알린다). chunks가 없으면 글 전체를 0초에서 시작하는
 * 구간 하나로 본다(글이 비어 있으면 빈 목록).
 */
export function parseMotionWebtoonWhisperOutput(output: unknown): { text: string; chunks: MotionWebtoonWhisperChunk[] } | null {
  if (!isRecord(output) || typeof output.text !== "string") return null;
  const text = output.text;
  if (text.length > MOTION_WEBTOON_WHISPER_OUTPUT_LIMITS.maxTextLength) return null;
  if (output.chunks === undefined) {
    return { text, chunks: text.trim() ? [{ start: 0, end: null, text }] : [] };
  }
  if (!Array.isArray(output.chunks) || output.chunks.length > MOTION_WEBTOON_WHISPER_OUTPUT_LIMITS.maxChunks) return null;
  const chunks: MotionWebtoonWhisperChunk[] = [];
  for (const raw of output.chunks as unknown[]) {
    if (!isRecord(raw) || typeof raw.text !== "string" || raw.text.length > MOTION_WEBTOON_WHISPER_OUTPUT_LIMITS.maxChunkTextLength) return null;
    const timestamp = raw.timestamp;
    if (!Array.isArray(timestamp) || timestamp.length !== 2) return null;
    const start = parseTimestamp(timestamp[0]);
    const end = parseTimestamp(timestamp[1]);
    if (!start.ok || !end.ok) return null;
    chunks.push({ start: start.value, end: end.value, text: raw.text });
  }
  return { text, chunks };
}
