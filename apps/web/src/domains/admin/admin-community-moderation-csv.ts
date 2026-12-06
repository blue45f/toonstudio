import type { SharedAssetModerationQueueItem } from "@/platform/creator-client";
import type { FanCafeScopeFilter } from "@/shared/lib/types";

export type CommunityVisibilityFilter = "all" | "visible" | "hidden";

export interface AdminModerationPostCsvRow {
  readonly id: string;
  readonly scope: string;
  readonly targetLabel: string;
  readonly title: string;
  readonly authorName: string | null;
  readonly authorEmail: string | null;
  readonly hidden: boolean;
  readonly imageCount: number;
  readonly replyCount: number;
  readonly createdAt: string | null;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const VALID_SCOPES: readonly FanCafeScopeFilter[] = ["all", "title", "author", "pencafe", "cafe"];

export function escapeAdminCommunityCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseAdminCommunityScopeParam(raw: string | null): FanCafeScopeFilter {
  if (raw && (VALID_SCOPES as readonly string[]).includes(raw)) {
    return raw as FanCafeScopeFilter;
  }
  return "all";
}

export function parseAdminCommunityVisibilityParam(raw: string | null): CommunityVisibilityFilter {
  if (raw === "visible" || raw === "hidden") {
    return raw;
  }
  return "all";
}

export function buildAdminAssetReportsCsv(items: readonly SharedAssetModerationQueueItem[]): string {
  const header = [
    "신고ID",
    "에셋ID",
    "에셋명",
    "작성자",
    "신고자ID",
    "신고사유",
    "신고횟수",
    "라이선스",
    "AI포함",
    "상세내용",
  ];
  const rows = items.map((item) => [
    item.reportId,
    item.asset.id,
    item.asset.name,
    item.asset.author.name,
    item.reporter.id,
    item.reason,
    item.asset.reportCount ?? 1,
    item.asset.licenseLabel ?? item.asset.license,
    item.asset.containsAi ? "포함" : "미포함",
    item.details ?? "",
  ]);
  const lines = [header, ...rows].map((cols) => cols.map(escapeAdminCommunityCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function buildAdminCommunityPostsCsv(posts: readonly AdminModerationPostCsvRow[]): string {
  const header = [
    "게시글ID",
    "범위",
    "대상",
    "제목",
    "작성자명",
    "작성자이메일",
    "노출상태",
    "첨부수",
    "댓글수",
    "작성시각",
  ];
  const rows = posts.map((post) => [
    post.id,
    post.scope,
    post.targetLabel,
    post.title,
    post.authorName ?? "",
    post.authorEmail ?? "",
    post.hidden ? "숨김" : "노출",
    post.imageCount,
    post.replyCount,
    post.createdAt ?? "",
  ]);
  const lines = [header, ...rows].map((cols) => cols.map(escapeAdminCommunityCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadAdminCommunityCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
