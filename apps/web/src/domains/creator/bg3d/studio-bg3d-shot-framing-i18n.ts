import { registerI18nLocaleEntries, useT } from "@/shared/lib/i18n";

const labels = {
  title: ["컷 출력 비율", "Shot output aspect"], ratio: ["적용할 비율", "Aspect to apply"],
  automatic: ["자동 · 뷰포트 비율", "Auto · viewport aspect"], current: ["현재 컷", "Current shot"],
  selected: ["선택 컷", "Selected shots"], all: ["모든 컷", "All shots"],
  note: ["현재 컷은 마지막으로 적용한 컷과 현재 구도를 바꿔요. 선택·모든 컷은 한 번에 실행 취소할 수 있어요.", "Current updates the last applied shot and the current frame. Selected and all shots are one undo step."],
  list: ["저장된 컷", "Saved shots"], select: ["배치 렌더 선택", "Select for batch export"],
  active: ["마지막 선택", "Last applied"], inherit: ["현재 비율 상속", "Inherits current aspect"],
  up: ["위로 이동", "Move up"], down: ["아래로 이동", "Move down"], remove: ["삭제 · 실행 취소 가능", "Delete · undo available"],
  empty: ["원하는 구도를 만든 뒤 현재 컷을 기록하세요.", "Compose the scene, then save the current shot."],
  applied: ["컷 비율을 적용했어요.", "Shot aspect applied."],
} as const;
for (const [locale, index] of [["ko", 0], ["en", 1]] as const) {
  registerI18nLocaleEntries(locale, Object.fromEntries(Object.entries(labels).map(([key, value]) => [`studio.bg3dShotFraming.${key}`, value[index]])));
}
export function useStudioBg3dShotFramingText(): (key: keyof typeof labels) => string {
  const t = useT();
  return key => t(`studio.bg3dShotFraming.${key}`, labels[key][0]);
}
