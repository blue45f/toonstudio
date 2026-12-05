import type { NewsletterSubscription } from "./newsletter-types";

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildMyNewslettersCsv(
  rows: readonly NewsletterSubscription[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["작가명", "발송 주기", "구독 시작일"]
    : ["Author", "Cadence", "Subscribed At"];
  const body = rows.map((sub) =>
    [
      sub.authorName,
      sub.cadence === "weekly"
        ? isKo ? "주 1회 묶음" : "Weekly digest"
        : isKo ? "새 화마다 바로" : "Every new episode",
      sub.subscribedAt,
    ]
      .map((cell) => escapeCsvCell(String(cell ?? "")))
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...body].join("\r\n")}`;
}
