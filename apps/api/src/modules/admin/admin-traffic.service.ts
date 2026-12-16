import { Inject, Injectable } from "@nestjs/common";

import { TRAFFIC_ANALYTICS_REPOSITORY, type TrafficAnalyticsRepository } from "../traffic-analytics/traffic-analytics.repository";
import { TRAFFIC_DEFAULT_RETENTION_DAYS } from "../traffic-analytics/traffic-analytics-model";
import { buildWebVitalsReport } from "../traffic-analytics/web-vitals-report";
import type { WebVitalsDeviceType } from "../traffic-analytics/web-vitals-model";

import { requireAdminUser } from "./admin-types";

const SUPPORTED_RANGES = [1, 7, 30, 90] as const;
const OVERVIEW_CACHE_MS = 10 * 60_000;
const WEB_VITALS_CACHE_MS = 5 * 60_000;
const PULSE_CACHE_MS = 15_000;
const MANUAL_REFRESH_COOLDOWN_MS = 60_000;

type WebVitalsReport = ReturnType<typeof buildWebVitalsReport>;
type OverviewCacheEntry = { expiresAt: number; fetchedAt: number; value: Record<string, unknown> };
type TimedCacheEntry<T> = { expiresAt: number; value: T };

function normalizeRangeDays(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 7;
  return SUPPORTED_RANGES.reduce((selected, candidate) =>
    Math.abs(candidate - parsed) < Math.abs(selected - parsed)
      ? candidate
      : selected,
  );
}

function bucketSeconds(days: number): number {
  if (days <= 1) return 60 * 60;
  if (days <= 7) return 6 * 60 * 60;
  return 24 * 60 * 60;
}

function retentionDays(): number {
  const parsed = Number(process.env.TRAFFIC_ANALYTICS_RETENTION_DAYS);
  if (!Number.isFinite(parsed)) return TRAFFIC_DEFAULT_RETENTION_DAYS;
  return Math.min(365, Math.max(7, Math.round(parsed)));
}

@Injectable()
export class AdminTrafficService {
  constructor(@Inject(TRAFFIC_ANALYTICS_REPOSITORY) private readonly repository: TrafficAnalyticsRepository) {}
  private readonly overviewCache = new Map<number, OverviewCacheEntry>();
  private readonly overviewRequests = new Map<number, Promise<Record<string, unknown>>>();
  private readonly webVitalsCache = new Map<string, TimedCacheEntry<WebVitalsReport>>();
  private readonly webVitalsRequests = new Map<string, Promise<WebVitalsReport>>();
  private pulseCache: TimedCacheEntry<Record<string, unknown>> | null = null;
  private pulseRequest: Promise<Record<string, unknown>> | null = null;

  async getOverview(userId: string, daysValue: unknown, forceRefresh = false) {
    await requireAdminUser(userId);

    const days = normalizeRangeDays(daysValue);
    const nowMs = Date.now();
    const cached = this.overviewCache.get(days);
    if (cached && cached.expiresAt > nowMs) {
      const insideCooldown = nowMs - cached.fetchedAt < MANUAL_REFRESH_COOLDOWN_MS;
      if (!forceRefresh || insideCooldown) return cached.value;
    }
    return this.coalesceOverview(days);
  }

  private coalesceOverview(days: number): Promise<Record<string, unknown>> {
    const existing = this.overviewRequests.get(days);
    if (existing) return existing;

    const request = this.queryOverview(days)
      .then((value) => {
        const fetchedAt = Date.now();
        this.overviewCache.set(days, { expiresAt: fetchedAt + OVERVIEW_CACHE_MS, fetchedAt, value });
        return value;
      })
      .finally(() => {
        if (this.overviewRequests.get(days) === request) this.overviewRequests.delete(days);
      });
    this.overviewRequests.set(days, request);
    return request;
  }

  private async queryOverview(days: number): Promise<Record<string, unknown>> {
    const now = new Date();
    const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1_000);
    return this.repository.overview({ start, now, days, bucketSeconds: bucketSeconds(days), retentionDays: retentionDays() });
  }

  /**
   * CWV 실측 대시보드 리포트 (G6). 현재 기간과 직전 동일 길이 기간의 필드
   * 샘플을 나란히 읽어 p75·등급·회귀 경보까지 한 번에 만든다. 경보는 리포트
   * 안의 `alerts`로 표면화된다 — 별도 알림 채널이 레포에 없어, 대시보드가
   * 경보의 정본 표면이다.
   */
  async getWebVitals(userId: string, daysValue: unknown, deviceType?: WebVitalsDeviceType) {
    await requireAdminUser(userId);

    const days = normalizeRangeDays(daysValue);
    const cacheKey = `${days}:${deviceType ?? "all"}`;
    const cached = this.webVitalsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    return this.coalesceWebVitals(cacheKey, days, deviceType);
  }

  private coalesceWebVitals(
    cacheKey: string,
    days: number,
    deviceType?: WebVitalsDeviceType,
  ): Promise<WebVitalsReport> {
    const existing = this.webVitalsRequests.get(cacheKey);
    if (existing) return existing;

    const request = this.queryWebVitals(days, deviceType)
      .then((value) => {
        this.webVitalsCache.set(cacheKey, { expiresAt: Date.now() + WEB_VITALS_CACHE_MS, value });
        return value;
      })
      .finally(() => {
        if (this.webVitalsRequests.get(cacheKey) === request) this.webVitalsRequests.delete(cacheKey);
      });
    this.webVitalsRequests.set(cacheKey, request);
    return request;
  }

  private async queryWebVitals(days: number, deviceType?: WebVitalsDeviceType): Promise<WebVitalsReport> {
    const now = new Date();
    const windowMs = days * 24 * 60 * 60 * 1_000;
    const currentStart = new Date(now.getTime() - windowMs);
    const previousStart = new Date(now.getTime() - windowMs * 2);
    const [currentSamples, previousSamples] = await Promise.all([
      this.repository.webVitalsSamples({ start: currentStart, end: now, deviceType }),
      this.repository.webVitalsSamples({ start: previousStart, end: currentStart, deviceType }),
    ]);
    return buildWebVitalsReport({
      currentSamples,
      previousSamples,
      generatedAt: now,
      windowDays: days,
      deviceType,
    });
  }

  async getPulse(userId: string) {
    await requireAdminUser(userId);

    if (this.pulseCache && this.pulseCache.expiresAt > Date.now()) {
      return this.pulseCache.value;
    }
    if (this.pulseRequest) return this.pulseRequest;

    const request = this.queryPulse()
      .then((value) => {
        this.pulseCache = { expiresAt: Date.now() + PULSE_CACHE_MS, value };
        return value;
      })
      .finally(() => {
        if (this.pulseRequest === request) this.pulseRequest = null;
      });
    this.pulseRequest = request;
    return request;
  }

  private async queryPulse(): Promise<Record<string, unknown>> {
    const now = new Date();
    const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1_000);
    const thirtyMinutesAgo = new Date(now.getTime() - 30 * 60 * 1_000);
    return this.repository.pulse({ fiveMinutesAgo, thirtyMinutesAgo, now });
  }
}
