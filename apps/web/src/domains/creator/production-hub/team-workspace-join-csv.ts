import type { TeamWorkspaceInvitePreview } from "@toonstudio/contracts/production-workspace";
import type { StudioSpatialInviteContext } from "../virtual-space/studio-spatial-invite-context";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeTeamJoinCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export interface BuildTeamJoinReadinessCsvInput {
  readonly signedIn: boolean;
  readonly tokenReady: boolean;
  readonly entryKind: StudioSpatialInviteContext["kind"];
  readonly preview: TeamWorkspaceInvitePreview | null;
  readonly onboardingPresetLabel: string | null;
}

/**
 * 초대 코드(비밀 토큰)는 절대 포함하지 않고 합류 준비 상태와 비민감 미리보기 메타만 내보낸다.
 */
export function buildTeamJoinReadinessCsv(
  input: BuildTeamJoinReadinessCsvInput,
): string {
  const header = [
    "로그인상태",
    "초대코드입력여부",
    "입장안내종류",
    "워크스페이스명",
    "부여역할",
    "초대자",
    "만료시각ISO",
    "온보딩패키지",
  ];
  const row = [
    input.signedIn ? "로그인됨" : "미로그인",
    input.tokenReady ? "입력됨(비공개)" : "미입력",
    input.entryKind,
    input.preview?.workspaceName ?? "미확인",
    input.preview?.role ?? "미확인",
    input.preview?.inviterName ?? "미확인",
    input.preview?.expiresAt ?? "미확인",
    input.onboardingPresetLabel ?? "없음",
  ];
  const lines = [header, row].map((cols) =>
    cols.map(escapeTeamJoinCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadTeamJoinCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
