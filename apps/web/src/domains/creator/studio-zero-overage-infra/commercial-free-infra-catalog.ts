/**
 * 상업용 무료 분산 인프라 타입·허용목록 컴플라이언스 검증기·6-레인 API 분류기·Cloudflare 설정 감사기.
 *
 * - P1-9: `classifyBackendApiLane`은 `new URL` 정규화 전 `.`/`..`/`%2e`/`%2f`/`%5c`/`//`/`\\`/`\0`
 *   경로 탐색·인코딩 우회를 차단해 민감 경로가 공개 캐시 레인에 떨어지지 않게 한다.
 * - P2: `assertCommercialFreeInfraCompliance`는 카탈로그 ID allowlist 기반 Fail-Closed 검증으로 강화,
 *   `auditCloudflareEdgeConfig`는 `!(cap > 0 && cap <= 850)`을 `high` 심각도로 격상한다.
 */

import {
  BACKEND_API_SIX_LANES,
  COMMERCIAL_FREE_INFRA_CATALOG,
  COMMERCIAL_RESTRICTED_LICENSE_EXCLUSIONS,
  HONEST_ARCHITECTURE_BOUNDARIES,
  ONPOD_CREDIT_BURST_ONLY_WORKLOADS,
  ONPOD_CREDIT_POOL_RESERVE_KRW,
  ONPOD_MONTHLY_RECURRING_SPEND_KRW,
  RETIRED_INFRA_EXCLUSIONS,
} from "./commercial-free-infra-data";

export {
  BACKEND_API_SIX_LANES,
  COMMERCIAL_FREE_INFRA_CATALOG,
  COMMERCIAL_RESTRICTED_LICENSE_EXCLUSIONS,
  HONEST_ARCHITECTURE_BOUNDARIES,
  ONPOD_CREDIT_BURST_ONLY_WORKLOADS,
  ONPOD_CREDIT_POOL_RESERVE_KRW,
  ONPOD_MONTHLY_RECURRING_SPEND_KRW,
  RETIRED_INFRA_EXCLUSIONS,
};

export type InfraDeploymentState = "current" | "migration" | "target";

export type BillingSafetyTier =
  | "hard-cap-free"
  | "card-guarded-free"
  | "credit-burst-only";

export type BackendApiLaneId =
  | "public-read"
  | "large-asset"
  | "realtime"
  | "social"
  | "playground"
  | "core";

export type InfraLayerCategory =
  | "edge-static-cdn"
  | "distributed-compute"
  | "sharded-database"
  | "multi-storage-ring"
  | "realtime-transport"
  | "core-authority";

export interface CommercialFreeProviderEntry {
  readonly id: string;
  readonly name: string;
  readonly category: InfraLayerCategory;
  readonly billingSafetyTier: BillingSafetyTier;
  readonly coldStartAllowed: boolean;
  readonly licenseOrTerms: "commercial-safe-free" | "apache-2.0" | "mit" | "bsd-3";
  readonly state: InfraDeploymentState;
  readonly freeQuotaSummary: string;
  readonly hardGuardSummary: string;
  readonly roleKo: string;
  readonly lanes: readonly BackendApiLaneId[];
}

export interface OnpodCreditBurstWorkloadSpec {
  readonly id:
    | "blender-4k-cycles-batch"
    | "private-style-lora-finetune"
    | "ultra-res-depth-relight-batch";
  readonly titleKo: string;
  readonly whyLocalOrFreeInsufficientKo: string;
  readonly privacyRuleKo: string;
}

export interface BackendApiLaneSpec {
  readonly lane: BackendApiLaneId;
  readonly titleKo: string;
  readonly pathPrefixes: readonly string[];
  readonly primaryAuthority: string;
  readonly secondaryFreeLanes: readonly string[];
  readonly estimatedTrafficOffloadPercent: number;
  readonly targetLatencyMs: string;
  readonly consistencyRuleKo: string;
  readonly overageDefenseKo: string;
}

export interface HonestArchitectureBoundary {
  readonly id: string;
  readonly rejectedPattern: string;
  readonly reasonKo: string;
  readonly adoptedArchitecture: string;
  readonly verificationBasisKo: string;
}

export interface RetiredProviderExclusion {
  readonly id: string;
  readonly blockedTokens: readonly string[];
  readonly reasonKo: string;
}

export interface RestrictedLicenseExclusion {
  readonly id: string;
  readonly licenseTag: string;
  readonly blockedTokens: readonly string[];
  readonly reasonKo: string;
}

