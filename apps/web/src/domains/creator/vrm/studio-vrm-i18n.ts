/**
 * 고급 편집 구역의 ko/en 문구 묶음을 만드는 도우미.
 *
 * 한국어는 화면에 보이던 글자 그대로 두고, 영어는 나머지 언어의 번역 원문으로도 올린다. 번역이 없으면 영어, 영어도 없으면
 * 한국어가 보인다. 묶음은 그것을 쓰는 구역이 평가될 때 동기 등록된다.
 */
import { useMemo } from "react";

import {
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
  translateNow,
  useI18n,
  useT,
} from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type TextValues = Readonly<Record<string, string | number>>;

const definedPrefixes = new Set<string>();
/** 지금까지 등록된 묶음의 접두사. 두 언어가 짝이 맞는지 보는 시험이 쓴다. */
export const studioVrmTextPrefixes = (): readonly string[] => [...definedPrefixes];

/**
 * 문구 묶음을 등록하고 그것을 읽는 함수 둘을 돌려준다.
 *
 * - `useText`: 컴포넌트에서 쓴다. 언어나 번역 묶음이 바뀔 때만 새 함수가 되므로, React Compiler가 화면을 기억해도 늦게
 *   도착한 번역이 닿는다.
 * - `textNow`: 그리는 중이 아닐 때(상태 문구 · 알림) 지금 언어로 한 번 만든다.
 */
export function defineStudioVrmTexts<const Ko extends Readonly<Record<string, string>>>(
  prefix: `studio.vrm${string}.`,
  ko: Ko,
  en: Readonly<Record<keyof Ko, string>>,
) {
  type TextId = keyof Ko & string;
  const withPrefix = (texts: Readonly<Record<string, string>>) =>
    Object.fromEntries(Object.entries(texts).map(([id, text]) => [`${prefix}${id}`, text]));
  definedPrefixes.add(prefix);
  registerI18nLocaleEntries("ko", withPrefix(ko));
  registerI18nEnglishSourceEntries(withPrefix(en));

  function useStudioVrmTexts() {
    "use no memo";
    const t = useT();
    const revision = useI18n((state) => state.translationBundleRevision);
    return useMemo(
      () => Object.assign((id: TextId, values: TextValues = {}) => t(`${prefix}${id}`, values), { revision }),
      [t, revision],
    );
  }
  return {
    useText: useStudioVrmTexts,
    textNow: (id: TextId, values: TextValues = {}) => translateNow(`${prefix}${id}`, values),
  };
}

/** `useBilingual`과 같지만 번역 묶음이 바뀔 때도 새 함수를 준다. 화면이 떠 있는 동안 도착한 번역이 닿는다. */
export function useStudioVrmBilingual(scope: string) {
  "use no memo";
  const bt = useBilingual(scope);
  const revision = useI18n((state) => state.translationBundleRevision);
  return useMemo(() => Object.assign((ko: string, en: string) => bt(ko, en), { revision }), [bt, revision]);
}
