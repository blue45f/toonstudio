import { describe, expect, it } from "vitest";

import {
  DEFAULT_NOTIFICATION_POLICY,
  decideNotificationDelivery,
  isInQuietHours,
  minuteOfDayFromClock,
  shouldFlushDigest,
  summarizeDigest,
  validateNotificationPolicy,
  type NotificationEventInput,
  type NotificationPolicy,
} from "./notification-policy-model";

const quietNight: NotificationPolicy = {
  ...DEFAULT_NOTIFICATION_POLICY,
  quietHours: { startMinuteOfDay: 22 * 60, endMinuteOfDay: 8 * 60 },
};

function event(partial: Partial<NotificationEventInput> = {}): NotificationEventInput {
  return { severity: "normal", kind: "review-request", createdAtMs: 0, ...partial };
}

describe("조용한 시간대 판정(자정 넘김 포함)", () => {
  it("자정을 넘는 구간 22:00~08:00을 판정한다", () => {
    const quiet = { startMinuteOfDay: 22 * 60, endMinuteOfDay: 8 * 60 };
    expect(isInQuietHours(23 * 60, quiet)).toBe(true);
    expect(isInQuietHours(0, quiet)).toBe(true);
    expect(isInQuietHours(7 * 60 + 59, quiet)).toBe(true);
    expect(isInQuietHours(8 * 60, quiet)).toBe(false);
    expect(isInQuietHours(21 * 60 + 59, quiet)).toBe(false);
    expect(isInQuietHours(22 * 60, quiet)).toBe(true);
  });

  it("자정을 넘지 않는 구간과 빈 구간, 꺼진 설정을 판정한다", () => {
    const quiet = { startMinuteOfDay: 13 * 60, endMinuteOfDay: 14 * 60 };
    expect(isInQuietHours(13 * 60 + 30, quiet)).toBe(true);
    expect(isInQuietHours(14 * 60, quiet)).toBe(false);
    expect(isInQuietHours(13 * 60, { startMinuteOfDay: 13 * 60, endMinuteOfDay: 13 * 60 })).toBe(false);
    expect(isInQuietHours(13 * 60, null)).toBe(false);
    expect(isInQuietHours(24 * 60, quiet)).toBe(false);
  });

  it("시·분을 분 단위로 바꾸고 범위를 벗어나면 null이다", () => {
    expect(minuteOfDayFromClock(22, 30)).toBe(22 * 60 + 30);
    expect(minuteOfDayFromClock(24, 0)).toBeNull();
    expect(minuteOfDayFromClock(9, 60)).toBeNull();
  });
});

describe("알림 등급별 발송 판정", () => {
  it("기본 정책은 critical·high 즉시, normal 묶음, low 조용히다", () => {
    expect(DEFAULT_NOTIFICATION_POLICY.tierBySeverity).toEqual({
      critical: "immediate",
      high: "immediate",
      normal: "digest",
      low: "quiet",
    });
    expect(DEFAULT_NOTIFICATION_POLICY.quietHours).toBeNull();
    expect(decideNotificationDelivery(event({ severity: "high" }), 12 * 60).action).toBe("send-now");
    expect(decideNotificationDelivery(event({ severity: "normal" }), 12 * 60).action).toBe("queue-digest");
    expect(decideNotificationDelivery(event({ severity: "low" }), 12 * 60).action).toBe("inbox-only");
    expect(decideNotificationDelivery(event({ severity: "high" }), 12 * 60).detailValues).toEqual({});
  });

  it("조용한 시간대에는 즉시 등급을 보류하되 critical 예외는 보낸다", () => {
    const held = decideNotificationDelivery(event({ severity: "high" }), 23 * 60, quietNight);
    expect(held.action).toBe("hold-quiet-hours");
    expect(held.bypassedQuietHours).toBe(false);

    const bypassed = decideNotificationDelivery(event({ severity: "critical" }), 23 * 60, quietNight);
    expect(bypassed.action).toBe("send-now");
    expect(bypassed.bypassedQuietHours).toBe(true);

    const morning = decideNotificationDelivery(event({ severity: "high" }), 9 * 60, quietNight);
    expect(morning.action).toBe("send-now");
    expect(morning.bypassedQuietHours).toBe(false);
  });

  it("quiet 등급은 심각도 예외보다 우선해 알림함에만 쌓는다", () => {
    const policy: NotificationPolicy = {
      ...quietNight,
      tierBySeverity: { ...quietNight.tierBySeverity, critical: "quiet" },
    };
    expect(decideNotificationDelivery(event({ severity: "critical" }), 12 * 60, policy).action).toBe(
      "inbox-only",
    );
  });

  it("정책 값 오류를 드러낸다", () => {
    expect(validateNotificationPolicy(DEFAULT_NOTIFICATION_POLICY)).toHaveLength(0);
    const issues = validateNotificationPolicy({
      ...DEFAULT_NOTIFICATION_POLICY,
      quietHours: { startMinuteOfDay: 60, endMinuteOfDay: 60 },
      digestIntervalMs: 0,
      digestMaxBatch: 0,
    });
    expect(issues.map((issue) => issue.code)).toEqual([
      "quiet-hours-empty",
      "digest-interval-invalid",
      "digest-max-batch-invalid",
    ]);
  });
});

