import type {
  AssetRequirement,
  ProductionRoleType,
  ProductionTask,
} from "@toonstudio/contracts/production";
import { parseProductionTimeMs } from "./production-model-primitives";

/** 부하 집계 창(일). 마감 지난 작업은 창과 무관하게 항상 포함한다. */
export const SHARED_RESOURCE_HORIZON_DAYS = 14;
/** 자원 달력이 없을 때 쓰는 기본 주간 용량(시간). */
export const SHARED_RESOURCE_DEFAULT_WEEKLY_CAPACITY_HOURS = 40;
/** 부하율이 이 값 이상이면 '여유 없음', 1을 넘으면 '과부하'. */
export const SHARED_RESOURCE_TIGHT_LOAD_RATIO = 0.85;
/** 라이선스 만료가 이 일수 이내면 경고한다. */
export const LICENSE_EXPIRY_WARNING_DAYS = 30;

export const CLOSED_TASK_STATUSES: ReadonlySet<ProductionTask["status"]> = new Set([
  "approved",
  "done",
  "cancelled",
  "out-of-scope",
]);

/** 아직 시작 전이라 다른 사람에게 넘길 수 있는 상태. 진행 중·검수 중은 제외한다. */
export const MOVABLE_TASK_STATUSES: ReadonlySet<ProductionTask["status"]> = new Set([
  "draft",
  "needs-input",
  "ready",
]);

// ---------------------------------------------------------------------------
// 우선순위 규칙 (명문화)
// ---------------------------------------------------------------------------

/**
 * 우선순위 점수 규칙 v1. 점수는 0~100으로 접고, 근거 코드를 함께 남겨
 * 화면이 "왜 이 작업이 먼저인지"를 그대로 설명할 수 있게 한다.
 *
 * - 마감 경과: +40 (가장 무겁다 — 이미 늦은 공유 작업은 다른 작품까지 늦춘다)
 * - 마감 48시간 이내: +30 / 7일 이내: +15
 * - 공정 단계: 워크플로 단계가 뒤일수록(게시 직전일수록) 단계당 비례해 최대 +15.
 *   프로필이 없으면 단계 점수는 0이고 stageKnown=false로 구분한다.
 * - 명시 우선순위: urgent +20 / high +10 / normal 0 / low −5 / 미지정 0
 * - 막힌 후행 작업: 이 작업을 기다리는 열린 후행 작업 1건당 +5, 최대 +15
 * - 작업 자체가 blocked 상태: +10 (공유 자원이 막혀 있으면 풀 전체가 멈춘다)
 */
export const SHARED_RESOURCE_PRIORITY_POLICY = Object.freeze({
  version: 1 as const,
  overduePoints: 40,
  dueWithin48hPoints: 30,
  dueWithin7dPoints: 15,
  maxStagePoints: 15,
  explicitPoints: Object.freeze({
    urgent: 20,
    high: 10,
    normal: 0,
    low: -5,
  }) as Readonly<Record<NonNullable<ProductionTask["priority"]>, number>>,
  downstreamBlockedPointsPerTask: 5,
  downstreamBlockedMaxPoints: 15,
  blockedTaskPoints: 10,
});

export type SharedPriorityBand = "P0" | "P1" | "P2" | "P3";

export const SHARED_PRIORITY_BAND_LABELS: Readonly<
  Record<SharedPriorityBand, { readonly ko: string; readonly en: string }>
> = Object.freeze({
  P0: { ko: "P0 · 즉시", en: "P0 · Now" },
  P1: { ko: "P1 · 우선", en: "P1 · High" },
  P2: { ko: "P2 · 보통", en: "P2 · Normal" },
  P3: { ko: "P3 · 여유", en: "P3 · Low" },
});

export type SharedPriorityReasonCode =
  | "overdue"
  | "due-within-48h"
  | "due-within-7d"
  | "late-stage"
  | "explicit-urgent"
  | "explicit-high"
  | "explicit-low"
  | "downstream-waiting"
  | "task-blocked";

export const SHARED_PRIORITY_REASON_LABELS: Readonly<
  Record<SharedPriorityReasonCode, { readonly ko: string; readonly en: string }>
> = Object.freeze({
  overdue: { ko: "마감 지남", en: "Overdue" },
  "due-within-48h": { ko: "마감 48시간 이내", en: "Due within 48h" },
  "due-within-7d": { ko: "마감 7일 이내", en: "Due within 7 days" },
  "late-stage": { ko: "후반 공정", en: "Late process stage" },
  "explicit-urgent": { ko: "긴급 지정", en: "Marked urgent" },
  "explicit-high": { ko: "높음 지정", en: "Marked high" },
  "explicit-low": { ko: "낮음 지정", en: "Marked low" },
  "downstream-waiting": { ko: "기다리는 후행 작업 있음", en: "Downstream work is waiting" },
  "task-blocked": { ko: "막힌 작업", en: "Blocked" },
});

