/**
 * 깊이 추정 전용 워커의 메시지 형식(REA 9회차). 순수 모듈이라 메인 스레드 클라이언트와 워커가 함께 쓴다.
 *
 * - 워커는 모듈을 평가하자마자 `ready`를 한 번 보낸다(클라이언트의 준비 시간 제한 기준).
 * - 클라이언트는 `run`을 하나씩 보낸다(정사각형으로 늘린 RGBA를 Transferable로 넘긴다).
 * - 워커는 단계마다 `progress`(내려받기 진행률 포함)를 보내고, 끝나면 `result`(predicted_depth를 Transferable로) 또는
 *   `error`(오류 코드)를 보낸다. 원본 그림의 데이터 URL·이미지 주소는 넘기지 않는다.
 * - 버전이 다른 메시지는 무시한다(배포 사이에 섞인 워커 청크 방어).
 */
import { isStudioDepthInputSize, type StudioDepthInputSize } from "./studio-onnx-depth-anything";

export const STUDIO_DEPTH_WORKER_PROTOCOL_VERSION = 1 as const;

/** 워커가 알리는 실패 사유. 화면 문구 키는 `studio.shadingDepth.error.<code>`다. */
export type StudioDepthWorkerErrorCode = "modelLoad" | "modelIntegrity" | "session" | "inference" | "memory";
const ERROR_CODES: ReadonlySet<unknown> = new Set<StudioDepthWorkerErrorCode>([
  "modelLoad", "modelIntegrity", "session", "inference", "memory",
]);

/** 클라이언트가 더하는 사유: 시간 초과, 워커를 만들거나 돌릴 수 없음, 이미 돌고 있음. */
export type StudioDepthErrorCode = StudioDepthWorkerErrorCode | "timeout" | "worker" | "busy";

/** 깊이 추정 실패(취소는 이 오류가 아니라 AbortError다). 화면은 code로 문구를 고른다. */
export class StudioDepthError extends Error {
  readonly code: StudioDepthErrorCode;
  readonly status?: number;

  constructor(code: StudioDepthErrorCode, status?: number) {
    super(`studio-depth:${code}`);
    this.name = "StudioDepthError";
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}

/** 다른 청크의 사본에서 만든 오류도 구조로 알아본다. */
export function isStudioDepthError(value: unknown): value is StudioDepthError {
  return value instanceof Error && value.name === "StudioDepthError" && typeof (value as { code?: unknown }).code === "string";
}

export type StudioDepthWorkerStage = "download" | "session" | "infer";
const STAGES: ReadonlySet<unknown> = new Set<StudioDepthWorkerStage>(["download", "session", "infer"]);

export interface StudioDepthWorkerRunMessage {
  readonly type: "run";
  readonly protocol: typeof STUDIO_DEPTH_WORKER_PROTOCOL_VERSION;
  readonly id: number;
  readonly size: StudioDepthInputSize;
  /** size×size RGBA(늘린 그림). 전달 목록으로 넘긴다. */
  readonly rgba: Uint8ClampedArray;
}

export interface StudioDepthWorkerTimings {
  readonly downloadMs: number;
  readonly sessionMs: number;
  readonly inferenceMs: number;
}

export type StudioDepthWorkerResponse =
  | { readonly type: "ready"; readonly protocol: typeof STUDIO_DEPTH_WORKER_PROTOCOL_VERSION }
  | {
      readonly type: "progress";
      readonly protocol: typeof STUDIO_DEPTH_WORKER_PROTOCOL_VERSION;
      readonly id: number;
      readonly stage: StudioDepthWorkerStage;
      /** 내려받기 단계에서만: 받은 바이트와 전체 바이트. */
      readonly loaded?: number;
      readonly total?: number;
    }
  | {
      readonly type: "result";
      readonly protocol: typeof STUDIO_DEPTH_WORKER_PROTOCOL_VERSION;
      readonly id: number;
      readonly size: StudioDepthInputSize;
      /** size×size 상대 역깊이(클수록 가깝다). */
      readonly depth: Float32Array;
      readonly timings: StudioDepthWorkerTimings;
      /** ONNX Runtime WASM 스레드 수(교차 출처 격리가 없으면 1). */
      readonly threads: number;
    }
  | {
      readonly type: "error";
      readonly protocol: typeof STUDIO_DEPTH_WORKER_PROTOCOL_VERSION;
      readonly id: number;
      readonly code: StudioDepthWorkerErrorCode;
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

export function isStudioDepthWorkerErrorCode(value: unknown): value is StudioDepthWorkerErrorCode {
  return ERROR_CODES.has(value);
}

/** 워커가 받는 실행 요청인지(크기·픽셀 길이까지 확인한다). */
export function isStudioDepthWorkerRunMessage(value: unknown): value is StudioDepthWorkerRunMessage {
  if (!isRecord(value) || value.type !== "run" || value.protocol !== STUDIO_DEPTH_WORKER_PROTOCOL_VERSION) return false;
  if (!isNonNegativeInteger(value.id) || !isStudioDepthInputSize(value.size)) return false;
  return value.rgba instanceof Uint8ClampedArray && value.rgba.length === value.size * value.size * 4;
}

function isTimings(value: unknown): value is StudioDepthWorkerTimings {
  return isRecord(value)
    && isNonNegativeFinite(value.downloadMs)
    && isNonNegativeFinite(value.sessionMs)
    && isNonNegativeFinite(value.inferenceMs);
}

/** 클라이언트가 받는 응답인지. 결과는 깊이 길이가 size²인지까지 확인한다. */
export function isStudioDepthWorkerResponse(value: unknown): value is StudioDepthWorkerResponse {
  if (!isRecord(value) || value.protocol !== STUDIO_DEPTH_WORKER_PROTOCOL_VERSION) return false;
  switch (value.type) {
    case "ready":
      return true;
    case "progress":
      return isNonNegativeInteger(value.id)
        && STAGES.has(value.stage)
        && (value.loaded === undefined || isNonNegativeFinite(value.loaded))
        && (value.total === undefined || isNonNegativeFinite(value.total));
    case "result":
      return isNonNegativeInteger(value.id)
        && isStudioDepthInputSize(value.size)
        && value.depth instanceof Float32Array
        && value.depth.length === value.size * value.size
        && isTimings(value.timings)
        && isNonNegativeInteger(value.threads);
    case "error":
      return isNonNegativeInteger(value.id)
        && isStudioDepthWorkerErrorCode(value.code)
        && (value.status === undefined || isNonNegativeInteger(value.status));
    default:
      return false;
  }
}

/** 버퍼 하나를 통째로 쓰는 뷰만 넘긴다(다른 데이터와 버퍼를 나눠 쓰면 복사해서 넘겨야 한다). */
function ownedBuffer(view: ArrayBufferView): ArrayBuffer | null {
  const buffer = view.buffer;
  return buffer instanceof ArrayBuffer && view.byteOffset === 0 && view.byteLength === buffer.byteLength ? buffer : null;
}

/** 실행 요청의 전달 목록(RGBA 버퍼). */
export function studioDepthRunTransfers(message: StudioDepthWorkerRunMessage): Transferable[] {
  const buffer = ownedBuffer(message.rgba);
  return buffer ? [buffer] : [];
}

/** 결과의 전달 목록(깊이 버퍼). */
export function studioDepthResultTransfers(message: StudioDepthWorkerResponse): Transferable[] {
  if (message.type !== "result") return [];
  const buffer = ownedBuffer(message.depth);
  return buffer ? [buffer] : [];
}
