import { describe, expect, it, vi } from "vitest";

import type { CommentTriageItem } from "./comment-triage-model";
import { DEFAULT_NOTIFICATION_POLICY } from "./notification-policy-model";
import { DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS } from "./soft-lock-presence-model";
import {
  QUALITY_TOOLS_STATE_STORAGE_KEY,
  QUALITY_TOOLS_STATE_VERSION,
  addCommentTriageItem,
  clearQualityToolsState,
  createDefaultQualityToolsState,
  createLocalStorageQualityToolsStorage,
  loadQualityToolsState,
  loadQualityToolsStateResult,
  parseQualityToolsState,
  parseQualityToolsStateWithReport,
  qualityToolsStateBackupStorageKey,
  qualityToolsStateStorageKey,
  removeCommentTriageItem,
  replaceCommentTriageItem,
  saveQualityToolsState,
  serializeQualityToolsState,
  setNotificationPolicy,
  setRememberedQuietHours,
  setSoftLockPresenceSettings,
  type QualityToolsState,
  type QualityToolsStorage,
} from "./quality-tools-state-model";

function item(partial: Partial<CommentTriageItem> & { id: string }): CommentTriageItem {
  return {
    authorId: "reviewer-1",
    severity: "fix-required",
    status: "untriaged",
    createdAt: "2026-12-17T10:00:00+09:00",
    ...partial,
  };
}

function fullState(): QualityToolsState {
  return {
    commentTriageItems: [
      item({ id: "c1", cutId: "cut-3", severity: "blocker", status: "accepted" }),
      item({
        id: "c2",
        status: "accepted",
        triagedBy: "creator",
        triagedAt: "2026-12-17T11:00:00+09:00",
        resolution: { resolvedBy: "creator", resolvedAt: "t2", note: "고침" },
        verification: { verifiedBy: "reviewer-1", verifiedAt: "t3" },
      }),
    ],
    notificationPolicy: {
      tierBySeverity: { critical: "immediate", high: "digest", normal: "digest", low: "quiet" },
      quietHours: { startMinuteOfDay: 22 * 60, endMinuteOfDay: 8 * 60 },
      quietHoursBypassSeverities: ["critical", "high"],
      digestIntervalMs: 30 * 60 * 1000,
      digestMaxBatch: 5,
    },
    softLockPresenceSettings: {
      presenceEnabled: true,
      softLockEnabled: true,
      lockTtlMs: 10 * 60 * 1000,
      presenceStaleAfterMs: 45 * 1000,
    },
    rememberedQuietHours: { startMinuteOfDay: 22 * 60, endMinuteOfDay: 8 * 60 },
  };
}

/** 저장 문자열을 손으로 조립할 때 쓰는 봉투. 깨진 값을 섞기 위해 unknown으로 받는다. */
function envelope(partial: Record<string, unknown>): string {
  return JSON.stringify({ version: QUALITY_TOOLS_STATE_VERSION, ...partial });
}

function createMemoryStorage(): QualityToolsStorage & { readonly entries: Map<string, string> } {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
}

describe("quality-tools-state-model 기본값", () => {
  it("댓글 없음·기본 알림 정책·소프트 락 꺼짐으로 시작한다", () => {
    const state = createDefaultQualityToolsState();
    expect(state.commentTriageItems).toEqual([]);
    expect(state.notificationPolicy).toEqual(DEFAULT_NOTIFICATION_POLICY);
    expect(state.softLockPresenceSettings).toEqual(DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS);
    expect(state.softLockPresenceSettings.presenceEnabled).toBe(false);
    expect(state.softLockPresenceSettings.softLockEnabled).toBe(false);
  });

  it("호출마다 새 객체를 돌려줘 기본값 상수가 오염되지 않는다", () => {
    const first = createDefaultQualityToolsState();
    const second = createDefaultQualityToolsState();
    expect(first.notificationPolicy).not.toBe(second.notificationPolicy);
    expect(first.notificationPolicy.tierBySeverity).not.toBe(
      second.notificationPolicy.tierBySeverity,
    );
    expect(first.softLockPresenceSettings).not.toBe(second.softLockPresenceSettings);
  });
});

