import { useCallback } from "react";

import { getActiveI18nLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { Bi } from "./print-types";

/** 원고 부품의 이름표·말풍선·도장 낱말을 지금 언어로 고른다. */
export function usePrintCopy(): { readonly text: (value: Bi) => string; readonly korean: boolean } {
  const say = useBilingual("PrintManuscript");
  const text = useCallback((value: Bi) => say(value.ko, value.en), [say]);
  return { text, korean: getActiveI18nLocale().toLowerCase().startsWith("ko") };
}
