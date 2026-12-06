import type { HiringResume } from "../../../../../../packages/contracts/src/creator-hiring";

export type HiringResumeBlockFilter = "all" | "ready" | "blocked";

export function parseHiringResumeBlockFilter(raw: string | null): HiringResumeBlockFilter {
  if (raw === "ready" || raw === "blocked") return raw;
  return "all";
}

export function escapeHiringWorkspaceCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 비공개 연락처를 제외하고 이력서 버전·제출 가능 상태·역할·도구 인벤토리를 CSV로 내보낸다. */
export function buildHiringResumeInventoryCsv(items: readonly HiringResume[]): string {
  const rows: string[][] = [
    ["id", "title", "penName", "revision", "submissionStatus", "roles", "tools", "updatedAt"],
  ];
  for (const item of items) {
    rows.push([
      item.id,
      item.title,
      item.currentVersion.content.penName,
      String(item.revision),
      item.submissionBlocked ? "blocked" : "ready",
      item.currentVersion.content.roles.join(" | "),
      item.currentVersion.content.tools.join(" | "),
      item.updatedAt,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeHiringWorkspaceCsvCell).join(",")).join("\r\n")}`;
}