describe("quality-tools-state-model 직렬화", () => {
  it("버전 봉투를 포함해 왕복한다", () => {
    const state = fullState();
    const raw = serializeQualityToolsState(state);
    expect(JSON.parse(raw).version).toBe(QUALITY_TOOLS_STATE_VERSION);
    expect(parseQualityToolsState(raw)).toEqual(state);
  });

  it("기본 상태도 왕복한다", () => {
    const state = createDefaultQualityToolsState();
    expect(parseQualityToolsState(serializeQualityToolsState(state))).toEqual(state);
  });

  it("꺼진 조용한 시간의 기억 구간도 저장해 새로고침 뒤에 남긴다", () => {
    const state: QualityToolsState = {
      ...createDefaultQualityToolsState(),
      rememberedQuietHours: { startMinuteOfDay: 23 * 60 + 30, endMinuteOfDay: 7 * 60 + 15 },
    };
    const raw = serializeQualityToolsState(state);
    expect(JSON.parse(raw).rememberedQuietHours).toEqual({
      startMinuteOfDay: 1410,
      endMinuteOfDay: 435,
    });
    const parsed = parseQualityToolsState(raw);
    expect(parsed).toEqual(state);
    expect(parsed?.notificationPolicy.quietHours).toBeNull();
    expect(parsed?.rememberedQuietHours).toEqual(state.rememberedQuietHours);
  });

  it("기억 구간이 없던 기존 v1 파일도 나머지 상태를 그대로 읽는다", () => {
    const state = fullState();
    const legacy = JSON.stringify({
      version: QUALITY_TOOLS_STATE_VERSION,
      commentTriageItems: state.commentTriageItems,
      notificationPolicy: state.notificationPolicy,
      softLockPresenceSettings: state.softLockPresenceSettings,
    });
    const parsed = parseQualityToolsState(legacy);
    expect(parsed?.commentTriageItems).toEqual(state.commentTriageItems);
    expect(parsed?.notificationPolicy).toEqual(state.notificationPolicy);
    expect(parsed?.softLockPresenceSettings).toEqual(state.softLockPresenceSettings);
    expect(parsed?.rememberedQuietHours).toBeUndefined();
    // 기억 구간이 없으면 저장 파일에도 필드를 만들지 않는다.
    expect(JSON.parse(serializeQualityToolsState(createDefaultQualityToolsState()))).not.toHaveProperty(
      "rememberedQuietHours",
    );
  });

  it("기억 구간이 깨졌으면 그 필드만 버리고 나머지는 살린다", () => {
    const rememberedWith = (rememberedQuietHours: unknown) =>
      parseQualityToolsState(envelope({ rememberedQuietHours }));
    expect(
      rememberedWith({ startMinuteOfDay: 600, endMinuteOfDay: 600 })?.rememberedQuietHours,
    ).toBeUndefined();
    expect(
      rememberedWith({ startMinuteOfDay: 1440, endMinuteOfDay: 480 })?.rememberedQuietHours,
    ).toBeUndefined();
    expect(rememberedWith("23:30")?.rememberedQuietHours).toBeUndefined();
    expect(rememberedWith(null)?.rememberedQuietHours).toBeUndefined();
    expect(
      rememberedWith({ startMinuteOfDay: 1410, endMinuteOfDay: 435 })?.rememberedQuietHours,
    ).toEqual({
      startMinuteOfDay: 1410,
      endMinuteOfDay: 435,
    });
  });

  it("댓글 제목을 왕복하고, 제목 없는 옛 항목도 그대로 읽는다", () => {
    const state: QualityToolsState = {
      ...createDefaultQualityToolsState(),
      commentTriageItems: [
        item({ id: "titled", title: "말풍선 위치 확인" }),
        item({ id: "legacy" }),
      ],
    };
    const parsed = parseQualityToolsState(serializeQualityToolsState(state));
    expect(parsed).toEqual(state);
    expect(parsed?.commentTriageItems[0]?.title).toBe("말풍선 위치 확인");
    expect(parsed?.commentTriageItems[1]?.title).toBeUndefined();
  });

  it("제목이 문자열이 아니거나 비어 있으면 제목만 버리고 항목은 살린다", () => {
    const parsed = parseQualityToolsState(
      envelope({
        commentTriageItems: [
          { ...item({ id: "bad-title" }), title: 3 },
          { ...item({ id: "blank-title" }), title: "   " },
          { ...item({ id: "padded-title" }), title: "  배경 확인  " },
        ],
      }),
    );
    expect(parsed?.commentTriageItems.map((entry) => entry.id)).toEqual([
      "bad-title",
      "blank-title",
      "padded-title",
    ]);
    expect(parsed?.commentTriageItems[0]?.title).toBeUndefined();
    expect(parsed?.commentTriageItems[1]?.title).toBeUndefined();
    expect(parsed?.commentTriageItems[2]?.title).toBe("배경 확인");
  });

  it("봉투가 깨지면 전체 null이다", () => {
    expect(parseQualityToolsState(null)).toBeNull();
    expect(parseQualityToolsState("")).toBeNull();
    expect(parseQualityToolsState("   ")).toBeNull();
    expect(parseQualityToolsState("{깨진 json")).toBeNull();
    expect(parseQualityToolsState("[]")).toBeNull();
    expect(parseQualityToolsState("42")).toBeNull();
    expect(parseQualityToolsState('"문자열"')).toBeNull();
  });

  it("알 수 없는 버전은 부분 복원하지 않고 전체 null이다", () => {
    const state = fullState();
    const future = JSON.stringify({ version: QUALITY_TOOLS_STATE_VERSION + 1, ...state });
    expect(parseQualityToolsState(future)).toBeNull();
    const noVersion = JSON.stringify({ ...state });
    expect(parseQualityToolsState(noVersion)).toBeNull();
    const stringVersion = JSON.stringify({ version: String(QUALITY_TOOLS_STATE_VERSION), ...state });
    expect(parseQualityToolsState(stringVersion)).toBeNull();
  });

  it("모르는 추가 필드는 무시한다", () => {
    const parsed = parseQualityToolsState(envelope({ futureField: { anything: true } }));
    expect(parsed).toEqual(createDefaultQualityToolsState());
  });
});

