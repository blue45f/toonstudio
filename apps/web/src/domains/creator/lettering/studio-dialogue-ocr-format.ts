/**
 * 대사 OCR 가져오기 화면(OCR 섹션·기기 안 컨트롤)이 함께 쓰는 표시 도우미.
 *
 * - useStudioDialogueOcrFormat: 정수·초·번역 언어 이름을 화면 언어로 쓴다.
 * - studioDialogueOcrLangTag: 번역 로케일(dialogueI18n 키)을 lang 속성 값으로 바꾼다. 언어 코드가 아닌 직접 입력
 *   값(예: "베트남어")과 원문 자리표시(SOURCE_LOCALE)는 undefined라 부모 요소의 lang을 따른다.
 * - studioDialogueOcrTextLang: 원문 글자로 lang 속성 값을 고른다. 인식기는 한국어·영어 가로쓰기만 읽지만 붙여
 *   넣은 원문은 다른 언어일 수 있다. 한글이 있으면 ko, 가나가 있으면 ja, 로마자만 있으면 en이고, 그 밖에는
 *   고르지 않는다(한자만 있는 글은 중국어인지 일본어인지 알 수 없다).
 * 화면 읽기 프로그램이 원문과 번역문을 그 언어의 음성으로 읽게 하려는 것이다(WCAG 3.1.2).
 */
import { useMemo } from "react";

import { SOURCE_LOCALE } from "./studio-dialogue-source-locale";

import { getLanguageDisplayName, getSupportedIntlLocale, useI18n } from "@/shared/lib/i18n";

export interface StudioDialogueOcrFormat {
  /** 정수(화소·조각·줄·개수)를 화면 언어의 자릿수 구분으로 쓴다. */
  readonly integer: (value: number) => string;
  /** 밀리초를 소수 한 자리 초로 쓴다. */
  readonly seconds: (ms: number) => string;
  /**
   * 번역 언어 이름. 한국어 화면은 패널 로케일 칩과 같은 프리셋 이름(presetLabel)을, 다른 화면 언어는 그 언어로 쓴
   * 이름을 쓴다(프리셋 이름은 한국어뿐이다). 언어 코드가 아닌 직접 입력 값은 그대로 보인다.
   */
  readonly localeName: (code: string, presetLabel: string) => string;
}

export function useStudioDialogueOcrFormat(): StudioDialogueOcrFormat {
  const lang = useI18n((state) => state.lang);
  return useMemo(() => {
    const locale = getSupportedIntlLocale(lang, "ko");
    const integer = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    const tenths = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const korean = lang === "ko" || lang.startsWith("ko-");
    return {
      integer: (value) => integer.format(value),
      seconds: (ms) => tenths.format(ms / 1000),
      localeName: (code, presetLabel) => (korean ? presetLabel : getLanguageDisplayName(code, lang)),
    };
  }, [lang]);
}

/** 번역 로케일의 lang 속성 값. 비었거나 원문 자리표시거나 언어 코드 형식이 아니면 undefined. */
export function studioDialogueOcrLangTag(locale: string | undefined): string | undefined {
  const code = locale?.trim() ?? "";
  if (code === "" || code === SOURCE_LOCALE) return undefined;
  try {
    return Intl.getCanonicalLocales(code)[0];
  } catch {
    // "베트남어"처럼 언어 코드가 아닌 직접 입력 값은 부모의 lang을 따른다.
    return undefined;
  }
}

const HANGUL = /[ᄀ-ᇿ㄰-㆏ꥠ-꥿가-힯ힰ-퟿]/u;
const KANA = /[぀-ヿㇰ-ㇿｦ-ﾟ]/u;
const LATIN = /[A-Za-z]/u;

/** 원문 글자로 고른 lang 속성 값(ko·ja·en). 고를 수 없으면 undefined. */
export function studioDialogueOcrTextLang(text: string): "ko" | "ja" | "en" | undefined {
  if (HANGUL.test(text)) return "ko";
  if (KANA.test(text)) return "ja";
  return LATIN.test(text) ? "en" : undefined;
}
