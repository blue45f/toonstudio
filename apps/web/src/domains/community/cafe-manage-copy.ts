import { defineBilingualText } from "@/shared/lib/i18n-bilingual-copy";
import type { CommunityCafeRule } from "@/shared/lib/types";

/**
 * 카페 운영 콘솔의 한영 카피. 카페 분류 라벨(유형·공개·가입·작성·역할)은
 * ./community-cafe-labels의 공용 바이링구얼 키를 사용한다.
 */
export const CAFE_MANAGE_COPY = {
  signInRequired: defineBilingualText("cafeManage", "signInRequired", "로그인이 필요해요.", "Sign in required."),
  manageTitle: defineBilingualText("cafeManage", "manageTitle", "{name} 운영 관리", "Managing {name}"),
  manageDocDefault: defineBilingualText("cafeManage", "manageDocDefault", "커뮤니티 운영 관리", "Community management"),
  noPermission: defineBilingualText("cafeManage", "noPermission", "운영 권한이 없어요.", "You don't have moderation permission."),
  loadError: defineBilingualText("cafeManage", "loadError", "운영 정보를 불러오지 못했어요.", "Couldn't load the management info."),
  actionError: defineBilingualText("cafeManage", "actionError", "요청을 처리하지 못했어요.", "Couldn't process the request."),
  backToCafe: defineBilingualText("cafeManage", "backToCafe", "커뮤니티로 돌아가기", "Back to community"),
  goBack: defineBilingualText("cafeManage", "goBack", "돌아가기", "Go back"),
  myRole: defineBilingualText("cafeManage", "myRole", "내 역할: {role}", "My role: {role}"),
  roleNone: defineBilingualText("cafeManage", "roleNone", "없음", "None"),
  statusArchived: defineBilingualText("cafeManage", "statusArchived", "보관됨", "Archived"),
  statusActive: defineBilingualText("cafeManage", "statusActive", "운영 중", "Active"),
  heroImageAlt: defineBilingualText(
    "cafeManage",
    "heroImageAlt",
    "설정과 회원, 운영 기록을 함께 정리하는 카페 운영실 일러스트",
    "Illustration of a café moderation room for settings, members, and logs",
  ),
  heroHeadline: defineBilingualText("cafeManage", "heroHeadline", "함께 가꾸는 카페 운영실", "A shared room for running your café"),
  heroSubtitle: defineBilingualText("cafeManage", "heroSubtitle", "설정·가입·회원·기록을 한 자리에서 정리해요.", "Keep settings, requests, members, and logs in one place."),
  heroGuideLabel: defineBilingualText("cafeManage", "heroGuideLabel", "운영 안내·권한 요약", "Moderation guide & permissions"),
  heroGuideNote: defineBilingualText(
    "cafeManage",
    "heroGuideNote",
    "기본 설정·가입 요청·초대 링크·차단 목록·보관 영역은 필요할 때 펼쳐서 다뤄요. 회원 목록과 운영 기록은 바로 검색하고 CSV로 저장할 수 있어요.",
    "Expand settings, join requests, invites, bans, and archiving whenever needed. Members and logs stay ready for instant search and CSV export.",
  ),
  chipRoleLabel: defineBilingualText("cafeManage", "chipRoleLabel", "내 역할", "Role"),
  chipStatusLabel: defineBilingualText("cafeManage", "chipStatusLabel", "상태", "Status"),
  chipMembersLabel: defineBilingualText("cafeManage", "chipMembersLabel", "회원", "Members"),
  navAria: defineBilingualText("cafeManage", "navAria", "운영 관리 섹션 이동", "Management sections"),
  navSettings: defineBilingualText("cafeManage", "navSettings", "기본 설정", "Settings"),
  navRequests: defineBilingualText("cafeManage", "navRequests", "가입 요청", "Join requests"),
  navInvites: defineBilingualText("cafeManage", "navInvites", "초대 링크", "Invite links"),
  navMembers: defineBilingualText("cafeManage", "navMembers", "회원 관리", "Members"),
  navMembersRoles: defineBilingualText("cafeManage", "navMembersRoles", "회원과 역할", "Members & roles"),
  navBans: defineBilingualText("cafeManage", "navBans", "차단 목록", "Banned users"),
  navLogs: defineBilingualText("cafeManage", "navLogs", "운영 기록", "Moderation log"),
  navDanger: defineBilingualText("cafeManage", "navDanger", "위험 영역", "Danger zone"),
  formName: defineBilingualText("cafeManage", "formName", "이름", "Name"),
  formKind: defineBilingualText("cafeManage", "formKind", "유형", "Type"),
  formDescription: defineBilingualText("cafeManage", "formDescription", "소개", "Description"),
  formGenre: defineBilingualText("cafeManage", "formGenre", "장르", "Genre"),
  formGenreAny: defineBilingualText("cafeManage", "formGenreAny", "자유", "Any"),
  formTags: defineBilingualText("cafeManage", "formTags", "태그", "Tags"),
  formVisibility: defineBilingualText("cafeManage", "formVisibility", "공개 범위", "Visibility"),
  formJoinPolicy: defineBilingualText("cafeManage", "formJoinPolicy", "가입 정책", "Join policy"),
  formPostingPolicy: defineBilingualText("cafeManage", "formPostingPolicy", "작성 권한", "Posting policy"),
  formRules: defineBilingualText("cafeManage", "formRules", "규칙", "Rules"),
  formRulesHint: defineBilingualText("cafeManage", "formRulesHint", "(제목|설명)", "(title|description)"),
  saveSettings: defineBilingualText("cafeManage", "saveSettings", "설정 저장", "Save settings"),
  savedSettings: defineBilingualText("cafeManage", "savedSettings", "커뮤니티 설정을 저장했어요.", "Saved the community settings."),
  requestsNone: defineBilingualText("cafeManage", "requestsNone", "대기 중인 요청이 없어요.", "No pending requests."),
  requestNoMessage: defineBilingualText("cafeManage", "requestNoMessage", "가입 메시지 없음", "No message"),
  reject: defineBilingualText("cafeManage", "reject", "거절", "Reject"),
  approve: defineBilingualText("cafeManage", "approve", "승인", "Approve"),
  approvedRequest: defineBilingualText("cafeManage", "approvedRequest", "가입 요청을 승인했어요.", "Approved the join request."),
  rejectedRequest: defineBilingualText("cafeManage", "rejectedRequest", "가입 요청을 거절했어요.", "Rejected the join request."),
  banReasonLabel: defineBilingualText("cafeManage", "banReasonLabel", "차단 사유", "Ban reason"),
  banReasonDefault: defineBilingualText("cafeManage", "banReasonDefault", "커뮤니티 규칙 위반", "Community rule violation"),
  memberSearchPlaceholder: defineBilingualText("cafeManage", "memberSearchPlaceholder", "회원 이름 검색", "Search member name"),
  memberRoleAll: defineBilingualText("cafeManage", "memberRoleAll", "전체 역할", "All roles"),
  memberRoleStaff: defineBilingualText("cafeManage", "memberRoleStaff", "운영진", "Staff"),
  memberRoleRegular: defineBilingualText("cafeManage", "memberRoleRegular", "일반 회원", "Members"),
  membersNone: defineBilingualText("cafeManage", "membersNone", "회원이 없어요.", "No members yet."),
  membersFilteredNone: defineBilingualText("cafeManage", "membersFilteredNone", "조건에 맞는 회원이 없어요.", "No matching members."),
  joinedAt: defineBilingualText("cafeManage", "joinedAt", "{date} 가입", "Joined {date}"),
  changeRoleAria: defineBilingualText("cafeManage", "changeRoleAria", "{name} 역할 변경", "Change {name}'s role"),
  ownership: defineBilingualText("cafeManage", "ownership", "소유권", "Ownership"),
  ban: defineBilingualText("cafeManage", "ban", "차단", "Ban"),
  confirmTransfer: defineBilingualText(
    "cafeManage",
    "confirmTransfer",
    "{name}님에게 소유권을 이전할까요? 현재 소유자는 관리자가 돼요.",
    "Transfer ownership to {name}? The current owner becomes an admin.",
  ),
  confirmBan: defineBilingualText(
    "cafeManage",
    "confirmBan",
    "{name}님을 커뮤니티에서 차단할까요?",
    "Ban {name} from the community?",
  ),
  confirmArchive: defineBilingualText(
    "cafeManage",
    "confirmArchive",
    "커뮤니티를 보관할까요? 게시글은 유지되지만 새 글과 가입이 중단돼요.",
    "Archive the community? Posts stay, but new posts and signups stop.",
  ),
  roleChanged: defineBilingualText("cafeManage", "roleChanged", "{name}님의 역할을 변경했어요.", "Changed {name}'s role."),
  ownershipTransferred: defineBilingualText("cafeManage", "ownershipTransferred", "소유권을 이전했어요.", "Transferred ownership."),
  memberBanned: defineBilingualText("cafeManage", "memberBanned", "{name}님을 차단했어요.", "Banned {name}."),
  inviteUses: defineBilingualText("cafeManage", "inviteUses", "사용 횟수", "Max uses"),
  inviteDays: defineBilingualText("cafeManage", "inviteDays", "유효 일수", "Valid days"),
  createInvite: defineBilingualText("cafeManage", "createInvite", "초대 만들기", "Create invite"),
  inviteCreated: defineBilingualText(
    "cafeManage",
    "inviteCreated",
    "초대 링크를 만들었어요. 코드는 지금 한 번만 표시돼요.",
    "Created an invite link. The code is shown only once.",
  ),
  inviteNewCode: defineBilingualText(
    "cafeManage",
    "inviteNewCode",
    "새 초대 코드 — 다시 표시되지 않아요.",
    "New invite code — it won't be shown again.",
  ),
  copyLink: defineBilingualText("cafeManage", "copyLink", "링크 복사", "Copy link"),
  linkCopied: defineBilingualText("cafeManage", "linkCopied", "초대 링크를 복사했어요.", "Copied the invite link."),
  invitesNone: defineBilingualText("cafeManage", "invitesNone", "초대 내역이 없어요.", "No invites."),
  inviteMeta: defineBilingualText("cafeManage", "inviteMeta", "{used}/{max}회 · {date} 만료", "{used}/{max} uses · expires {date}"),
  revoke: defineBilingualText("cafeManage", "revoke", "폐기", "Revoke"),
  inviteRevoked: defineBilingualText("cafeManage", "inviteRevoked", "초대 링크를 폐기했어요.", "Revoked the invite link."),
  bansNone: defineBilingualText("cafeManage", "bansNone", "차단된 사용자가 없어요.", "No banned users."),
  banMeta: defineBilingualText("cafeManage", "banMeta", "{reason} · 만료 {date}", "{reason} · expires {date}"),
  unban: defineBilingualText("cafeManage", "unban", "차단 해제", "Unban"),
  unbanned: defineBilingualText("cafeManage", "unbanned", "차단을 해제했어요.", "Unbanned."),
  logsNone: defineBilingualText("cafeManage", "logsNone", "기록이 없어요.", "No records."),
  logsFilteredNone: defineBilingualText("cafeManage", "logsFilteredNone", "검색 조건에 맞는 운영 기록이 없어요.", "No matching log records."),
  logSearchPlaceholder: defineBilingualText("cafeManage", "logSearchPlaceholder", "조치·실행자 검색", "Search action or actor"),
  exportLogsCsv: defineBilingualText("cafeManage", "exportLogsCsv", "운영 기록 CSV 저장", "Export logs CSV"),
  dangerDescription: defineBilingualText(
    "cafeManage",
    "dangerDescription",
    "보관하면 기존 콘텐츠는 유지되지만 가입과 작성이 중단돼요.",
    "Archiving keeps existing content but stops signups and new posts.",
  ),
  archiveCafe: defineBilingualText("cafeManage", "archiveCafe", "커뮤니티 보관", "Archive community"),
  archivedCafe: defineBilingualText("cafeManage", "archivedCafe", "커뮤니티를 보관했어요.", "Archived the community."),
  dateNone: defineBilingualText("cafeManage", "dateNone", "없음", "None"),
} as const;

export type MemberRoleFilter = "all" | "staff" | "member";

export function rulesToText(rules: CommunityCafeRule[]): string {
  return rules.map((rule) => `${rule.title}${rule.description ? `|${rule.description}` : ""}`).join("\n");
}

export function textToRules(value: string): CommunityCafeRule[] {
  return value
    .split("\n")
    .map((line, index) => {
      const [rawTitle, ...rest] = line.split("|");
      const title = rawTitle?.trim() ?? "";
      return title
        ? { id: `rule-${index + 1}`, title, description: rest.join("|").trim() }
        : null;
    })
    .filter((rule): rule is CommunityCafeRule => Boolean(rule))
    .slice(0, 12);
}

export function formatCafeManageDate(value: string | null, locale: string, noneLabel: string): string {
  if (!value) return noneLabel;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