describe("quality-tools-state-model 댓글 항목 방어적 파싱", () => {
  it("깨진 항목만 버리고 나머지는 살린다", () => {
    const parsed = parseQualityToolsState(
      envelope({
        commentTriageItems: [
          item({ id: "ok-1" }),
          { id: "bad-severity", authorId: "a", severity: "urgent", status: "untriaged", createdAt: "t" },
          { authorId: "a", severity: "blocker", status: "untriaged", createdAt: "t" },
          { id: "bad-status", authorId: "a", severity: "blocker", status: "done", createdAt: "t" },
          "항목이 아님",
          null,
          item({ id: "ok-2", severity: "blocker" }),
        ],
      }),
    );
    expect(parsed?.commentTriageItems.map((entry) => entry.id)).toEqual(["ok-1", "ok-2"]);
  });

  it("id가 겹치면 먼저 온 항목만 살린다", () => {
    const parsed = parseQualityToolsState(
      envelope({
        commentTriageItems: [
          item({ id: "c1", severity: "blocker" }),
          item({ id: "c1", severity: "suggestion" }),
        ],
      }),
    );
    expect(parsed?.commentTriageItems).toHaveLength(1);
    expect(parsed?.commentTriageItems[0]?.severity).toBe("blocker");
  });

  it("목록 자체가 배열이 아니면 빈 목록이 되고 다른 블록은 살아남는다", () => {
    const state = fullState();
    const parsed = parseQualityToolsState(
      envelope({
        commentTriageItems: "깨짐",
        notificationPolicy: state.notificationPolicy,
        softLockPresenceSettings: state.softLockPresenceSettings,
      }),
    );
    expect(parsed?.commentTriageItems).toEqual([]);
    expect(parsed?.notificationPolicy).toEqual(state.notificationPolicy);
    expect(parsed?.softLockPresenceSettings).toEqual(state.softLockPresenceSettings);
  });

  it("선택 필드 타입이 틀리면 그 필드만 버리고 항목은 살린다", () => {
    const parsed = parseQualityToolsState(
      envelope({
        commentTriageItems: [{ ...item({ id: "c1" }), cutId: 3, triagedBy: true }],
      }),
    );
    expect(parsed?.commentTriageItems[0]?.id).toBe("c1");
    expect(parsed?.commentTriageItems[0]?.cutId).toBeUndefined();
    expect(parsed?.commentTriageItems[0]?.triagedBy).toBeUndefined();
  });

  it("불변 조건을 어긴 해결·검증 표시는 표시만 버리고 열린 댓글로 되돌린다", () => {
    const parsed = parseQualityToolsState(
      envelope({
        commentTriageItems: [
          // 수락이 아닌데 해결 표시가 있음
          item({
            id: "held-resolved",
            status: "on-hold",
            resolution: { resolvedBy: "creator", resolvedAt: "t2" },
          }),
          // 해결 표시 없이 검증만 있음
          item({
            id: "verified-only",
            status: "accepted",
            verification: { verifiedBy: "reviewer-1", verifiedAt: "t3" },
          }),
          // 자기 검증
          item({
            id: "self-verified",
            status: "accepted",
            resolution: { resolvedBy: "creator", resolvedAt: "t2" },
            verification: { verifiedBy: "creator", verifiedAt: "t3" },
          }),
          // 정상적인 해결+검증
          item({
            id: "proper",
            status: "accepted",
            resolution: { resolvedBy: "creator", resolvedAt: "t2" },
            verification: { verifiedBy: "reviewer-1", verifiedAt: "t3" },
          }),
        ],
      }),
    );
    const byId = new Map(parsed?.commentTriageItems.map((entry) => [entry.id, entry]));
    expect(byId.get("held-resolved")?.resolution).toBeUndefined();
    expect(byId.get("verified-only")?.verification).toBeUndefined();
    expect(byId.get("self-verified")?.resolution).toBeDefined();
    expect(byId.get("self-verified")?.verification).toBeUndefined();
    expect(byId.get("proper")?.verification?.verifiedBy).toBe("reviewer-1");
  });
});

