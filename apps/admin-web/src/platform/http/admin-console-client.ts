import { useCallback, useEffect, useRef } from "react";

import { escapeCsvCell } from "../../shared/lib/csv";
import { getCurrentUiLocale } from "../../shared/lib/i18n";
import { cn } from "../../shared/lib/utils";
import { getAuthSessionRevision } from "../auth/admin-session";

import {
  AdminApiError,
  buildAdminHeaders,
  centsToWon,
  formatDate,
  formatNum,
  formatWon,
  wonToCents,
} from "./admin-api";
import { api, apiPath, HTTPError } from "./web-api";

export { AdminApiError, centsToWon, formatDate, formatNum, formatWon, wonToCents };
export type { AdminMe } from "@toonstudio/contracts/admin-me";

export const ADMIN_READ_TIMEOUT_MS = 30_000;
export const TRAFFIC_PULSE_REFRESH_MS = 15_000;
export const TRAFFIC_OVERVIEW_REFRESH_MS = 30 * 60_000;
export const TRAFFIC_MANUAL_REFRESH_COOLDOWN_MS = 60_000;
export const TRAFFIC_RANGE_DAYS = [1, 7, 30, 90] as const;

export type TrafficRangeDays = (typeof TRAFFIC_RANGE_DAYS)[number];
export const TRAFFIC_RANGE_LABEL_KEYS = {
  1: "admin.traffic.range1",
  7: "admin.traffic.range7",
  30: "admin.traffic.range30",
  90: "admin.traffic.range90",
} as const satisfies Record<TrafficRangeDays, string>;