export interface SharedPriorityScore {
  readonly score: number;
  readonly band: SharedPriorityBand;
  readonly reasons: readonly SharedPriorityReasonCode[];
  /** 워크플로 프로필이 없어 단계 점수를 매기지 못했으면 false. */
  readonly stageKnown: boolean;
}

function priorityBand(score: number): SharedPriorityBand {
  if (score >= 70) return "P0";
  if (score >= 45) return "P1";
  if (score >= 20) return "P2";
  return "P3";
}

export const HOUR_MS = 60 * 60 * 1000;

/**
 * 작업 하나의 우선순위를 채점한다. downstreamWaitingCount는 이 작업을
 * dependencyTaskIds에 넣고 아직 닫히지 않은 작업 수(호출자가 집계해 넘긴다).
 */
export function scoreSharedTaskPriority(input: {
  readonly task: ProductionTask;
  readonly workflowStepIndex: number | null;
  readonly workflowStepCount: number;
  readonly downstreamWaitingCount: number;
  readonly now: Date;
}): SharedPriorityScore {
  const policy = SHARED_RESOURCE_PRIORITY_POLICY;
  const { task, now } = input;
  const reasons: SharedPriorityReasonCode[] = [];
  let score = 0;

  const dueMs = parseProductionTimeMs(task.dueAt);
  const nowMs = now.getTime();
  if (dueMs !== null) {
    if (dueMs < nowMs && !CLOSED_TASK_STATUSES.has(task.status)) {
      score += policy.overduePoints;
      reasons.push("overdue");
    } else if (dueMs - nowMs <= 48 * HOUR_MS) {
      score += policy.dueWithin48hPoints;
      reasons.push("due-within-48h");
    } else if (dueMs - nowMs <= 7 * 24 * HOUR_MS) {
      score += policy.dueWithin7dPoints;
      reasons.push("due-within-7d");
    }
  }

  const stageKnown = input.workflowStepIndex !== null && input.workflowStepCount > 1;
  if (stageKnown && input.workflowStepIndex !== null) {
    const stagePoints = Math.round(
      (policy.maxStagePoints * input.workflowStepIndex) / (input.workflowStepCount - 1),
    );
    score += stagePoints;
    if (stagePoints >= 10) reasons.push("late-stage");
  }

  if (task.priority) {
    score += policy.explicitPoints[task.priority];
    if (task.priority === "urgent") reasons.push("explicit-urgent");
    if (task.priority === "high") reasons.push("explicit-high");
    if (task.priority === "low") reasons.push("explicit-low");
  }

  if (input.downstreamWaitingCount > 0) {
    score += Math.min(
      policy.downstreamBlockedMaxPoints,
      policy.downstreamBlockedPointsPerTask * input.downstreamWaitingCount,
    );
    reasons.push("downstream-waiting");
  }

  if (task.status === "blocked") {
    score += policy.blockedTaskPoints;
    reasons.push("task-blocked");
  }

  const clamped = Math.max(0, Math.min(100, score));
  return { score: clamped, band: priorityBand(clamped), reasons, stageKnown };
}

// ---------------------------------------------------------------------------
// 라이선스 메타데이터와 자동 검사
// ---------------------------------------------------------------------------

export type AssetLicenseUse =
  | "internal-production"
  | "cross-project-share"
  | "publication"
  | "merchandise"
  | "adaptation";

export const ASSET_LICENSE_USE_LABELS: Readonly<
  Record<AssetLicenseUse, { readonly ko: string; readonly en: string }>
> = Object.freeze({
  "internal-production": { ko: "작품 내부 제작", en: "Internal production" },
  "cross-project-share": { ko: "다른 작품과 공유", en: "Share across projects" },
  publication: { ko: "게시·출판", en: "Publication" },
  merchandise: { ko: "굿즈", en: "Merchandise" },
  adaptation: { ko: "영상화 등 2차 이용", en: "Adaptation" },
});

/**
 * 자산 메타데이터에 넣는 라이선스·사용 조건. StudioAsset.rights
 * (licenseId·attributionRequired·rightsConfirmed)와 RightsInterest의
 * 기간 개념을 배분 판정에 쓸 수 있는 형태로 모은 계약이다.
 * 모르는 값은 지어내지 않고 "unknown"으로 남긴다 — 검사가 그 값을 보고 판단한다.
 */