describe("quality-tools-state-model 파싱 보고", () => {
  it("살린 상태와 버려진 댓글 항목 수를 함께 돌려준다", () => {
    const raw = envelope({
      commentTriageItems: [
        item({ id: "ok-1" }),
        { id: "bad", authorId: "a", severity: "urgent", status: "untriaged", createdAt: "t" },
        item({ id: "ok-1", severity: "blocker" }),
        "항목이 아님",
        item({ id: "ok-2" }),
      ],
    });
    const report = parseQualityToolsStateWithReport(raw);
    expect(report?.state.commentTriageItems.map((entry) => entry.id)).toEqual(["ok-1", "ok-2"]);
    expect(report?.discardedCommentItemCount).toBe(3);
    // 기존 API는 같은 상태를 그대로 돌려준다.
    expect(parseQualityToolsState(raw)).toEqual(report?.state);
  });

  it("버린 항목이 없으면 0이고, 목록이 깨졌으면 하나로 센다", () => {
    expect(
      parseQualityToolsStateWithReport(serializeQualityToolsState(fullState()))
        ?.discardedCommentItemCount,
    ).toBe(0);
    expect(parseQualityToolsStateWithReport(envelope({}))?.discardedCommentItemCount).toBe(0);
    expect(
      parseQualityToolsStateWithReport(envelope({ commentTriageItems: "깨짐" }))
        ?.discardedCommentItemCount,
    ).toBe(1);
  });

  it("버려진 해결·검증 표시 수와 기본값으로 되돌린 설정 블록을 함께 돌려준다", () => {
    const report = parseQualityToolsStateWithReport(
      envelope({
        commentTriageItems: [
          // 수락이 아닌데 해결·검증 표시가 모두 있음: 둘 다 버려진다.
          item({ id: "held", status: "on-hold", resolution: { resolvedBy: "creator", resolvedAt: "t2" }, verification: { verifiedBy: "reviewer-1", verifiedAt: "t3" } }),
          // 해결 표시가 깨져 검증 표시까지 버려진다.
          { ...item({ id: "broken-resolution", status: "accepted" }), resolution: { resolvedBy: "", resolvedAt: "t2" }, verification: { verifiedBy: "reviewer-1", verifiedAt: "t3" } },
          // 자기 검증만 버려진다.
          item({ id: "self-verified", status: "accepted", resolution: { resolvedBy: "creator", resolvedAt: "t2" }, verification: { verifiedBy: "creator", verifiedAt: "t3" } }),
          // 표시가 아예 없으면 버린 것으로 세지 않는다.
          item({ id: "plain", status: "accepted" }),
          // 항목째 버린 중복 항목의 표시는 표시 수에 겹쳐 세지 않는다.
          item({ id: "plain", status: "on-hold", resolution: { resolvedBy: "creator", resolvedAt: "t2" } }),
        ],
        // 알림 정책은 일부만 있어 기본값으로 되돌리고, 소프트 락은 파일 값 그대로다.
        notificationPolicy: { tierBySeverity: { critical: "immediate" } },
        softLockPresenceSettings: { presenceEnabled: true, softLockEnabled: false, lockTtlMs: 1000, presenceStaleAfterMs: 2000 },
      }),
    );
    expect(report?.discardedCommentItemCount).toBe(1);
    expect(report?.discardedResolutionCount).toBe(2);
    expect(report?.discardedVerificationCount).toBe(3);
    expect(report?.defaultedSettingsBlocks).toEqual(["notificationPolicy"]);
  });

  it("설정 블록이 없으면 둘 다, 파일 값 그대로면 하나도 보고하지 않는다", () => {
    expect(parseQualityToolsStateWithReport(envelope({}))?.defaultedSettingsBlocks).toEqual(["notificationPolicy", "softLockPresenceSettings"]);
    const clean = parseQualityToolsStateWithReport(serializeQualityToolsState(fullState()));
    expect(clean?.discardedResolutionCount).toBe(0);
    expect(clean?.discardedVerificationCount).toBe(0);
    expect(clean?.defaultedSettingsBlocks).toEqual([]);
    // 꺼짐(false·null)은 유효한 값이라 기본값으로 되돌린 것이 아니다.
    const off = parseQualityToolsStateWithReport(serializeQualityToolsState(createDefaultQualityToolsState()));
    expect(off?.defaultedSettingsBlocks).toEqual([]);
  });

  it("봉투가 깨지면 보고도 전체 null이다", () => {
    expect(parseQualityToolsStateWithReport(null)).toBeNull();
    expect(parseQualityToolsStateWithReport("{깨진 json")).toBeNull();
    expect(
      parseQualityToolsStateWithReport(
        JSON.stringify({ version: QUALITY_TOOLS_STATE_VERSION + 1 }),
      ),
    ).toBeNull();
  });
});

