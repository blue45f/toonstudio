import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";

import {
  requireAdminCommandBoolean,
  requireAdminConfigPatch,
} from "./admin-command-validation";
import { AdminMutationGuard } from "./admin-mutation.guard";
import { normalizeAdminBenchmarkQuery } from "./admin-types";
import { AdminService } from "./admin.service";

function adminCsvResponse(
  response: Pick<Response, "setHeader">,
  exportResult: { csv: string; exportedCount: number; truncated: boolean },
  filename: string,
) {
  response.setHeader("X-Admin-Csv-Exported-Count", String(exportResult.exportedCount));
  response.setHeader("X-Admin-Csv-Truncated", String(exportResult.truncated));
  if (exportResult.truncated) {
    response.setHeader("Content-Disposition", `attachment; filename="${filename}-partial-5000.csv"`);
  }
  return exportResult.csv;
}

interface PlanPayload {
  id?: unknown;
  code?: unknown;
  name?: unknown;
  description?: unknown;
  intervalDays?: unknown;
  currency?: unknown;
  priceCents?: unknown;
  perks?: unknown;
  isActive?: unknown;
}

interface CampaignQuery {
  creatorId?: string | null;
  isActive?: string | null;
  title?: string | null;
}

function enforceUserOrError(userId?: string) {
  if (!userId) throw new ForbiddenException("로그인이 필요해요.");
  return userId;
}

function requireBodyObject<T extends object>(body: unknown): T {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new BadRequestException("요청 본문(JSON 객체)이 필요해요.");
  }
  return body as T;
}

function optionalBodyObject<T extends object>(body: unknown): T {
  if (body === undefined) return {} as T;
  return requireBodyObject<T>(body);
}

function normalizeDays(value?: string) {
  const parsed = Number(value ?? 30);
  return Number.isFinite(parsed) ? Math.max(1, Math.floor(parsed)) : 30;
}

type RevenueStatus =
  | "pending"
  | "approved"
  | "paid"
  | "rejected"
  | "revoked";

interface RevenueQuery {
  days?: string;
  status?: RevenueStatus | "all";
}

interface RevenueStatusPayload {
  status?: unknown;
  note?: unknown;
}

interface RevenueSettlePayload {
  settledAt?: unknown;
  note?: unknown;
}

interface UserStatusPayload {
  status?: unknown;
  reason?: unknown;
}

@Controller("admin")
export class AdminController {
  constructor(
    @Inject(AdminService)
    private readonly adminService: AdminService,
  ) {}

