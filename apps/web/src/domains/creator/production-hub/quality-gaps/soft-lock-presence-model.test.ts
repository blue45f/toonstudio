import { describe, expect, it } from "vitest";

import {
  DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS,
  evaluateEditConflict,
  evaluateSoftLockRelease,
  evaluateSoftLockRequest,
  isSoftLockActive,
  prunePresence,
  softLockRemainingMs,
  summarizePresence,
  type PresenceEntry,
  type SoftLock,
  type SoftLockPresenceSettings,
} from "./soft-lock-presence-model";

const enabled: SoftLockPresenceSettings = {
  ...DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS,
  presenceEnabled: true,
  softLockEnabled: true,
};

const now = 1_000_000;

function lock(partial: Partial<SoftLock> = {}): SoftLock {
  return {
    resourceId: "cut-1",
    holderId: "user-a",
    holderName: "가람",
    acquiredAtMs: now - 1000,
    expiresAtMs: now + 60_000,
    ...partial,
  };
}

function presence(partial: Partial<PresenceEntry> & { userId: string }): PresenceEntry {
  return {
    displayName: partial.userId,
    resourceId: "cut-1",
    activity: "viewing",
    lastSeenAtMs: now,
    ...partial,
  };
}

describe("기본 설정은 꺼짐이다", () => {
  it("프레즌스와 소프트 락 모두 기본 꺼짐이다", () => {
    expect(DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS.presenceEnabled).toBe(false);
    expect(DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS.softLockEnabled).toBe(false);
  });

  it("꺼져 있으면 락을 만들지 않고 프레즌스도 비어 있다", () => {
    const decision = evaluateSoftLockRequest(null, {
      resourceId: "cut-1",
      userId: "user-b",
      userName: "나래",
      nowMs: now,
    });
    expect(decision.outcome).toBe("disabled");
    expect(decision.lock).toBeNull();

    const summary = summarizePresence(
      [presence({ userId: "user-a", activity: "editing" })],
      "cut-1",
      "user-b",
      now,
    );
    expect(summary.enabled).toBe(false);
    expect(summary.otherEditors).toHaveLength(0);
  });
});

describe("소프트 락 획득·만료·강제 해제", () => {
  it("락이 없거나 만료됐으면 획득하고, 본인 락은 갱신된다", () => {
    const granted = evaluateSoftLockRequest(
      null,
      { resourceId: "cut-1", userId: "user-b", userName: "나래", nowMs: now },
      enabled,
    );
    expect(granted.outcome).toBe("granted");
    expect(granted.lock?.expiresAtMs).toBe(now + enabled.lockTtlMs);

    const afterExpiry = evaluateSoftLockRequest(
      lock({ expiresAtMs: now - 1 }),
      { resourceId: "cut-1", userId: "user-b", userName: "나래", nowMs: now },
      enabled,
    );
    expect(afterExpiry.outcome).toBe("granted");

    const renewed = evaluateSoftLockRequest(
      lock(),
      { resourceId: "cut-1", userId: "user-a", userName: "가람", nowMs: now },
      enabled,
    );
    expect(renewed.outcome).toBe("renewed");
    expect(renewed.lock?.holderId).toBe("user-a");
    expect(renewed.lock?.acquiredAtMs).toBe(now - 1000);
  });

  it("다른 사람이 잡고 있으면 막히고 보유자를 알려 준다", () => {
    const decision = evaluateSoftLockRequest(
      lock(),
      { resourceId: "cut-1", userId: "user-b", userName: "나래", nowMs: now },
      enabled,
    );
    expect(decision.outcome).toBe("blocked-by-other");
    expect(decision.conflictingLock?.holderName).toBe("가람");
    expect(decision.detail.ko).toContain("{holderName}");
    expect(decision.detail.ko).not.toContain("가람");
    expect(decision.detailValues).toEqual({ holderName: "가람" });
  });

  it("강제 획득은 사유와 편집 역할이 모두 있어야 한다", () => {
    const noReason = evaluateSoftLockRequest(
      lock(),
      { resourceId: "cut-1", userId: "user-b", userName: "나래", nowMs: now, force: true, actorRole: "editor" },
      enabled,
    );
    expect(noReason.outcome).toBe("force-rejected");

    const viewer = evaluateSoftLockRequest(
      lock(),
      {
        resourceId: "cut-1",
        userId: "user-b",
        userName: "나래",
        nowMs: now,
        force: true,
        forceReason: "마감 임박",
        actorRole: "viewer",
      },
      enabled,
    );
    expect(viewer.outcome).toBe("force-rejected");

    const forced = evaluateSoftLockRequest(
      lock(),
      {
        resourceId: "cut-1",
        userId: "user-b",
        userName: "나래",
        nowMs: now,
        force: true,
        forceReason: "마감 임박",
        actorRole: "editor",
      },
      enabled,
    );
    expect(forced.outcome).toBe("granted-by-force");
    expect(forced.lock?.holderId).toBe("user-b");
    expect(forced.lock?.reason).toBe("마감 임박");
    expect(forced.conflictingLock?.holderId).toBe("user-a");
    expect(forced.detailValues).toEqual({ holderName: "가람", reason: "마감 임박" });
  });

  it("해제는 보유자 본인이 원칙이고 만료된 락은 이미 풀린 것으로 본다", () => {
    expect(evaluateSoftLockRelease(lock(), { userId: "user-a", nowMs: now }).outcome).toBe("released");
    expect(evaluateSoftLockRelease(lock(), { userId: "user-b", nowMs: now }).outcome).toBe("not-holder");
    expect(
      evaluateSoftLockRelease(lock({ expiresAtMs: now - 1 }), { userId: "user-b", nowMs: now }).outcome,
    ).toBe("already-expired");
    expect(
      evaluateSoftLockRelease(lock(), {
        userId: "user-b",
        nowMs: now,
        force: true,
        forceReason: "자리 비움",
        actorRole: "owner",
      }).outcome,
    ).toBe("released");
  });

  it("만료 판정과 남은 시간을 계산한다", () => {
    expect(isSoftLockActive(lock({ expiresAtMs: now + 1 }), now)).toBe(true);
    expect(isSoftLockActive(lock({ expiresAtMs: now }), now)).toBe(false);
    expect(softLockRemainingMs(lock({ expiresAtMs: now + 5000 }), now)).toBe(5000);
    expect(softLockRemainingMs(lock({ expiresAtMs: now - 5000 }), now)).toBe(0);
  });
});