describe("묶음 발송 판정과 요약", () => {
  const interval = DEFAULT_NOTIFICATION_POLICY.digestIntervalMs;

  it("대기가 없으면 보내지 않고, 간격이 지나면 보낸다", () => {
    expect(shouldFlushDigest({ pending: [], nowMs: 0, nowMinuteOfDay: 12 * 60 }).reason).toBe("empty");
    const waiting = shouldFlushDigest({
      pending: [event({ createdAtMs: 1000 })],
      nowMs: 1000 + interval - 1,
      nowMinuteOfDay: 12 * 60,
    });
    expect(waiting.flush).toBe(false);
    expect(waiting.reason).toBe("waiting");
    const elapsed = shouldFlushDigest({
      pending: [event({ createdAtMs: 1000 })],
      nowMs: 1000 + interval,
      nowMinuteOfDay: 12 * 60,
    });
    expect(elapsed.flush).toBe(true);
    expect(elapsed.reason).toBe("interval-elapsed");
  });

  it("최대 개수에 닿으면 간격 전에도 보낸다", () => {
    const pending = Array.from({ length: DEFAULT_NOTIFICATION_POLICY.digestMaxBatch }, () => event());
    const decision = shouldFlushDigest({ pending, nowMs: 1, nowMinuteOfDay: 12 * 60 });
    expect(decision.flush).toBe(true);
    expect(decision.reason).toBe("batch-full");
  });

  it("조용한 시간대에는 묶음을 미루되 예외 심각도가 섞이면 보낸다", () => {
    const held = shouldFlushDigest(
      { pending: [event({ createdAtMs: 0 })], nowMs: interval * 2, nowMinuteOfDay: 23 * 60 },
      quietNight,
    );
    expect(held.flush).toBe(false);
    expect(held.reason).toBe("quiet-hours");

    const bypass = shouldFlushDigest(
      {
        pending: [event(), event({ severity: "critical", kind: "deploy-failed" })],
        nowMs: 1,
        nowMinuteOfDay: 23 * 60,
      },
      quietNight,
    );
    expect(bypass.flush).toBe(true);
    expect(bypass.reason).toBe("severity-bypass");
  });

  it("조용한 시간대가 아니면 심각도 예외만으로 묶음을 앞당겨 보내지 않는다", () => {
    const pending = [event({ severity: "critical", kind: "deploy-failed", createdAtMs: 1000 })];

    // 낮 시간에는 예외 심각도가 섞여 있어도 간격이 지날 때까지 기다린다.
    const waiting = shouldFlushDigest(
      { pending, nowMs: 1000 + interval - 1, nowMinuteOfDay: 12 * 60 },
      quietNight,
    );
    expect(waiting.flush).toBe(false);
    expect(waiting.reason).toBe("waiting");

    // 간격이 지나면 예외가 아니라 간격 경과를 이유로 보낸다.
    const elapsed = shouldFlushDigest(
      { pending, nowMs: 1000 + interval, nowMinuteOfDay: 12 * 60 },
      quietNight,
    );
    expect(elapsed.flush).toBe(true);
    expect(elapsed.reason).toBe("interval-elapsed");

    // 조용한 시간대를 아예 쓰지 않을 때도 마찬가지다.
    const noQuietHours = shouldFlushDigest(
      { pending, nowMs: 1001, nowMinuteOfDay: 23 * 60 },
      DEFAULT_NOTIFICATION_POLICY,
    );
    expect(noQuietHours.flush).toBe(false);
    expect(noQuietHours.reason).toBe("waiting");
  });

  it("묶음 요약을 심각도·종류별로 센다", () => {
    const summary = summarizeDigest([
      event({ severity: "high", kind: "review-request" }),
      event({ severity: "normal", kind: "comment" }),
      event({ severity: "normal", kind: "review-request" }),
    ]);
    expect(summary.totalCount).toBe(3);
    expect(summary.countBySeverity.high).toBe(1);
    expect(summary.countBySeverity.normal).toBe(2);
    expect(summary.countByKind).toEqual([
      { kind: "review-request", count: 2 },
      { kind: "comment", count: 1 },
    ]);
    expect(summary.headline.ko).toContain("{urgentCount}");
    expect(summary.headlineValues).toEqual({ totalCount: 3, urgentCount: 1 });
    expect(summarizeDigest([]).headline.ko).toContain("없어요");
    expect(summarizeDigest([]).headlineValues).toEqual({});
    expect(summarizeDigest([event()]).headlineValues).toEqual({ totalCount: 1 });
  });
});

describe("notification-policy-model 잘못된 시각·정책 값", () => {
  it("정수가 아닌 시·분은 분으로 바꾸지 않는다", () => {
    expect(minuteOfDayFromClock(22.5, 0)).toBeNull();
    expect(minuteOfDayFromClock(22, 30.5)).toBeNull();
    expect(minuteOfDayFromClock(Number.NaN, 0)).toBeNull();
  });

  it("조용한 시간 경계값 자체가 잘못되면 구간 안으로 판정하지 않는다", () => {
    expect(isInQuietHours(60, { startMinuteOfDay: -1, endMinuteOfDay: 120 })).toBe(false);
    expect(isInQuietHours(60, { startMinuteOfDay: 0, endMinuteOfDay: 1440 })).toBe(false);
    expect(
      validateNotificationPolicy({
        ...DEFAULT_NOTIFICATION_POLICY,
        quietHours: { startMinuteOfDay: 0, endMinuteOfDay: 1440 },
      }).map((issue) => issue.code),
    ).toContain("quiet-hours-invalid-minute");
  });

  it("무한한 묶음 간격은 정책 오류로 드러낸다", () => {
    expect(
      validateNotificationPolicy({
        ...DEFAULT_NOTIFICATION_POLICY,
        digestIntervalMs: Number.POSITIVE_INFINITY,
      }).map((issue) => issue.code),
    ).toContain("digest-interval-invalid");
  });
});