describe("quality-tools-state-model 설정 방어적 파싱", () => {
  it("알림 정책 블록이 없거나 깨지면 기본 정책으로 되돌린다", () => {
    expect(parseQualityToolsState(envelope({}))?.notificationPolicy).toEqual(
      DEFAULT_NOTIFICATION_POLICY,
    );
    expect(
      parseQualityToolsState(envelope({ notificationPolicy: "깨짐" }))?.notificationPolicy,
    ).toEqual(DEFAULT_NOTIFICATION_POLICY);
  });

  it("등급이 틀린 심각도만 기본 등급으로 되돌리고 나머지는 살린다", () => {
    const parsed = parseQualityToolsState(
      envelope({
        notificationPolicy: {
          tierBySeverity: { critical: "loud", high: "quiet", normal: "immediate" },
          quietHours: null,
          quietHoursBypassSeverities: ["critical"],
          digestIntervalMs: 1000,
          digestMaxBatch: 3,
        },
      }),
    );
    expect(parsed?.notificationPolicy.tierBySeverity).toEqual({
      critical: DEFAULT_NOTIFICATION_POLICY.tierBySeverity.critical,
      high: "quiet",
      normal: "immediate",
      low: DEFAULT_NOTIFICATION_POLICY.tierBySeverity.low,
    });
    expect(parsed?.notificationPolicy.digestIntervalMs).toBe(1000);
    expect(parsed?.notificationPolicy.digestMaxBatch).toBe(3);
  });

  it("조용한 시간대는 유효한 구간만 살리고 빈 구간·깨진 값은 사용 안 함이 된다", () => {
    const policyWith = (quietHours: unknown) =>
      parseQualityToolsState(envelope({ notificationPolicy: { quietHours } }))?.notificationPolicy
        .quietHours;
    expect(policyWith({ startMinuteOfDay: 1320, endMinuteOfDay: 480 })).toEqual({
      startMinuteOfDay: 1320,
      endMinuteOfDay: 480,
    });
    expect(policyWith({ startMinuteOfDay: 600, endMinuteOfDay: 600 })).toBeNull();
    expect(policyWith({ startMinuteOfDay: 1440, endMinuteOfDay: 480 })).toBeNull();
    expect(policyWith({ startMinuteOfDay: "22:00", endMinuteOfDay: 480 })).toBeNull();
    expect(policyWith(null)).toBeNull();
  });

  it("예외 심각도는 유효한 값만 중복 없이 살리고, 묶음 값은 말이 될 때만 살린다", () => {
    const parsed = parseQualityToolsState(
      envelope({
        notificationPolicy: {
          quietHoursBypassSeverities: ["high", "high", "urgent", 3],
          digestIntervalMs: -5,
          digestMaxBatch: 0,
        },
      }),
    );
    expect(parsed?.notificationPolicy.quietHoursBypassSeverities).toEqual(["high"]);
    expect(parsed?.notificationPolicy.digestIntervalMs).toBe(
      DEFAULT_NOTIFICATION_POLICY.digestIntervalMs,
    );
    expect(parsed?.notificationPolicy.digestMaxBatch).toBe(
      DEFAULT_NOTIFICATION_POLICY.digestMaxBatch,
    );
  });

  it("소프트 락은 boolean true일 때만 켜진 것으로 읽는다", () => {
    const settingsWith = (softLockPresenceSettings: unknown) =>
      parseQualityToolsState(envelope({ softLockPresenceSettings }))?.softLockPresenceSettings;
    expect(settingsWith({ presenceEnabled: "true", softLockEnabled: 1 })?.presenceEnabled).toBe(
      false,
    );
    expect(settingsWith({ presenceEnabled: "true", softLockEnabled: 1 })?.softLockEnabled).toBe(
      false,
    );
    expect(settingsWith({ softLockEnabled: true })?.softLockEnabled).toBe(true);
    expect(settingsWith("깨짐")).toEqual(DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS);
    expect(settingsWith({ lockTtlMs: 0, presenceStaleAfterMs: Number.NaN })).toEqual(
      DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS,
    );
  });
});

