import { classifyStudioVrmRenderer } from "../vrm/studio-vrm-gpu-capability";
import {
  STUDIO_BG3D_LOW_DEVICE_MEMORY_GB,
  STUDIO_BG3D_LOW_HARDWARE_CONCURRENCY,
} from "./studio-bg3d-device-quality";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";

type View = Pick<StudioBg3dEditorHostBag,
  "deviceQuality" | "deviceSignals" | "sceneBaseDocument" | "adaptiveDprScale" | "bg3dFrameLoop"
  | "isCapturing" | "isBatchRenderingShots" | "immersiveSceneActive" | "effectiveIsQuadView"
>;

/**
 * 편집기가 이미 만든 컨텍스트만 확인한다. 확장 정보가 차단되어 있으면 기기 설정을 유지한다.
 */
export function stageUsesSoftwareRenderer(renderer: {
  readonly isWebGLRenderer?: boolean;
  getContext(): {
    getExtension(name: "WEBGL_debug_renderer_info"): Pick<WEBGL_debug_renderer_info, "UNMASKED_RENDERER_WEBGL"> | null;
    getParameter(key: number): unknown;
  };
}): boolean {
  if (!renderer.isWebGLRenderer) return false;
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    if (!info) return false;
    const name: unknown = gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    return typeof name === "string" && classifyStudioVrmRenderer(name) === "software";
  } catch {
    return false;
  }
}

/**
 * 작은 장면의 인물 윤곽과 머리카락이 한 픽셀에 뭉개지지 않게 화면 안에서만 더 촘촘히 그린다.
 * 회전을 시작하거나 멈출 때마다 캔버스를 비우지 않도록 같은 크기에서는 같은 배율을 유지한다.
 */
export function stageDisplayDpr(h: View, simplified: boolean, software = false): number {
  const { deviceQuality: quality, deviceSignals: device, adaptiveDprScale } = h;
  const effective = quality.effectiveDpr * adaptiveDprScale;
  if (h.isCapturing) return effective;
  const normal = Math.min(1.5, effective);
  if (software || !simplified || h.bg3dFrameLoop !== "demand" || adaptiveDprScale !== 1
    || h.immersiveSceneActive || h.effectiveIsQuadView || h.isBatchRenderingShots
    || quality.mode !== "edit" || quality.preference !== "auto" || normal < 1
    || quality.reasons.some(item => item.severity === "warning" || item.code === "session-recovery-ceiling")
    || device.saveData !== false || !((device.hardwareConcurrency ?? 0) > STUDIO_BG3D_LOW_HARDWARE_CONCURRENCY)
    || !((device.deviceMemoryGb ?? 0) > STUDIO_BG3D_LOW_DEVICE_MEMORY_GB)) return normal;

  const profile = h.sceneBaseDocument.quality[quality.profile];
  const pixels = Math.min(quality.maxRenderPixels, quality.profile === "mobile" ? 500_000 : 1_600_000);
  const scale = Math.sqrt(pixels / (quality.cssWidth * quality.cssHeight));
  // 상한은 문서 설정과 픽셀 예산 중 작은 값이다. 작은 창 크기 변화로 버퍼를 계속 재할당하지 않는다.
  const dpr = Math.floor(Math.min(2, profile.dprMax, scale) * 4) / 4;
  return dpr > normal ? dpr : normal;
}

/** 분할·몰입 화면 및 촬영용 렌즈와 무관한 편집 화면에서만 배우의 가는 선을 보완한다. */
export function canShowStageStillInk(
  h: Pick<StudioBg3dEditorHostBag, "bg3dFrameLoop" | "effectiveIsQuadView" | "immersiveSceneActive"
    | "lineArtPreview" | "isCapturing" | "isBatchRenderingShots" | "isTransforming" | "placementActive" | "isRestoringScene">,
): boolean {
  return h.bg3dFrameLoop === "demand" && !h.effectiveIsQuadView && !h.immersiveSceneActive && !h.lineArtPreview
    && !h.isCapturing && !h.isBatchRenderingShots && !h.isTransforming && !h.placementActive && !h.isRestoringScene;
}
