import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Inject,
  Query,
} from "@nestjs/common";

import { AdminTrafficService } from "./admin-traffic.service";
import { parseWebVitalsDeviceType } from "../traffic-analytics/web-vitals-model";

function requireUserId(userId: string | undefined): string {
  if (!userId) throw new ForbiddenException("로그인이 필요해요.");
  return userId;
}

function isRefreshRequested(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true";
}

@Controller("admin/traffic")
export class AdminTrafficController {
  constructor(
    @Inject(AdminTrafficService)
    private readonly adminTrafficService: AdminTrafficService,
  ) {}

  @Get()
  @Header("Cache-Control", "private, no-store, max-age=0")
  async getOverview(
    @Headers("x-user-id") userId: string | undefined,
    @Query("days") days: string | undefined,
    @Query("refresh") refresh?: unknown,
  ) {
    return this.adminTrafficService.getOverview(
      requireUserId(userId),
      days,
      isRefreshRequested(refresh),
    );
  }

  @Get("web-vitals")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async getWebVitals(
    @Headers("x-user-id") userId: string | undefined,
    @Query("days") days: string | undefined,
    @Query("deviceType") deviceType?: unknown,
  ) {
    return this.adminTrafficService.getWebVitals(
      requireUserId(userId), days, parseWebVitalsDeviceType(deviceType),
    );
  }

  @Get("pulse")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async getPulse(@Headers("x-user-id") userId: string | undefined) {
    return this.adminTrafficService.getPulse(requireUserId(userId));
  }
}