  @Get("me")
  @Header("Cache-Control", "no-store, max-age=0")
  async getMe(@Headers("x-user-id") userId?: string) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getAdminMe(uid);
  }

  @Get("config")
  @Header("Cache-Control", "no-store, max-age=0")
  async getConfig(@Headers("x-user-id") userId?: string) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getConfig(uid);
  }

  @Post("config")
  @UseGuards(AdminMutationGuard)
  async setConfig(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: unknown,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.setConfig(uid, requireAdminConfigPatch(body));
  }

  @Post("content/:type/:id/visibility")
  async setContentVisibility(
    @Headers("x-user-id") userId: string | undefined,
    @Param("type") type: string,
    @Param("id") id: string,
    @Body() body: { hidden?: unknown },
  ) {
    const uid = enforceUserOrError(userId);
    const payload = requireBodyObject<{ hidden?: unknown }>(body);
    const hidden = requireAdminCommandBoolean(payload.hidden, "hidden");
    return this.adminService.setContentVisibility(uid, type, id, hidden);
  }

  @Get("community/posts")
  @Header("Cache-Control", "no-store, max-age=0")
  async listCommunityPosts(
    @Headers("x-user-id") userId: string | undefined,
    @Query()
    query: {
      scope?: string;
      q?: string;
      visibility?: string;
      limit?: string;
    },
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.listCommunityPosts(uid, query);
  }

  @Delete("community/posts/:id")
  async deleteCommunityPost(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.deleteCommunityPost(uid, id);
  }

  @Post("community/posts/:id/attachments/clear")
  async clearCommunityPostAttachments(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.clearCommunityPostAttachments(uid, id);
  }

  @Get("users")
  @Header("Cache-Control", "no-store, max-age=0")
  async listUsers(
    @Headers("x-user-id") userId: string | undefined,
    @Query()
    query: {
      q?: string;
      limit?: string;
      offset?: string;
      role?: string;
      status?: string;
      sort?: string;
      direction?: string;
    },
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.listUsers(uid, query);
  }

  @Post("users/:id/test-account")
  @Header("Cache-Control", "private, no-store")
  async setUserTestAccount(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.adminService.setUserTestAccount(enforceUserOrError(userId), id, body);
  }

  @Post("users/:id/role")
  async setUserRole(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
    @Body() body: { role?: unknown },
  ) {
    const uid = enforceUserOrError(userId);
    const payload = requireBodyObject<{ role?: unknown }>(body);
    return this.adminService.setUserRole(uid, id, payload.role);
  }

  @Post("users/:id/status")
  async setUserStatus(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
    @Body() body: UserStatusPayload,
  ) {
    const uid = enforceUserOrError(userId);
    const payload = requireBodyObject<UserStatusPayload>(body);
    return this.adminService.setUserStatus(
      uid,
      id,
      payload.status,
      payload.reason,
    );
  }

  @Delete("users/:id")
  async deleteUser(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
    @Body() body?: { reason?: unknown },
  ) {
    const uid = enforceUserOrError(userId);
    const payload = optionalBodyObject<{ reason?: unknown }>(body);
    return this.adminService.deleteUser(uid, id, payload.reason);
  }

  @Get("dashboard")
  @Header("Cache-Control", "no-store, max-age=0")
  async getDashboard(
    @Headers("x-user-id") userId?: string,
    @Query("days") daysValue?: string,
  ) {
    const uid = enforceUserOrError(userId);
    const days = normalizeDays(daysValue);
    return this.adminService.getDashboard(uid, days);
  }

  @Get("plans")
  @Header("Cache-Control", "no-store, max-age=0")
  async getPlans(@Headers("x-user-id") userId?: string) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getPlans(uid);
  }

  @Post("plans")
  @UseGuards(AdminMutationGuard)
  async upsertPlan(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: PlanPayload,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.upsertPlan(uid, requireBodyObject<PlanPayload>(body));
  }

  @Get("revenue")
  @Header("Cache-Control", "no-store, max-age=0")
  async getRevenue(
    @Headers("x-user-id") userId: string | undefined,
    @Query() query: RevenueQuery,
  ) {
    const uid = enforceUserOrError(userId);
    const days = normalizeDays(query.days);
    return this.adminService.getRevenue(uid, days, { status: query.status });
  }

  @Post("revenue/:id/status")
  @UseGuards(AdminMutationGuard)
  async setRevenueStatus(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string | undefined,
    @Body() body: RevenueStatusPayload,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.setRevenueStatus(
      uid,
      id ?? "",
      requireBodyObject<RevenueStatusPayload>(body),
    );
  }

  @Post("revenue/:id/settle")
  @UseGuards(AdminMutationGuard)
  async settleRevenue(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string | undefined,
    @Body() body?: RevenueSettlePayload,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.settleRevenueEvent(
      uid,
      id ?? "",
      optionalBodyObject<RevenueSettlePayload>(body),
    );
  }

  @Get("campaigns")
  @Header("Cache-Control", "no-store, max-age=0")
  async getCampaigns(
    @Headers("x-user-id") userId: string | undefined,
    @Query() query: CampaignQuery,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getCampaigns(uid, query);
  }

  @Post("campaigns")
  @UseGuards(AdminMutationGuard)
  async upsertCampaign(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: CampaignPayload,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.upsertCampaign(uid, requireBodyObject<CampaignPayload>(body));
  }

  @Delete("campaigns/:id")
  @UseGuards(AdminMutationGuard)
  async deleteCampaign(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.deleteCampaign(uid, id);
  }

  @Get("audit-logs")
  @Header("Cache-Control", "no-store, max-age=0")
  async getAuditLogs(
    @Headers("x-user-id") userId: string | undefined,
    @Query()
    query: {
      action?: string;
      adminId?: string;
      search?: string;
      limit?: string;
    },
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getAuditLogs(uid, query);
  }

  @Get("system/health")
  @Header("Cache-Control", "no-store, max-age=0")
  async getSystemHealth(
    @Headers("x-user-id") userId: string | undefined,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getSystemHealth(uid);
  }

  @Get("benchmark")
  @Header("Cache-Control", "no-store, max-age=0")
  @UseGuards(AdminMutationGuard)
  async getBenchmark(
    @Headers("x-user-id") userId: string | undefined,
    @Query("iterations") iterationsValue?: string,
    @Query("warmup") warmupValue?: string,
  ) {
    const uid = enforceUserOrError(userId);
    const { iterations, warmup } = normalizeAdminBenchmarkQuery(
      iterationsValue,
      warmupValue,
    );
    return this.adminService.getBenchmark(uid, iterations, warmup);
  }

  @Post("system/maintenance")
  @UseGuards(AdminMutationGuard)
  async setMaintenanceMode(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: { enabled?: unknown; message?: string },
  ) {
    const uid = enforceUserOrError(userId);
    const payload = requireBodyObject<{ enabled?: unknown; message?: string }>(body);
    const enabled = requireAdminCommandBoolean(payload.enabled, "enabled");
    return this.adminService.setMaintenanceMode(uid, enabled, payload.message);
  }

  @Get("users/:id/details")
  @Header("Cache-Control", "no-store, max-age=0")
  async getUserDetails(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getUserDetails(uid, id);
  }

  @Post("users/bulk-status")
  async bulkSetUserStatus(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: { userIds?: string[]; status?: unknown; reason?: string },
  ) {
    const uid = enforceUserOrError(userId);
    const payload = requireBodyObject<{ userIds?: string[]; status?: unknown; reason?: string }>(body);
    return this.adminService.bulkSetUserStatus(
      uid,
      payload.userIds ?? [],
      payload.status as never,
      payload.reason,
    );
  }

  @Get("users/export/csv")
  @Header("Cache-Control", "private, no-store, max-age=0")
  @Header("Pragma", "no-cache")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="members.csv"')
  @UseGuards(AdminMutationGuard)
  async exportUsersCsv(
    @Headers("x-user-id") userId: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const uid = enforceUserOrError(userId);
    return adminCsvResponse(response, await this.adminService.exportUsersCsv(uid), "members");
  }

  @Post("revenue/bulk-status")
  @UseGuards(AdminMutationGuard)
  async bulkSetRevenueStatus(
    @Headers("x-user-id") userId: string | undefined,
    @Body()
    body: { eventIds?: string[]; status?: unknown; note?: string },
  ) {
    const uid = enforceUserOrError(userId);
    const payload = requireBodyObject<{ eventIds?: string[]; status?: unknown; note?: string }>(body);
    return this.adminService.bulkSetRevenueStatus(
      uid,
      payload.eventIds ?? [],
      payload.status as never,
      payload.note,
    );
  }

  @Get("revenue/export/csv")
  @Header("Cache-Control", "private, no-store, max-age=0")
  @Header("Pragma", "no-cache")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="revenue_ledger.csv"')
  async exportRevenueCsv(
    @Headers("x-user-id") userId: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const uid = enforceUserOrError(userId);
    return adminCsvResponse(response, await this.adminService.exportRevenueCsv(uid), "revenue_ledger");
  }

  @Get("moderation/comments")
  @Header("Cache-Control", "no-store, max-age=0")
  async listModerationComments(
    @Headers("x-user-id") userId: string | undefined,
    @Query() query: { q?: string; limit?: string },
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.listModerationComments(uid, query);
  }

  @Get("moderation/reviews")
  @Header("Cache-Control", "no-store, max-age=0")
  async listModerationReviews(
    @Headers("x-user-id") userId: string | undefined,
    @Query() query: { q?: string; limit?: string },
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.listModerationReviews(uid, query);
  }

  @Get("moderation/banned-words")
  @Header("Cache-Control", "no-store, max-age=0")
  async getBannedWords(
    @Headers("x-user-id") userId: string | undefined,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getBannedWords(uid);
  }

  @Post("moderation/banned-words")
  async addBannedWord(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: { word?: string; category?: string },
  ) {
    const uid = enforceUserOrError(userId);
    const payload = requireBodyObject<{ word?: string; category?: string }>(body);
    return this.adminService.addBannedWord(
      uid,
      payload.word ?? "",
      payload.category,
    );
  }

  @Delete("moderation/banned-words/:id")
  async deleteBannedWord(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.deleteBannedWord(uid, id);
  }

  @Post("moderation/banned-words/test")
  async testBannedWords(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: { text?: string },
  ) {
    const uid = enforceUserOrError(userId);
    const payload = requireBodyObject<{ text?: string }>(body);
    return this.adminService.testBannedWords(uid, payload.text ?? "");
  }

  @Get("promos")
  @Header("Cache-Control", "no-store, max-age=0")
  async getPromos(@Headers("x-user-id") userId: string | undefined) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getPromos(uid);
  }

  @Post("promos")
  @UseGuards(AdminMutationGuard)
  async upsertPromo(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.upsertPromo(uid, requireBodyObject<Record<string, unknown>>(body));
  }

  @Post("promos/:id/toggle")
  @UseGuards(AdminMutationGuard)
  async togglePromo(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.togglePromo(uid, id);
  }

  @Delete("promos/:id")
  @UseGuards(AdminMutationGuard)
  async deletePromo(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.deletePromo(uid, id);
  }

  @Get("announcements")
  @Header("Cache-Control", "no-store, max-age=0")
  async getAnnouncements(
    @Headers("x-user-id") userId: string | undefined,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getAnnouncements(uid);
  }

  @Post("announcements")
  @UseGuards(AdminMutationGuard)
  async upsertAnnouncement(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.upsertAnnouncement(uid, requireBodyObject<Record<string, unknown>>(body));
  }

  @Post("announcements/:id/toggle")
  @UseGuards(AdminMutationGuard)
  async toggleAnnouncement(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.toggleAnnouncement(uid, id);
  }

  @Delete("announcements/:id")
  @UseGuards(AdminMutationGuard)
  async deleteAnnouncement(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.deleteAnnouncement(uid, id);
  }

  @Get("security/ip-rules")
  @Header("Cache-Control", "no-store, max-age=0")
  async getSecurityIpRules(
    @Headers("x-user-id") userId: string | undefined,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getSecurityIpRules(uid);
  }

  @Post("security/ip-rules")
  @UseGuards(AdminMutationGuard)
  async addSecurityIpRule(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: { ipAddress?: string; reason?: string },
  ) {
    const uid = enforceUserOrError(userId);
    const payload = requireBodyObject<{ ipAddress?: string; reason?: string }>(body);
    return this.adminService.addSecurityIpRule(
      uid,
      payload.ipAddress ?? "",
      payload.reason,
    );
  }

  @Delete("security/ip-rules/:id")
  @UseGuards(AdminMutationGuard)
  async deleteSecurityIpRule(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.deleteSecurityIpRule(uid, id);
  }

  @Get("reports")
  @Header("Cache-Control", "no-store, max-age=0")
  async getContentReports(
    @Headers("x-user-id") userId: string | undefined,
    @Query() query: { status?: string; limit?: string },
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getContentReports(uid, query);
  }

  @Post("reports/:id/resolve")
  async resolveContentReport(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
    @Body() body?: { action?: "resolve" | "dismiss"; note?: string },
  ) {
    const uid = enforceUserOrError(userId);
    const payload = optionalBodyObject<{ action?: "resolve" | "dismiss"; note?: string }>(body);
    return this.adminService.resolveContentReport(
      uid,
      id,
      payload.action ?? "resolve",
      payload.note,
    );
  }

  @Get("account-deletion-jobs")
  @Header("Cache-Control", "no-store, max-age=0")
  async getAccountDeletionJobs(@Headers("x-user-id") userId: string | undefined) {
    const uid = enforceUserOrError(userId);
    return this.adminService.getAccountDeletionJobs(uid);
  }

  @Post("account-deletion-jobs/:id/requeue")
  @UseGuards(AdminMutationGuard)
  async requeueAccountDeletionJob(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.requeueAccountDeletionJob(uid, id);
  }

  @Post("users/:id/revoke-sessions")
  @UseGuards(AdminMutationGuard)
  async revokeUserSessions(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.revokeUserSessions(uid, id);
  }

  @Post("system/revoke-sessions")
  @UseGuards(AdminMutationGuard)
  async revokeAllSessions(
    @Headers("x-user-id") userId: string | undefined,
  ) {
    const uid = enforceUserOrError(userId);
    return this.adminService.revokeAllSessions(uid);
  }
}

interface CampaignPayload {
  id?: unknown;
  creatorId?: unknown;
  titleId?: unknown;
  planId?: unknown;
  title?: unknown;
  description?: unknown;
  targetAmountCents?: unknown;
  raisedAmountCents?: unknown;
  isActive?: unknown;
  startsAt?: unknown;
  endsAt?: unknown;
}