export interface Plan {
  id: string;
  code: string;
  name: string;
  description: string;
  intervalDays: number;
  currency: string;
  priceCents: number;
  perks: string[];
  isActive: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface Campaign {
  id: string;
  creatorId: string;
  titleId: string | null;
  planId: string | null;
  title: string;
  description: string;
  targetAmountCents: number;
  raisedAmountCents: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  creatorName: string | null;
  creatorEmail: string | null;
  planName: string | null;
  planCode: string | null;
}

export type RevenueStatus = "pending" | "approved" | "paid" | "rejected" | "revoked";

export interface RevenueEvent {
  id: string;
  status: RevenueStatus;
  kind: string;
  amountCents: number;
  currency: string;
  planId: string | null;
  campaignId: string | null;
  payerId: string;
  recipientId: string;
  reviewNote: string | null;
  settledAt: string | null;
  createdAt: string;
}

export interface RevenueSummary {
  pendingAmountCents: number;
  approvedAmountCents: number;
  paidAmountCents: number;
  rejectedAmountCents: number;
  revokedAmountCents: number;
  pendingEvents: number;
  approvedEvents: number;
  paidEvents: number;
  rejectedEvents: number;
  revokedEvents: number;
  totalEvents: number;
}

export interface RevenueResponse {
  summary: RevenueSummary;
  plans: { planId: string | null; planName: string | null; events: number; amountCents: number }[];
  events: RevenueEvent[];
  generatedAt: string;
}

export interface AdminBenchmarkSample {
  name: string;
  status: "ok" | "partial" | "error";
  iterations: number;
  successCount: number;
  errorCount: number;
  errorRate: number;
  durationMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  stdDevMs: number;
  minMs: number;
  maxMs: number;
  sampleSize?: number;
  error?: string;
}

export interface AdminBenchmarkResult {
  generatedAt: string;
  metadata?: { iterations: number; sampleCount: number; warmup: boolean; totalDurationMs: number };
  samples: AdminBenchmarkSample[];
}

export type TrafficSeriesPoint = { bucket: string; pageViews: number; visitors: number; sessions?: number };
export type TrafficPulse = {
  generatedAt: string;
  windowMinutes: number;
  activeVisitors: number;
  activeSessions: number;
  pageViews5m: number;
  pageViews30m: number;
  latestAt: string | null;
  series: TrafficSeriesPoint[];
};
export type TrafficBreakdown = { label: string; pageViews: number; visitors: number };
export type TrafficSource = { source: string; medium: string; pageViews: number; visitors: number };
export type TrafficPage = {
  path: string;
  title: string | null;
  pageViews: number;
  visitors: number;
  sessions: number;
  averageLoadTimeMs: number | null;
};
export type TrafficRecent = {
  occurredAt: string;
  path: string;
  source: string;
  medium: string;
  countryCode: string | null;
  deviceType: string;
  browser: string;
};
export type TrafficShareChannel = {
  channel: string;
  attempts: number;
  opened: number;
  completed: number;
  failed: number;
  cancelled: number;
};
export type TrafficShareContent = { path: string; attempts: number; opened: number; completed: number };
export type TrafficOverview = {
  generatedAt: string;
  rangeDays: number;
  bucketSeconds: number;
  status: "live" | "empty";
  storageMode: string;
  retentionDays: number;
  privacy: {
    storesRawIp: boolean;
    storesQueryString: boolean;
    honorsBrowserPrivacySignals: boolean;
    adminPathsExcluded: boolean;
  };
  realtime: {
    windowMinutes: number;
    activeVisitors: number;
    activeSessions: number;
    pageViews5m: number;
    pageViews30m: number;
    latestAt: string | null;
  };
  totals: {
    pageViews: number;
    uniqueVisitors: number;
    sessions: number;
    returningVisitors: number;
    coverageStartAt: string | null;
    latestAt: string | null;
    averageLoadTimeMs: number | null;
  };
  engagement: {
    engagedSessions: number;
    bounceRate: number;
    averageEngagedSeconds: number;
    pageViewsPerSession: number;
  };
  sharing: {
    attempts: number;
    opened: number;
    completed: number;
    failed: number;
    cancelled: number;
    uniqueSharers: number;
    attributedPageViews: number;
    attributedVisitors: number;
    attributedSessions: number;
    channels: TrafficShareChannel[];
    topContent: TrafficShareContent[];
  };
  series: TrafficSeriesPoint[];
  realtimeSeries: TrafficSeriesPoint[];
  topPages: TrafficPage[];
  sources: TrafficSource[];
  devices: TrafficBreakdown[];
  browsers: TrafficBreakdown[];
  countries: TrafficBreakdown[];
  recent: TrafficRecent[];
};

export type AdminTrafficTranslator = (key: string) => string;

interface AdminReadResult { text: string; csvTruncated: boolean }

interface PendingAdminRead {
  controller: AbortController;
  promise: Promise<AdminReadResult>;
  subscribers: number;
}

const pendingReads = new Map<string, PendingAdminRead>();

export function invalidateAdminReads(): void {
  pendingReads.clear();
}

function cancelledRead(): DOMException {
  return new DOMException("관리자 조회가 취소됐어요.", "AbortError");
}

function createRead(key: string | null, request: (signal: AbortSignal) => Promise<Response>): PendingAdminRead {
  const controller = new AbortController();
  let onAbort: () => void = () => undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(controller.signal.reason ?? cancelledRead());
    controller.signal.addEventListener("abort", onAbort, { once: true });
  });
  const timer = globalThis.setTimeout(
    () => controller.abort(new DOMException("관리자 서버 응답 시간이 초과됐어요.", "TimeoutError")),
    ADMIN_READ_TIMEOUT_MS,
  );
  const responseText = Promise.resolve().then(async () => {
    controller.signal.throwIfAborted();
    const response = await request(controller.signal);
    const text = response.status === 204 ? "" : await response.text();
    controller.signal.throwIfAborted();
    return { text, csvTruncated: response.headers?.get("X-Admin-Csv-Truncated") === "true" };
  });
  const entry: PendingAdminRead = { controller, promise: Promise.race([responseText, aborted]), subscribers: 0 };
  entry.promise = entry.promise.finally(() => {
    globalThis.clearTimeout(timer);
    controller.signal.removeEventListener("abort", onAbort);
    if (key !== null && pendingReads.get(key) === entry) pendingReads.delete(key);
  });
  return entry;
}

function buildReadKey(path: string, uid: string, headers: Headers): string | null {
  if (typeof window === "undefined") return null;
  const sortedHeaders = Array.from(headers.entries()).sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([getAuthSessionRevision(), uid, path, sortedHeaders]);
}

function readAdminResponseDetails(
  path: string,
  uid: string,
  headers: Headers,
  callerSignal: AbortSignal | null | undefined,
  request: (signal: AbortSignal) => Promise<Response>,
): Promise<AdminReadResult> {
  callerSignal?.throwIfAborted();
  const revision = getAuthSessionRevision();
  const key = buildReadKey(path, uid, headers);
  const entry = (key !== null ? pendingReads.get(key) : undefined) ?? createRead(key, request);
  if (key !== null && !pendingReads.has(key)) pendingReads.set(key, entry);
  entry.subscribers += 1;
  return awaitSharedRead(entry, key, revision, callerSignal);
}

export function readAdminResponse(
  path: string,
  uid: string,
  headers: Headers,
  callerSignal: AbortSignal | null | undefined,
  request: (signal: AbortSignal) => Promise<Response>,
): Promise<string> {
  return readAdminResponseDetails(path, uid, headers, callerSignal, request).then((result) => result.text);
}

