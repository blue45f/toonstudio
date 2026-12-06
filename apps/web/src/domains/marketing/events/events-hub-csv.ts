import {
  resolveMarketingEventStatus,
  type EventStatus,
  type MarketingEvent,
} from "./event-catalog";

export type EventStatusFilter = "all" | EventStatus;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeEventsHubCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseEventsStatusFilterParam(
  raw: string | null,
): EventStatusFilter {
  if (raw === "active" || raw === "upcoming" || raw === "ended") {
    return raw;
  }
  return "all";
}

export function filterMarketingEvents(
  events: readonly MarketingEvent[],
  statusFilter: EventStatusFilter,
  query: string,
  now: Date = new Date(),
): MarketingEvent[] {
  const normalized = query.trim().toLowerCase();
  return events.filter((event) => {
    if (statusFilter !== "all" && resolveMarketingEventStatus(event, now) !== statusFilter) {
      return false;
    }
    if (!normalized) return true;
    return (
      event.title.ko.toLowerCase().includes(normalized) ||
      event.title.en.toLowerCase().includes(normalized) ||
      event.summary.ko.toLowerCase().includes(normalized) ||
      event.summary.en.toLowerCase().includes(normalized)
    );
  });
}

export function buildEventsHubCsv(
  events: readonly MarketingEvent[],
  isKo: boolean,
  now: Date = new Date(),
): string {
  const header = isKo
    ? ["이벤트ID", "제목", "상태", "시작일", "종료일", "가입무료개월", "창작자무료개월", "상세경로"]
    : [
        "Event ID",
        "Title",
        "Status",
        "Starts At",
        "Ends At",
        "Signup Free Months",
        "Creator Free Months",
        "Path",
      ];

  const rows = events.map((event) => [
    event.id,
    isKo ? event.title.ko : event.title.en,
    resolveMarketingEventStatus(event, now),
    event.startsAt,
    event.endsAt ?? (isKo ? "상시진행" : "Ongoing"),
    String(event.signupFreeMonths),
    String(event.publicCreatorFreeMonths),
    `/events/${event.slug}`,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeEventsHubCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEventsHubCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
