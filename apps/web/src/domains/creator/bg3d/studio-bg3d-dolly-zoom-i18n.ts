import { registerI18nLocaleEntries, useT } from "@/shared/lib/i18n";

const labels = {
  title: ["고정점 돌리 줌", "Anchored dolly zoom"],
  cancel: ["돌리 줌 취소 · Esc", "Cancel dolly zoom · Esc"],
  choose: ["장면의 보이는 면을 누른 채 위아래로 드래그하세요. 선택한 깊이의 크기를 유지하며 원근을 바꿔요.", "Press a visible surface and drag vertically. Perspective changes while size at the selected depth stays fixed."],
  center: ["화면 중앙을 고정점으로 선택", "Choose the center surface as anchor"],
  keyboard: ["↑ 넓게 · ↓ 좁게 · Shift 미세 조절 · Enter 적용 · Esc 취소", "↑ Wider · ↓ Narrower · Shift for small steps · Enter applies · Esc cancels"],
  wide: ["화각 넓히기", "Widen field of view"], narrow: ["화각 좁히기", "Narrow field of view"],
  apply: ["돌리 줌 적용", "Apply dolly zoom"],
  fov: ["돌리 줌 화각", "Dolly zoom field of view"],
  miss: ["고정할 표면이 없어요. 배경 하늘 대신 장면의 물체를 선택해 주세요.", "No surface was hit. Choose an object in the scene instead of the sky."],
  range: ["이 화각이나 고정점은 안전한 카메라 범위를 벗어나요. 마지막 가능한 구도를 유지했어요.", "This field of view or anchor exceeds the camera limits. The last valid view is retained."],
  changed: ["장면이나 카메라가 바뀌어 돌리 줌을 취소했어요.", "Dolly zoom was cancelled because the scene or camera changed."],
  unavailable: ["원근 카메라의 단일 화면에서 진행 중인 작업을 마친 뒤 사용해 주세요.", "Finish the current operation, then use a single perspective view."],
  saveFailed: ["돌리 줌을 확정하지 못했어요. 현재 장면을 확인하고 다시 시도해 주세요.", "Dolly zoom could not be applied. Check the current scene and try again."],
} as const;
for (const [locale, index] of [["ko", 0], ["en", 1]] as const) registerI18nLocaleEntries(locale,
  Object.fromEntries(Object.entries(labels).map(([key, value]) => [`studio.bg3dDollyZoom.${key}`, value[index]])));
export function useStudioBg3dDollyZoomText(): (key: keyof typeof labels) => string {
  const t = useT(); return key => t(`studio.bg3dDollyZoom.${key}`, labels[key][0]);
}
