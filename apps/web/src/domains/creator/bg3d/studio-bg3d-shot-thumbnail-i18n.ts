import { registerI18nLocaleEntries, useT } from "@/shared/lib/i18n";

const labels = {
  title: ["실제 컷 미리보기", "Rendered shot previews"], refresh: ["선택 컷 미리보기 갱신", "Refresh selected previews"],
  one: ["미리보기 다시 촬영", "Capture preview again"], cancel: ["미리보기 촬영 취소", "Cancel preview capture"],
  empty: ["미리보기 없음", "No preview"], stale: ["장면 수정됨 · 갱신 필요", "Scene changed · refresh needed"],
  image: ["실제 장면 미리보기", "Rendered scene preview"], progress: ["미리보기 촬영 진행", "Preview capture progress"],
  note: ["저장된 컷의 실제 beauty를 최대 256px로 촬영해요. 촬영 뒤 현재 구도를 복원해요.", "Captures each saved shot’s actual beauty at up to 256px, then restores the current view."],
  cache: ["현재 편집 세션에 최대 64개·24MiB를 보관해요. 문서를 수정하면 갱신 표시가 나와요.", "Keeps up to 64 previews / 24MiB for this editing session. Edits mark previews for refresh."],
  limit: ["한 번에 최대 64개 컷을 선택해 주세요.", "Select up to 64 shots at a time."],
  done: ["미리보기 갱신 완료", "Preview refresh complete"],
  waiting: ["실제 카메라와 캡처가 준비되면 촬영할 수 있어요.", "Capture starts when the live camera and renderer are ready."],
  engine: ["미리보기 촬영은 Three 뷰포트에서 지원해요.", "Rendered previews require a Three viewport."],
  quad: ["단일 뷰로 전환한 뒤 미리보기를 촬영해 주세요.", "Switch to a single view before capturing previews."],
  immersive: ["몰입 모드를 종료한 뒤 미리보기를 촬영해 주세요.", "Exit immersive mode before capturing previews."],
} as const;
for (const [locale, index] of [["ko", 0], ["en", 1]] as const) registerI18nLocaleEntries(locale,
  Object.fromEntries(Object.entries(labels).map(([key, value]) => ["studio.bg3dShotThumbnail." + key, value[index]])));
export function useStudioBg3dShotThumbnailText(): (key: keyof typeof labels) => string {
  const t = useT(); return key => t("studio.bg3dShotThumbnail." + key, labels[key][0]);
}