export interface AssetLicenseMetadata {
  readonly assetId: string;
  readonly title: string;
  /** 예: "CC0-1.0", "CC-BY-4.0", "CC-BY-NC-4.0", "proprietary". 모르면 "unknown". */
  readonly licenseId: string;
  readonly commercialUse: "allowed" | "forbidden" | "unknown";
  readonly redistribution: "allowed" | "forbidden" | "unknown";
  /** 사용할 수 있는 작품 id. null이면 작품 제한 없음. 빈 배열은 어느 작품도 불가. */
  readonly allowedProjectIds: readonly string[] | null;
  /** 허용 용도. null이면 용도 제한 없음(다른 조건이 판단한다). */
  readonly allowedUses: readonly AssetLicenseUse[] | null;
  readonly expiresAt: string | null;
  readonly attributionRequired: boolean | null;
  /** 권리 확인이 끝났는지. false면 어떤 배분도 차단한다. */
  readonly rightsConfirmed: boolean;
}

export interface AssetLicenseCheckContext {
  readonly projectId: string;
  readonly use: AssetLicenseUse;
  /** ToonStudio는 상업 운영 전제다. 비상업 맥락에서만 false로 넘긴다. */
  readonly commercialContext: boolean;
  readonly at: Date;
}

export type AssetLicenseIssueCode =
  | "metadata-missing"
  | "rights-unconfirmed"
  | "license-unknown"
  | "noncommercial-license"
  | "commercial-unknown"
  | "redistribution-forbidden"
  | "redistribution-unknown"
  | "project-not-licensed"
  | "use-not-licensed"
  | "license-expired"
  | "license-expiring-soon"
  | "attribution-required"
  | "attribution-unknown";

export interface AssetLicenseIssue {
  readonly code: AssetLicenseIssueCode;
  readonly severity: "blocker" | "warning";
  /** D4 구조화 방출: 표시 문구 대신 params만 싣는다. 해석은 표시 지점의 license 리졸버가 한다. */
  readonly params?: Readonly<Record<string, string>>;
}

export interface AssetLicenseCheckResult {
  readonly assetId: string;
  readonly title: string;
  readonly verdict: "allow" | "warn" | "block";
  readonly issues: readonly AssetLicenseIssue[];
}

/**
 * 사용·배분 시점의 라이선스 자동 검사. metadata가 null이면 차단이다
 * (메타데이터 없는 에셋은 공유·게시 배분 대상이 될 수 없다).
 * 차단 조건: 권리 미확인 / 비상업 라이선스의 상업 사용 / 재배포 금지인데
 * 공유하려 함 / 허용 작품 아님 / 허용 용도 아님 / 만료 / (공유·게시 용도에서)
 * 라이선스 자체를 모름. 경고: 만료 임박 / 출처표기 필요·불명 / 상업·재배포
 * 가능 여부가 불명인 채 내부 제작에만 쓰는 경우.
 */
export function checkAssetLicense(
  metadata: AssetLicenseMetadata | null,
  context: AssetLicenseCheckContext,
  fallback: { readonly assetId: string; readonly title: string },
): AssetLicenseCheckResult {
  const issues: AssetLicenseIssue[] = [];
  const block = (code: AssetLicenseIssueCode, params?: Readonly<Record<string, string>>) =>
    issues.push({ code, severity: "blocker", ...(params ? { params } : {}) });
  const warn = (code: AssetLicenseIssueCode, params?: Readonly<Record<string, string>>) =>
    issues.push({ code, severity: "warning", ...(params ? { params } : {}) });

  if (!metadata) {
    block("metadata-missing");
    return { assetId: fallback.assetId, title: fallback.title, verdict: "block", issues };
  }

  if (!metadata.rightsConfirmed) {
    block("rights-unconfirmed");
  }

  const licenseId = metadata.licenseId.trim();
  if (!licenseId || licenseId.toLowerCase() === "unknown") {
    if (context.use === "cross-project-share" || context.use === "publication") {
      block("license-unknown");
    } else {
      warn("license-unknown");
    }
  }

  if (context.commercialContext) {
    if (metadata.commercialUse === "forbidden") {
      block("noncommercial-license");
    } else if (metadata.commercialUse === "unknown") {
      warn("commercial-unknown");
    }
  }

  if (context.use === "cross-project-share") {
    if (metadata.redistribution === "forbidden") {
      block("redistribution-forbidden");
    } else if (metadata.redistribution === "unknown") {
      warn("redistribution-unknown");
    }
  }

  if (metadata.allowedProjectIds !== null && !metadata.allowedProjectIds.includes(context.projectId)) {
    block("project-not-licensed");
  }

  if (metadata.allowedUses !== null && !metadata.allowedUses.includes(context.use)) {
    // 용도는 라벨 문구가 아니라 용도 코드를 params로 싣는다 — 표시 지점이 용도 사전으로 해석한다.
    block("use-not-licensed", { usage: context.use });
  }

  const expiresMs = parseProductionTimeMs(metadata.expiresAt);
  if (expiresMs !== null) {
    const atMs = context.at.getTime();
    if (expiresMs <= atMs) {
      block("license-expired");
    } else if (expiresMs - atMs <= LICENSE_EXPIRY_WARNING_DAYS * 24 * HOUR_MS) {
      warn("license-expiring-soon", { days: String(LICENSE_EXPIRY_WARNING_DAYS) });
    }
  }

  if (metadata.attributionRequired === true) {
    warn("attribution-required");
  } else if (metadata.attributionRequired === null) {
    warn("attribution-unknown");
  }

  const verdict = issues.some((issue) => issue.severity === "blocker")
    ? "block"
    : issues.length > 0
      ? "warn"
      : "allow";
  return { assetId: metadata.assetId, title: metadata.title, verdict, issues };
}