describe("quality-tools-state-model 순수 전이", () => {
  it("추가·교체·삭제가 입력 상태를 바꾸지 않는다", () => {
    const base = createDefaultQualityToolsState();
    const added = addCommentTriageItem(base, item({ id: "c1" }));
    expect(base.commentTriageItems).toEqual([]);
    expect(added.commentTriageItems.map((entry) => entry.id)).toEqual(["c1"]);

    const replaced = replaceCommentTriageItem(added, item({ id: "c1", severity: "blocker" }));
    expect(replaced.commentTriageItems[0]?.severity).toBe("blocker");
    expect(added.commentTriageItems[0]?.severity).toBe("fix-required");

    const removed = removeCommentTriageItem(replaced, "c1");
    expect(removed.commentTriageItems).toEqual([]);
    expect(replaced.commentTriageItems).toHaveLength(1);
  });

  it("중복 추가·없는 교체·없는 삭제는 입력 상태를 그대로 돌려준다", () => {
    const base = addCommentTriageItem(createDefaultQualityToolsState(), item({ id: "c1" }));
    expect(addCommentTriageItem(base, item({ id: "c1", severity: "blocker" }))).toBe(base);
    expect(replaceCommentTriageItem(base, item({ id: "없는-id" }))).toBe(base);
    expect(removeCommentTriageItem(base, "없는-id")).toBe(base);
  });

  it("정책·설정 교체는 다른 조각을 건드리지 않는다", () => {
    const base = addCommentTriageItem(createDefaultQualityToolsState(), item({ id: "c1" }));
    const policy = { ...DEFAULT_NOTIFICATION_POLICY, digestMaxBatch: 3 };
    const withPolicy = setNotificationPolicy(base, policy);
    expect(withPolicy.notificationPolicy).toBe(policy);
    expect(withPolicy.commentTriageItems).toBe(base.commentTriageItems);

    const settings = { ...DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS, softLockEnabled: true };
    const withSettings = setSoftLockPresenceSettings(withPolicy, settings);
    expect(withSettings.softLockPresenceSettings).toBe(settings);
    expect(withSettings.notificationPolicy).toBe(policy);
  });

  it("기억 구간 전이는 정책을 건드리지 않고, 지우면 필드가 사라진다", () => {
    const base = createDefaultQualityToolsState();
    const remembered = setRememberedQuietHours(base, {
      startMinuteOfDay: 23 * 60,
      endMinuteOfDay: 7 * 60,
    });
    expect(remembered.rememberedQuietHours).toEqual({
      startMinuteOfDay: 23 * 60,
      endMinuteOfDay: 7 * 60,
    });
    expect(remembered.notificationPolicy).toBe(base.notificationPolicy);
    expect(base.rememberedQuietHours).toBeUndefined();

    const cleared = setRememberedQuietHours(remembered, null);
    expect(cleared).not.toHaveProperty("rememberedQuietHours");
    expect(setRememberedQuietHours(base, null)).toBe(base);
    expect(
      setRememberedQuietHours(remembered, { startMinuteOfDay: 60, endMinuteOfDay: 60 }),
    ).not.toHaveProperty("rememberedQuietHours");
  });
});

describe("quality-tools-state-model 계정별 저장 키", () => {
  it("계정마다 다른 키를 만들고 게스트는 guest 키를 쓴다", () => {
    expect(qualityToolsStateStorageKey("user-1")).toBe(
      `${QUALITY_TOOLS_STATE_STORAGE_KEY}:user:user-1`,
    );
    expect(qualityToolsStateStorageKey("user-2")).not.toBe(qualityToolsStateStorageKey("user-1"));
    expect(qualityToolsStateStorageKey(null)).toBe(`${QUALITY_TOOLS_STATE_STORAGE_KEY}:guest`);
    expect(qualityToolsStateStorageKey(undefined)).toBe(qualityToolsStateStorageKey(null));
    expect(qualityToolsStateStorageKey("  ")).toBe(qualityToolsStateStorageKey(null));
  });

  it("userId의 구분자를 인코딩해 다른 계정 키와 겹치지 않는다", () => {
    expect(qualityToolsStateStorageKey("a:guest")).not.toBe(qualityToolsStateStorageKey(null));
    expect(qualityToolsStateStorageKey("a/b")).toContain("a%2Fb");
  });

  it("한 계정에 저장한 상태는 다른 계정과 게스트에게 보이지 않는다", () => {
    const storage = createMemoryStorage();
    const state = fullState();
    expect(saveQualityToolsState(storage, state, qualityToolsStateStorageKey("user-1"))).toBe(true);
    expect(loadQualityToolsState(storage, qualityToolsStateStorageKey("user-1"))).toEqual(state);
    expect(loadQualityToolsState(storage, qualityToolsStateStorageKey("user-2"))).toBeNull();
    expect(loadQualityToolsState(storage, qualityToolsStateStorageKey(null))).toBeNull();
  });

  it("예전 고정 키 데이터는 읽지 않는다", () => {
    const storage = createMemoryStorage();
    storage.setItem(QUALITY_TOOLS_STATE_STORAGE_KEY, serializeQualityToolsState(fullState()));
    expect(loadQualityToolsState(storage, qualityToolsStateStorageKey("user-1"))).toBeNull();
    expect(loadQualityToolsState(storage, qualityToolsStateStorageKey(null))).toBeNull();
  });
});

