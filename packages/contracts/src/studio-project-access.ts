import { z } from "zod";

/**
 * 팀 공유 프로젝트 권한 모델.
 *
 * 판단 근거 (제작팀 협업·승인 스튜디오, 전역 승인함 우선):
 * - 소유자는 프로젝트 문서의 이름공간(ownerId+projectId)을 갖고 멤버 관리와
 *   공유 링크 발급까지 맡는다. 소유권은 멤버 행으로 복제하지 않는다.
 * - 편집은 기획·생성 문서를 쓰고 고치지만 자기 작업을 승인하지 않는다.
 *   승인이 편집과 분리돼야 승인 기록이 검수 근거가 된다.
 * - 검토는 문서를 고치지 못하고 읽고 의견을 남기고 승인·수정 요청만
 *   결정한다. 단계 파이프라인의 결정 필드만 바꾸는 저장은 서버가
 *   본문 불변을 확인한 뒤 허용한다.
 * - 게스트는 계정 없는 링크 검토자다. 읽고 의견과 결정만 남기고 문서
 *   쓰기와 멤버·링크 관리는 하지 못한다. 만료가 지나면 권한이 사라진다.
 * - 초대 대기·거절·철회 상태에서는 어떤 권한도 주지 않는다. 초대 응답은
 *   권한이 아니라 본인 멤버 행에 대한 별도 동작이다.
 */

export const STUDIO_PROJECT_ROLES = [
  "owner",
  "editor",
  "reviewer",
  "guest",
] as const;
export type StudioProjectRole = (typeof STUDIO_PROJECT_ROLES)[number];

/** 소유자가 멤버에게 부여할 수 있는 역할. 소유자 역할은 부여 대상이 아니다. */
export const STUDIO_PROJECT_ASSIGNABLE_ROLES = [
  "editor",
  "reviewer",
  "guest",
] as const;
export type StudioProjectAssignableRole =
  (typeof STUDIO_PROJECT_ASSIGNABLE_ROLES)[number];

export const STUDIO_PROJECT_MEMBER_STATUSES = [
  "pending",
  "active",
  "declined",
  "revoked",
] as const;
export type StudioProjectMemberStatus =
  (typeof STUDIO_PROJECT_MEMBER_STATUSES)[number];

export const STUDIO_PROJECT_ROLE_LABELS: Readonly<
  Record<StudioProjectRole, string>
> = {
  owner: "소유자",
  editor: "편집",
  reviewer: "검토",
  guest: "게스트",
};

export interface StudioProjectPermissions {
  readonly read: boolean;
  readonly writeDocuments: boolean;
  readonly comment: boolean;
  readonly decideReview: boolean;
  readonly manageMembers: boolean;
  readonly createShareLink: boolean;
}

const NO_PERMISSIONS: StudioProjectPermissions = Object.freeze({
  read: false,
  writeDocuments: false,
  comment: false,
  decideReview: false,
  manageMembers: false,
  createShareLink: false,
});

const PERMISSIONS_BY_ROLE: Readonly<
  Record<StudioProjectRole, StudioProjectPermissions>
> = {
  owner: Object.freeze({
    read: true,
    writeDocuments: true,
    comment: true,
    decideReview: true,
    manageMembers: true,
    createShareLink: true,
  }),
  editor: Object.freeze({
    read: true,
    writeDocuments: true,
    comment: true,
    decideReview: false,
    manageMembers: false,
    createShareLink: false,
  }),
  reviewer: Object.freeze({
    read: true,
    writeDocuments: false,
    comment: true,
    decideReview: true,
    manageMembers: false,
    createShareLink: false,
  }),
  guest: Object.freeze({
    read: true,
    writeDocuments: false,
    comment: true,
    decideReview: true,
    manageMembers: false,
    createShareLink: false,
  }),
};

export function studioProjectPermissionsForRole(
  role: StudioProjectRole,
): StudioProjectPermissions {
  return PERMISSIONS_BY_ROLE[role];
}

export interface StudioProjectMembershipLike {
  readonly userId: string;
  readonly role: unknown;
  readonly status: unknown;
  readonly expiresAt?: string | Date | null;
}

export interface StudioProjectAccess {
  readonly role: StudioProjectRole | null;
  readonly permissions: StudioProjectPermissions;
}

export function normalizeStudioProjectAssignableRole(
  value: unknown,
): StudioProjectAssignableRole | null {
  return value === "editor" || value === "reviewer" || value === "guest"
    ? value
    : null;
}

export function normalizeStudioProjectMemberStatus(
  value: unknown,
): StudioProjectMemberStatus | null {
  return value === "pending" ||
    value === "active" ||
    value === "declined" ||
    value === "revoked"
    ? value
    : null;
}

/**
 * 행위자의 프로젝트 권한을 판정한다. 서버 검증과 화면 표시가 같은 판정을
 * 쓰도록 순수 함수로 둔다. 만료 시각이 지난 멤버는 권한이 없다.
 */
