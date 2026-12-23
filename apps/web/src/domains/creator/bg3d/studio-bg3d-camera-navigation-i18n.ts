import { registerI18nLocaleEntries, useT } from "@/shared/lib/i18n";

const labels = {
  title: ["카메라 이동", "Camera navigation"], back: ["이전 시점 · Alt+X", "Previous view · Alt+X"], forward: ["다음 시점 · Alt+Shift+X", "Next view · Alt+Shift+X"],
  map: ["미니맵", "Minimap"], followView: ["시점 따라가기", "Follow View"], plane: ["미니맵 표시 범위", "Minimap view"], top: ["상단 · 모든 높이", "Top · all heights"], height: ["현재 카메라 높이", "Current camera height"],
  mapLabel: ["카메라 위치 지도. 클릭으로 이동하고 이어서 드래그해 방향을 정하세요.", "Camera map. Click to move, then drag to choose a viewing direction."],
  help: ["클릭으로 이동 · 드래그로 시선 방향 · 화살표 이동 · Q/E 방향 회전 · Shift 미세 조절 · Enter/Space 중앙 · Esc 취소", "Click to move · Drag to aim · Arrows move · Q/E turn · Shift for small steps · Enter/Space centers · Esc cancels"],
  outline: ["윤곽은 실제 보이는 객체의 경계예요. 카메라 높이와 기울기를 유지하며, 높이 고정은 지도의 표시 높이만 고정해요.", "Outlines show visible object bounds. Camera height and pitch stay fixed. Height lock only fixes the map’s display plane."],
  lockHeight: ["미니맵 높이 고정", "Lock minimap height"], unlockHeight: ["미니맵 높이 고정 해제", "Unlock minimap height"],
  waiting: ["실제 카메라가 안정되면 이동 이력을 시작해요.", "History starts when the live camera settles."],
  restoring: ["이전 카메라 구도를 복원하고 있어요.", "Restoring the camera view."],
  quad: ["미니맵과 카메라 이력은 단일 뷰에서 사용할 수 있어요.", "Use a single view for the minimap and camera history."],
  immersive: ["몰입 모드를 종료하면 카메라 이동을 사용할 수 있어요.", "Exit immersive mode to use camera navigation."],
  engine: ["카메라 이동은 Three 뷰포트에서 지원해요. 현재 엔진에서는 실행하지 않아요.", "Camera navigation requires a Three viewport. It is unavailable on this engine."],
  limit: ["복잡한 장면은 최대 512개 경계를 표시해요.", "Complex scenes show up to 512 bounds."],
  range: ["이 위치는 장면의 안전한 이동 범위를 벗어났어요.", "This location is outside the scene navigation range."],
  empty: ["이 높이에 걸친 객체 경계가 없어요.", "No object bounds cross this height."],
} as const;
for (const [locale, index] of [["ko", 0], ["en", 1]] as const) registerI18nLocaleEntries(locale,
  Object.fromEntries(Object.entries(labels).map(([key, value]) => [`studio.bg3dNavigation.${key}`, value[index]])));
export function useStudioBg3dCameraNavigationText(): (key: keyof typeof labels) => string {
  const t = useT(); return key => t(`studio.bg3dNavigation.${key}`, labels[key][0]);
}
