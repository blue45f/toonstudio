import { isCloudflareReferenceImageModel } from "./studio-ai-capabilities";

import type { StudioAiFreeProviderId } from "./studio-ai-provider";
import type { StudioAiUsageStatus } from "./studio-ai-usage";

/**
 * 키 없는 무료 이미지 생성(`POST /studio-ai/images`)의 일일 한도.
 *
 * 무료 풀의 이미지 제공자(Cloudflare Workers AI FLUX.1-schnell)는 계정 전체가 하루 10,000 Neurons를 나눠 쓰고,
 * 1024×1024 4스텝 한 장은 공식 단가로 약 58 Neurons다. 서비스 전체 기본 150장(약 8,700 Neurons)은 같은 할당을
 * 쓰는 텍스트 호출 몫을 남긴다. 할당이 먼저 바닥나면 제공자가 추론 전에 거절하고, 그 거절은 그대로 알린다.
 *
 * 판정 근거는 사용량 원장(task = 'image')이다. 원장이 이 작업을 기록할 수 없는 스키마(마이그레이션 0135 이전)면
 * 장수를 셀 수 없으므로 이미지 경로를 열지 않는다(fail-closed).
 *
 * 참조 이미지 생성(FLUX.2 klein)은 한 장에 FLUX.1-schnell의 약 두 배 Neurons를 쓰므로, 서비스 전체 예산에서는
 * 두 단위로 센다. 사용자 한도는 공정성을 위한 장수라 모델과 관계없이 한 장씩 센다.
 */
export interface StudioAiImageBudgetUsage {
  /** 원장이 이미지 작업 행을 받을 수 있는 스키마인지. */
  ledgerReady: boolean;
  userImages: number;
  /** 서비스 전체 예산 단위(일반 이미지 1, 참조 이미지 2). */
  globalUnits: number;
}

export interface StudioAiImageUsageRecord {
  userId: string;
  provider: StudioAiFreeProviderId;
  model: string;
  attemptCount: number;
  status: StudioAiUsageStatus;
  startedAt: Date;
  finishedAt: Date;
}

export interface StudioAiImageBudgetReserveInput {
  userId: string;
  provider: StudioAiFreeProviderId;
  model: string;
  requestUnits: number;
  limits: StudioAiImageLimits;
  startedAt: Date;
}

export type StudioAiImageBudgetDecision = "allowed" | "ledger_not_ready" | "user_limit" | "global_limit";

export interface StudioAiImageBudgetReservation {
  id: string;
  decision: "allowed";
  usageBefore: StudioAiImageBudgetUsage;
}

export interface StudioAiImageBudgetRejected {
  id: null;
  decision: Exclude<StudioAiImageBudgetDecision, "allowed">;
  usageBefore: StudioAiImageBudgetUsage;
}

export type StudioAiImageBudgetReserveResult =
  | StudioAiImageBudgetReservation
  | StudioAiImageBudgetRejected;

export interface StudioAiImageBudgetStore {
  todayUsage(userId: string): Promise<StudioAiImageBudgetUsage>;
  record(input: StudioAiImageUsageRecord): Promise<void>;
  reserve(input: StudioAiImageBudgetReserveInput): Promise<StudioAiImageBudgetReserveResult>;
  finalizeReservation(reservationId: string, input: StudioAiImageUsageRecord): Promise<void>;
  releaseReservation(reservationId: string): Promise<void>;
}

export const STUDIO_AI_IMAGE_BUDGET_STORE = Symbol("STUDIO_AI_IMAGE_BUDGET_STORE");

export interface StudioAiImageLimits {
  userDailyImages: number;
  globalDailyImages: number;
}

export const DEFAULT_STUDIO_AI_IMAGE_USER_DAILY_LIMIT = 10;
export const DEFAULT_STUDIO_AI_IMAGE_GLOBAL_DAILY_LIMIT = 150;
export const MAX_STUDIO_AI_IMAGE_USER_DAILY_LIMIT = 200;
export const MAX_STUDIO_AI_IMAGE_GLOBAL_DAILY_LIMIT = 5_000;

type EnvLike = Partial<Record<string, string | undefined>>;

function boundedPositiveInteger(raw: unknown, fallback: number, maximum: number): number {
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) return fallback;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, maximum);
}

