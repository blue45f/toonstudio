import { formatI18nTemplate, translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";

import type { BilingualLabel } from "./production-labels";

/** 기존 제작 관리 화면의 번역 범위. 이미 번역된 문구의 키를 유지하려고 그대로 둔다. */
const HUB_SCOPE = "domains.creator.production.hub.ProductionHubPage";

/** 한국어로 쓴 기존 화면 문구를 현재 언어로 보여 준다(한국어면 원문 그대로). */
export function hubText(source: string): string {
  return translateCurrentStaticSourceText(HUB_SCOPE, "ko", source);
}

/** 영어로 쓴 기존 화면 문구(형식 문자열 포함)를 현재 언어로 보여 준다. */
export function hubEnText(source: string): string {
  return translateCurrentStaticSourceText(HUB_SCOPE, "en", source);
}

/**
 * {ko, en} 쌍을 현재 언어로 보여 준다.
 * 자리표시(values)가 있으면 번역한 형식 문자열에 값을 채우고,
 * ko와 en이 같은 값(작품 제목·사람 이름 같은 데이터)은 번역 등록 없이 그대로 보여 준다.
 */
export function hubLabelText(
  bt: (ko: string, en: string) => string,
  label: BilingualLabel,
): string {
  if (label.ko === label.en && !label.values) return label.ko;
  const template = bt(label.ko, label.en);
  return label.values ? formatI18nTemplate(template, label.values) : template;
}