function awaitSharedRead(
  current: PendingAdminRead,
  key: string | null,
  revision: number,
  callerSignal: AbortSignal | null | undefined,
): Promise<AdminReadResult> {
  return new Promise<AdminReadResult>((resolve, reject) => {
    let finished = false;
    const finish = (): boolean => {
      if (finished) return false;
      finished = true;
      callerSignal?.removeEventListener("abort", onCallerAbort);
      current.subscribers -= 1;
      return true;
    };
    const onCallerAbort = () => {
      if (!finish()) return;
      reject(callerSignal?.reason ?? cancelledRead());
      if (current.subscribers === 0) {
        if (key !== null && pendingReads.get(key) === current) pendingReads.delete(key);
        current.controller.abort(cancelledRead());
      }
    };
    callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
    current.promise.then(
      (text) => finish() && (getAuthSessionRevision() !== revision ? reject(cancelledRead()) : resolve(text)),
      (error: unknown) => { if (finish()) reject(error); },
    );
  });
}

export function useAdminReadTask<Arguments extends unknown[]>(
  task: (signal: AbortSignal, ...args: Arguments) => Promise<void>,
): (...args: Arguments) => Promise<void> {
  const active = useRef<{ task: typeof task; controller: AbortController; promise: Promise<void> } | null>(null);

  useEffect(() => () => {
    if (active.current?.task !== task) return;
    active.current.controller.abort();
    active.current = null;
  }, [task]);

  return useCallback((...args: Arguments) => {
    const current = active.current;
    if (current?.task === task && !current.controller.signal.aborted) return current.promise;
    current?.controller.abort();
    const request = { task, controller: new AbortController(), promise: Promise.resolve() };
    request.promise = Promise.resolve()
      .then(async () => {
        if (!request.controller.signal.aborted) await task(request.controller.signal, ...args);
      })
      .finally(() => {
        if (active.current === request) active.current = null;
      });
    active.current = request;
    return request.promise;
  }, [task]);
}

export function startAdminVisiblePolling(
  task: () => void,
  intervalMs: number | null,
  refreshOnStart = true,
): () => void {
  let interval: ReturnType<typeof setInterval> | null = null;
  let pendingInitial = refreshOnStart;
  let wasVisible = document.visibilityState === "visible";
  const pause = () => {
    if (interval !== null) globalThis.clearInterval(interval);
    interval = null;
  };
  const resume = (refresh: boolean) => {
    if (refresh || pendingInitial) {
      pendingInitial = false;
      task();
    }
    if (intervalMs !== null && interval === null) {
      interval = globalThis.setInterval(() => {
        if (document.visibilityState === "visible") task();
      }, intervalMs);
    }
  };
  const onVisibility = () => {
    const visible = document.visibilityState === "visible";
    if (visible === wasVisible) return;
    wasVisible = visible;
    if (visible) resume(intervalMs !== null);
    else pause();
  };
  document.addEventListener("visibilitychange", onVisibility);
  if (wasVisible) resume(false);
  return () => {
    pause();
    document.removeEventListener("visibilitychange", onVisibility);
  };
}

function toAdminApiError(error: HTTPError): AdminApiError {
  let message = `요청 실패 (${error.response.status})`;
  const data = error.data as { error?: unknown; message?: unknown } | null | undefined;
  if (data && typeof data === "object") {
    if (typeof data.message === "string" && data.message.trim()) message = data.message.trim();
    else if (Array.isArray(data.message)) {
      const joined = data.message.filter((v): v is string => typeof v === "string" && Boolean(v.trim())).join("\n");
      if (joined) message = joined;
    } else if (typeof data.error === "string" && data.error.trim()) {
      message = data.error.trim();
    }
  }
  return new AdminApiError(error.response.status, message);
}

async function adminRaw(path: string, init?: RequestInit): Promise<Response> {
  try {
    const method = (init?.method ?? "GET").toUpperCase();
    return await api.raw(apiPath(`/api/admin${path}`), {
      method: method as never,
      cache: "no-store",
      body: init?.body as BodyInit | null | undefined,
      headers: buildAdminHeaders(init),
      signal: init?.signal ?? undefined,
      ...(method === "GET" ? { timeout: ADMIN_READ_TIMEOUT_MS, totalTimeout: ADMIN_READ_TIMEOUT_MS } : {}),
      retry: 0,
    });
  } catch (error) {
    if (error instanceof HTTPError) throw toAdminApiError(error);
    throw error;
  }
}

export async function adminFetchText(path: string, uid: string, init?: RequestInit): Promise<string> {
  if ((init?.method ?? "GET").toUpperCase() === "GET") {
    return readAdminResponse(apiPath(`/api/admin${path}`), uid, buildAdminHeaders(init), init?.signal,
      (signal) => adminRaw(path, { ...init, signal }));
  }
  try {
    const response = await adminRaw(path, init);
    return response.status === 204 ? "" : await response.text();
  } finally {
    if (init?.method?.toUpperCase() !== "HEAD") invalidateAdminReads();
  }
}

