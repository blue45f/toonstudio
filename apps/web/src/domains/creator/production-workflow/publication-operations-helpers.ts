import type {
  StudioPublicationAnalyticsDelta,
  StudioPublicationAnalyticsDestination,
} from "../workspace/publication-analytics";
import type {
  StudioReleaseDestination,
  StudioReleaseItemKind,
  StudioReleaseStatus,
} from "../workspace/release-schedule";

export type OperationsTab = "schedule" | "analytics";
export type NoticeTone = "success" | "warning" | "error";

export interface Notice {
  tone: NoticeTone;
  text: string;
}

export interface ManualDraft {
  destination: StudioPublicationAnalyticsDestination;
  sourceLabel: string;
  date: string;
  episode: string;
  title: string;
  views: string;
  likes: string;
  comments: string;
  subscribersGained: string;
  revenue: string;
  currency: string;
}

export const FIELD_CLASS =
  "w-full rounded-lg border border-line bg-card px-2.5 py-2 text-xs leading-relaxed text-fg outline-none transition-colors placeholder:text-fg-3 hover:border-line-strong focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-[invalid=true]:border-bad disabled:cursor-not-allowed disabled:opacity-50";
export const BUTTON_CLASS =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40";
export const PRIMARY_BUTTON_CLASS =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent transition-colors hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40";
export const LABEL_CLASS = "mb-1 block text-xs font-semibold text-fg-2";

export const KIND_LABELS: Record<StudioReleaseItemKind, string> = {
  episode: "회차",
  milestone: "마일스톤",
};
export const RELEASE_DESTINATION_LABELS: Record<StudioReleaseDestination, string> = {
  generic: "일반",
  webtoon: "WEBTOON CANVAS",
  tapas: "Tapas",
};
export const STATUS_LABELS: Record<StudioReleaseStatus, string> = {
  draft: "초안",
  review: "검토 중",
  ready: "게시 준비",
  scheduled: "예약 기록",
  published: "게시 완료 기록",
};
export const ANALYTICS_DESTINATION_LABELS: Record<StudioPublicationAnalyticsDestination, string> = {
  webtoon: "WEBTOON",
  tapas: "Tapas",
  other: "기타",
};
export const COMMON_TIME_ZONES = [
  "Asia/Seoul",
  "Asia/Tokyo",
  "America/Los_Angeles",
  "America/New_York",
  "Europe/London",
  "UTC",
] as const;
export const RECORDS_PER_PAGE = 25;
export const TIMELINE_DISPLAY_LIMIT = 60;

const numberFormatter = new Intl.NumberFormat("ko-KR");
export const decimalFormatter = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 6 });

export function localDateString(daysAhead = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Seoul";
  } catch {
    return "Asia/Seoul";
  }
}

export function createReleaseId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `release_${globalThis.crypto.randomUUID()}`;
  }
  return `release_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function formatCount(value: number): string {
  return numberFormatter.format(value);
}

export function formatRate(value: number): string {
  return `${decimalFormatter.format(value)}%`;
}

export function formatRevenue(currency: string, total: number): string {
  return `${currency} ${decimalFormatter.format(total)}`;
}

export function formatDelta(delta: StudioPublicationAnalyticsDelta): string {
  if (delta.direction === "flat") return "변화 없음";
  const absolute = `${delta.absolute > 0 ? "+" : ""}${decimalFormatter.format(delta.absolute)}`;
  if (delta.percentChange === null) return `${absolute} · 새 기준`;
  const percent = `${delta.percentChange > 0 ? "+" : ""}${decimalFormatter.format(delta.percentChange)}%`;
  return `${absolute} · ${percent}`;
}

export function noticeClassName(tone: NoticeTone): string {
  if (tone === "success") return "border-good/35 bg-good/10 text-good";
  if (tone === "warning") return "border-warn/35 bg-warn/10 text-warn";
  return "border-bad/35 bg-bad/10 text-bad";
}
