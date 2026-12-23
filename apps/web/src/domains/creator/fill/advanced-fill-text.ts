import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

/** 채우기 안내 문장. 지금 화면 언어에 맞는 쪽을 돌려주고, `{이름}` 자리는 값으로 채운다. */
export function fillText(ko: string, en: string, values?: Parameters<typeof formatI18nTemplate>[1]): string {
  const text = translateBilingualPair("studio.advancedFill", ko, en);
  return values ? formatI18nTemplate(text, values) : text;
}