describe("quality-tools-state-model 저장 어댑터", () => {
  it("메모리 저장소로 저장·읽기·지우기가 왕복한다", () => {
    const storage = createMemoryStorage();
    const state = fullState();
    const key = qualityToolsStateStorageKey("user-1");
    expect(loadQualityToolsState(storage, key)).toBeNull();
    expect(saveQualityToolsState(storage, state, key)).toBe(true);
    expect(storage.entries.has(key)).toBe(true);
    expect(loadQualityToolsState(storage, key)).toEqual(state);
    expect(clearQualityToolsState(storage, key)).toBe(true);
    expect(loadQualityToolsState(storage, key)).toBeNull();
  });

  it("키를 바꿔 쓸 수 있다", () => {
    const storage = createMemoryStorage();
    const state = createDefaultQualityToolsState();
    expect(saveQualityToolsState(storage, state, "다른-키")).toBe(true);
    expect(loadQualityToolsState(storage, "다른-키")).toEqual(state);
    expect(loadQualityToolsState(storage, qualityToolsStateStorageKey("user-1"))).toBeNull();
  });

  it("깨진 저장 값은 null로 읽힌다", () => {
    const storage = createMemoryStorage();
    const key = qualityToolsStateStorageKey(null);
    storage.setItem(key, "{깨진 json");
    expect(loadQualityToolsState(storage, key)).toBeNull();
  });

  it("로드 결과는 없음·읽음·읽을 수 없음을 구분한다", () => {
    const storage = createMemoryStorage();
    const key = qualityToolsStateStorageKey("user-1");
    expect(loadQualityToolsStateResult(storage, key)).toEqual({ kind: "empty" });

    const state = fullState();
    storage.setItem(key, serializeQualityToolsState(state));
    expect(loadQualityToolsStateResult(storage, key)).toEqual({ kind: "loaded", state });

    storage.setItem(key, "{깨진 json");
    expect(loadQualityToolsStateResult(storage, key)).toEqual({ kind: "unreadable" });

    storage.setItem(key, JSON.stringify({ version: QUALITY_TOOLS_STATE_VERSION + 1, ...state }));
    expect(loadQualityToolsStateResult(storage, key)).toEqual({ kind: "unreadable" });

    storage.setItem(key, "");
    expect(loadQualityToolsStateResult(storage, key)).toEqual({ kind: "unreadable" });
  });

  it("읽을 수 없는 원본은 덮어쓰기 전에 백업 키에 남는다", () => {
    const storage = createMemoryStorage();
    const key = qualityToolsStateStorageKey("user-1");
    const original = JSON.stringify({ version: QUALITY_TOOLS_STATE_VERSION + 1, memo: "원본" });
    storage.setItem(key, original);

    const next = createDefaultQualityToolsState();
    expect(saveQualityToolsState(storage, next, key)).toBe(true);
    expect(storage.entries.get(qualityToolsStateBackupStorageKey(key))).toBe(original);
    expect(loadQualityToolsState(storage, key)).toEqual(next);
    // 백업 키는 계정 키 뒤에 붙어 다른 계정과 섞이지 않는다.
    expect(qualityToolsStateBackupStorageKey(key)).toBe(`${key}:unreadable-backup`);
    expect(
      storage.entries.has(
        qualityToolsStateBackupStorageKey(qualityToolsStateStorageKey("user-2")),
      ),
    ).toBe(false);
  });

  it("기존 값이 없거나 읽을 수 있으면 백업을 만들지 않는다", () => {
    const storage = createMemoryStorage();
    const key = qualityToolsStateStorageKey("user-1");
    expect(saveQualityToolsState(storage, createDefaultQualityToolsState(), key)).toBe(true);
    expect(storage.entries.has(qualityToolsStateBackupStorageKey(key))).toBe(false);

    expect(saveQualityToolsState(storage, fullState(), key)).toBe(true);
    expect(storage.entries.has(qualityToolsStateBackupStorageKey(key))).toBe(false);
  });

  it("백업에 실패하면 원본을 덮지 않고 저장 실패를 돌려준다", () => {
    const key = qualityToolsStateStorageKey("user-1");
    const entries = new Map<string, string>([[key, "{깨진 json"]]);
    const storage: QualityToolsStorage = {
      getItem: (entryKey) => entries.get(entryKey) ?? null,
      setItem: (entryKey, value) => {
        if (entryKey === qualityToolsStateBackupStorageKey(key)) {
          throw new Error("용량 초과");
        }
        entries.set(entryKey, value);
      },
      removeItem: (entryKey) => {
        entries.delete(entryKey);
      },
    };
    expect(saveQualityToolsState(storage, createDefaultQualityToolsState(), key)).toBe(false);
    expect(entries.get(key)).toBe("{깨진 json");
  });

  it("지우기는 본키와 손상 원본 백업을 함께 지우고 다른 계정 백업은 남긴다", () => {
    const storage = createMemoryStorage();
    const key = qualityToolsStateStorageKey("user-1");
    const otherKey = qualityToolsStateStorageKey("user-2");
    storage.setItem(key, serializeQualityToolsState(fullState()));
    storage.setItem(qualityToolsStateBackupStorageKey(key), "{깨진 원본");
    storage.setItem(qualityToolsStateBackupStorageKey(otherKey), "{다른 계정 원본");

    expect(clearQualityToolsState(storage, key)).toBe(true);
    expect(storage.entries.has(key)).toBe(false);
    expect(storage.entries.has(qualityToolsStateBackupStorageKey(key))).toBe(false);
    expect(storage.entries.get(qualityToolsStateBackupStorageKey(otherKey))).toBe(
      "{다른 계정 원본",
    );
  });

  it("한쪽 지우기가 실패해도 다른 쪽은 지우고 실패를 돌려준다", () => {
    const key = qualityToolsStateStorageKey("user-1");
    const backupKey = qualityToolsStateBackupStorageKey(key);
    for (const failingKey of [key, backupKey]) {
      const entries = new Map<string, string>([
        [key, serializeQualityToolsState(fullState())],
        [backupKey, "{깨진 원본"],
      ]);
      const storage: QualityToolsStorage = {
        getItem: (entryKey) => entries.get(entryKey) ?? null,
        setItem: (entryKey, value) => {
          entries.set(entryKey, value);
        },
        removeItem: (entryKey) => {
          if (entryKey === failingKey) throw new Error("접근 불가");
          entries.delete(entryKey);
        },
      };

      expect(clearQualityToolsState(storage, key)).toBe(false);
      // 실패한 쪽만 남고 다른 쪽은 지워진다.
      expect([...entries.keys()]).toEqual([failingKey]);
    }
  });

  it("저장소 접근이 던져도 던지지 않고 실패를 돌려준다", () => {
    const throwing: QualityToolsStorage = {
      getItem: () => {
        throw new Error("접근 불가");
      },
      setItem: () => {
        throw new Error("용량 초과");
      },
      removeItem: () => {
        throw new Error("접근 불가");
      },
    };
    const key = qualityToolsStateStorageKey("user-1");
    expect(loadQualityToolsState(throwing, key)).toBeNull();
    expect(loadQualityToolsStateResult(throwing, key)).toEqual({ kind: "unreadable" });
    expect(saveQualityToolsState(throwing, createDefaultQualityToolsState(), key)).toBe(false);
    expect(clearQualityToolsState(throwing, key)).toBe(false);
  });

  it("마지막으로 확인한 원본과 같으면 저장할 때 전체 파싱을 건너뛴다", () => {
    const storage = createMemoryStorage();
    const key = qualityToolsStateStorageKey("cache-user");
    const seeded: QualityToolsState = {
      ...fullState(),
      commentTriageItems: [item({ id: "cache-seed", title: "캐시 확인용" })],
    };
    storage.setItem(key, serializeQualityToolsState(seeded));
    // 로드하면서 확인한 원본이 캐시에 남는다.
    expect(loadQualityToolsState(storage, key)).toEqual(seeded);

    const parseSpy = vi.spyOn(JSON, "parse");
    try {
      // 기존 값이 캐시와 같아 파싱 없이 저장하고, 방금 쓴 값도 캐시에 남는다.
      expect(saveQualityToolsState(storage, createDefaultQualityToolsState(), key)).toBe(true);
      expect(saveQualityToolsState(storage, fullState(), key)).toBe(true);
      expect(parseSpy).not.toHaveBeenCalled();
      expect(storage.entries.has(qualityToolsStateBackupStorageKey(key))).toBe(false);

      // 다른 탭이 값을 바꾸면 원본이 달라져 다시 파싱해 판정한다.
      storage.setItem(key, "{다른 탭이 남긴 깨진 값");
      expect(saveQualityToolsState(storage, createDefaultQualityToolsState(), key)).toBe(true);
      expect(parseSpy).toHaveBeenCalledTimes(1);
      expect(storage.entries.get(qualityToolsStateBackupStorageKey(key))).toBe(
        "{다른 탭이 남긴 깨진 값",
      );

      // 지우면 캐시도 비워, 지우기 전 마지막 원본과 같은 값이 다시 들어와도 파싱한다.
      expect(clearQualityToolsState(storage, key)).toBe(true);
      storage.setItem(key, serializeQualityToolsState(createDefaultQualityToolsState()));
      parseSpy.mockClear();
      expect(saveQualityToolsState(storage, createDefaultQualityToolsState(), key)).toBe(true);
      expect(parseSpy).toHaveBeenCalledTimes(1);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it("실제 localStorage 어댑터는 있으면 왕복하고 없으면 null이다", () => {
    const storage = createLocalStorageQualityToolsStorage();
    if (storage === null) return;
    const state = createDefaultQualityToolsState();
    try {
      expect(saveQualityToolsState(storage, state, "quality-tools-state-test")).toBe(true);
      expect(loadQualityToolsState(storage, "quality-tools-state-test")).toEqual(state);
    } finally {
      clearQualityToolsState(storage, "quality-tools-state-test");
    }
  });
});
