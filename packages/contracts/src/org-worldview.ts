/**
 * 조직 소유 세계관·캐릭터 시트·작품별 권한 서버 계약의 정본.
 *
 * 지금까지 공유 세계관은 브라우저 안에만 저장됐고, 스토리 바이블은 작품 하나
 * 단위였으며, 소재함은 개인 소유였다. 이 계약은 세계관·캐릭터 시트·소재 배치를
 * 조직 소유로 서버에 두는 모양과, 작품별 읽기·편집·승인 권한을 정한다.
 *
 * 권한의 두 갈래:
 * - 조직 역할: owner/admin은 승인까지, manager는 편집까지, member는 읽기까지,
 *   guest는 볼 수 없다. 조직 역할은 조직 표면 권한일 뿐 작품 접근권을 새로
 *   만들지 않는다(production-organization과 같은 경계).
 * - 작품 연결 권한: 세계관에 연결된 작품은 연결할 때 정한 권한(read/edit/approve)
 *   만큼 그 세계관을 다룰 수 있다. 작품 소유자가 그 권한을 행사한다.
 * 실효 권한은 두 갈래 중 높은 쪽이다. 구성원을 조직에서 내보내면 조직 갈래가
 * 사라져 그 자리에서 접근이 회수된다(서버는 매번 멤버십을 다시 읽는다).
 *
 * 변경 알림: 세계관이 바뀌면(org_worldview_change) 연결된 작품이 그 변경
 * 내역을 조회한다. 변경마다 행위자·요약·승인 여부를 남긴다.
 *
 * 웹 표시와 서버 강제가 이 파일의 판정 함수를 함께 쓰므로 양쪽이 어긋날 수 없다.
 */
import type { OrganizationRole } from "./production-organization";

/** 작품별 권한. 읽기 < 편집 < 승인 순으로 넓어진다. */
export type WorldviewPermission = "read" | "edit" | "approve";

export const WORLDVIEW_PERMISSION_RANK: Readonly<Record<WorldviewPermission, number>> =
  Object.freeze({ read: 0, edit: 1, approve: 2 });

export const WORLDVIEW_PERMISSION_LABELS: Readonly<
  Record<WorldviewPermission, { readonly ko: string; readonly en: string }>
> = Object.freeze({
  read: { ko: "읽기", en: "Read" },
  edit: { ko: "편집", en: "Edit" },
  approve: { ko: "승인", en: "Approve" },
});

/** 무료 조직 세계관 정책 v1. 한도는 서버가 강제한다. */
export const ORG_WORLDVIEW_FREE_POLICY = Object.freeze({
  version: "free-org-worldview-v1",
  worldviewsPerOrganization: 10,
  charactersPerWorldview: 100,
  workLinksPerWorldview: 50,
});
export type OrgWorldviewFreePolicy = {
  readonly [K in keyof typeof ORG_WORLDVIEW_FREE_POLICY]: K extends "version" ? string : number;
};

/** 조직 역할이 세계관에 대해 가지는 권한 상한. guest는 볼 수 없다. */
export function orgRoleWorldviewPermission(role: OrganizationRole): WorldviewPermission | null {
  switch (role) {
    case "owner":
    case "admin":
      return "approve";
    case "manager":
      return "edit";
    case "member":
      return "read";
    case "guest":
      return null;
  }
}

export function worldviewPermissionAtLeast(
  have: WorldviewPermission | null,
  need: WorldviewPermission,
): boolean {
  if (have === null) return false;
  return WORLDVIEW_PERMISSION_RANK[have] >= WORLDVIEW_PERMISSION_RANK[need];
}

/**
 * 실효 권한 — 조직 역할 갈래와 작품 연결 갈래 중 높은 쪽.
 * 둘 다 없으면 null(볼 수 없음).
 */
export function resolveOrgWorldviewPermission(input: {
  readonly orgRole: OrganizationRole | null;
  readonly workPermission: WorldviewPermission | null;
}): WorldviewPermission | null {
  const fromOrg = input.orgRole === null ? null : orgRoleWorldviewPermission(input.orgRole);
  const fromWork = input.workPermission;
  if (fromOrg === null) return fromWork;
  if (fromWork === null) return fromOrg;
  return WORLDVIEW_PERMISSION_RANK[fromOrg] >= WORLDVIEW_PERMISSION_RANK[fromWork]
    ? fromOrg
    : fromWork;
}

export interface OrgWorldview {
  readonly id: string;
  readonly organizationId: string;
  readonly title: string;
  readonly summary: string;
  readonly revision: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface OrgWorldviewCharacter {
  readonly id: string;
  readonly worldviewId: string;
  readonly name: string;
  readonly roleTitle: string;
  readonly faction: string;
  readonly description: string;
  readonly revision: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface OrgWorldviewWorkLink {
  readonly worldviewId: string;
  readonly workId: string;
  readonly workTitle: string;
  readonly permission: WorldviewPermission;
  readonly linkedBy: string;
  readonly linkedAt: string;
}

export type OrgWorldviewChangeAction =
  | "worldview-created"
  | "worldview-updated"
  | "character-added"
  | "character-updated"
  | "character-removed"
  | "work-linked"
  | "work-unlinked"
  | "work-permission-changed"
  | "change-approved"
  | "member-access-revoked";

export interface OrgWorldviewChange {
  readonly id: string;
  readonly worldviewId: string;
  readonly actorUserId: string;
  readonly actorName: string;
  readonly action: OrgWorldviewChangeAction;
  readonly summary: string;
  readonly approvedBy: string | null;
  readonly approvedAt: string | null;
  readonly createdAt: string;
}

export interface OrgWorldviewDetail {
  readonly worldview: OrgWorldview;
  /** 호출자의 실효 권한. 없으면 상세 자체를 볼 수 없어 이 응답이 나오지 않는다. */
  readonly myPermission: WorldviewPermission;
  readonly characters: readonly OrgWorldviewCharacter[];
  readonly links: readonly OrgWorldviewWorkLink[];
  /** 최신순 변경 내역. 연결된 작품에 "무엇이 바뀌었는지"를 알리는 표면이다. */
  readonly changes: readonly OrgWorldviewChange[];
}

export interface OrgWorldviewMutationResult {
  readonly organizationId: string;
  readonly worldviewId: string;
  readonly revision: number;
  readonly characterId?: string;
  readonly changeId?: string;
}

/** 커맨드 입력. mutationId·expectedRevision은 DTO 계층이 덧붙인다. */
export type OrgWorldviewCommandInput =
  | { readonly type: "update-worldview"; readonly title: string; readonly summary: string }
  | {
      readonly type: "add-character";
      readonly name: string;
      readonly roleTitle: string;
      readonly faction: string;
      readonly description: string;
    }
  | {
      readonly type: "update-character";
      readonly characterId: string;
      readonly name: string;
      readonly roleTitle: string;
      readonly faction: string;
      readonly description: string;
    }
  | { readonly type: "remove-character"; readonly characterId: string }
  | { readonly type: "link-work"; readonly workId: string; readonly permission: WorldviewPermission }
  | { readonly type: "unlink-work"; readonly workId: string }
  | { readonly type: "set-work-permission"; readonly workId: string; readonly permission: WorldviewPermission }
  | { readonly type: "approve-change"; readonly changeId: string };
