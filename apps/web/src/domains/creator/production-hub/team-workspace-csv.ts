import type {
  TeamWorkspaceDetail,
  TeamWorkspaceRole,
  TeamWorkspaceSummary,
} from "@toonstudio/contracts/production-workspace";

export type MemberRoleFilter = "all" | TeamWorkspaceRole;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeTeamWorkspaceCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseMemberRoleFilterParam(raw: string | null): MemberRoleFilter {
  if (raw === "owner" || raw === "admin" || raw === "member" || raw === "guest") {
    return raw;
  }
  return "all";
}

/**
 * 비밀 초대 토큰은 절대 포함하지 않고, 팀 목록 또는 선택된 팀의 구성원·연결 작품·대기 초대 메타만 직렬화한다.
 */
export function buildTeamWorkspaceCsv(
  items: readonly TeamWorkspaceSummary[],
  detail: TeamWorkspaceDetail | null,
  roleFilter: MemberRoleFilter = "all",
): string {
  if (detail) {
    const header = ["구분", "워크스페이스명", "이름또는제목", "역할또는ID", "세부정보"];
    const members =
      roleFilter === "all"
        ? detail.members
        : detail.members.filter((m) => m.role === roleFilter);
    const memberRows = members.map((m) => [
      "구성원",
      detail.workspace.name,
      m.displayName,
      m.role,
      m.joinedAt,
    ]);
    const projectRows = detail.projects.map((p) => [
      "연결작품",
      detail.workspace.name,
      p.title,
      p.id,
      p.workId,
    ]);
    const inviteRows = detail.invites.map((inv) => [
      "대기초대",
      detail.workspace.name,
      inv.email,
      inv.role,
      inv.expiresAt,
    ]);
    const lines = [header, ...memberRows, ...projectRows, ...inviteRows].map((cols) =>
      cols.map(escapeTeamWorkspaceCsvCell).join(","),
    );
    return `\uFEFF${lines.join("\r\n")}`;
  }

  const header = ["워크스페이스ID", "워크스페이스명", "내역할", "연결작품수", "구성원수"];
  const rows = items.map((ws) => [
    ws.id,
    ws.name,
    ws.role,
    ws.projectCount,
    ws.memberCount,
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeTeamWorkspaceCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadTeamWorkspaceCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
