/** 고급 편집 구역의 ko/en 문구 묶음. 만드는 방법은 제작 화면 공통 도우미가 맡는다. */
import { useMemo } from "react";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export {
  defineStudioTexts as defineStudioVrmTexts,
  studioTextPrefixes as studioVrmTextPrefixes,
} from "../status-i18n/studio-text-dictionary";

/** `useBilingual`과 같지만 번역 묶음이 바뀔 때도 새 함수를 준다. 화면이 떠 있는 동안 도착한 번역이 닿는다. */
export function useStudioVrmBilingual(scope: string) {
  "use no memo";
  const bt = useBilingual(scope);
  const revision = useI18n((state) => state.translationBundleRevision);
  return useMemo(() => Object.assign((ko: string, en: string) => bt(ko, en), { revision }), [bt, revision]);
}
