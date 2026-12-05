import type { MembershipOperationsOverview } from "@/platform/membership-operations-client";
import { MEMBERSHIP_PLAN_POLICIES } from "@toonstudio/core/membership-wallet";

function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildMembershipUsageCsv(
  overview: MembershipOperationsOverview,
  isKo: boolean,
): string {
  const header = isKo
    ? ["구분", "항목", "사용량", "한도", "잔여·상태"]
    : ["Section", "Metric", "Used", "Limit", "Remaining or Status"];
  const rows: Array<readonly [string, string, string | number, string | number, string | number]> = [
    [
      "membership",
      overview.membership.planId,
      MEMBERSHIP_PLAN_POLICIES[overview.membership.planId].label,
      overview.membership.endsAt ?? "-",
      overview.membership.daysUntilExpiry === null ? "unscheduled" : `${overview.membership.daysUntilExpiry}d`,
    ],
    [
      "storage",
      "bytes",
      overview.storage.totalBytes,
      overview.storage.limitBytes,
      overview.storage.status,
    ],
    [
      "upload",
      "daily_bytes",
      overview.upload.todayBytes,
      overview.upload.dailyLimitBytes,
      overview.upload.remainingTodayBytes,
    ],
    ...Object.entries(overview.activityRewards).map(
      ([key, usage]) => ["activity", key, usage.used, usage.limit, usage.remaining] as const,
    ),
    [
      "notices",
      "unseen_count",
      overview.notices.filter((notice) => !notice.seenAt).length,
      overview.notices.length,
      "ok",
    ],
  ];
  return `\uFEFF${[
    header.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ].join("\r\n")}`;
}
