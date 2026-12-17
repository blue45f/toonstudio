import { createHash } from "node:crypto";

interface RateLimitRequest {
  readonly method?: string;
  readonly url?: string;
  readonly originalUrl?: string;
  readonly headers?: Record<string, string | string[] | undefined>;
  readonly socket?: { readonly remoteAddress?: string };
}

interface RateLimitResponse {
  status(code: number): RateLimitResponse;
  setHeader(name: string, value: string): void;
  json(body: unknown): void;
}

export interface ApiRateLimitOptions {
  readonly resolveClientIp?: (request: RateLimitRequest) => string;
  readonly now?: () => number;
  readonly maximumBuckets?: number;
}

const WINDOW_MS = 60_000;
const DEFAULT_MAXIMUM_BUCKETS = 20_000;

interface Bucket {
  count: number;
  expiresAt: number;
}

function policyFor(method: string, rawPathname: string): { group: string; limit: number } | null {
  // 라우팅이 대소문자를 가리지 않으므로 분류도 소문자·디코딩 기준으로 맞춘다.
  let pathname = rawPathname.toLowerCase();
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    // 깨진 인코딩은 원문 소문자로 분류한다.
  }
  const segments = pathname.split("/").filter(Boolean);
  // 상태 확인은 정확한 경로만 제외한다. health가 마지막 조각이라는 이유만으로
  // 제외하면 /api/health/live·ready가 일반 읽기 한도에 걸리고, 반대로
  // /community/posts/health 같은 일반 경로가 제외될 수 있다.
  const joined = segments.join("/");
  if (
    joined === "api/health"
    || joined === "api/health/live"
    || joined === "api/health/ready"
    || joined === "health"
    || joined === "health/live"
    || joined === "health/ready"
    || pathname.endsWith("/events/stream")
  ) {
    return null;
  }
  const write = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
  if (
    pathname.includes("/creator/review/")
    || pathname.includes("/handoff/guest-links")
    || pathname.includes("/version-shares")
    || pathname.includes("/pinned-review-shares") || pathname.includes("/public-reviews")
    || pathname.includes("/rights-certificate")
  ) {
    return { group: "guest-token", limit: write ? 30 : 120 };
  }
  if (pathname.includes("/studio-ecosystem/")) {
    return { group: "studio-ecosystem", limit: write ? 120 : 600 };
  }
  return { group: write ? "write" : "read", limit: write ? 600 : 1_800 };
}

/**
 * 프로세스 로컬 고정 윈도 속도 제한. 인증·고정 공유의 전용 제한을 대체하지 않고,
 * 그 밖의 표면이 무제한으로 두드려지는 것을 막는 하한이다. 다중 인스턴스에서는
 * 인스턴스마다 따로 세므로 정확한 전역 한도가 아니라 남용 완화로 본다.
 */
export function createApiRateLimitMiddleware(options: ApiRateLimitOptions = {}) {
  const buckets = new Map<string, Bucket>();
  const now = options.now ?? Date.now;
  const maximumBuckets = options.maximumBuckets ?? DEFAULT_MAXIMUM_BUCKETS;
  let nextSweepAt = 0;

  return (
    request: RateLimitRequest,
    response: RateLimitResponse,
    next: () => void,
  ): void => {
    const method = (request.method ?? "GET").toUpperCase();
    const rawPath = request.originalUrl ?? request.url ?? "/";
    const pathname = rawPath.split("?")[0] ?? "/";
    const policy = policyFor(method, pathname);
    if (!policy) {
      next();
      return;
    }
    const at = now();
    if (at >= nextSweepAt) {
      for (const [key, bucket] of buckets) {
        if (bucket.expiresAt <= at) buckets.delete(key);
      }
      nextSweepAt = at + WINDOW_MS;
    }
    const userId = request.headers?.["x-user-id"];
    const identity = typeof userId === "string" && userId
      ? `user:${userId}`
      : `ip:${options.resolveClientIp?.(request) ?? request.socket?.remoteAddress ?? "unknown"}`;
    const key = createHash("sha256")
      .update(`${policy.group}\u0000${identity}`, "utf8")
      .digest("hex");
    const bucket = buckets.get(key);
    if (bucket && bucket.expiresAt > at && bucket.count >= policy.limit) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.expiresAt - at) / 1000));
      response.setHeader("Retry-After", String(retryAfterSec));
      response.status(429).json({
        statusCode: 429,
        code: "rate_limited",
        message: "요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.",
      });
      return;
    }
    if (!bucket || bucket.expiresAt <= at) {
      if (buckets.size >= maximumBuckets && !buckets.has(key)) {
        // 활성 버킷을 밀어내 우회로를 만들지 않고 새 신원을 잠시 거절한다.
        response.setHeader("Retry-After", "60");
        response.status(429).json({
          statusCode: 429,
          code: "rate_limited",
          message: "요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.",
        });
        return;
      }
      buckets.set(key, { count: 1, expiresAt: at + WINDOW_MS });
    } else {
      bucket.count += 1;
    }
    next();
  };
}
