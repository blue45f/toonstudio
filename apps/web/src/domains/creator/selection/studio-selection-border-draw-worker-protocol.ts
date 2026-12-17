/**
 * 선택 테두리 그리기 Worker 메시지 형식과 검증. 요청은 테두리와 안쪽 플래시(`kind: "inner-flash"`) 두 가지이고,
 * `kind` 가 없으면 테두리다. 응답은 두 요청 모두 캔버스 크기의 덮임 버퍼 하나다. 요청은 클라이언트와 Worker
 * 양쪽에서, 응답은 클라이언트에서 다시 검사한다(낡은 청크·프로토콜 회귀가 잘못된 덮임 버퍼를 넘기지 못하게).
 */
import { isStudioSelectionBorderDrawGeometry, type StudioSelectionBorderDrawGeometry } from "./studio-selection-border-draw";
import { isStudioSelectionInnerFlashGeometry, type StudioSelectionInnerFlashGeometry } from "./studio-selection-inner-flash-options";

import { isStudioColorRangeWorkerSelection } from "../color/color-range-worker-protocol";

import type { PixelSelection } from "../studio-selection-tools";

export const STUDIO_SELECTION_BORDER_DRAW_WORKER_PROTOCOL_VERSION = 1 as const;

export interface StudioSelectionBorderDrawWorkerRequest extends StudioSelectionBorderDrawGeometry {
  readonly selection: PixelSelection;
  readonly flipX: boolean;
  readonly flipY: boolean;
}

export interface StudioSelectionInnerFlashWorkerRequest extends StudioSelectionInnerFlashGeometry {
  readonly kind: "inner-flash";
  readonly selection: PixelSelection;
  readonly flipX: boolean;
  readonly flipY: boolean;
}

export type StudioSelectionDrawWorkerRequest = StudioSelectionBorderDrawWorkerRequest | StudioSelectionInnerFlashWorkerRequest;

export function isStudioSelectionInnerFlashWorkerRequest(request: StudioSelectionDrawWorkerRequest): request is StudioSelectionInnerFlashWorkerRequest {
  return typeof request === "object" && request !== null && "kind" in request && request.kind === "inner-flash";
}

type Versioned<T extends string> = { readonly type: T; readonly version: typeof STUDIO_SELECTION_BORDER_DRAW_WORKER_PROTOCOL_VERSION };

export type StudioSelectionBorderDrawWorkerRunMessage = Versioned<"studio-selection-border-draw/run"> & {
  readonly request: StudioSelectionDrawWorkerRequest;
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

/** 래스터를 잡기 전에 크기·선택·뒤집기와 테두리의 선 폭·위치 또는 안쪽 플래시 설정을 검사한다. */
export function assertStudioSelectionBorderDrawWorkerRequest(request: StudioSelectionDrawWorkerRequest): void {
  if (isStudioSelectionInnerFlashWorkerRequest(request)) {
    if (!isStudioSelectionInnerFlashGeometry(request)
      || !isStudioColorRangeWorkerSelection(request.selection) || request.selection === null
      || typeof request.flipX !== "boolean" || typeof request.flipY !== "boolean") {
      throw new RangeError("안쪽 플래시 Worker 요청이 올바르지 않아요.");
    }
    return;
  }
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