export function resolveStudioAiImageLimits(env: EnvLike = process.env): StudioAiImageLimits {
  return {
    userDailyImages: boundedPositiveInteger(
      env.STUDIO_AI_IMAGE_USER_DAILY_LIMIT,
      DEFAULT_STUDIO_AI_IMAGE_USER_DAILY_LIMIT,
      MAX_STUDIO_AI_IMAGE_USER_DAILY_LIMIT,
    ),
    globalDailyImages: boundedPositiveInteger(
      env.STUDIO_AI_IMAGE_GLOBAL_DAILY_LIMIT,
      DEFAULT_STUDIO_AI_IMAGE_GLOBAL_DAILY_LIMIT,
      MAX_STUDIO_AI_IMAGE_GLOBAL_DAILY_LIMIT,
    ),
  };
}

/** 참조 이미지 생성 한 장이 서비스 전체 예산에서 차지하는 단위. */
export const STUDIO_AI_REFERENCE_IMAGE_BUDGET_UNITS = 2;

/** 원장 행의 모델로 서비스 전체 예산 단위를 정한다(Postgres 질의와 같은 규칙). */
export function studioAiImageBudgetUnits(model: string): number {
  return isCloudflareReferenceImageModel(model) ? STUDIO_AI_REFERENCE_IMAGE_BUDGET_UNITS : 1;
}

export function studioAiImageBudgetDecision(
  usage: StudioAiImageBudgetUsage,
  limits: StudioAiImageLimits,
  requestUnits = 1,
): StudioAiImageBudgetDecision {
  if (!usage.ledgerReady) return "ledger_not_ready";
  if (usage.userImages >= limits.userDailyImages) return "user_limit";
  if (usage.globalUnits + requestUnits > limits.globalDailyImages) return "global_limit";
  return "allowed";
}

/** 그림을 만들기 전에 확정 거절된 상태. 하루 장수에서 세지 않는다(Postgres 질의와 같은 목록). */
export const STUDIO_AI_IMAGE_UNCOUNTED_STATUSES: ReadonlySet<StudioAiUsageStatus> = new Set([
  "provider_rate_limited",
  "content_filtered",
]);

/** 테스트·단일 프로세스용 메모리 구현. 운영 배선은 Postgres 구현을 쓴다. */
export class InMemoryStudioAiImageBudgetStore implements StudioAiImageBudgetStore {
  readonly records: StudioAiImageUsageRecord[] = [];
  private readonly reservations = new Map<string, StudioAiImageUsageRecord>();
  private nextReservationId = 0;

  constructor(private readonly ledgerReady = true) {}

  private usageSnapshot(userId: string): StudioAiImageBudgetUsage {
    // 그림을 만들기 전에 확정 거절된 호출은 장수에서 세지 않는다(원장 질의와 같은 규칙).
    const counted = this.records.filter((record) => !STUDIO_AI_IMAGE_UNCOUNTED_STATUSES.has(record.status));
    return {
      ledgerReady: this.ledgerReady,
      userImages: counted.filter((record) => record.userId === userId).length,
      globalUnits: counted.reduce((sum, record) => sum + studioAiImageBudgetUnits(record.model), 0),
    };
  }

  async todayUsage(userId: string): Promise<StudioAiImageBudgetUsage> {
    return this.usageSnapshot(userId);
  }

  async record(input: StudioAiImageUsageRecord): Promise<void> {
    this.records.push(input);
  }

  async reserve(input: StudioAiImageBudgetReserveInput): Promise<StudioAiImageBudgetReserveResult> {
    const usageBefore = this.usageSnapshot(input.userId);
    const decision = studioAiImageBudgetDecision(usageBefore, input.limits, input.requestUnits);
    if (decision !== "allowed") {
      return { id: null, decision, usageBefore };
    }
    const id = `mem-image-${++this.nextReservationId}`;
    const placeholder: StudioAiImageUsageRecord = {
      userId: input.userId,
      provider: input.provider,
      model: input.model,
      attemptCount: 1,
      status: "network_error",
      startedAt: input.startedAt,
      finishedAt: input.startedAt,
    };
    this.records.push(placeholder);
    this.reservations.set(id, placeholder);
    return { id, decision: "allowed", usageBefore };
  }

  async finalizeReservation(reservationId: string, input: StudioAiImageUsageRecord): Promise<void> {
    const placeholder = this.reservations.get(reservationId);
    this.reservations.delete(reservationId);
    if (!placeholder) {
      this.records.push(input);
      return;
    }
    placeholder.provider = input.provider;
    placeholder.model = input.model;
    placeholder.attemptCount = input.attemptCount;
    placeholder.status = input.status;
    placeholder.startedAt = input.startedAt;
    placeholder.finishedAt = input.finishedAt;
  }

  async releaseReservation(reservationId: string): Promise<void> {
    const placeholder = this.reservations.get(reservationId);
    if (!placeholder) return;
    this.reservations.delete(reservationId);
    const index = this.records.indexOf(placeholder);
    if (index >= 0) this.records.splice(index, 1);
  }
}
