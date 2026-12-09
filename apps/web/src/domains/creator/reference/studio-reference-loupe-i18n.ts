import { registerI18nLocaleEntries, useT } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.referenceLoupe.sample": "원본 픽셀",
  "studio.referenceLoupe.transparent": "투명",
  "studio.referenceLoupe.instruction": "원본 픽셀을 눌러 색을 고르세요.",
  "studio.referenceLoupe.exitLabel": "참고 이미지 스포이드 끄기",
  "studio.referenceLoupe.exit": "스포이드 종료",
});
registerI18nLocaleEntries("en", {
  "studio.referenceLoupe.sample": "Source pixels",
  "studio.referenceLoupe.transparent": "Transparent",
  "studio.referenceLoupe.instruction": "Press a source pixel to pick its color.",
  "studio.referenceLoupe.exitLabel": "Turn off reference image eyedropper",
  "studio.referenceLoupe.exit": "Exit eyedropper",
});

/** 기존 언어 저장소와 사전 갱신을 구독해 열린 확대경 문구도 바로 바꾼다. */
export function useStudioReferenceLoupeText() {
  const t = useT();
  return {
    sample: t("studio.referenceLoupe.sample", "Source pixels"),
    transparent: t("studio.referenceLoupe.transparent", "Transparent"),
    instruction: t("studio.referenceLoupe.instruction", "Press a source pixel to pick its color."),
    exitLabel: t("studio.referenceLoupe.exitLabel", "Turn off reference image eyedropper"),
    exit: t("studio.referenceLoupe.exit", "Exit eyedropper"),
  };
}
