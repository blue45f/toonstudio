import type { StudioBg3dLtRasterLayer } from "./studio-bg3d-lt-render";
import type { StudioBg3dStylePlates } from "./studio-bg3d-output-style-plates";
import type { StudioBg3dShotBatchPass } from "./studio-bg3d-shot-batch-pass-catalog";

export const STUDIO_BG3D_OUTPUT_PREVIEW_EDGE = 256;
export type StudioBg3dOutputPreviewUnavailable = "closed" | "busy" | "engine" | "quad" | "immersive" | "waiting";
export type StudioBg3dOutputPreviewPass =
  | { readonly layers: readonly StudioBg3dLtRasterLayer[]; readonly reason?: never }
  | { readonly layers: null; readonly reason: "disabled" | "unavailable" };

/** 한 장면의 작은 RGBA 묶음만 보유한다. 문서·출력 선택·URL 저장소에는 기록하지 않는다. */
export interface StudioBg3dOutputPreviewResult {
  readonly width: number;
  readonly height: number;
  readonly passes: ReadonlyMap<StudioBg3dShotBatchPass, StudioBg3dOutputPreviewPass>;
  readonly stylePlates?: StudioBg3dStylePlates;
  readonly capturedDuringPlayback?: boolean;
  readonly isCurrent: () => boolean;
}
export interface StudioBg3dOutputPreviewSnapshot {
  readonly phase: "idle" | "pending" | "ready" | "stale" | "error";
  readonly styleRequest?: boolean;
  readonly result: StudioBg3dOutputPreviewResult | null;
  readonly error: string | null;
}
export interface StudioBg3dOutputPreviewPorts {
  readonly snapshot: StudioBg3dOutputPreviewSnapshot;
  readonly unavailable: StudioBg3dOutputPreviewUnavailable | null;
  /** pending 표시는 GPU 임대보다 먼저 시작된다. 실제 촬영 임대 소유자만 입력 잠금의 예외가 된다. */
  readonly isCaptureOwner?: () => boolean;
  /** 같은 장면이면 기존 결과를 재사용한다. refresh만 명시적으로 다시 촬영한다. */
  readonly request: (refresh?: boolean) => void;
  /** 현재 구도를 한 번만 촬영해 네 가지 작화 카드로 나눈다. */
  readonly requestStyles?: () => void;
  readonly cancel: () => void;
  readonly clear: () => void;
}

export function studioBg3dOutputPreviewSize(aspect: number): { readonly width: number; readonly height: number } {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new Error("미리보기 화면비가 올바르지 않아요.");
  return aspect >= 1
    ? { width: STUDIO_BG3D_OUTPUT_PREVIEW_EDGE, height: Math.max(1, Math.round(STUDIO_BG3D_OUTPUT_PREVIEW_EDGE / aspect)) }
    : { width: Math.max(1, Math.round(STUDIO_BG3D_OUTPUT_PREVIEW_EDGE * aspect)), height: STUDIO_BG3D_OUTPUT_PREVIEW_EDGE };
}
