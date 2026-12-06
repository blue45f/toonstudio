import type { CollaborationReport } from "../../../../../packages/core/src/collaboration";

export type ModerationVisibilityFilter = "all" | "visible" | "hidden";

export function parseModerationVisibilityFilter(
  raw: string | null,
): ModerationVisibilityFilter {
  if (raw === "visible" || raw === "hidden") return raw;
  return "all";
}

export function escapeModerationCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 운영자 신고 검토 큐를 감사 기록용 UTF-8 BOM CSV로 직렬화한다. */
export function buildCollaborationModerationCsv(
  reports: readonly CollaborationReport[],
): string {
  const rows: string[][] = [
    ["postId", "title", "visibility", "createdAt", "reason"],
  ];
  for (const item of reports) {
    rows.push([
      item.postId,
      item.title,
      item.hidden ? "hidden" : "visible",
      item.createdAt,
      item.reason,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeModerationCsvCell).join(",")).join("\r\n")}`;
}
