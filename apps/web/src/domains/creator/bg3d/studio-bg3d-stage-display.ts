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
 * 작은 장면의 인물 윤곽과 머리카락이 한 픽셀에 뭉개지지 않게 화면 안에서만 더 촘촘히 그린다.
 * 회전을 시작하거나 멈출 때마다 캔버스를 비우지 않도록 같은 크기에서는 같은 배율을 유지한다.
 */
export function stageDisplayDpr(h: View, simplified: boolean): number {
  const { deviceQuality: quality, deviceSignals: device, adaptiveDprScale } = h;
  const effective = quality.effectiveDpr * adaptiveDprScale;
  if (h.isCapturing) return effective;
  const normal = Math.min(1.5, effective);
  if (!simplified || h.bg3dFrameLoop !== "demand" || adaptiveDprScale !== 1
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