export interface ComplianceCheckResult {
  readonly compliant: boolean;
  readonly violations: readonly string[];
}

/** P2: 승인된 상업용 무료 카탈로그 공급자 ID allowlist. */
export const ALLOWED_COMMERCIAL_FREE_PROVIDER_IDS: ReadonlySet<string> = new Set(
  COMMERCIAL_FREE_INFRA_CATALOG.map((entry) => entry.id),
);

/**
 * 카탈로그 ID allowlist 기반 컴플라이언스 검증.
 * 퇴역·제한 라이선스 매칭 시 상세 사유를 보고하고, 미등록 미검증 공급자도 Fail-Closed 차단한다.
 */
export function assertCommercialFreeInfraCompliance(
  candidateProviderIds: readonly string[],
): ComplianceCheckResult {
  const violations: string[] = [];

  for (const raw of candidateProviderIds) {
    const normalized = raw.trim().toLowerCase();
    if (!normalized) {
      violations.push("빈 공급자 식별자는 허용하지 않습니다.");
      continue;
    }

    let matchedExplicitBlock = false;
    for (const retired of RETIRED_INFRA_EXCLUSIONS) {
      if (retired.blockedTokens.some((token) => normalized.includes(token))) {
        violations.push(`퇴역·종료 공급자 차단(${retired.id}): "${raw}" — ${retired.reasonKo}`);
        matchedExplicitBlock = true;
      }
    }
    for (const restricted of COMMERCIAL_RESTRICTED_LICENSE_EXCLUSIONS) {
      if (restricted.blockedTokens.some((token) => normalized.includes(token))) {
        violations.push(
          `상업 제한 라이선스 차단(${restricted.licenseTag}): "${raw}" — ${restricted.reasonKo}`,
        );
        matchedExplicitBlock = true;
      }
    }

    if (!matchedExplicitBlock && !ALLOWED_COMMERCIAL_FREE_PROVIDER_IDS.has(normalized)) {
      violations.push(
        `미검증 공급자 차단(allowlist 미등록): "${raw}" — COMMERCIAL_FREE_INFRA_CATALOG에 등재된 상업용 무료 공급자 ID만 허용합니다.`,
      );
    }
  }

  return {
    compliant: violations.length === 0,
    violations,
  };
}

const PUBLIC_READ_PATHS = new Set<string>([
  "/api/random",
  "/api/home",
  "/api/calendar",
  "/api/insights",
  "/api/ranking",
  "/api/explore",
  "/api/tags",
  "/api/authors",
  "/api/search",
  "/api/titles",
  "/api/kmas/book-webtoons",
  "/api/cover",
]);

const LARGE_ASSET_PREFIXES = [
  "/assets/3d",
  "/assets/virtual-studio",
  "/vrm",
  "/assets/studio/cc0-20260906",
  "/assets/studio/bundle-v2",
  "/brand/toonstudio-product-tour.mp4",
] as const;

