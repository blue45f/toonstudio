import { formatI18nTemplate, getCurrentUiLocale } from "@/shared/lib/i18n-bilingual-copy";
/**
 * 제작 관리 화면의 날짜·이름 표시 규칙(React 비의존).
 */

/** 사람 이름에서 아바타 이니셜을 만든다. 한글은 첫 글자, 영문은 단어 첫 글자 두 개. */
export function productionInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const words = trimmed.split(/\s+/u).filter(Boolean);
  const first = words[0] ?? trimmed;
  if (/^[A-Za-z]/u.test(first)) {
    const second = words[1];
    return `${first.charAt(0)}${second ? second.charAt(0) : ""}`.toUpperCase();
  }
  return Array.from(first)[0] ?? "?";
}

// 제작 일정표와 동일한 한국 달력일을 사용한다. 브라우저가 다른 시간대여도 마감일이 같다.
const KST = "Asia/Seoul";
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
/** 로케일별 포매터 캐시. 표시 언어는 현재 UI 로케일을 따르고 달력일은 서울 기준을 유지한다. */
const FORMATTERS = new Map<string, Intl.DateTimeFormat>();
function dateFormatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = locale + JSON.stringify(options);
  let formatter = FORMATTERS.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    FORMATTERS.set(key, formatter);
  }
  return formatter;
}

function productionInstant(value: string): number {
  const date = value.trim();
  const parts = /^(\d{4}-\d{2}-\d{2})(?:$|T| )/u.exec(date);
  if (parts?.[1]) {
    const check = new Date(parts[1]);
    if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0, 10) !== parts[1]) return NaN;
    if (date === parts[1]) return Date.parse(date + "T00:00:00+09:00");
    if (!/(Z|[+-]\d{2}:?\d{2})$/iu.test(date)) return Date.parse(date + "+09:00");
  }
  return Date.parse(date);
}

/** 날짜만 짧게. 값이 없거나 잘못되면 대체 문구를 쓴다. */
export function formatProductionDay(value: string | null | undefined, fallback: string, locale = getCurrentUiLocale()): string {
  if (!value) return fallback;
  const time = productionInstant(value);
  return Number.isFinite(time)
    ? dateFormatter(locale, { timeZone: KST, month: "short", day: "numeric" }).format(time)
    : fallback;
}

/** 날짜만 정한 회차에는 임의의 공개 시간을 붙이지 않는다. */
export function productionReleaseSlot(value: string | null | undefined, locale = getCurrentUiLocale()) {
  if (!value) return null;
  const date = value.trim();
  const time = productionInstant(date);
  if (!Number.isFinite(time)) return null;
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/u.test(date);
  return {
    time,
    through: dayOnly ? time + DAY_MS - 1 : time,
    iso: dayOnly ? date : new Date(time).toISOString(),
    day: formatProductionDay(date, "", locale),
    clock: dayOnly ? null : dateFormatter(locale, { timeZone: KST, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(time),
  };
}

/** 서울 달력일(YYYY-MM-DD). UTC 날짜로 자르면 서울 새벽에 어제가 된다. */
export function productionSeoulDateIso(time: number): string {
  return new Date(time + KST_OFFSET_MS).toISOString().slice(0, 10);
}

export function nextProductionMidnight(now: number): number {
  return (Math.floor((now + KST_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - KST_OFFSET_MS;
}

/** 오늘 기준 남은 날짜(달력일). 과거면 음수. */
export function productionDaysUntil(value: string | null | undefined, now: number): number | null {
  if (!value || !Number.isFinite(now)) return null;
  const time = productionInstant(value);
  if (!Number.isFinite(time)) return null;
  return Math.floor((time + KST_OFFSET_MS) / DAY_MS) - Math.floor((now + KST_OFFSET_MS) / DAY_MS);
}

/** D-day 표기: D-3, 오늘, 2일 지남. 지난 마감은 카드 마감 배지와 같은 "N일 지남" 문법을 쓴다. */
export function formatProductionDday(days: number | null, localize: (ko: string, en: string) => string): string {
  if (days === null) return localize("마감 미정", "No due date");
  if (days === 0) return localize("오늘", "Today");
  if (days > 0) return `D-${days}`;
  const overdueDays = Math.abs(days);
  return formatI18nTemplate(localize("{v0}일 지남", "{v0}d overdue"), { v0: overdueDays });
}

const SHORT_DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  timeZone: KST,
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
};

/** 원고 기록 시각을 "12월 17일 오후 04:30"처럼 짧게. 읽을 수 없으면 —. */
export function formatProductionShortDateTime(value: string): string {
  const time = productionInstant(value);
  if (!Number.isFinite(time)) return "—";
  return dateFormatter(getCurrentUiLocale(), SHORT_DATE_TIME_OPTIONS).format(time);
}

/** 날짜와 시각을 함께. 값이 없거나 읽을 수 없으면 대체 문구를 쓴다. */
export function formatProductionDateTime(value: string | null, fallback: string): string {
  if (!value) return fallback;
  const time = productionInstant(value);
  return Number.isFinite(time)
    ? dateFormatter(getCurrentUiLocale(), { timeZone: KST, dateStyle: "medium", timeStyle: "short" }).format(time)
    : fallback;
}

/** 서울 달력일만. 값이 없거나 읽을 수 없으면 - (깨진 원문을 화면에 흘리지 않는다). */
export function formatProductionSeoulDate(value: string | null): string {
  if (!value) return "-";
  const time = productionInstant(value);
  if (!Number.isFinite(time)) return "-";
  return dateFormatter(getCurrentUiLocale(), { timeZone: KST }).format(time);
}

/** 최근 기록 시각을 "3시간 전"처럼 짧게. 미래 시각이나 잘못된 값은 날짜로 보여 준다. */
export function formatProductionRelative(value: string, now: number, localize: (ko: string, en: string) => string): string {
  const time = productionInstant(value);
  if (!Number.isFinite(time)) return "—";
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 0) return formatProductionDay(value, "—");
  if (minutes < 1) return localize("방금", "Just now");
  if (minutes < 60) return formatI18nTemplate(localize("{v0}분 전", "{v0} min ago"), { v0: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return formatI18nTemplate(localize("{v0}시간 전", "{v0}h ago"), { v0: hours });
  const days = Math.floor(hours / 24);
  if (days < 7) return formatI18nTemplate(localize("{v0}일 전", "{v0}d ago"), { v0: days });
  return formatProductionDay(value, "—");
}
