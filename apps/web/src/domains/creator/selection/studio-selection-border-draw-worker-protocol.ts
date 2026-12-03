/**
 * 선택 테두리 그리기 Worker 메시지 형식과 검증. 요청은 클라이언트와 Worker 양쪽에서, 응답은
 * 클라이언트에서 다시 검사한다(낡은 청크·프로토콜 회귀가 잘못된 덮임 버퍼를 넘기지 못하게).
 */
import { isStudioSelectionBorderDrawGeometry, type StudioSelectionBorderDrawGeometry } from "./studio-selection-border-draw";

import { isStudioColorRangeWorkerSelection } from "../studio-color-range-worker-protocol";

import type { PixelSelection } from "../studio-selection-tools";

export const STUDIO_SELECTION_BORDER_DRAW_WORKER_PROTOCOL_VERSION = 1 as const;

export interface StudioSelectionBorderDrawWorkerRequest extends StudioSelectionBorderDrawGeometry {
  readonly selection: PixelSelection;
  readonly flipX: boolean;
  readonly flipY: boolean;
}

type Versioned<T extends string> = { readonly type: T; readonly version: typeof STUDIO_SELECTION_BORDER_DRAW_WORKER_PROTOCOL_VERSION };

export type StudioSelectionBorderDrawWorkerRunMessage = Versioned<"studio-selection-border-draw/run"> & {
  readonly request: StudioSelectionBorderDrawWorkerRequest;
};
export type StudioSelectionBorderDrawWorkerReadyMessage = Versioned<"studio-selection-border-draw/ready">;
export type StudioSelectionBorderDrawWorkerSuccessMessage = Versioned<"studio-selection-border-draw/success"> & {
  /** 캔버스 크기(width*height)의 덮임 정도 0..255. */
  readonly coverage: Uint8ClampedArray;
};
export type StudioSelectionBorderDrawWorkerFailureMessage = Versioned<"studio-selection-border-draw/failure"> & {
  readonly error: { readonly name: string; readonly message: string };
};
export type StudioSelectionBorderDrawWorkerResponseMessage =
  | StudioSelectionBorderDrawWorkerReadyMessage
  | StudioSelectionBorderDrawWorkerSuccessMessage
  | StudioSelectionBorderDrawWorkerFailureMessage;

/** 래스터를 잡기 전에 크기·선택·선 폭·위치·뒤집기를 검사한다. */
export function assertStudioSelectionBorderDrawWorkerRequest(request: StudioSelectionBorderDrawWorkerRequest): void {
  if (!request || typeof request !== "object" || !isStudioSelectionBorderDrawGeometry(request)
    || !isStudioColorRangeWorkerSelection(request.selection) || request.selection === null
    || typeof request.flipX !== "boolean" || typeof request.flipY !== "boolean") {
    throw new RangeError("선택 테두리 그리기 Worker 요청이 올바르지 않아요.");
  }
}

export function isStudioSelectionBorderDrawCoverage(
  value: unknown,
  request: Pick<StudioSelectionBorderDrawWorkerRequest, "width" | "height">,
): value is Uint8ClampedArray {
  return value instanceof Uint8ClampedArray && value.length === request.width * request.height;
}

/** 덮임 버퍼는 Worker→메인으로 한 번 옮긴다. */
export function studioSelectionBorderDrawResponseTransfers(message: StudioSelectionBorderDrawWorkerResponseMessage): Transferable[] {
  if (message.type !== "studio-selection-border-draw/success") return [];
  const buffer = message.coverage.buffer;
  return buffer instanceof ArrayBuffer ? [buffer] : [];
}
