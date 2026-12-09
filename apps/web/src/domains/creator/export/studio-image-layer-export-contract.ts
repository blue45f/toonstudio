import type { El } from "../studio-element-model";
import type { PageState } from "../studio-page-state";

export type StudioExportImageLayer = Extract<El, { type: "image" }>;
export type StudioImageLayerExportKind = "layers" | "native" | "lighting";

export interface StudioImageLayerExportIssue {
  readonly layerId: string;
  readonly name: string;
  readonly reason: string;
}

export interface StudioImageLayerExportResult {
  readonly blob: Blob;
  readonly fileName: string;
  readonly exportedCount: number;
  readonly totalCount: number;
  readonly issues: readonly StudioImageLayerExportIssue[];
}

export interface StudioImageLayerExportOptions {
  readonly kind: StudioImageLayerExportKind;
  /** 시작 시 선택한 ID를 고정한다. ZIP에는 적용하지 않는다. */
  readonly selectedId?: string | null;
  readonly signal?: AbortSignal;
  readonly onProgress?: (completed: number, total: number) => void;
}

export interface StudioImageAssetExportHandlers {
  readonly exportCurrentPageImageAssets?: (
    options: StudioImageLayerExportOptions,
  ) => Promise<StudioImageLayerExportResult>;
}

export interface StudioImageLayerExportInput extends StudioImageLayerExportOptions {
  readonly page: PageState;
  readonly title: string;
  readonly sourceWorkId?: string | null;
  /** 문서 전환·마스터 교체를 정본 호스트에서 다시 검사한다. */
  readonly assertCurrent?: () => void;
}

export class StudioImageLayerExportError extends Error {}

export function throwIfStudioImageExportAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("이미지 내보내기를 취소했어요.", "AbortError");
}

export function studioImageLayerExportIssue(error: unknown): string {
  return error instanceof StudioImageLayerExportError
    ? error.message
    : "원본 자산을 읽거나 PNG로 출력하지 못했어요. 해당 레이어를 확인해 주세요.";
}
