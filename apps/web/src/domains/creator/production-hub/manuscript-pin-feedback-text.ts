/**
 * 원고 뷰어 핀 피드백 — 표시용 텍스트 헬퍼 (순수 함수, React 비의존).
 *
 * 팝오버·사이드바·메인 컴포넌트가 공유하는 상태 라벨과 시간 포맷.
 */

import type { ManuscriptPinStatus } from "./manuscript-pin-feedback-model";
import { getCurrentUiLocale } from "@/shared/lib/i18n-bilingual-copy";

/** useBilingual 반환 함수 형태 */
export type ManuscriptPinBilingualFn = (ko: string, en: string) => string;

/** 핀 상태 → 한/영 라벨 */
export function manuscriptPinStatusLabel(
  bt: ManuscriptPinBilingualFn,
  status: ManuscriptPinStatus,
): string {
  switch (status) {
    case "resolved":
      return bt("해결됨", "Resolved");
    case "urgent":
      return bt("긴급", "Urgent");
    case "open":
    default:
      return bt("미해결", "Open");
  }
}

// 핀 목록이 항목마다 포매터를 만들면 생성 비용이 렌더 비용이 된다
// (800개 실측 약 310ms, 재사용 시 약 1ms). 로케일별로 하나씩 캐시한다.
const PIN_TIME_FORMATS = new Map<string, Intl.DateTimeFormat>();
function pinTimeFormat(locale: string): Intl.DateTimeFormat {
  let format = PIN_TIME_FORMATS.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
    });
    PIN_TIME_FORMATS.set(locale, format);
  }
  return format;
}

/** ISO 시각 → "9월 30일 14:05" 형태의 짧은 표시 */
export function formatManuscriptPinTime(_bt: ManuscriptPinBilingualFn, iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return pinTimeFormat(getCurrentUiLocale()).format(date);
  } catch {
    return iso;
  }
}
