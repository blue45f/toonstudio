import { describe, expect, it } from "vitest";

import { DEFAULT_NOTIFICATION_POLICY } from "./notification-policy-model";
import { DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS } from "./soft-lock-presence-model";
import {
  QUALITY_TOOLS_STATE_VERSION,
  createDefaultQualityToolsState,
  parseQualityToolsState,
  parseQualityToolsStateWithReport,
  serializeQualityToolsState,
  type QualityToolsState,
} from "./quality-tools-state-model";

describe("quality-tools-state-model 영속성 경계", () => {
  it("공백만 다른 id·역할을 별개로 보지 않는다", () => {
    const report = parseQualityToolsStateWithReport(
      JSON.stringify({
        version: QUALITY_TOOLS_STATE_VERSION,
        commentTriageItems: [
          {
            id: " c1 ",
            cutId: " cut-3 ",
            authorId: " creator ",
            severity: "blocker",
            status: "accepted",
            createdAt: " 2026-12-17T10:00:00+09:00 ",
            triagedBy: "   ",
            resolution: { resolvedBy: " creator ", resolvedAt: " t2 " },
            // 앞뒤 공백만 다른 검증자는 해결 표시자 본인이라 버린다.
            verification: { verifiedBy: "creator", verifiedAt: "t3" },
          },
          // 공백을 걷어 내면 앞 항목과 id가 겹쳐 버린다.
          {
            id: "c1",
            authorId: "reviewer",
            severity: "suggestion",
            status: "untriaged",
            createdAt: "t",
          },
          // 공백뿐인 작성자는 값이 없는 것으로 보고 항목을 버린다.
          {
            id: "c2",
            authorId: "   ",
            severity: "suggestion",
            status: "untriaged",
            createdAt: "t",
          },
        ],
      }),
    );

    expect(report?.state.commentTriageItems).toEqual([
      {
        id: "c1",
        cutId: "cut-3",
        authorId: "creator",
        severity: "blocker",
        status: "accepted",
        createdAt: "2026-12-17T10:00:00+09:00",
        resolution: { resolvedBy: "creator", resolvedAt: "t2" },
      },
    ]);
    expect(report?.discardedCommentItemCount).toBe(2);
    expect(report?.discardedVerificationCount).toBe(1);
  });

  it("직렬화할 때 파싱과 같은 정규화를 거쳐 왕복이 안정적이다", () => {
    const base = createDefaultQualityToolsState();
    // 화면 상태가 어떤 경로로든 정규형에서 벗어나도 파일에는 정규형만 남는다.
    const state = {
      ...base,
      commentTriageItems: [
        {
          id: " c1 ",
          title: "  제목  ",
          authorId: "creator",
          severity: "blocker",
          status: "on-hold",
          createdAt: "t",
          resolution: { resolvedBy: "creator", resolvedAt: "t2" },
          futureField: "저장하지 않음",
        },
        {
          id: "c1",
          authorId: "reviewer",
          severity: "suggestion",
          status: "untriaged",
          createdAt: "t",
        },
      ],
      notificationPolicy: {
        ...base.notificationPolicy,
        quietHours: { startMinuteOfDay: 600, endMinuteOfDay: 600 },
        digestIntervalMs: Number.NaN,
      },
    } as unknown as QualityToolsState;

    const raw = serializeQualityToolsState(state);
    expect(raw).not.toContain("futureField");
    const parsed = parseQualityToolsState(raw);
    expect(parsed?.commentTriageItems).toEqual([
      {
        id: "c1",
        title: "제목",
        authorId: "creator",
        severity: "blocker",
        status: "on-hold",
        createdAt: "t",
      },
    ]);
    expect(parsed?.notificationPolicy.quietHours).toBeNull();
    expect(parsed?.notificationPolicy.digestIntervalMs).toBe(
      DEFAULT_NOTIFICATION_POLICY.digestIntervalMs,
    );
    // 정규화된 값을 다시 직렬화하면 같은 문자열이다.
    expect(parsed && serializeQualityToolsState(parsed)).toBe(raw);
  });

  it("파일 편집기가 붙인 BOM이 있어도 같은 상태로 읽는다", () => {
    const state = createDefaultQualityToolsState();
    expect(parseQualityToolsState(`\uFEFF${serializeQualityToolsState(state)}`)).toEqual(state);
    expect(parseQualityToolsState("\uFEFF")).toBeNull();
  });

  it("비유한 숫자와 음수 개수는 기본값으로 되돌리고 보고한다", () => {
    // JSON의 1e999는 Infinity로 읽힌다. 직렬화로는 만들 수 없어 원문으로 쓴다.
    const report = parseQualityToolsStateWithReport(
      `{"version":${QUALITY_TOOLS_STATE_VERSION},` +
        `"notificationPolicy":{"digestIntervalMs":1e999,"digestMaxBatch":-3},` +
        `"softLockPresenceSettings":{"lockTtlMs":1e999,"presenceStaleAfterMs":-1}}`,
    );

    expect(report?.state.notificationPolicy.digestIntervalMs).toBe(
      DEFAULT_NOTIFICATION_POLICY.digestIntervalMs,
    );
    expect(report?.state.notificationPolicy.digestMaxBatch).toBe(
      DEFAULT_NOTIFICATION_POLICY.digestMaxBatch,
    );
    expect(report?.state.softLockPresenceSettings.lockTtlMs).toBe(
      DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS.lockTtlMs,
    );
    expect(report?.state.softLockPresenceSettings.presenceStaleAfterMs).toBe(
      DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS.presenceStaleAfterMs,
    );
    expect(report?.defaultedSettingsBlocks).toEqual([
      "notificationPolicy",
      "softLockPresenceSettings",
    ]);
  });

  it("거대한 배열에서도 깨진 항목 수만 세고 유효한 항목은 살린다", () => {
    const report = parseQualityToolsStateWithReport(
      JSON.stringify({
        version: QUALITY_TOOLS_STATE_VERSION,
        commentTriageItems: [
          ...Array.from({ length: 10_000 }, () => null),
          {
            id: "ok",
            authorId: "reviewer",
            severity: "blocker",
            status: "untriaged",
            createdAt: "t",
          },
        ],
      }),
    );

    expect(report?.state.commentTriageItems.map((item) => item.id)).toEqual(["ok"]);
    expect(report?.discardedCommentItemCount).toBe(10_000);
  });
});

