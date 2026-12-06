import type { WorkspaceUsageResponse } from "@toonstudio/contracts/production-workspace";

export type UsageGaugeScope = "all" | "reached" | "available";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeTeamUsageCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseUsageGaugeScopeParam(raw: string | null): UsageGaugeScope {
  if (raw === "reached" || raw === "available") {
    return raw;
  }
  return "all";
}

export function buildTeamWorkspaceUsageCsv(
  workspaceName: string,
  usage: WorkspaceUsageResponse,
): string {
  const header = [
    "워크스페이스명",
    "항목",
    "현재사용량",
    "한도",
    "사용률(%)",
    "운영정책버전",
    "다음일일초기화ISO",
  ];
  const { counters, policy } = usage;
  const pct = (cur: number, lim: number) =>
    lim > 0 ? Math.min(100, Math.round((cur / lim) * 100)) : 0;

  const rows = [
    [
      workspaceName,
      "연결한작품",
      counters.projects,
      policy.projectsPerWorkspace,
      pct(counters.projects, policy.projectsPerWorkspace),
      policy.version,
      usage.nextDailyResetAt,
    ],
    [
      workspaceName,
      "구성원및대기초대",
      counters.members + counters.pendingInvites,
      policy.membersPerWorkspace,
      pct(counters.members + counters.pendingInvites, policy.membersPerWorkspace),
      policy.version,
      usage.nextDailyResetAt,
    ],
    [
      workspaceName,
      "소유워크스페이스",
      counters.ownedWorkspaces,
      policy.ownedWorkspaces,
      pct(counters.ownedWorkspaces, policy.ownedWorkspaces),
      policy.version,
      usage.nextDailyResetAt,
    ],
    [
      workspaceName,
      "하루내보내기한도",
      "미측정",
      policy.dailyExports,
      0,
      policy.version,
      usage.nextDailyResetAt,
    ],
  ];
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeTeamUsageCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadTeamUsageCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
