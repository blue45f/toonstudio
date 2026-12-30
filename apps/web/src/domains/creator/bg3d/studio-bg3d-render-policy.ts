import type { StudioBg3dAnimationPlayback } from "./studio-bg3d-scene-document";

export type StudioBg3dFrameLoop = "always" | "demand";

/** 0배속은 재생 상태와 현재 시점을 유지하지만 다음 자세를 계산할 필요는 없다. */
export function isStudioBg3dAnimationAdvancing(
  playback: Pick<StudioBg3dAnimationPlayback, "playing" | "timeScale"> | undefined,
): boolean {
  return playback?.playing === true && playback.timeScale !== 0;
}

interface StageCapture {
  readonly isCapturing: boolean;
  readonly isQuadView: boolean;
  readonly engineRuntime: { readonly plan: { readonly backend: string } };
  readonly includeSharedCharactersInCapture: boolean;
  readonly sharedCharacterCaptureElementIds: readonly string[];
  readonly framingPreviews: { readonly copyFrame?: unknown; readonly activePhotoSignal?: () => AbortSignal | undefined };
  readonly shotBatchProgress: { readonly markedFraming?: boolean } | null;
  readonly shotBatchAbortRef: { readonly current: AbortController | null };
  readonly ltInsertAbortRef: { readonly current: AbortController | null };
}

/** 구도 사진·표시한 구도 ZIP·인물 합성은 별도 타깃을 쓴다. 화면 복사에는 항상 최신 화면을 제공한다. */
export function stageCaptureDisplayHold(h: StageCapture): AbortSignal | null {
  if (!h.isCapturing || h.isQuadView || h.engineRuntime?.plan?.backend !== "webgl2"
    || h.framingPreviews?.copyFrame) return null;
  const photo = h.framingPreviews?.activePhotoSignal?.();
  if (photo) return !photo.aborted && !h.shotBatchProgress && !h.ltInsertAbortRef?.current ? photo : null;
  if (h.shotBatchProgress) {
    const batch = h.shotBatchProgress.markedFraming ? h.shotBatchAbortRef?.current?.signal : null;
    return batch && !batch.aborted ? batch : null;
  }
  // 공유 인물이 없는 단일 원고 삽입은 실패 시 현재 화면을 복사할 수 있다.
  if (!h.includeSharedCharactersInCapture || !h.sharedCharacterCaptureElementIds?.length) return null;
  const insert = h.ltInsertAbortRef?.current?.signal;
  return insert && !insert.aborted ? insert : null;
}

/** 원고 적용을 시작하면 편집 화면의 신호와 분리한다. 안내선이 빠진 첫 화면을 그린 뒤에만 중복 제출을 줄인다. */
export function stageSoftwareFrameOwner(h: StageCapture): "edit" | AbortSignal | undefined {
  if (!h.isCapturing) return "edit";
  const request = h.ltInsertAbortRef?.current?.signal;
  if (!request || request.aborted || h.isQuadView || h.shotBatchProgress || h.framingPreviews?.copyFrame
    || h.framingPreviews?.activePhotoSignal?.() || stageCaptureDisplayHold(h)) return;
  return request;
}

export interface StudioBg3dRenderActivity {
  readonly modelAnimationPlaying: boolean;
  readonly physicsPlaying: boolean;
  /** An event-driven gesture, not an animation clock. Drei invalidates on every control change. */
  readonly transforming: boolean;
  readonly capturing: boolean;
  /** 단일 시점의 원고 삽입은 별도 렌더 타깃에 직접 그린다. */
  readonly insertingSingleView?: boolean;
  /** 저장한 구도 사진은 편집 카메라와 다른 카메라로 그린다. */
  readonly framingPhoto?: boolean;
  readonly batchRendering: boolean;
  readonly offscreenFraming?: boolean;
}

/**
 * Static composition, including a held gizmo, is event-driven. A change event requests the next
 * frame; repeatedly rendering an unchanged pose only backs up slow WebGPU queues. Time-varying
 * work still receives continuous frames, even when a transform gesture is active alongside it.
 */
export function resolveStudioBg3dFrameLoop(
  activity: StudioBg3dRenderActivity,
): StudioBg3dFrameLoop {
  // 저장·GPU 읽기·PNG 인코딩을 기다리는 동안 같은 뷰포트를 매 프레임 다시 그리지 않는다.
  if (activity.modelAnimationPlaying || activity.physicsPlaying) return "always";
  if (activity.batchRendering) return activity.capturing && activity.offscreenFraming ? "demand" : "always";
  return activity.capturing && !activity.insertingSingleView && !activity.framingPhoto ? "always" : "demand";
}