describe("quality-tools-state-model 깨진 검증 표시", () => {
  it("검증 표시 모양이 깨지면 표시만 버리고 해결 표시는 살린다", () => {
    const report = parseQualityToolsStateWithReport(
      JSON.stringify({
        version: QUALITY_TOOLS_STATE_VERSION,
        commentTriageItems: [
          {
            id: "c1",
            authorId: "reviewer",
            severity: "blocker",
            status: "accepted",
            createdAt: "t0",
            resolution: { resolvedBy: "creator", resolvedAt: "t1" },
            verification: "검증됨",
          },
          {
            id: "c2",
            authorId: "reviewer",
            severity: "suggestion",
            status: "accepted",
            createdAt: "t0",
            resolution: { resolvedBy: "creator", resolvedAt: "t1" },
            verification: { verifiedBy: "  ", verifiedAt: "t2" },
          },
        ],
      }),
    );

    expect(report?.discardedVerificationCount).toBe(2);
    expect(report?.discardedResolutionCount).toBe(0);
    expect(report?.state.commentTriageItems).toHaveLength(2);
    for (const entry of report?.state.commentTriageItems ?? []) {
      expect(entry.resolution).toEqual({ resolvedBy: "creator", resolvedAt: "t1" });
      expect(entry.verification).toBeUndefined();
    }
  });
});
