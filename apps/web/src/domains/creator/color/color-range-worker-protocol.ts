import {
  isStudioColorRangeWorkerSelection,
  STUDIO_COLOR_RANGE_WORKER_MAX_BRUSH_RADIUS,
  STUDIO_COLOR_RANGE_WORKER_MAX_FEATHER_PX,
  STUDIO_COLOR_RANGE_WORKER_MAX_POINTS,
  STUDIO_COLOR_RANGE_WORKER_MAX_POINTS_PER_SUBPATH,
  STUDIO_COLOR_RANGE_WORKER_MAX_SUBPATHS,
} from "../selection/studio-selection-normalize";
import { EXACT_SELECTION_MAX_AXIS, EXACT_SELECTION_MAX_PIXELS } from "../selection/studio-selection-exact-mask";
import { MAGIC_WAND_TRACE_MAX_DIM } from "../studio-magic-wand";

import { STUDIO_SELECTION_BORDER_MAX_WIDTH_PX, type StudioSelectionBorderOptions } from "../selection/selection-border";
import type { ColorRangeSample } from "../studio-color-range";
import type {
  PixelSelection,
  SelectionCombineMode,
} from "../studio-selection-tools";

export {
  isStudioColorRangeWorkerSelection,
  STUDIO_COLOR_RANGE_WORKER_MAX_BRUSH_RADIUS,
  STUDIO_COLOR_RANGE_WORKER_MAX_FEATHER_PX,
  STUDIO_COLOR_RANGE_WORKER_MAX_POINTS,
  STUDIO_COLOR_RANGE_WORKER_MAX_POINTS_PER_SUBPATH,
  STUDIO_COLOR_RANGE_WORKER_MAX_SUBPATHS,
};

export const STUDIO_COLOR_RANGE_WORKER_PROTOCOL_VERSION = 1 as const;

/** The browser capture path never exceeds the magic-wand trace raster. */
export const STUDIO_COLOR_RANGE_WORKER_MAX_PIXELS =
  MAGIC_WAND_TRACE_MAX_DIM * MAGIC_WAND_TRACE_MAX_DIM;

export interface StudioColorRangeWorkerRunRequest {
  readonly kind?: "color-range";
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  readonly samples: readonly ColorRangeSample[];
  readonly fuzziness: number;
  readonly antiAlias?: boolean;
  readonly flipX?: boolean;
  readonly flipY?: boolean;
  readonly selection: PixelSelection | null;
  readonly combineMode: SelectionCombineMode;
  readonly aspect?: number;
}

export interface StudioSelectionBorderWorkerRunRequest extends StudioSelectionBorderOptions {
  readonly kind: "selection-border";
  readonly width: number;
  readonly height: number;
  readonly selection: PixelSelection;
}

export type StudioSelectionComputeWorkerRunRequest =
  | StudioColorRangeWorkerRunRequest
  | StudioSelectionBorderWorkerRunRequest;

export interface StudioColorRangeWorkerRunMessage {
  type: "studio-color-range/run";
  version: typeof STUDIO_COLOR_RANGE_WORKER_PROTOCOL_VERSION;
  requestId: number;
  request: StudioSelectionComputeWorkerRunRequest;
}

export interface StudioColorRangeWorkerReadyMessage {
  type: "studio-color-range/ready";
  version: typeof STUDIO_COLOR_RANGE_WORKER_PROTOCOL_VERSION;
}

export interface StudioColorRangeWorkerSuccessMessage {
  type: "studio-color-range/success";
  version: typeof STUDIO_COLOR_RANGE_WORKER_PROTOCOL_VERSION;
  requestId: number;
  selection: PixelSelection | null;
}

export interface StudioColorRangeWorkerFailureMessage {
  type: "studio-color-range/failure";
  version: typeof STUDIO_COLOR_RANGE_WORKER_PROTOCOL_VERSION;
  requestId: number;
  error: {
    name: string;
    message: string;
  };
}

export type StudioColorRangeWorkerResponseMessage =
  | StudioColorRangeWorkerReadyMessage
  | StudioColorRangeWorkerSuccessMessage
  | StudioColorRangeWorkerFailureMessage;

/**
 * Color Range consumes the captured scan raster. The result is vector selection data, so the
 * input ArrayBuffer only travels main → Worker and never needs to be copied back.
 */
export function studioColorRangeRequestTransfers(
  message: StudioColorRangeWorkerRunMessage,
): Transferable[] {
  if (message.request.kind === "selection-border") return [];
  const buffer = message.request.data.buffer;
  return buffer instanceof ArrayBuffer ? [buffer] : [];
}

/** Validate before allocating a raster, both at the client and at the Worker trust boundary. */
export function assertStudioSelectionBorderWorkerRequest(request: StudioSelectionBorderWorkerRunRequest): void {
  if (!Number.isSafeInteger(request.width) || !Number.isSafeInteger(request.height)
    || request.width < 1 || request.height < 1
    || request.width > EXACT_SELECTION_MAX_AXIS || request.height > EXACT_SELECTION_MAX_AXIS
    || request.width * request.height > EXACT_SELECTION_MAX_PIXELS
    || !isStudioColorRangeWorkerSelection(request.selection) || request.selection === null
    || !Number.isFinite(request.widthPx) || request.widthPx <= 0 || request.widthPx > STUDIO_SELECTION_BORDER_MAX_WIDTH_PX
    || !["inside", "center", "outside"].includes(request.placement)
    || !Number.isFinite(request.displayWidth) || request.displayWidth <= 0
    || !Number.isFinite(request.displayHeight) || request.displayHeight <= 0) {
    throw new RangeError("선택 테두리 Worker 요청이 올바르지 않아요.");
  }
}
