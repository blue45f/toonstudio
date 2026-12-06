import type {
  OrganizationDetail,
  OrganizationRole,
  OrganizationSummary,
} from "@toonstudio/contracts/production-organization";
import type { TeamWorkspaceSummary } from "@toonstudio/contracts/production-workspace";

export type OrganizationMemberRoleFilter = "all" | OrganizationRole;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeOrganizationCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseOrgMemberRoleFilterParam(
  raw: string | null,
): OrganizationMemberRoleFilter {
  if (
    raw === "owner" ||
    raw === "admin" ||
    raw === "manager" ||
    raw === "member" ||
    raw === "guest"
  ) {
    return raw;
  }
  return "all";
}

/**
 * 비밀 초대 토큰은 절대 포함하지 않고 조직 프로필·연결 워크스페이스·필터된 구성원 현황만 직렬화한다.
 */
export function buildOrganizationHomeCsv(
  organizations: readonly OrganizationSummary[],
  detail: OrganizationDetail | null,
  workspaces: readonly TeamWorkspaceSummary[],
  roleFilter: OrganizationMemberRoleFilter = "all",
): string {
  if (detail) {
    const header = ["구분", "조직명", "항목명", "역할또는연결상태", "세부정보"];
    const members =
      roleFilter === "all"
        ? detail.members
        : detail.members.filter((m) => m.role === roleFilter);
    const memberRows = members.map((m) => [
      "조직구성원",
      detail.organization.name,
      m.displayName,
      m.role,
      m.joinedAt,
    ]);
    const teamRows = workspaces.map((ws) => [
      "워크스페이스",
      detail.organization.name,
      ws.name,
      detail.linkedWorkspaceIds.includes(ws.id) ? "연결됨" : "미연결",
      `작품 ${ws.projectCount}개 / 구성원 ${ws.memberCount}명`,
    ]);
    const noticeRows = detail.notices.map((n) => [
      "조직공지",
      detail.organization.name,
      n.authorName,
      "게시됨",
      n.body,
    ]);
    const lines = [header, ...memberRows, ...teamRows, ...noticeRows].map((cols) =>
      cols.map(escapeOrganizationCsvCell).join(","),
    );
    return `\uFEFF${lines.join("\r\n")}`;
  }

  const header = ["조직ID", "조직명", "종류", "내역할", "연결팀수"];
  const rows = organizations.map((org) => [
    org.id,
    org.name,
    org.kind,
    org.role,
    org.linkedWorkspaceCount,
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeOrganizationCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadOrganizationHomeCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
