import type { StudioBg3dCapturedRaster } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dLtRasterInput } from "./studio-bg3d-lt-render";

/** 출력 영수증·효과 후 색은 Worker 입력에 섞지 않고, 실제 분리 캡처 필드만 전달한다. */
export function studioBg3dLtInputFromCapture(captured: StudioBg3dCapturedRaster): StudioBg3dLtRasterInput {
  return {
    width: captured.width,
    height: captured.height,
    rgba: captured.unprocessedRgba ?? captured.rgba,
    ...(captured.depth ? { depth: captured.depth } : {}),
    ...(captured.depthProjection ? { depthProjection: captured.depthProjection } : {}),
    ...(captured.normalRgba ? { normalRgba: captured.normalRgba } : {}),
    ...(captured.flatColorRgba ? { flatColorRgba: captured.flatColorRgba } : {}),
    ...(captured.shadowRgba ? { shadowRgba: captured.shadowRgba } : {}),
    ...(captured.linearDepth ? { linearDepth: captured.linearDepth } : {}),
    ...(captured.linearDepthNearMeters !== undefined ? { linearDepthNearMeters: captured.linearDepthNearMeters } : {}),
    ...(captured.linearDepthFarMeters !== undefined ? { linearDepthFarMeters: captured.linearDepthFarMeters } : {}),
  };
}
