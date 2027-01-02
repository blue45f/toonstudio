import { BadRequestException } from "@nestjs/common";

export const TRAFFIC_PAGE_VIEW_PREFIX = "traffic:pv:";
export const TRAFFIC_SESSION_PREFIX = "traffic:ss:";
export const TRAFFIC_SESSION_UPPER_BOUND = "traffic:st:";
export const TRAFFIC_DEFAULT_RETENTION_DAYS = 90;
export const TRAFFIC_MAX_ENGAGED_SECONDS = 12 * 60 * 60;
export const TRAFFIC_SHARE_CHANNELS = [
  "native",
  "kakao",
  "naver",
  "line",
  "x",
  "facebook",
  "telegram",
  "email",
  "copy",
  "qr",
] as const;
export const TRAFFIC_SHARE_OUTCOMES = ["opened", "completed", "success", "cancelled", "failed"] as const;

export type TrafficShareChannel = (typeof TRAFFIC_SHARE_CHANNELS)[number];
export type TrafficSharePayloadOutcome = (typeof TRAFFIC_SHARE_OUTCOMES)[number];
export type TrafficShareStoredOutcome = "opened" | "completed" | "cancelled" | "failed";

const MAX_PATH_LENGTH = 320;
const MAX_REFERRER_LENGTH = 256;
const MAX_CAMPAIGN_TOKEN_LENGTH = 96;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9_-]{16,128}$/u;
const BOT_PATTERN =
  /\b(bot|crawler|spider|slurp|headlesschrome|lighthouse|pagespeed|facebookexternalhit|twitterbot|bingpreview|preview)\b/iu;
const SCREEN_CLASSES = new Set([
  "small",
  "medium",
  "desktop",
  "large",
  "unknown",
]);

export type TrafficPageViewPayload = {
  visitorId?: unknown;
  sessionId?: unknown;
  path?: unknown;
  referrer?: unknown;
  screenClass?: unknown;
  loadTimeMs?: unknown;
  utmSource?: unknown;
  utmMedium?: unknown;
  utmCampaign?: unknown;
};

export type TrafficHeartbeatPayload = {
  visitorId?: unknown;
  sessionId?: unknown;
  path?: unknown;
  engagedSeconds?: unknown;
};

export type TrafficSharePayload = {
  visitorId?: unknown;
  sessionId?: unknown;
  path?: unknown;
  sourcePath?: unknown;
  targetPath?: unknown;
  channel?: unknown;
  outcome?: unknown;
};

export type TrafficRequestContext = {
  userAgent?: string;
  host?: string;
  referer?: string;
  countryCode?: string;
  privacyOptOut?: boolean;
};

export type TrafficDeviceContext = {
  browser: string;
  os: string;
  deviceType: "desktop" | "mobile" | "tablet" | "other";
  isBot: boolean;
};

export function boundedTrafficInteger(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.round(parsed)));
}

function optionalToken(
  value: unknown,
  maximum = MAX_CAMPAIGN_TOKEN_LENGTH,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maximum);
}

