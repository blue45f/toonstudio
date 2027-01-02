import { beforeEach, describe, expect, it, vi } from "vitest";

import { AdminMembersService } from "./admin-members.service";
import { AdminMetricsService } from "./admin-metrics.service";

const doubles = vi.hoisted(() => ({
  execute: vi.fn(),
  invalidate: vi.fn(),
  lifecycle: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("../../platform/database", () => ({
  dbClient: { execute: doubles.execute },
  db: {},
  accountMerges: {},
  accounts: {},
  creatorCampaigns: {},
  fanPostReplies: {},
  fanPosts: {},
  monetizationPlans: {},
  ratings: {},
  reviewReplies: {},
  reviews: {},
  revenueLedger: {},
  users: { id: "user.id", status: "user.status" },
}));
vi.mock("../../server/session", () => ({
  invalidateSessionUser: doubles.invalidate,
}));
vi.mock("../../server/app-config", () => ({
  getAppConfig: vi.fn(),
  setAppConfig: vi.fn(),
}));
vi.mock("../auth/account-deletion-purge", () => ({
  listAccountDeletionJobs: vi.fn(),
  requeueAccountDeletionJob: vi.fn(),
}));
vi.mock("../../server/user-lifecycle", () => ({
  ensureUserLifecycleSchema: vi.fn(),
  normalizeUserAccountStatus: (status: string) => status,
  setUserLifecycleStatus: doubles.lifecycle,
}));
vi.mock("./admin-member-policy", () => ({
  requireMemberMutationAdmin: vi.fn(),
}));
vi.mock("./admin-member-test-accounts", () => ({
  readMemberTestAccountFlags: vi.fn(),
  setMemberTestAccount: vi.fn(),
}));
vi.mock("./admin-types", () => ({
  DAY_MS: 86_400_000,
  countFrom: vi.fn(),
  countDistinctActiveUsers: vi.fn(),
  ensureAdminSchema: vi.fn(),
  escapeLike: (value: string) => value,
  logAuditAction: doubles.audit,
  normalizeRole: (role: string) => role,
  parseIpAddress: vi.fn(),
  parseMemberStatus: (status: string) => status,
  parsePositiveInt: (_value: unknown, fallback: number) => fallback,
  parseString: (value: unknown, fallback: string) =>
    typeof value === "string" ? value : fallback,
  requireAdminUser: vi.fn(async () => ({ id: "admin-1", role: "admin" })),
  toNumber: Number,
}));

function revocation(result: "ok" | "fail" = "ok") {
  return {
    revokeSessionVersion: vi.fn(async () => {
      if (result === "fail") throw new Error("control unavailable");
      return { enabled: true, roomsRevoked: 1, connectionsRevoked: 2 };
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("관리자 세션 무효화의 실시간 소켓 회수", () => {
  it("버전 증가 뒤 새 버전으로 소켓을 회수하고 캐시를 비운다", async () => {
    doubles.execute
      .mockResolvedValueOnce({ rows: [{ id: "target-1", sessionVersion: 7 }] })
      .mockResolvedValueOnce({ rows: [] });
    const realtime = revocation();
    const service = new AdminMetricsService(realtime);

    const result = await service.revokeUserSessions("admin-1", "target-1");

    expect(result).toMatchObject({ ok: true, realtimeRevoked: true });
    expect(doubles.execute.mock.calls[0]?.[0]?.sql).toContain(
      'RETURNING id, "sessionVersion"',
    );
    expect(doubles.invalidate).toHaveBeenCalledWith("target-1");
    expect(realtime.revokeSessionVersion).toHaveBeenCalledWith("target-1", 7);
  });

  it("회수 실패가 무효화 결과를 되돌리지 않는다", async () => {
    doubles.execute
      .mockResolvedValueOnce({ rows: [{ id: "target-1", sessionVersion: 7 }] })
      .mockResolvedValueOnce({ rows: [] });
    const service = new AdminMetricsService(revocation("fail"));

    await expect(
      service.revokeUserSessions("admin-1", "target-1"),
    ).resolves.toMatchObject({ ok: true, realtimeRevoked: false });
  });
});

describe("회원 상태 변경의 실시간 소켓 회수", () => {
  it("정지하면 오른 세션 버전으로 소켓을 회수하고 응답에 반영한다", async () => {
    doubles.lifecycle.mockResolvedValue({
      status: "suspended",
      sessionVersion: 5,
      suspendedAt: null,
      suspensionReason: "신고 검토",
      deletedAt: null,
    });
    const realtime = revocation();
    const service = new AdminMembersService(realtime);

    const result = await service.setUserStatus(
      "admin-1",
      "target-1",
      "suspended",
      "신고 검토",
    );

    expect(result).toMatchObject({ ok: true, realtimeRevoked: true });
    expect(realtime.revokeSessionVersion).toHaveBeenCalledWith("target-1", 5);
  });

  it("삭제하면 오른 세션 버전으로 소켓을 회수한다", async () => {
    doubles.lifecycle.mockResolvedValue({
      status: "deleted",
      sessionVersion: 9,
      suspendedAt: null,
      suspensionReason: null,
      deletedAt: new Date("2027-01-02T00:00:00.000Z"),
    });
    const realtime = revocation();
    const service = new AdminMembersService(realtime);

    const result = await service.deleteUser("admin-1", "target-1");

    expect(result).toMatchObject({ ok: true, realtimeRevoked: true });
    expect(realtime.revokeSessionVersion).toHaveBeenCalledWith("target-1", 9);
  });

  it("일괄 변경은 바뀐 회원만 회수하고 건수를 돌려준다", async () => {
    doubles.lifecycle.mockImplementation(async (id: string) =>
      id === "missing"
        ? null
        : {
            status: "suspended",
            sessionVersion: 3,
            suspendedAt: null,
            suspensionReason: null,
            deletedAt: null,
          },
    );
    const realtime = revocation();
    const service = new AdminMembersService(realtime);

    const result = await service.bulkSetUserStatus(
      "admin-1",
      ["target-1", "missing", "target-2"],
      "suspended",
    );

    expect(result).toMatchObject({
      ok: true,
      count: 2,
      realtimeRevokedCount: 2,
      missingCount: 1,
    });
    expect(realtime.revokeSessionVersion).toHaveBeenCalledTimes(2);
    expect(realtime.revokeSessionVersion).toHaveBeenCalledWith("target-1", 3);
    expect(realtime.revokeSessionVersion).toHaveBeenCalledWith("target-2", 3);
  });

  it("회수 실패가 상태 변경 결과를 되돌리지 않는다", async () => {
    doubles.lifecycle.mockResolvedValue({
      status: "active",
      sessionVersion: 6,
      suspendedAt: null,
      suspensionReason: null,
      deletedAt: null,
    });
    const service = new AdminMembersService(revocation("fail"));

    await expect(
      service.setUserStatus("admin-1", "target-1", "active"),
    ).resolves.toMatchObject({ ok: true, realtimeRevoked: false });
  });
});
