import {
  resolveMarketingEventStatus,
  type EventStatus,
  type MarketingEvent,
} from "./event-catalog";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export type EventStatusFilter = "all" | EventStatus;

export function escapeEventsHubCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  return escapeCsvCell(raw);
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

function statusLabel(status: string, isKo: boolean): string {
  if (!isKo) return status;
  return status === "active" ? "진행 중" : status === "upcoming" ? "예정" : status === "ended" ? "종료" : status;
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
    statusLabel(resolveMarketingEventStatus(event, now), isKo),
    event.startsAt,
    event.endsAt ?? (isKo ? "종료일 추후 안내" : "End date to be announced"),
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
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
