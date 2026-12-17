/**
 * 알림 정책 — 순수 판정 모델.
 *
 * 알림을 심각도별로 즉시/묶음/조용히 등급에 나누고, 조용한 시간대(자정을
 * 넘는 구간 포함)와 심각도 예외를 판정한다. 실제 발송은 호출자 몫이고,
 * 이 모델은 "지금 보낼지, 묶어 둘지, 조용히 쌓아 둘지"만 정한다.
 *
 * 시간대는 사용자의 현지 시각 기준 "자정부터 지난 분"(0~1439)으로 받는다.
 * 시간대 변환은 호출자가 하고, 모델은 구간 판정만 한다.
 */
import type { BilingualLabel } from "../production-labels";

/** critical=작업이 막히는 수준 · high=빨리 봐야 함 · normal=일반 · low=참고용 */
export type NotificationSeverity = "critical" | "high" | "normal" | "low";

/** immediate=즉시 발송 · digest=묶어서 발송 · quiet=발송 없이 알림함에만 쌓음 */
export type NotificationTier = "immediate" | "digest" | "quiet";

export interface QuietHours {
  /** 시작 분(0~1439). 끝보다 크면 자정을 넘는 구간으로 본다. */
  readonly startMinuteOfDay: number;
  /** 끝 분(0~1439, 이 분부터는 조용한 시간이 아님). 시작과 같으면 빈 구간이다. */
  readonly endMinuteOfDay: number;
}

export interface NotificationPolicy {
  readonly tierBySeverity: Readonly<Record<NotificationSeverity, NotificationTier>>;
  /** 조용한 시간대. null이면 사용하지 않는다. */
  readonly quietHours: QuietHours | null;
  /** 조용한 시간대에도 즉시 발송을 허용하는 심각도 목록(예외). */
  readonly quietHoursBypassSeverities: readonly NotificationSeverity[];
  /** 묶음 발송 간격(ms). 가장 오래된 대기 알림이 이만큼 묵으면 보낸다. */
  readonly digestIntervalMs: number;
  /** 대기 알림이 이 개수에 닿으면 간격과 무관하게 묶음을 보낸다. */
  readonly digestMaxBatch: number;
}

/**
 * 기본 정책: 막히는 알림(critical·high)은 즉시, 일반은 묶음, 참고용은 조용히.
 * 조용한 시간대는 기본으로 켜지 않는다(사용자가 직접 정한다).
 * critical만 조용한 시간대 예외로 둔다.
 */
export const DEFAULT_NOTIFICATION_POLICY: NotificationPolicy = Object.freeze({
  tierBySeverity: Object.freeze({
    critical: "immediate",
    high: "immediate",
    normal: "digest",
    low: "quiet",
  }),
  quietHours: null,
  quietHoursBypassSeverities: Object.freeze(["critical"] as const),
  digestIntervalMs: 60 * 60 * 1000,
  digestMaxBatch: 10,
});

export const MINUTES_PER_DAY = 24 * 60;

export function isValidMinuteOfDay(minuteOfDay: number): boolean {
  return Number.isInteger(minuteOfDay) && minuteOfDay >= 0 && minuteOfDay < MINUTES_PER_DAY;
}

