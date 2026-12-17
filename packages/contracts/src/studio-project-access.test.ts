import { describe, expect, it } from "vitest";

import {
  canStudioProjectRoleSeeComment,
  countBillableStudioProjectSeats,
  resolveStudioProjectAccess,
  studioProjectPermissionsForRole,
  studioProjectRoleBilling,
} from "./studio-project-access";

const member = (role: string, status = "active", expiresAt: string | null = null) => ({
  userId: "member-1",
  role,
  status,
  expiresAt,
});

describe("팀 공유 프로젝트 권한", () => {
  it("소유자는 문서 쓰기·멤버 관리·링크 발급을 모두 한다", () => {
    const access = resolveStudioProjectAccess({
      actorId: "owner-1",
      ownerId: "owner-1",
    });
    expect(access.role).toBe("owner");
    expect(access.permissions).toEqual({
      read: true,
      writeDocuments: true,
      comment: true,
      decideReview: true,
      manageMembers: true,
      createShareLink: true,
    });
  });

  it("편집은 문서를 쓰지만 승인 결정과 멤버 관리는 못 한다", () => {
    const access = resolveStudioProjectAccess({
      actorId: "member-1",
      ownerId: "owner-1",
      membership: member("editor"),
    });
    expect(access.role).toBe("editor");
    expect(access.permissions.writeDocuments).toBe(true);
    expect(access.permissions.decideReview).toBe(false);
    expect(access.permissions.manageMembers).toBe(false);
    expect(access.permissions.createShareLink).toBe(false);
  });

  it("검토와 게스트는 읽고 결정하지만 문서를 쓰지 못한다", () => {
    for (const role of ["reviewer", "guest"] as const) {
      const access = resolveStudioProjectAccess({
        actorId: "member-1",
        ownerId: "owner-1",
        membership: member(role),
      });
      expect(access.role).toBe(role);
      expect(access.permissions.read).toBe(true);
      expect(access.permissions.decideReview).toBe(true);
      expect(access.permissions.writeDocuments).toBe(false);
      expect(access.permissions.manageMembers).toBe(false);
    }
  });

  it("대기·거절·철회·만료 멤버와 남의 멤버 행은 권한이 없다", () => {
    const base = { actorId: "member-1", ownerId: "owner-1" };
    for (const status of ["pending", "declined", "revoked"]) {
      expect(
        resolveStudioProjectAccess({ ...base, membership: member("editor", status) })
          .role,
      ).toBeNull();
    }
    expect(
      resolveStudioProjectAccess({
        ...base,
        membership: member("guest", "active", "2026-12-17T00:00:00.000Z"),
        now: Date.parse("2026-12-17T00:00:00.000Z"),
      }).role,
    ).toBeNull();
    expect(
      resolveStudioProjectAccess({
        ...base,
        membership: { ...member("editor"), userId: "someone-else" },
      }).role,
    ).toBeNull();
    expect(resolveStudioProjectAccess(base).permissions.read).toBe(false);
  });

  it("역할별 권한 표는 판정 결과와 같다", () => {
    expect(studioProjectPermissionsForRole("editor").decideReview).toBe(false);
    expect(studioProjectPermissionsForRole("reviewer").writeDocuments).toBe(false);
  });

  it("검토·게스트는 좌석·크레딧 과금 대상이 아니다", () => {
    expect(studioProjectRoleBilling("reviewer")).toEqual({
      billableSeat: false,
      canSpendCredits: false,
    });
    expect(studioProjectRoleBilling("guest").billableSeat).toBe(false);
    expect(
      countBillableStudioProjectSeats({
        includeOwner: true,
        members: [
          { role: "editor", status: "active" },
          { role: "reviewer", status: "active" },
          { role: "guest", status: "active" },
          { role: "editor", status: "pending" },
        ],
      }),
    ).toBe(2);
  });

  it("내부 댓글은 게스트에게 보이지 않고 외부 댓글은 보인다", () => {
    expect(canStudioProjectRoleSeeComment("guest", "internal")).toBe(false);
    expect(canStudioProjectRoleSeeComment("guest", "external")).toBe(true);
    expect(canStudioProjectRoleSeeComment("reviewer", "internal")).toBe(false);
    expect(canStudioProjectRoleSeeComment("editor", "internal")).toBe(true);
    expect(canStudioProjectRoleSeeComment("owner", "internal")).toBe(true);
    expect(canStudioProjectRoleSeeComment(null, "external")).toBe(false);
  });
});