export async function adminFetchCsv(path: string, uid: string): Promise<{ csv: string; truncated: boolean }> {
  const result = await readAdminResponseDetails(apiPath(`/api/admin${path}`), uid, buildAdminHeaders(), undefined,
    (signal) => adminRaw(path, { signal }));
  return { csv: result.text, truncated: result.csvTruncated };
}

export async function adminFetch<T>(path: string, uid: string, init?: RequestInit): Promise<T> {
  const text = await adminFetchText(path, uid, init);
  if (!text.trim()) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AdminApiError(502, "서버 응답을 해석하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
}

export function downloadAdminFile(filename: string, content: BlobPart, type = "text/plain;charset=utf-8"): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  try {
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}

export function adminButtonClass(variant: "accent" | "ghost" | "danger" = "ghost"): string {
  return cn(
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors disabled:opacity-50",
    variant === "accent" && "bg-accent text-on-accent hover:bg-accent-2",
    variant === "ghost" && "border border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
    variant === "danger" && "border border-bad/40 text-bad hover:bg-bad/10",
  );
}

const REVENUE_KO = { markPaid: "지급 완료 처리" } as const;
const REVENUE_EN = { markPaid: "Mark paid" } as const;
export type AdminRevenueCopy = typeof REVENUE_KO;

export function getAdminRevenueCopy(locale: string): AdminRevenueCopy {
  return locale.toLowerCase().startsWith("ko") ? REVENUE_KO : (REVENUE_EN as unknown as AdminRevenueCopy);
}

export function formatTrafficDuration(seconds: number): string {
  const normalized = Math.max(0, Math.round(seconds));
  if (normalized < 60) return `${normalized}s`;
  const remainder = normalized % 60;
  return remainder ? `${Math.floor(normalized / 60)}m ${remainder}s` : `${Math.floor(normalized / 60)}m`;
}

export function formatTrafficMilliseconds(value: number | null | undefined): string {
  if (!value) return "—";
  return value < 1_000 ? `${Math.round(value)}ms` : `${(value / 1_000).toFixed(1)}s`;
}

function safeTrafficDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatTrafficDateTime(value: string | null | undefined, locale: string): string {
  const date = safeTrafficDate(value);
  return date
    ? new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(date)
    : "—";
}

export function formatTrafficRelativeTime(value: string | null | undefined, locale: string): string {
  const date = safeTrafficDate(value);
  if (!date) return "—";
  const deltaSeconds = Math.round((date.getTime() - Date.now()) / 1_000);
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (Math.abs(deltaSeconds) < 60) return formatter.format(deltaSeconds, "second");
  const minutes = Math.round(deltaSeconds / 60);
  return Math.abs(minutes) < 60 ? formatter.format(minutes, "minute") : formatter.format(Math.round(minutes / 60), "hour");
}

export function downloadTrafficOverviewCsv(data: TrafficOverview): void {
  const rows: string[][] = [
    ["section", "label", "pageViews", "visitors", "sessions", "extra"],
    ...data.topPages.map((i) => ["page", i.path, String(i.pageViews), String(i.visitors), String(i.sessions), i.title ?? ""]),
    ...data.sources.map((i) => ["source", `${i.source} / ${i.medium}`, String(i.pageViews), String(i.visitors), "", ""]),
    ...data.sharing.channels.map((i) => ["share-channel", i.channel, String(i.attempts), String(i.opened), String(i.completed), `failed=${i.failed};cancelled=${i.cancelled}`]),
    ...data.sharing.topContent.map((i) => ["share-content", i.path, String(i.attempts), String(i.opened), String(i.completed), ""]),
    ...data.devices.map((i) => ["device", i.label, String(i.pageViews), String(i.visitors), "", ""]),
    ...data.browsers.map((i) => ["browser", i.label, String(i.pageViews), String(i.visitors), "", ""]),
    ...data.countries.map((i) => ["country", i.label, String(i.pageViews), String(i.visitors), "", ""]),
  ];
  const csv = `\uFEFF${rows.map((row) => row.map((cell) => escapeCsvCell(cell, false)).join(",")).join("\n")}`;
  downloadAdminFile(`toonstudio-traffic-${data.rangeDays}d-${new Date().toISOString().slice(0, 10)}.csv`, csv, "text/csv;charset=utf-8");
}

export function formatCurrentWon(cents: number): string {
  return formatWon(cents, getCurrentUiLocale());
}