describe("프레즌스와 충돌 경고", () => {
  it("오래된 신호를 걷어내고 같은 사람은 최신 신호만 남긴다", () => {
    const entries = [
      presence({ userId: "user-a", activity: "viewing", lastSeenAtMs: now - 10_000 }),
      presence({ userId: "user-a", activity: "editing", lastSeenAtMs: now }),
      presence({ userId: "user-c", activity: "editing", lastSeenAtMs: now - enabled.presenceStaleAfterMs - 1 }),
      presence({ userId: "user-b", activity: "editing" }),
    ];
    expect(prunePresence(entries, now, enabled)).toHaveLength(3);
    const summary = summarizePresence(entries, "cut-1", "user-b", now, enabled);
    expect(summary.otherEditors.map((entry) => entry.userId)).toEqual(["user-a"]);
    expect(summary.otherViewers).toHaveLength(0);
  });

  it("다른 사람이 편집 중이거나 락을 잡으면 warn, 보기만 하면 info다", () => {
    const warnByPresence = evaluateEditConflict({
      lock: null,
      presence: [presence({ userId: "user-a", displayName: "가람", activity: "editing" })],
      resourceId: "cut-1",
      currentUserId: "user-b",
      nowMs: now,
      settings: enabled,
    });
    expect(warnByPresence.level).toBe("warn");
    expect(warnByPresence.conflictingNames).toEqual(["가람"]);
    expect(warnByPresence.detailValues).toEqual({ names: "가람" });

    const warnByLock = evaluateEditConflict({
      lock: lock(),
      presence: [],
      resourceId: "cut-1",
      currentUserId: "user-b",
      nowMs: now,
      settings: enabled,
    });
    expect(warnByLock.level).toBe("warn");

    const info = evaluateEditConflict({
      lock: null,
      presence: [presence({ userId: "user-a", displayName: "가람", activity: "reviewing" })],
      resourceId: "cut-1",
      currentUserId: "user-b",
      nowMs: now,
      settings: enabled,
    });
    expect(info.level).toBe("info");
  });

  it("본인 락·만료된 락·꺼진 설정에서는 경고하지 않는다", () => {
    const own = evaluateEditConflict({
      lock: lock({ holderId: "user-b" }),
      presence: [presence({ userId: "user-b", activity: "editing" })],
      resourceId: "cut-1",
      currentUserId: "user-b",
      nowMs: now,
      settings: enabled,
    });
    expect(own.level).toBe("none");

    const disabled = evaluateEditConflict({
      lock: lock(),
      presence: [presence({ userId: "user-a", activity: "editing" })],
      resourceId: "cut-1",
      currentUserId: "user-b",
      nowMs: now,
    });
    expect(disabled.level).toBe("none");
  });
});

describe("soft-lock-presence-model 강제 해제 거부", () => {
  it("사유가 없거나 열람 역할이면 타인 락 강제 해제를 거부한다", () => {
    expect(
      evaluateSoftLockRelease(lock(), {
        userId: "user-b",
        nowMs: now,
        force: true,
        forceReason: "  ",
        actorRole: "owner",
      }).outcome,
    ).toBe("force-rejected");
    expect(
      evaluateSoftLockRelease(lock(), {
        userId: "user-b",
        nowMs: now,
        force: true,
        forceReason: "자리 비움",
        actorRole: "viewer",
      }).outcome,
    ).toBe("force-rejected");
  });
});