export function resolveStudioProjectAccess(input: {
  readonly actorId: string;
  readonly ownerId: string;
  readonly membership?: StudioProjectMembershipLike | null;
  readonly now?: number;
}): StudioProjectAccess {
  const { actorId, ownerId, membership } = input;
  if (!actorId.trim() || !ownerId.trim()) {
    return { role: null, permissions: NO_PERMISSIONS };
  }
  if (actorId === ownerId) {
    return { role: "owner", permissions: PERMISSIONS_BY_ROLE.owner };
  }
  if (!membership || membership.userId !== actorId) {
    return { role: null, permissions: NO_PERMISSIONS };
  }
  const role = normalizeStudioProjectAssignableRole(membership.role);
  const status = normalizeStudioProjectMemberStatus(membership.status);
  if (!role || status !== "active") {
    return { role: null, permissions: NO_PERMISSIONS };
  }
  if (membership.expiresAt) {
    const expiresAt =
      membership.expiresAt instanceof Date
        ? membership.expiresAt.getTime()
        : Date.parse(membership.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= (input.now ?? Date.now())) {
      return { role: null, permissions: NO_PERMISSIONS };
    }
  }
  return { role, permissions: PERMISSIONS_BY_ROLE[role] };
}

const userId = z.string().trim().min(1).max(160);
const projectId = z.string().trim().min(1).max(160);

export const StudioProjectRoleSchema = z.enum(STUDIO_PROJECT_ROLES);
export const StudioProjectAssignableRoleSchema = z.enum(
  STUDIO_PROJECT_ASSIGNABLE_ROLES,
);
export const StudioProjectMemberStatusSchema = z.enum(
  STUDIO_PROJECT_MEMBER_STATUSES,
);

export const StudioProjectPermissionsSchema = z
  .object({
    read: z.boolean(),
    writeDocuments: z.boolean(),
    comment: z.boolean(),
    decideReview: z.boolean(),
    manageMembers: z.boolean(),
    createShareLink: z.boolean(),
  })
  .strict();

export const StudioProjectMemberSchema = z
  .object({
    ownerId: userId,
    projectId,
    userId,
    role: StudioProjectAssignableRoleSchema,
    status: StudioProjectMemberStatusSchema,
    invitedBy: userId.nullable(),
    expiresAt: z.iso.datetime({ offset: true }).nullable(),
    createdAt: z.iso.datetime({ offset: true }),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .strict();
export type StudioProjectMember = z.infer<typeof StudioProjectMemberSchema>;

export const StudioProjectAccessSchema = z
  .object({
    ownerId: userId,
    projectId,
    actorId: userId,
    role: StudioProjectRoleSchema.nullable(),
    permissions: StudioProjectPermissionsSchema,
  })
  .strict();
export type StudioProjectAccessView = z.infer<typeof StudioProjectAccessSchema>;

export const SaveStudioProjectMemberSchema = z
  .object({
    role: StudioProjectAssignableRoleSchema,
    expiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
  })
  .strict();
export type SaveStudioProjectMember = z.infer<
  typeof SaveStudioProjectMemberSchema
>;

/**
 * 검토자 무료 과금 설계.
 *
 * 검토·게스트는 좌석 과금 대상이 아니고 생성 크레딧을 쓰지 않는다.
 * 외부 검토자를 초대할 때 좌석 비용이 붙으면 승인 중심 흐름 자체가
 * 막히기 때문이다. 실결제 연결은 하지 않으며, 이 모델은 좌석 수 계산과
 * 화면 표시의 단일 기준이다.
 */
export interface StudioProjectRoleBilling {
  /** 유료 좌석으로 세는가. */
  readonly billableSeat: boolean;
  /** 생성 크레딧을 쓸 수 있는가. */
  readonly canSpendCredits: boolean;
}

export const STUDIO_PROJECT_ROLE_BILLING: Readonly<
  Record<StudioProjectRole, StudioProjectRoleBilling>
> = {
  owner: Object.freeze({ billableSeat: true, canSpendCredits: true }),
  editor: Object.freeze({ billableSeat: true, canSpendCredits: true }),
  reviewer: Object.freeze({ billableSeat: false, canSpendCredits: false }),
  guest: Object.freeze({ billableSeat: false, canSpendCredits: false }),
};

export function studioProjectRoleBilling(
  role: StudioProjectRole,
): StudioProjectRoleBilling {
  return STUDIO_PROJECT_ROLE_BILLING[role];
}

/** 활성 멤버 중 유료 좌석 수. 소유자는 멤버 행이 없어 따로 센다. */
export function countBillableStudioProjectSeats(input: {
  readonly includeOwner: boolean;
  readonly members: readonly {
    readonly role: unknown;
    readonly status: unknown;
  }[];
}): number {
  let seats = input.includeOwner ? 1 : 0;
  for (const member of input.members) {
    const role = normalizeStudioProjectAssignableRole(member.role);
    if (!role || member.status !== "active") continue;
    if (STUDIO_PROJECT_ROLE_BILLING[role].billableSeat) seats += 1;
  }
  return seats;
}

/** 내부 댓글은 소유자·편집만 본다. 서버 댓글 저장소의 편집 권한 기준과 같은 규칙이다. 외부 댓글은 게스트까지 본다. */
export type StudioCommentVisibility = "internal" | "external";

export function canStudioProjectRoleSeeComment(
  role: StudioProjectRole | null,
  visibility: StudioCommentVisibility,
): boolean {
  if (!role) return false;
  if (visibility === "external") return true;
  return role === "owner" || role === "editor";
}
