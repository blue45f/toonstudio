import type { CommunityCafeModerationLog } from "@/shared/lib/types";
import { escapeCsvCell } from "@/shared/lib/csv";

export function buildCafeModerationLogsCsv(
  logs: readonly CommunityCafeModerationLog[],
  isEnglish: boolean,
): string {
  const header = isEnglish
    ? ["Log ID", "Action", "Actor", "Target User", "Created At"]
    : ["기록 ID", "조치", "실행자", "대상 ID", "일시"];
  const rows = logs.map((log) =>
    [
      log.id,
      log.action,
      log.actorName,
      log.targetUserId ?? "",
      log.createdAt ?? "",
    ]
      .map((cell) => escapeCsvCell(String(cell)))
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...rows].join("\r\n")}`;
}
