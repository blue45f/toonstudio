import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dCaptureFrameViewOffset, hasStudioBg3dCaptureProjection, type StudioBg3dCaptureFrameViewCamera } from "./studio-bg3d-capture-frame-view-offset";
import { STUDIO_BG3D_SHOT_FRAMING_PROFILE, hasValidStudioBg3dShotFraming, resolveStudioBg3dFrozenShotAspect } from "./studio-bg3d-shot-framing-contract";
import { stageFramingViewport } from "./studio-stage-framing-viewport";
import type { StudioBg3dShotBatchCaptureOwner, StudioBg3dShotBatchFrozenCaptureSpec } from "./studio-bg3d-shot-batch-plan";

/** 일반·타일의 모든 패스를 같은 안전 프레임으로 캡처하고 실패·취소 때도 원래 렌즈 창을 복원한다. */
export async function withStudioBg3dShotCaptureFrame<T>(
  input: {
    readonly owner: StudioBg3dShotBatchCaptureOwner;
    readonly capture: StudioBg3dShotBatchFrozenCaptureSpec;
    readonly camera: StudioBg3dCaptureFrameViewCamera | null;
    readonly signal?: AbortSignal;
  },
  capture: () => Promise<T>,
): Promise<T> {
  if (!hasValidStudioBg3dShotFraming(input.owner, input.capture)) throw new Error("컷 출력 프레임의 버전 또는 비율이 계획과 달라요.");
  input.signal?.throwIfAborted();
  // 이전 복구 계획의 기존 픽셀과 새로운 crop 결과를 같은 작업에 섞지 않는다.
  if (input.owner.framingProfileId === undefined) return capture();
  // 구도 도우미는 컷의 비율로 카메라 전체를 펼친다. 시작 화면의 중앙을 자르면 가로 컷에서 얼굴이 잘린다.
  const crop = input.owner.framingProfileId === STUDIO_BG3D_SHOT_FRAMING_PROFILE;
  const aspect = crop ? null : resolveStudioBg3dFrozenShotAspect(input.owner, input.capture);
  if (aspect != null && !hasStudioBg3dCaptureProjection(input.camera)) {
    throw new Error("컷 출력 프레임을 실제 카메라에 적용하지 못했어요.");
  }
  const viewport = stageFramingViewport(aspect, { width: input.owner.sourceWidth, height: input.owner.sourceHeight });
  const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: viewport.width, viewportHeight: viewport.height,
    aspectRatio: crop ? input.capture.exportAspectRatio ?? null : null });
  if (!frame) throw new Error("컷 출력 프레임을 안전하게 계산하지 못했어요.");
  const release = applyStudioBg3dCaptureFrameViewOffset(input.camera, frame, viewport);
  if (!release) throw new Error("컷 출력 프레임을 실제 카메라에 적용하지 못했어요.");
  try { return await capture(); } finally { release(); }
}
