import { describe, expect, it, vi } from "vitest";

import { createCorsOptions } from "../../config/cors";

import { AdminController } from "./admin.controller";
import { AdminService } from "./admin.service";

import type { AdminCampaignsService } from "./admin-campaigns.service";
import type { AdminMembersService } from "./admin-members.service";
import type { AdminMetricsService } from "./admin-metrics.service";
import type { AdminModerationService } from "./admin-moderation.service";
import type { AdminRevenueService } from "./admin-revenue.service";

describe("AdminController", () => {
  const mockService = {
    getAdminMe: vi.fn().mockResolvedValue({ id: "admin-1", role: "admin" }),
    getConfig: vi.fn().mockResolvedValue({ monetizationEnabled: true }),
    setConfig: vi.fn().mockImplementation((_, body) => Promise.resolve(body)),
    getAuditLogs: vi.fn().mockResolvedValue({ items: [{ id: "log-1", action: "USER_ROLE_CHANGE" }] }),
    getSystemHealth: vi.fn().mockResolvedValue({ status: "healthy", database: { status: "ok" } }),
    setMaintenanceMode: vi.fn().mockResolvedValue({ maintenanceModeEnabled: true }),
    getUserDetails: vi.fn().mockResolvedValue({ user: { id: "u-1" }, activity: { reviewsCount: 5 } }),
    bulkSetUserStatus: vi.fn().mockResolvedValue({ ok: true, count: 2 }),
    exportUsersCsv: vi.fn().mockResolvedValue({ csv: "ID,Name\n1,Test", exportedCount: 1, truncated: false }),
    bulkSetRevenueStatus: vi.fn().mockResolvedValue({ ok: true, count: 1 }),
    exportRevenueCsv: vi.fn().mockResolvedValue({ csv: "ID,Amount\n1,100", exportedCount: 1, truncated: false }),
    listModerationComments: vi.fn().mockResolvedValue({ items: [] }),
    listModerationReviews: vi.fn().mockResolvedValue({ items: [] }),
    getBannedWords: vi.fn().mockResolvedValue({ items: [{ word: "badword" }] }),
    addBannedWord: vi.fn().mockResolvedValue({ ok: true, word: "testword" }),
    deleteBannedWord: vi.fn().mockResolvedValue({ ok: true, id: "w-1" }),
    testBannedWords: vi.fn().mockResolvedValue({ containsBannedWords: true, matchedWords: ["badword"] }),
    getPromos: vi.fn().mockResolvedValue({ items: [{ code: "PROMO10" }] }),
    upsertPromo: vi.fn().mockResolvedValue({ ok: true, code: "PROMO10" }),
    togglePromo: vi.fn().mockResolvedValue({ ok: true, id: "p-1" }),
    deletePromo: vi.fn().mockResolvedValue({ ok: true, id: "p-1" }),
    getAnnouncements: vi.fn().mockResolvedValue({ items: [{ id: "a-1", title: "Notice" }] }),
    upsertAnnouncement: vi.fn().mockResolvedValue({ ok: true, id: "a-1", title: "Notice" }),
    toggleAnnouncement: vi.fn().mockResolvedValue({ ok: true, id: "a-1" }),
    deleteAnnouncement: vi.fn().mockResolvedValue({ ok: true, id: "a-1" }),
    getSecurityIpRules: vi.fn().mockResolvedValue({ items: [{ id: "ip-1", ipAddress: "1.2.3.4" }] }),
    addSecurityIpRule: vi.fn().mockResolvedValue({ ok: true, id: "ip-1", ipAddress: "1.2.3.4" }),
    deleteSecurityIpRule: vi.fn().mockResolvedValue({ ok: true, id: "ip-1" }),
    getContentReports: vi.fn().mockResolvedValue({ items: [{ id: "r-1", status: "pending" }] }),
    resolveContentReport: vi.fn().mockResolvedValue({ ok: true, reportId: "r-1", status: "resolved" }),
    revokeAllSessions: vi.fn().mockResolvedValue({ ok: true, message: "Done" }),
    revokeUserSessions: vi.fn().mockResolvedValue({ ok: true, message: "Done" }),
    getAccountDeletionJobs: vi.fn().mockResolvedValue({ items: [] }),
    requeueAccountDeletionJob: vi.fn().mockResolvedValue({ ok: true, requeued: true }),
  } as unknown as AdminService;

  const controller = new AdminController(mockService);

  it("throws ForbiddenException when header is missing", async () => {
    await expect(controller.getMe(undefined)).rejects.toThrow("로그인이 필요해요.");
  });

  it("fetches audit logs for authenticated admin", async () => {
    const res = await controller.getAuditLogs("admin-1", {});
    expect(res).toEqual({ items: [{ id: "log-1", action: "USER_ROLE_CHANGE" }] });
    expect(mockService.getAuditLogs).toHaveBeenCalledWith("admin-1", {});
  });

  it("fetches system health", async () => {
    const res = await controller.getSystemHealth("admin-1");
    expect(res).toEqual({ status: "healthy", database: { status: "ok" } });
  });

  it("toggles maintenance mode", async () => {
    const res = await controller.setMaintenanceMode("admin-1", { enabled: true, message: "점검 중" });
    expect(res).toEqual({ maintenanceModeEnabled: true });
    expect(mockService.setMaintenanceMode).toHaveBeenCalledWith("admin-1", true, "점검 중");
  });

  it("tests banned words", async () => {
    const res = await controller.testBannedWords("admin-1", { text: "this contains badword" });
    expect(res).toEqual({ containsBannedWords: true, matchedWords: ["badword"] });
  });

  it("manages promos", async () => {
    const promos = await controller.getPromos("admin-1");
    expect(promos).toEqual({ items: [{ code: "PROMO10" }] });

    const upserted = await controller.upsertPromo("admin-1", { code: "PROMO10", discountValue: 15 });
    expect(upserted).toEqual({ ok: true, code: "PROMO10" });
  });

  it("manages announcements", async () => {
    const list = await controller.getAnnouncements("admin-1");
    expect(list).toEqual({ items: [{ id: "a-1", title: "Notice" }] });

    const created = await controller.upsertAnnouncement("admin-1", { title: "Notice" });
    expect(created).toEqual({ ok: true, id: "a-1", title: "Notice" });
  });

  it("manages security ip rules", async () => {
    const rules = await controller.getSecurityIpRules("admin-1");
    expect(rules).toEqual({ items: [{ id: "ip-1", ipAddress: "1.2.3.4" }] });

    const added = await controller.addSecurityIpRule("admin-1", { ipAddress: "1.2.3.4", reason: "Spam" });
    expect(added).toEqual({ ok: true, id: "ip-1", ipAddress: "1.2.3.4" });
  });

  it("manages content reports and revokes all sessions", async () => {
    const reports = await controller.getContentReports("admin-1", { status: "pending" });
    expect(reports).toEqual({ items: [{ id: "r-1", status: "pending" }] });

    const resolved = await controller.resolveContentReport("admin-1", "r-1", { action: "resolve", note: "Banned" });
    expect(resolved).toEqual({ ok: true, reportId: "r-1", status: "resolved" });

    const revoked = await controller.revokeAllSessions("admin-1");
    expect(revoked).toEqual({ ok: true, message: "Done" });

    const revokedUser = await controller.revokeUserSessions("admin-1", "user-9");
    expect(revokedUser).toEqual({ ok: true, message: "Done" });
    expect(mockService.revokeUserSessions).toHaveBeenCalledWith("admin-1", "user-9");

    await expect(controller.getAccountDeletionJobs("admin-1")).resolves.toEqual({ items: [] });
    await expect(
      controller.requeueAccountDeletionJob("admin-1", "user-9"),
    ).resolves.toEqual({ ok: true, requeued: true });
  });

  it("clamps benchmark iterations and forwards warmup into the shipped service", async () => {
    const getDashboard = vi.fn().mockResolvedValue({ items: [] });
    const metrics = {
      getAdminMe: vi.fn().mockResolvedValue({ id: "admin-1" }),
      getDashboard,
      getPromos: vi.fn().mockResolvedValue({ items: [] }),
      getAnnouncements: vi.fn().mockResolvedValue({ items: [] }),
      getAuditLogs: vi.fn().mockResolvedValue({ items: [] }),
      getSystemHealth: vi.fn().mockResolvedValue({ status: "ok" }),
      getConfig: vi.fn().mockResolvedValue({}),
    };
    const service = new AdminService(
      metrics as unknown as AdminMetricsService,
      { listUsers: vi.fn().mockResolvedValue({ items: [] }) } as unknown as AdminMembersService,
      { listCommunityPosts: vi.fn().mockResolvedValue({ items: [] }) } as unknown as AdminModerationService,
      {
        getRevenue: vi.fn().mockResolvedValue({ items: [] }),
        getPlans: vi.fn().mockResolvedValue({ items: [] }),
      } as unknown as AdminRevenueService,
      { getCampaigns: vi.fn().mockResolvedValue({ items: [] }) } as unknown as AdminCampaignsService,
    );
    const liveController = new AdminController(service);

    const warmed = await liveController.getBenchmark("admin-1", "0", "1");
    expect(warmed.metadata).toMatchObject({ iterations: 1, warmup: true });
    expect(getDashboard).toHaveBeenCalledTimes(2);

    getDashboard.mockClear();
    const clamped = await liveController.getBenchmark("admin-1", "99", "0");
    expect(clamped.metadata).toMatchObject({ iterations: 10, warmup: false });
    expect(getDashboard).toHaveBeenCalledTimes(10);
  });

  it("attaches AdminMutationGuard to GET /admin/users/export/csv so operators cannot bulk-export member PII", () => {
    const guards = Reflect.getMetadata("__guards__", AdminController.prototype.exportUsersCsv) as unknown[] | undefined;
    expect(Array.isArray(guards)).toBe(true);
    expect(guards?.map((guard) => (typeof guard === "function" ? guard.name : ""))).toContain("AdminMutationGuard");
  });

  it("allows operators to invoke GET /admin/revenue/export/csv without AdminMutationGuard", async () => {
    const guards = Reflect.getMetadata("__guards__", AdminController.prototype.exportRevenueCsv) as unknown[] | undefined;
    expect(guards ?? []).not.toContainEqual(expect.objectContaining({ name: "AdminMutationGuard" }));

    const setHeader = vi.fn();
    const csv = await controller.exportRevenueCsv("operator-1", { setHeader } as never);
    expect(setHeader).toHaveBeenCalledWith("X-Admin-Csv-Exported-Count", "1");
    expect(setHeader).toHaveBeenCalledWith("X-Admin-Csv-Truncated", "false");
    expect(setHeader).not.toHaveBeenCalledWith("Content-Disposition", expect.anything());
    expect(csv).toBe("ID,Amount\n1,100");
    expect(mockService.exportRevenueCsv).toHaveBeenCalledWith("operator-1");
  });

  it("signals a truncated member CSV in metadata and the filename, never a fake CSV row", async () => {
    vi.mocked(mockService.exportUsersCsv).mockResolvedValueOnce({ csv: "ID,Name\n1,Test", exportedCount: 5000, truncated: true });
    const setHeader = vi.fn();
    await expect(controller.exportUsersCsv("admin-1", { setHeader } as never)).resolves.toBe("ID,Name\n1,Test");
    expect(setHeader).toHaveBeenCalledWith("X-Admin-Csv-Exported-Count", "5000");
    expect(setHeader).toHaveBeenCalledWith("X-Admin-Csv-Truncated", "true");
    expect(setHeader).toHaveBeenCalledWith("Content-Disposition", 'attachment; filename="members-partial-5000.csv"');
    expect(createCorsOptions().exposedHeaders).toEqual(expect.arrayContaining(["x-admin-csv-truncated", "x-admin-csv-exported-count"]));
  });

  it("rejects null, undefined, or array request bodies with 400 BadRequestException instead of TypeError", async () => {
    await expect(controller.setUserRole("admin-1", "u-2", undefined as never)).rejects.toThrow("요청 본문(JSON 객체)이 필요해요.");
    await expect(controller.bulkSetUserStatus("admin-1", null as never)).rejects.toThrow("요청 본문(JSON 객체)이 필요해요.");
    await expect(controller.addBannedWord("admin-1", [] as never)).rejects.toThrow("요청 본문(JSON 객체)이 필요해요.");
    await expect(controller.addSecurityIpRule("admin-1", null as never)).rejects.toThrow("요청 본문(JSON 객체)이 필요해요.");
  });
});