const SUSPICIOUS_PATH_PATTERN = /(?:%2e|%2f|%5c|\\|\/\/|\0)/iu;

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function normalizeAndValidateLanePath(rawPathname: string): string | null {
  const withoutQuery = rawPathname.split(/[?#]/u, 1)[0] ?? "";
  if (!withoutQuery.startsWith("/")) return null;
  if (SUSPICIOUS_PATH_PATTERN.test(withoutQuery)) return null;

  const rawSegments = withoutQuery.split("/");
  if (rawSegments.some((segment) => segment === "." || segment === "..")) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(withoutQuery, "https://toonstudio.invalid");
  } catch {
    return null;
  }
  if (parsed.pathname !== withoutQuery) {
    return null;
  }
  return parsed.pathname;
}

/**
 * P1-9: 점 세그먼트(`.`,`..`), 인코딩 슬래시·점(`%2e`,`%2f`,`%5c`), 중복 슬래시(`//`) 포함 경로는
 * 공개·에셋 캐시 레인 진입을 차단하고 단일 코어 권위(`core`)로 Fail-Closed 라우팅한다.
 */
export function classifyBackendApiLane(
  pathname: string,
  method = "GET",
): BackendApiLaneSpec {
  const coreLane = BACKEND_API_SIX_LANES.find((entry) => entry.lane === "core") ?? BACKEND_API_SIX_LANES[5]!;
  const normalizedPath = normalizeAndValidateLanePath(pathname);
  if (normalizedPath === null) {
    return coreLane;
  }

  const upperMethod = method.toUpperCase();
  let lane: BackendApiLaneId = "core";
  if (
    LARGE_ASSET_PREFIXES.some((prefix) => matchesPrefix(normalizedPath, prefix))
    || /^\/assets\/(?:opencascade\.wasm-|ort-wasm-simd-threaded\.|tag2pix-)/u.test(normalizedPath)
  ) {
    lane = "large-asset";
  } else if (
    matchesPrefix(normalizedPath, "/socket.io")
    || matchesPrefix(normalizedPath, "/api/realtime")
    || matchesPrefix(normalizedPath, "/api/studio-live")
  ) {
    lane = "realtime";
  } else if (
    matchesPrefix(normalizedPath, "/api/community")
    || matchesPrefix(normalizedPath, "/api/reviews")
  ) {
    lane = "social";
  } else if (
    matchesPrefix(normalizedPath, "/api/fortune")
    || matchesPrefix(normalizedPath, "/api/play")
  ) {
    lane = "playground";
  } else if (
    (upperMethod === "GET" || upperMethod === "HEAD" || upperMethod === "OPTIONS")
    && (
      matchesPrefix(normalizedPath, "/data/api-read-model")
      || PUBLIC_READ_PATHS.has(normalizedPath)
      || matchesPrefix(normalizedPath, "/api/public")
      || matchesPrefix(normalizedPath, "/api/titles")
      || matchesPrefix(normalizedPath, "/api/authors")
    )
  ) {
    lane = "public-read";
  }

  return BACKEND_API_SIX_LANES.find((entry) => entry.lane === lane) ?? coreLane;
}

export interface CloudflareEdgeAuditInput {
  readonly runWorkerFirstPatterns: readonly string[];
  readonly staticWorkersDev: boolean;
  readonly realtimeWorkersDev: boolean;
  readonly cspConnectSrc: string;
  readonly r2ReadUsesCachesDefault: boolean;
  readonly realtimeUsesSqliteDurableObjects: boolean;
  readonly realtimeUsesWebSocketHibernation: boolean;
  readonly turnHardCapGiB: number | null;
}

export interface CloudflareAuditFinding {
  readonly code:
    | "HUMAN_PAGE_ROUTES_IN_RUN_WORKER_FIRST"
    | "LARGE_ASSETS_IN_RUN_WORKER_FIRST_WITHOUT_CUSTOM_DOMAIN"
    | "R2_WORKER_READ_MISSING_CACHES_DEFAULT"
    | "WORKERS_DEV_EXPOSED"
    | "RETIRED_PROVIDER_IN_CSP"
    | "TURN_HARD_CAP_UNCONFIGURED";
  readonly severity: "high" | "medium" | "info";
  readonly count: number;
  readonly summaryKo: string;
  readonly recommendationKo: string;
  readonly samplePatterns: readonly string[];
}

export interface CloudflareEdgeAuditReport {
  readonly totalRunWorkerFirstPatterns: number;
  readonly humanPageLeakPatterns: readonly string[];
  readonly largeAssetLeakPatterns: readonly string[];
  readonly retiredCspDomains: readonly string[];
  readonly doHibernationVerified: boolean;
  readonly findings: readonly CloudflareAuditFinding[];
}

export function auditCloudflareEdgeConfig(
  input: CloudflareEdgeAuditInput,
): CloudflareEdgeAuditReport {
  const humanPageLeakPatterns: string[] = [];
  const largeAssetLeakPatterns: string[] = [];

  for (const pattern of input.runWorkerFirstPatterns) {
    if (
      pattern === "/api"
      || pattern.startsWith("/api/")
      || pattern === "/socket.io"
      || pattern.startsWith("/socket.io/")
    ) {
      continue;
    }
    if (
      pattern.startsWith("/assets/")
      || pattern.startsWith("/vrm/")
      || pattern.startsWith("/brand/")
    ) {
      if (pattern !== "/assets/studio/bundle-v2/*") largeAssetLeakPatterns.push(pattern);
      continue;
    }
    humanPageLeakPatterns.push(pattern);
  }

  const retiredCspDomains: string[] = [];
  const lowerCsp = input.cspConnectSrc.toLowerCase();
  for (const retired of RETIRED_INFRA_EXCLUSIONS) {
    for (const token of retired.blockedTokens) {
      if (token.includes(".") && lowerCsp.includes(token)) retiredCspDomains.push(token);
    }
  }

  const findings: CloudflareAuditFinding[] = [];
  if (humanPageLeakPatterns.length > 0) {
    findings.push({
      code: "HUMAN_PAGE_ROUTES_IN_RUN_WORKER_FIRST",
      severity: "high",
      count: humanPageLeakPatterns.length,
      summaryKo: `일반 페이지 경로 ${humanPageLeakPatterns.length}개가 run_worker_first에 포함되어 사람 방문마다 Worker 100k/일 쿼터를 소모합니다.`,
      recommendationKo: "Cloudflare Zone Rules(http.user_agent 봇 필터)로 크롤러만 /api/og로 보내고 일반 페이지 경로를 run_worker_first에서 제거하세요.",
      samplePatterns: humanPageLeakPatterns.slice(0, 6),
    });
  }
  if (largeAssetLeakPatterns.length > 0) {
    findings.push({
      code: "LARGE_ASSETS_IN_RUN_WORKER_FIRST_WITHOUT_CUSTOM_DOMAIN",
      severity: "high",
      count: largeAssetLeakPatterns.length,
      summaryKo: `대형 정적·R2 에셋 패턴 ${largeAssetLeakPatterns.length}개가 Worker를 경유해 요청당 Worker 호출 + R2 Class B 읽기를 동시 소모합니다.`,
      recommendationKo: "toonspectrum-public-assets에 R2 Custom Domain(assets.toonstudio.cloud)과 Smart Tiered Cache(₩0)를 연결하고 sameOriginOnly(bundle-v2)만 Worker에 남기세요.",
      samplePatterns: largeAssetLeakPatterns.slice(0, 6),
    });
  }
  if (!input.r2ReadUsesCachesDefault) {
    findings.push({
      code: "R2_WORKER_READ_MISSING_CACHES_DEFAULT",
      severity: "medium",
      count: 1,
      summaryKo: "Worker R2 조회 경로에 caches.default 엣지 캐시 조회가 빠져 동일 파일 반복 요청마다 R2 Class B를 소비합니다.",
      recommendationKo: "sameOriginOnly 보호 경로(bundle-v2 등)에 caches.default 조회·저장을 추가하세요.",
      samplePatterns: ["/assets/studio/bundle-v2/*"],
    });
  }
  if (input.staticWorkersDev || input.realtimeWorkersDev) {
    const exposed: string[] = [];
    if (input.staticWorkersDev) exposed.push("toonspectrum-web (*.workers.dev)");
    if (input.realtimeWorkersDev) exposed.push("toonspectrum-realtime (*.workers.dev)");
    findings.push({
      code: "WORKERS_DEV_EXPOSED",
      severity: "medium",
      count: exposed.length,
      summaryKo: `workers_dev 활성화(${exposed.join(", ")})로 인해 커스텀 도메인 WAF·Cache Rules를 우회한 직접 호출이 가능합니다.`,
      recommendationKo: "커스텀 도메인 검증 완료 후 wrangler.jsonc에서 workers_dev: false로 닫으세요.",
      samplePatterns: exposed,
    });
  }
  if (retiredCspDomains.length > 0) {
    findings.push({
      code: "RETIRED_PROVIDER_IN_CSP",
      severity: "medium",
      count: retiredCspDomains.length,
      summaryKo: `CSP connect-src에 퇴역 공급자 도메인(${retiredCspDomains.join(", ")})이 남아 있습니다.`,
      recommendationKo: "COMMON_SECURITY_HEADERS의 CSP에서 퇴역 공급자 호스트를 제거하세요.",
      samplePatterns: retiredCspDomains,
    });
  }

  // P2: NaN, 0, 음수, null, 850 초과 모두 high 심각도로 탐지
  const cap = input.turnHardCapGiB;
  const validTurnCap = typeof cap === "number" && Number.isFinite(cap) && cap > 0 && cap <= 850;
  if (!validTurnCap) {
    findings.push({
      code: "TURN_HARD_CAP_UNCONFIGURED",
      severity: "high",
      count: 1,
      summaryKo: "TURN 무료 한도 하드캡이 유효한 양수 범위(0 < cap <= 850 GiB)로 설정되지 않아 $0.05/GB 초과 과금 위험이 있습니다.",
      recommendationKo: "STUN 전용 정책을 유지하거나 TURN 활성화 시 850 GiB 이하 Fail-Closed DO 원장 하드 차단을 필수 연결하세요.",
      samplePatterns: ["stun:stun.cloudflare.com:3478"],
    });
  }

  return {
    totalRunWorkerFirstPatterns: input.runWorkerFirstPatterns.length,
    humanPageLeakPatterns,
    largeAssetLeakPatterns,
    retiredCspDomains,
    doHibernationVerified:
      input.realtimeUsesSqliteDurableObjects && input.realtimeUsesWebSocketHibernation,
    findings,
  };
}
