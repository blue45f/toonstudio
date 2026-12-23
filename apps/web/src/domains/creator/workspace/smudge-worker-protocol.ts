import type { SmudgeMixModel, SmudgeStrokeOptions } from "./smudge";
import type { SmudgePixelPoint } from "./smudge-path";

export const STUDIO_SMUDGE_WORKER_PROTOCOL_VERSION = 1 as const;

export interface StudioSmudgeWorkerRunRequest {
  readonly data: Uint8ClampedArray;
  readonly w: number;
  readonly h: number;
  readonly points: readonly SmudgePixelPoint[];
  readonly radiusPx: number;
  readonly strength: number;
  /** 가장자리 단단함(0..1). 생략하면 기존 부드러운 감쇠 그대로다. */
  readonly hardness?: number;
  /** 색 섞기 방식. 생략하면 기존 RGB 보간 그대로다. */
  readonly mixModel?: SmudgeMixModel;
}

/**
 * 요청의 선택 항목(가장자리 단단함·색 섞기 방식)을 smudgeStroke 옵션으로 옮긴다. Worker 와 직접 실행이 같은
 * 함수를 써서 한쪽에서만 항목이 빠지지 않게 한다. 두 항목이 없는 요청은 옵션 없이 부른 것과 결과가 같다.
 */
export function studioSmudgeRequestStrokeOptions(
  request: Pick<StudioSmudgeWorkerRunRequest, "hardness" | "mixModel">,
): SmudgeStrokeOptions {
  return { hardness: request.hardness, mixModel: request.mixModel };
}

export interface StudioSmudgeWorkerRunMessage {
  type: "studio-smudge/run";
  version: typeof STUDIO_SMUDGE_WORKER_PROTOCOL_VERSION;
  request: StudioSmudgeWorkerRunRequest;
}

export interface StudioSmudgeWorkerSuccessMessage {
  type: "studio-smudge/success";
  version: typeof STUDIO_SMUDGE_WORKER_PROTOCOL_VERSION;
  data: Uint8ClampedArray;
}

export interface StudioSmudgeWorkerReadyMessage {
  type: "studio-smudge/ready";
  version: typeof STUDIO_SMUDGE_WORKER_PROTOCOL_VERSION;
}

export interface StudioSmudgeWorkerFailureMessage {
  type: "studio-smudge/failure";
  version: typeof STUDIO_SMUDGE_WORKER_PROTOCOL_VERSION;
  error: {
    name: string;
    message: string;
  };
}

export type StudioSmudgeWorkerResponseMessage =
  | StudioSmudgeWorkerReadyMessage
  | StudioSmudgeWorkerSuccessMessage
  | StudioSmudgeWorkerFailureMessage;

function uniqueArrayBufferTransfers(buffers: readonly ArrayBufferLike[]): Transferable[] {
  const seen = new Set<ArrayBuffer>();
  const transfers: Transferable[] = [];
  for (const buffer of buffers) {
    if (!(buffer instanceof ArrayBuffer) || seen.has(buffer)) continue;
    seen.add(buffer);
    transfers.push(buffer);
  }
  return transfers;
}

export function studioSmudgeRequestTransfers(message: StudioSmudgeWorkerRunMessage): Transferable[] {
  return uniqueArrayBufferTransfers([message.request.data.buffer]);
}

export function studioSmudgeSuccessTransfers(message: StudioSmudgeWorkerSuccessMessage): Transferable[] {
  return uniqueArrayBufferTransfers([message.data.buffer]);
}
