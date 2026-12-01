import { describe, expect, it } from "vitest";

import {
  orgRoleWorldviewPermission,
  resolveOrgWorldviewPermission,
  worldviewPermissionAtLeast,
} from "./org-worldview";

describe("orgRoleWorldviewPermission", () => {
  it("owner/admin은 승인까지, manager는 편집까지, member는 읽기까지, guest는 없음", () => {
    expect(orgRoleWorldviewPermission("owner")).toBe("approve");
    expect(orgRoleWorldviewPermission("admin")).toBe("approve");
    expect(orgRoleWorldviewPermission("manager")).toBe("edit");
    expect(orgRoleWorldviewPermission("member")).toBe("read");
    expect(orgRoleWorldviewPermission("guest")).toBeNull();
  });
});

describe("worldviewPermissionAtLeast", () => {
  it("읽기 < 편집 < 승인 순으로 넓어진다", () => {
    expect(worldviewPermissionAtLeast("read", "read")).toBe(true);
    expect(worldviewPermissionAtLeast("read", "edit")).toBe(false);
    expect(worldviewPermissionAtLeast("edit", "read")).toBe(true);
    expect(worldviewPermissionAtLeast("approve", "edit")).toBe(true);
    expect(worldviewPermissionAtLeast(null, "read")).toBe(false);
  });
});

describe("resolveOrgWorldviewPermission", () => {
  it("두 갈래 중 높은 쪽이 실효 권한이다", () => {
    // 조직 member(읽기)인데 연결된 작품 권한이 편집이면 편집이 된다.
    expect(resolveOrgWorldviewPermission({ orgRole: "member", workPermission: "edit" })).toBe("edit");
    // 조직 manager(편집)인데 작품 권한이 읽기면 편집이 유지된다.
    expect(resolveOrgWorldviewPermission({ orgRole: "manager", workPermission: "read" })).toBe("edit");
    // 조직원이 아니고 연결된 작품 소유자면 작품 권한만 적용된다.
    expect(resolveOrgWorldviewPermission({ orgRole: null, workPermission: "approve" })).toBe("approve");
    // 둘 다 없으면 볼 수 없다.
    expect(resolveOrgWorldviewPermission({ orgRole: null, workPermission: null })).toBeNull();
    // 게스트는 조직 갈래가 없어 작품 권한만 본다.
    expect(resolveOrgWorldviewPermission({ orgRole: "guest", workPermission: "read" })).toBe("read");
    expect(resolveOrgWorldviewPermission({ orgRole: "guest", workPermission: null })).toBeNull();
  });

  it("퇴사(조직 갈래 소멸)는 작품 권한이 없을 때 접근을 끊는다", () => {
    // 재직 중: 조직 member라 읽기가 된다.
    expect(resolveOrgWorldviewPermission({ orgRole: "member", workPermission: null })).toBe("read");
    // 퇴사 후: 조직 역할이 사라지면 볼 수 없다.
    expect(resolveOrgWorldviewPermission({ orgRole: null, workPermission: null })).toBeNull();
  });
});
