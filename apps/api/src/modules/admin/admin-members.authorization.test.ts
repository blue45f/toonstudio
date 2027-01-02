import { ForbiddenException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AdminMembersService } from "./admin-members.service";

const doubles = vi.hoisted(() => ({
  update: vi.fn(), lifecycle: vi.fn(), invalidate: vi.fn(), audit: vi.fn(), select: vi.fn(), limit: vi.fn(),
}));
vi.mock("../../platform/database", () => ({
  db:{update:doubles.update,select:doubles.select},users:{createdAt:"user.createdAt"},fanPosts:{},ratings:{},reviews:{},revenueLedger:{},
}));
vi.mock("../../server/session", () => ({ invalidateSessionUser:doubles.invalidate }));
vi.mock("../../server/user-lifecycle", () => ({
  ensureUserLifecycleSchema:vi.fn(),normalizeUserAccountStatus:(status:string)=>status,
  setUserLifecycleStatus:doubles.lifecycle,
}));
vi.mock("./admin-types", () => ({
  requireAdminUser:vi.fn().mockResolvedValue({id:"operator-qa",role:"operator"}),
  logAuditAction:doubles.audit,ensureAdminSchema:vi.fn(),countFrom:vi.fn(),
  normalizeRole:(role:string)=>role,parseMemberStatus:(status:string)=>status,
  parseString:(value:string)=>value,parsePositiveInt:vi.fn(),escapeLike:vi.fn(),toNumber:Number,
}));

describe("operator member-write integration within the service", () => {
  beforeEach(() => { vi.clearAllMocks(); });
  async function denied(request:Promise<unknown>) {
    await expect(request).rejects.toBeInstanceOf(ForbiddenException);
    expect(doubles.update).not.toHaveBeenCalled();
    expect(doubles.lifecycle).not.toHaveBeenCalled();
    expect(doubles.invalidate).not.toHaveBeenCalled();
    expect(doubles.audit).not.toHaveBeenCalled();
  }
  it("refuses role escalation before DB mutation", async () => {
    await denied(new AdminMembersService().setUserRole("operator-qa","target","admin"));
  });
  it("refuses suspension before lifecycle mutation", async () => {
    await denied(new AdminMembersService().setUserStatus("operator-qa","target","suspended"));
  });
  it("refuses deletion before lifecycle mutation", async () => {
    await denied(new AdminMembersService().deleteUser("operator-qa","target"));
  });
  it("refuses bulk mutations before any target changes", async () => {
    await denied(new AdminMembersService().bulkSetUserStatus("operator-qa",["target"],"suspended"));
  });
});

describe("member CSV bounded contract", () => {
  it.each([5000, 5001])("emits at most 5000 real rows and reports truncation (%i)", async (length) => {
    vi.clearAllMocks();
    doubles.select.mockReturnValue({ from: () => ({ orderBy: () => ({ limit: doubles.limit }) }) });
    doubles.limit.mockResolvedValue(Array.from({ length }, (_, index) => ({
      id: `member-${index}`, name: index === 0 ? "=1" : null,
      email: null, role: "user", status: "active", createdAt: null,
    })));
    const result = await new AdminMembersService().exportUsersCsv("admin-test");
    expect(doubles.limit).toHaveBeenCalledWith(5001);
    expect(result).toMatchObject({ exportedCount: 5000, truncated: length === 5001 });
    expect(result.csv.split("\n")).toHaveLength(5001);
    expect(result.csv).toContain(`"member-0","'=1"`);
    expect(result.csv).not.toContain('"member-5000"');
    expect(result.csv).not.toContain("# truncated");
    expect(doubles.audit).toHaveBeenCalledWith("admin-test", "USER_EXPORT_CSV", "user", null, {
      exportedCount: 5000, truncated: length === 5001,
    });
  });
});
