import type { PromotionReport } from "../../../../../packages/core/src/promotion";

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildPromotionReportsCsv(
  rows: readonly PromotionReport[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["게시물 ID", "제목", "공개 상태", "신고 일시", "신고 사유"]
    : ["Post ID", "Title", "Visibility", "Reported At", "Reason"];
  const body = rows.map((item) =>
    [
      item.postId,
      item.title,
      item.hidden ? (isKo ? "비공개" : "Hidden") : (isKo ? "공개" : "Visible"),
      item.createdAt,
      item.reason,
    ]
      .map((cell) => escapeCsvCell(String(cell ?? "")))
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...body].join("\r\n")}`;
}
