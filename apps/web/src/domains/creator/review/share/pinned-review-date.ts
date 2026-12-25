import { getActiveI18nLocale } from "@/shared/lib/i18n-bilingual-copy";

/** 화면 언어의 날짜. 읽을 수 없는 값은 받은 그대로 보인다. */
export function pinnedReviewDate(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(getActiveI18nLocale(), { dateStyle: "medium", timeStyle: "short" }).format(date)
    : value;
}