/** 시·분을 자정부터 지난 분으로 바꾼다. 범위를 벗어나면 null(지어내지 않음). */
export function minuteOfDayFromClock(hour: number, minute: number): number | null {
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

/**
 * 조용한 시간대 안인지 판정한다. 시작 분은 포함, 끝 분은 제외한다.
 * 시작 > 끝이면 자정을 넘는 구간(예: 22:00~08:00)으로 본다.
 * 시작 == 끝이면 빈 구간이라 항상 false다.
 */
export function isInQuietHours(minuteOfDay: number, quietHours: QuietHours | null): boolean {
  if (quietHours === null) return false;
  if (!isValidMinuteOfDay(minuteOfDay)) return false;
  const { startMinuteOfDay: start, endMinuteOfDay: end } = quietHours;
  if (!isValidMinuteOfDay(start) || !isValidMinuteOfDay(end)) return false;
  if (start === end) return false;
  if (start < end) return minuteOfDay >= start && minuteOfDay < end;
  return minuteOfDay >= start || minuteOfDay < end;
}

export interface NotificationPolicyIssue {
  readonly code: string;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

/** 정책 값 자체가 말이 되는지 검사한다. 잘못된 값은 판정에서 조용히 무시되지 않도록 여기서 드러낸다. */
export function validateNotificationPolicy(
  policy: NotificationPolicy,
): readonly NotificationPolicyIssue[] {
  const issues: NotificationPolicyIssue[] = [];
  if (policy.quietHours !== null) {
    if (!isValidMinuteOfDay(policy.quietHours.startMinuteOfDay) || !isValidMinuteOfDay(policy.quietHours.endMinuteOfDay)) {
      issues.push({
        code: "quiet-hours-invalid-minute",
        detail: { ko: "조용한 시간대의 시각이 올바르지 않아요.", en: "Quiet hours contain an invalid time." },
        detailValues: {},
      });
    } else if (policy.quietHours.startMinuteOfDay === policy.quietHours.endMinuteOfDay) {
      issues.push({
        code: "quiet-hours-empty",
        detail: {
          ko: "조용한 시간대의 시작과 끝이 같아 아무 시간도 조용해지지 않아요.",
          en: "Quiet hours start and end at the same time, so nothing is quiet.",
        },
        detailValues: {},
      });
    }
  }
  if (!Number.isFinite(policy.digestIntervalMs) || policy.digestIntervalMs <= 0) {
    issues.push({
      code: "digest-interval-invalid",
      detail: { ko: "묶음 발송 간격은 0보다 커야 해요.", en: "Digest interval must be greater than zero." },
      detailValues: {},
    });
  }
  if (!Number.isInteger(policy.digestMaxBatch) || policy.digestMaxBatch < 1) {
    issues.push({
      code: "digest-max-batch-invalid",
      detail: { ko: "묶음 최대 개수는 1 이상이어야 해요.", en: "Digest max batch must be at least 1." },
      detailValues: {},
    });
  }
  return issues;
}

// ---------------------------------------------------------------------------
// 단건 발송 판정
// ---------------------------------------------------------------------------

export interface NotificationEventInput {
  readonly severity: NotificationSeverity;
  /** 알림 종류(예: "review-request"). 묶음 요약에서 종류별로 센다. */
  readonly kind: string;
  readonly createdAtMs: number;
}

/**
 * send-now=지금 발송 · queue-digest=묶음 대기열에 넣음 ·
 * hold-quiet-hours=조용한 시간대가 끝날 때까지 보류 · inbox-only=알림함에만 쌓음
 */
export type NotificationAction = "send-now" | "queue-digest" | "hold-quiet-hours" | "inbox-only";

export interface NotificationDecision {
  readonly action: NotificationAction;
  readonly tier: NotificationTier;
  /** 조용한 시간대였지만 심각도 예외로 즉시 발송한 경우 true. */
  readonly bypassedQuietHours: boolean;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

/**
 * 알림 한 건의 발송 방식을 정한다.
 * - quiet 등급은 심각도와 무관하게 알림함에만 쌓는다(등급 설정이 예외보다 우선).
 * - immediate 등급은 조용한 시간대면 보류하되, 예외 심각도는 그대로 보낸다.
 * - digest 등급은 조용한 시간대 여부와 무관하게 대기열에 넣는다.
 *   실제 묶음 발송 시점은 shouldFlushDigest가 정한다.
 */
export function decideNotificationDelivery(
  event: NotificationEventInput,
  nowMinuteOfDay: number,
  policy: NotificationPolicy = DEFAULT_NOTIFICATION_POLICY,
): NotificationDecision {
  const tier = policy.tierBySeverity[event.severity];
  if (tier === "quiet") {
    return {
      action: "inbox-only",
      tier,
      bypassedQuietHours: false,
      detail: { ko: "조용히 등급이라 알림함에만 쌓아요.", en: "Quiet tier: stored in the inbox only." },
      detailValues: {},
    };
  }
  if (tier === "digest") {
    return {
      action: "queue-digest",
      tier,
      bypassedQuietHours: false,
      detail: { ko: "묶음 등급이라 다음 묶음 발송에 함께 보내요.", en: "Digest tier: sent with the next digest." },
      detailValues: {},
    };
  }
  if (isInQuietHours(nowMinuteOfDay, policy.quietHours)) {
    if (policy.quietHoursBypassSeverities.includes(event.severity)) {
      return {
        action: "send-now",
        tier,
        bypassedQuietHours: true,
        detail: {
          ko: "조용한 시간대지만 심각도 예외라 지금 보내요.",
          en: "Quiet hours, but this severity bypasses them, so it sends now.",
        },
        detailValues: {},
      };
    }
    return {
      action: "hold-quiet-hours",
      tier,
      bypassedQuietHours: false,
      detail: {
        ko: "조용한 시간대라 끝난 뒤에 보내요.",
        en: "Held until quiet hours end.",
      },
      detailValues: {},
    };
  }
  return {
    action: "send-now",
    tier,
    bypassedQuietHours: false,
    detail: { ko: "즉시 등급이라 지금 보내요.", en: "Immediate tier: sends now." },
    detailValues: {},
  };
}

// ---------------------------------------------------------------------------
// 묶음 발송 판정과 요약
// ---------------------------------------------------------------------------

export interface DigestFlushInput {
  /** 대기 중인 묶음 알림들. 비어 있으면 보내지 않는다. */
  readonly pending: readonly NotificationEventInput[];
  readonly nowMs: number;
  readonly nowMinuteOfDay: number;
}

export type DigestFlushReason =
  | "empty"
  | "batch-full"
  | "interval-elapsed"
  | "severity-bypass"
  | "quiet-hours"
  | "waiting";

export interface DigestFlushDecision {
  readonly flush: boolean;
  readonly reason: DigestFlushReason;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

/**
 * 묶음을 지금 보낼지 판정한다. 우선순위는 다음과 같다.
 * 1. 대기 없음 → 보내지 않음
 * 2. 조용한 시간대 → 예외 심각도(critical 등)가 섞였을 때만 보냄, 아니면 보류
 * 3. 최대 개수 도달 또는 가장 오래된 알림이 간격만큼 묵음 → 보냄
 * 4. 그 외 → 대기
 *
 * 심각도 예외는 조용한 시간대를 건너뛰는 규칙일 뿐이다. 조용한 시간대가
 * 아니면 예외 심각도가 섞여 있어도 묶음 간격·최대 개수를 그대로 따른다.
 */
export function shouldFlushDigest(
  input: DigestFlushInput,
  policy: NotificationPolicy = DEFAULT_NOTIFICATION_POLICY,
): DigestFlushDecision {
  if (input.pending.length === 0) {
    return {
      flush: false,
      reason: "empty",
      detail: { ko: "묶을 알림이 없어요.", en: "No notifications to digest." },
      detailValues: {},
    };
  }
  if (isInQuietHours(input.nowMinuteOfDay, policy.quietHours)) {
    const hasBypass = input.pending.some((event) =>
      policy.quietHoursBypassSeverities.includes(event.severity),
    );
    if (hasBypass) {
      return {
        flush: true,
        reason: "severity-bypass",
        detail: {
          ko: "조용한 시간대지만 심각도 예외 알림이 섞여 있어 묶음을 지금 보내요.",
          en: "Quiet hours, but a bypass-severity notification is pending, so the digest sends now.",
        },
        detailValues: {},
      };
    }
    return {
      flush: false,
      reason: "quiet-hours",
      detail: { ko: "조용한 시간대라 묶음 발송을 미뤄요.", en: "Digest held during quiet hours." },
      detailValues: {},
    };
  }
  if (input.pending.length >= policy.digestMaxBatch) {
    return {
      flush: true,
      reason: "batch-full",
      detail: { ko: "묶음 최대 개수에 닿아 지금 보내요.", en: "Digest batch is full, so it sends now." },
      detailValues: {},
    };
  }
  let oldestCreatedAtMs = Number.POSITIVE_INFINITY;
  for (const event of input.pending) {
    if (event.createdAtMs < oldestCreatedAtMs) oldestCreatedAtMs = event.createdAtMs;
  }
  if (input.nowMs - oldestCreatedAtMs >= policy.digestIntervalMs) {
    return {
      flush: true,
      reason: "interval-elapsed",
      detail: { ko: "묶음 발송 간격이 지나 지금 보내요.", en: "Digest interval elapsed, so it sends now." },
      detailValues: {},
    };
  }
  return {
    flush: false,
    reason: "waiting",
    detail: { ko: "아직 묶음 발송 시점이 아니에요.", en: "Not time to send the digest yet." },
    detailValues: {},
  };
}

export interface DigestSummary {
  readonly totalCount: number;
  readonly countBySeverity: Readonly<Record<NotificationSeverity, number>>;
  /** 종류별 개수. 등장 순서를 유지한다. */
  readonly countByKind: readonly { readonly kind: string; readonly count: number }[];
  /** 제목 문구 템플릿. 개수는 headlineValues로 따로 건넨다. */
  readonly headline: BilingualLabel;
  readonly headlineValues: Readonly<Record<string, string | number>>;
}

/** 묶음 알림의 요약(개수·심각도·종류별 분포와 제목 한 줄)을 만든다. */
export function summarizeDigest(pending: readonly NotificationEventInput[]): DigestSummary {
  const countBySeverity: Record<NotificationSeverity, number> = {
    critical: 0,
    high: 0,
    normal: 0,
    low: 0,
  };
  const kindOrder: string[] = [];
  const kindCounts = new Map<string, number>();
  for (const event of pending) {
    countBySeverity[event.severity] += 1;
    if (!kindCounts.has(event.kind)) kindOrder.push(event.kind);
    kindCounts.set(event.kind, (kindCounts.get(event.kind) ?? 0) + 1);
  }
  const urgentCount = countBySeverity.critical + countBySeverity.high;
  const headline: BilingualLabel =
    pending.length === 0
      ? { ko: "새 알림이 없어요.", en: "No new notifications." }
      : urgentCount > 0
        ? {
            ko: "새 알림 {totalCount}개, 그중 급한 알림 {urgentCount}개예요.",
            en: "{totalCount} new notification(s), {urgentCount} of them urgent.",
          }
        : {
            ko: "새 알림 {totalCount}개예요.",
            en: "{totalCount} new notification(s).",
          };
  const headlineValues: Readonly<Record<string, string | number>> =
    pending.length === 0
      ? {}
      : urgentCount > 0
        ? { totalCount: pending.length, urgentCount }
        : { totalCount: pending.length };
  return {
    totalCount: pending.length,
    countBySeverity,
    countByKind: kindOrder.map((kind) => ({ kind, count: kindCounts.get(kind) ?? 0 })),
    headline,
    headlineValues,
  };
}
