import { registerI18nLocaleEntries, useT } from "@/shared/lib/i18n";

const labels = {
  lineDistance: ["거리별 외곽선", "Outline width by distance"],
  nearWidth: ["근거리 두께", "Near width"], farWidth: ["원거리 두께", "Far width"],
  reference: ["기준 거리", "Reference distance"],
  distanceNote: ["카메라 전방 거리에 따라 변하고 기준 거리 이후는 고정돼요. 내부선·질감선에는 적용하지 않아요.", "Changes with camera-forward distance and stays constant beyond the reference. Inner and texture lines are unaffected."],
  resolution: ["출력 픽셀 기준 선 두께", "Line width in output pixels"],
  screenHeight: ["화면 기준 높이", "Reference screen height"],
  resolutionNote: ["끄면 기준 화면 높이에서 보던 선의 비율을 유지해요. 값은 컷과 함께 저장돼요.", "Turn off to preserve the line proportion at the reference screen height. The value is saved with the shot."],
  toneDistance: ["거리별 톤 밀도", "Tone density by distance"],
  nearDensity: ["근거리 밀도", "Near density"], farDensity: ["원거리 밀도", "Far density"],
  toneNote: ["밀도가 클수록 빗금이 촘촘해져요. 카메라 전방 거리로 두 밀도를 연결해요.", "Higher density makes the pattern tighter. The two densities follow camera-forward distance."],
  wave: ["빗금 물결", "Pattern waviness"], ink: ["스크린톤 진하기", "Screentone ink strength"],
  copy: ["톤 복사", "Copy tone"], paste: ["톤 붙여넣기", "Paste tone"],
  clipboard: ["톤 설정 텍스트", "Tone settings text"],
  copied: ["톤을 복사했어요. 다른 컷에서 붙여넣을 수 있어요.", "Tone copied. Paste it into another shot."],
  manualCopy: ["아래 텍스트를 복사해 보관하거나 다른 컷에 붙여넣으세요.", "Copy the text below to keep it or paste it into another shot."],
  pasted: ["톤을 적용했어요. 실행 취소로 되돌릴 수 있어요.", "Tone applied. Undo restores the previous settings."],
  invalid: ["유효한 ToonStudio 톤 설정 텍스트를 붙여넣어 주세요.", "Paste valid ToonStudio tone settings text."],
  preview: ["LT 출력 미리보기", "LT output preview"], auto: ["자동 갱신", "Auto refresh"], refresh: ["지금 갱신", "Refresh now"],
  previewNote: ["설정·카메라 변경이 멈춘 뒤 실제 깊이로 갱신해요. 빠른 뷰포트 선화와 별도의 출력 미리보기예요.", "Refreshes from real depth after settings and camera settle. This is an output preview, separate from the fast viewport outlines."],
  pending: ["실제 장면을 캡처하고 있어요…", "Capturing the scene…"], empty: ["장면이 준비되면 미리보기가 표시돼요.", "The preview appears when the scene is ready."],
  stale: ["설정이나 카메라가 변경됐어요. 미리보기를 갱신해 주세요.", "Settings or camera changed. Refresh the preview."],
} as const;

registerI18nLocaleEntries("ko", Object.fromEntries(Object.entries(labels).map(([key, value]) => [`studio.bg3dDistanceStyle.${key}`, value[0]])));
registerI18nLocaleEntries("en", Object.fromEntries(Object.entries(labels).map(([key, value]) => [`studio.bg3dDistanceStyle.${key}`, value[1]])));

export function useStudioBg3dDistanceStyleText(): (key: keyof typeof labels) => string {
  const t = useT();
  return (key) => t(`studio.bg3dDistanceStyle.${key}`, labels[key][0]);
}