/** 배분 요청 하나. 화면·서버가 "이 에셋을 이 작품에 이 용도로" 시도할 때 만든다. */
export interface AssetAllocationRequest {
  readonly assetId: string;
  readonly title: string;
  readonly projectId: string;
  readonly use: AssetLicenseUse;
}

export interface AssetAllocationDecision extends AssetLicenseCheckResult {
  readonly projectId: string;
  readonly use: AssetLicenseUse;
  /** verdict가 block이 아닌 경우에만 true. 경고는 사람이 확인하고 진행할 수 있다. */
  readonly allocatable: boolean;
}

/** 배분 시점 게이트: 요청 묶음을 한 번에 검사해 허용/차단을 가른다. */
export function evaluateAssetAllocations(input: {
  readonly licenses: readonly AssetLicenseMetadata[];
  readonly requests: readonly AssetAllocationRequest[];
  readonly commercialContext?: boolean;
  readonly at: Date;
}): readonly AssetAllocationDecision[] {
  const byId = new Map(input.licenses.map((license) => [license.assetId, license]));
  return input.requests.map((request) => {
    const result = checkAssetLicense(
      byId.get(request.assetId) ?? null,
      {
        projectId: request.projectId,
        use: request.use,
        commercialContext: input.commercialContext ?? true,
        at: input.at,
      },
      { assetId: request.assetId, title: request.title },
    );
    return {
      ...result,
      projectId: request.projectId,
      use: request.use,
      allocatable: result.verdict !== "block",
    };
  });
}

/**
 * AssetRequirement에서 배분 검사용 메타데이터를 잇는 어댑터.
 * 요구사항 자체에는 구조화된 라이선스가 없어, 등록된 메타데이터가 없으면
 * null을 돌려준다 — 검사가 metadata-missing 차단으로 정직하게 떨어진다.
 * sourcing이 "existing"(기존 에셋 재사용)이면 공유 용도로, 아니면 내부 제작으로 본다.
 */
export function licenseUseForRequirement(requirement: AssetRequirement): AssetLicenseUse {
  return requirement.sourcing === "existing" ? "cross-project-share" : "internal-production";
}

// ---------------------------------------------------------------------------
// 부하 통합 뷰 + 우선순위 큐 + 배분 제안
// ---------------------------------------------------------------------------

export interface SharedResourcePoolLoad {
  readonly roleType: ProductionRoleType;
  readonly memberPartyIds: readonly string[];
  readonly memberCount: number;
  /** 집계 창 안 열린 작업 수 (담당 유무 무관, 이 역할이 필요한 작업). */
  readonly openTaskCount: number;
  readonly loadHours: number;
  readonly capacityHours: number;
  readonly capacitySource: "calendar" | "default" | "mixed";
  readonly loadRatio: number;
  readonly state: "over" | "tight" | "ok" | "idle";
  readonly overdueCount: number;
  readonly unknownEstimateCount: number;
}

export interface SharedPersonLoad {
  readonly partyId: string;
  readonly displayName: string;
  readonly roleTypes: readonly ProductionRoleType[];
  readonly projectIds: readonly string[];
  readonly openTaskCount: number;
  readonly loadHours: number;
  readonly capacityHours: number;
  readonly capacitySource: "calendar" | "default";
  readonly loadRatio: number;
  readonly state: "over" | "tight" | "ok";
  readonly overdueCount: number;
}