export function normalizeTrafficCampaignToken(value: unknown): string | null {
  const raw = optionalToken(value);
  if (
    !raw
    || /@|%40|[?&=#]/iu.test(raw)
    || /(?:^|\D)\d{7,}(?:\D|$)/u.test(raw)
  ) {
    return null;
  }
  const token = raw.replace(/[^A-Za-z0-9._~:-]+/gu, "-");
  const normalized = token.replace(/^-+|-+$/gu, "");
  return normalized || null;
}

export function normalizeTrafficShareChannel(
  value: unknown,
): TrafficShareChannel {
  if (
    typeof value !== "string"
    || !TRAFFIC_SHARE_CHANNELS.includes(value as TrafficShareChannel)
  ) {
    throw new BadRequestException("공유 채널이 올바르지 않아요.");
  }
  return value as TrafficShareChannel;
}

export function normalizeTrafficShareOutcome(
  value: unknown,
): TrafficSharePayloadOutcome {
  if (
    typeof value !== "string"
    || !TRAFFIC_SHARE_OUTCOMES.includes(value as TrafficSharePayloadOutcome)
  ) {
    throw new BadRequestException("공유 결과가 올바르지 않아요.");
  }
  return value as TrafficSharePayloadOutcome;
}

export function normalizeTrafficScreenClass(value: unknown): string {
  if (typeof value !== "string") return "unknown";
  const normalized = value.trim().toLowerCase();
  return SCREEN_CLASSES.has(normalized) ? normalized : "unknown";
}

export function requireTrafficIdentifier(
  value: unknown,
  label: string,
): string {
  if (typeof value !== "string") {
    throw new BadRequestException(`${label}가 올바르지 않아요.`);
  }
  const normalized = value.trim();
  if (!IDENTIFIER_PATTERN.test(normalized)) {
    throw new BadRequestException(`${label}가 올바르지 않아요.`);
  }
  return normalized;
}

export function requireTrafficShareChannel(value: unknown): TrafficShareChannel {
  if (
    typeof value !== "string"
    || !TRAFFIC_SHARE_CHANNELS.includes(value as TrafficShareChannel)
  ) {
    throw new BadRequestException("공유 채널이 올바르지 않아요.");
  }
  return value as TrafficShareChannel;
}

export function requireTrafficShareOutcome(value: unknown): TrafficSharePayloadOutcome {
  return normalizeTrafficShareOutcome(value);
}

export function toStoredTrafficShareOutcome(value: TrafficSharePayloadOutcome): TrafficShareStoredOutcome {
  // 기존 API의 success는 현재 브라우저와 관리자 집계의 completed와 같은 의미다.
  return value === "success" ? "completed" : value;
}

export function normalizeTrafficSharePath(payload: TrafficSharePayload): string {
  const path = normalizeTrafficPath(payload.path ?? payload.sourcePath);
  if (payload.path !== undefined && payload.sourcePath !== undefined
    && path !== normalizeTrafficPath(payload.sourcePath)) {
    throw new BadRequestException("공유 페이지 경로가 서로 달라요.");
  }
  return path;
}

export function normalizeTrafficPath(value: unknown): string {
  if (typeof value !== "string") {
    throw new BadRequestException("페이지 경로가 필요해요.");
  }
  let pathname: string;
  try {
    pathname = new URL(value, "https://traffic.invalid").pathname;
  } catch {
    throw new BadRequestException("페이지 경로가 올바르지 않아요.");
  }
  const normalized = pathname.replace(/\/{2,}/gu, "/").slice(0, MAX_PATH_LENGTH);
  if (
    !normalized.startsWith("/")
    || normalized === "/api"
    || normalized.startsWith("/api/")
  ) {
    throw new BadRequestException("수집할 수 없는 페이지 경로예요.");
  }
  if (normalized === "/studio" || normalized.startsWith("/studio/")) {
    return "/studio/*";
  }
  if (/^\/u\/[^/]+$/u.test(normalized)) return "/u/:userId";
  if (/^\/create\/series\/[^/]+$/u.test(normalized)) {
    return "/create/series/:id";
  }
  if (
    normalized !== "/create/challenges"
    && /^\/create\/[^/]+$/u.test(normalized)
  ) {
    return "/create/:id";
  }
  // 허용 패턴 밖 경로도 식별자처럼 보이는 세그먼트(긴 토큰·UUID·숫자 ID)는
  // 원문으로 저장하지 않는다. 읽을 수 있는 슬러그는 집계 가치를 위해 남긴다.
  const masked = normalized
    .split("/")
    .map((segment) => (isIdentifierLikeSegment(segment) ? ":id" : segment))
    .join("/");
  return masked || "/";
}

function isIdentifierLikeSegment(segment: string): boolean {
  if (!segment) return false;
  if (/^\d+$/u.test(segment)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(segment)) return true;
  if (segment.length >= 24 && /^[A-Za-z0-9_-]+$/u.test(segment)) return true;
  return segment.length >= 16 && /[0-9]/u.test(segment) && /[A-Za-z]/u.test(segment)
    && !segment.includes("-");
}

export function isExcludedTrafficPath(path: string): boolean {
  return (
    path === "/admin"
    || path.startsWith("/admin/")
    || path === "/auth/callback"
    || path.startsWith("/auth/callback/")
  );
}

function normalizeHost(value: string | undefined): string | null {
  const normalized = value?.trim().toLowerCase().replace(/:\d+$/u, "") ?? "";
  return normalized || null;
}

export function normalizeTrafficReferrerHost(
  value: unknown,
  fallback: string | undefined,
  requestHost: string | undefined,
): string | null {
  const candidate =
    typeof value === "string" && value.trim() ? value.trim() : fallback?.trim();
  if (!candidate) return null;
  try {
    const hostname = new URL(candidate).hostname.toLowerCase();
    if (!hostname || hostname.length > MAX_REFERRER_LENGTH) return null;
    if (hostname === normalizeHost(requestHost)) return null;
    return hostname;
  } catch {
    return null;
  }
}

export function normalizeTrafficCountryCode(
  value: string | undefined,
): string | null {
  const normalized = value?.trim().toUpperCase() ?? "";
  return /^[A-Z]{2}$/u.test(normalized) ? normalized : null;
}

export function classifyTrafficDevice(
  userAgentValue: string | undefined,
): TrafficDeviceContext {
  const userAgent = userAgentValue ?? "";
  const lower = userAgent.toLowerCase();
  const isBot = BOT_PATTERN.test(userAgent);
  const isTablet = /ipad|tablet|kindle|silk|playbook/iu.test(userAgent);
  const isMobile =
    !isTablet
    && /mobi|iphone|ipod|android.*mobile|windows phone/iu.test(userAgent);

  let browser = "Other";
  if (lower.includes("edg/")) browser = "Edge";
  else if (lower.includes("opr/") || lower.includes("opera")) browser = "Opera";
  else if (lower.includes("samsungbrowser/")) browser = "Samsung Internet";
  else if (lower.includes("firefox/") || lower.includes("fxios/")) {
    browser = "Firefox";
  } else if (lower.includes("crios/") || lower.includes("chrome/")) {
    browser = "Chrome";
  } else if (lower.includes("safari/")) browser = "Safari";

  let os = "Other";
  if (/iphone|ipad|ipod/iu.test(userAgent)) os = "iOS";
  else if (/android/iu.test(userAgent)) os = "Android";
  else if (/windows/iu.test(userAgent)) os = "Windows";
  else if (/mac os x|macintosh/iu.test(userAgent)) os = "macOS";
  else if (/linux/iu.test(userAgent)) os = "Linux";

  return {
    browser,
    os,
    deviceType: isTablet ? "tablet" : isMobile ? "mobile" : "desktop",
    isBot,
  };
}

function isSearchReferrer(host: string): boolean {
  return /(google\.|bing\.com$|search\.naver\.com$|daum\.net$|yahoo\.|duckduckgo\.com$)/iu.test(
    host,
  );
}

function isSocialReferrer(host: string): boolean {
  return /(?:instagram|facebook|twitter|x|youtube|tiktok)\.com$|(?:t|x)\.co$|youtu\.be$|threads\.net$|linkedin\.com$/iu.test(
    host,
  );
}

export function classifyTrafficSource(input: {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  referrerHost: string | null;
}): {
  source: string;
  medium: string;
  campaign: string | null;
} {
  if (input.utmSource) {
    return {
      source: input.utmSource.toLowerCase(),
      medium: input.utmMedium?.toLowerCase() || "campaign",
      campaign: input.utmCampaign,
    };
  }
  if (!input.referrerHost) {
    return { source: "direct", medium: "none", campaign: null };
  }
  if (isSearchReferrer(input.referrerHost)) {
    return {
      source: input.referrerHost,
      medium: "organic",
      campaign: null,
    };
  }
  if (isSocialReferrer(input.referrerHost)) {
    return {
      source: input.referrerHost,
      medium: "social",
      campaign: null,
    };
  }
  return {
    source: input.referrerHost,
    medium: "referral",
    campaign: null,
  };
}

function sortableTimestamp(date: Date): string {
  return date.toISOString().replace(/\D/gu, "").slice(0, 17);
}

export function trafficPageViewRangeKey(date: Date): string {
  return `${TRAFFIC_PAGE_VIEW_PREFIX}${sortableTimestamp(date)}`;
}
