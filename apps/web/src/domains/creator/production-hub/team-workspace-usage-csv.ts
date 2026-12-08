import {
  downloadProductionCsv,
  escapeProductionCsvCell,
  serializeProductionCsvRows,
} from "./production-csv-utils";
import type { WorkspaceUsageResponse } from "@toonstudio/contracts/production-workspace";

export type UsageGaugeScope = "all" | "reached" | "available";

export const escapeTeamUsageCsvCell = escapeProductionCsvCell;

export function parseUsageGaugeScopeParam(raw: string | null): UsageGaugeScope {
  if (raw === "reached" || raw === "available") {
    return raw;
  }
  return "all";
}

export function buildTeamWorkspaceUsageCsv(
  workspaceName: string,
  usage: WorkspaceUsageResponse,
  scope: UsageGaugeScope = "all",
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

  const gaugeEntries: ReadonlyArray<{
    readonly current: number | null;
    readonly limit: number;
    readonly row: readonly (string | number)[];
  }> = [
    {
      current: counters.projects,
      limit: policy.projectsPerWorkspace,
      row: [
        workspaceName,
        "연결한작품",
        counters.projects,
        policy.projectsPerWorkspace,
        pct(counters.projects, policy.projectsPerWorkspace),
        policy.version,
        usage.nextDailyResetAt,
      ],
    },
    {
      current: counters.members + counters.pendingInvites,
      limit: policy.membersPerWorkspace,
      row: [
        workspaceName,
        "구성원및대기초대",
        counters.members + counters.pendingInvites,
        policy.membersPerWorkspace,
        pct(counters.members + counters.pendingInvites, policy.membersPerWorkspace),
        policy.version,
        usage.nextDailyResetAt,
      ],
    },
    {
      current: counters.ownedWorkspaces,
      limit: policy.ownedWorkspaces,
      row: [
        workspaceName,
        "소유워크스페이스",
        counters.ownedWorkspaces,
        policy.ownedWorkspaces,
        pct(counters.ownedWorkspaces, policy.ownedWorkspaces),
        policy.version,
        usage.nextDailyResetAt,
      ],
    },
    {
      current: null,
      limit: policy.dailyExports,
      row: [
        workspaceName,
        "하루내보내기한도",
        "미측정",
        policy.dailyExports,
        "미측정",
        policy.version,
        usage.nextDailyResetAt,
      ],
    },
  ];
  const filteredRows = gaugeEntries
    .filter((entry) => {
      if (scope === "all") return true;
      if (entry.current === null || entry.limit <= 0) return false;
      const reached = entry.current >= entry.limit;
      return scope === "reached" ? reached : !reached;
    })
    .map((entry) => entry.row);
  return serializeProductionCsvRows([header, ...filteredRows]);
}

export const downloadTeamUsageCsv = downloadProductionCsv;
