import {
  WORLDVIEW_PERMISSION_LABELS, orgRoleWorldviewPermission, worldviewPermissionAtLeast,
  type OrgWorldviewChange, type OrgWorldviewChangeAction, type WorldviewPermission,
} from "@toonstudio/contracts/org-worldview";
import type { OrganizationRole } from "@toonstudio/contracts/production-organization";

export { WORLDVIEW_PERMISSION_LABELS };

export const ORG_WORLDVIEW_CHANGE_ACTION_LABELS: Readonly<
  Record<OrgWorldviewChangeAction, { readonly ko: string; readonly en: string }>
> = Object.freeze({
  "worldview-created": { ko: "세계관 생성", en: "Worldview created" },
  "worldview-updated": { ko: "세계관 수정", en: "Worldview updated" },
  "character-added": { ko: "캐릭터 추가", en: "Character added" },
  "character-updated": { ko: "캐릭터 수정", en: "Character updated" },
  "character-removed": { ko: "캐릭터 삭제", en: "Character removed" },
  "work-linked": { ko: "작품 연결", en: "Work linked" },
  "work-unlinked": { ko: "작품 연결 해제", en: "Work unlinked" },
  "work-permission-changed": { ko: "작품 권한 변경", en: "Work permission changed" },
  "change-approved": { ko: "변경 승인", en: "Change approved" },
  "member-access-revoked": { ko: "구성원 접근 회수", en: "Member access revoked" },
});

/** 조직 역할이 세계관 화면에서 가지는 권한. 게스트는 세계관 화면을 열 수 없다. */
export function worldviewPermissionForOrgRole(role: OrganizationRole): WorldviewPermission | null {
  return orgRoleWorldviewPermission(role);
}

export function canEditWorldview(permission: WorldviewPermission | null): boolean {
  return worldviewPermissionAtLeast(permission, "edit");
}

export function canApproveWorldview(permission: WorldviewPermission | null): boolean {
  return worldviewPermissionAtLeast(permission, "approve");
}

/** 연결된 뒤 바뀐 설정만 추린다 — "이 작품이 쓰는 설정이 바뀌었어요" 알림의 근거. */
export function changesSinceLink(
  changes: readonly OrgWorldviewChange[],
  linkedAt: string,
): readonly OrgWorldviewChange[] {
  const since = Date.parse(linkedAt);
  if (Number.isNaN(since)) return changes;
  return changes.filter((change) => Date.parse(change.createdAt) > since);
}

/** Asia/Seoul 날짜(YYYY-MM-DD)로 묶어 타임라인을 날짜별로 나눈다. */
export function changeDayLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const pick = (type: string): string => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

export function groupChangesByDay(
  changes: readonly OrgWorldviewChange[],
): readonly { readonly day: string; readonly changes: readonly OrgWorldviewChange[] }[] {
  const groups = new Map<string, OrgWorldviewChange[]>();
  for (const change of changes) {
    const day = changeDayLabel(change.createdAt);
    const list = groups.get(day) ?? [];
    list.push(change);
    groups.set(day, list);
  }
  return [...groups.entries()]
    .sort(([left], [right]) => (left < right ? 1 : left > right ? -1 : 0))
    .map(([day, list]) => ({ day, changes: list }));
}
