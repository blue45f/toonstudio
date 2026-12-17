import { describe, expect, it } from "vitest";

import {
  classifyCoEditingConflict,
  coEditingPresenceState,
  summarizeCoEditingPresence,
  type CoEditingPresence,
} from "./co-editing-presence-plan";

const presence = (overrides: Partial<CoEditingPresence>): CoEditingPresence => ({
  userId: "u1", displayNameKo: "작가", targetKind: "cut", targetId: "cut-1",
  mode: "editing", lastSeenAt: 1_000_000, ...overrides,
});

describe("동시 편집 골격", () => {
  it("오래된 프레즌스는 자리 비움으로 낮춘다", () => {
    expect(coEditingPresenceState(presence({}), 1_030_000)).toBe("active");
    expect(coEditingPresenceState(presence({}), 1_120_000)).toBe("idle");
    expect(coEditingPresenceState(presence({}), 1_400_000)).toBe("stale");
  });

  it("활성 편집자와 보는 사람을 나눠 센다", () => {
    const summary = summarizeCoEditingPresence([
      presence({ userId: "a" }),
      presence({ userId: "b", mode: "viewing" }),
      presence({ userId: "c", lastSeenAt: 0 }),
    ], 1_010_000);
    expect(summary.activeEditors).toBe(1);
    expect(summary.activeViewers).toBe(1);
  });

  it("같은 컷 동시 편집은 자동 덮어쓰기 없이 사람이 고른다", () => {
    const conflict = classifyCoEditingConflict({
      mine: { targetKind: "cut", targetId: "cut-1", mode: "editing" },
      theirs: { targetKind: "cut", targetId: "cut-1", mode: "editing" },
    });
    expect(conflict.kind).toBe("manuscript");
    expect(conflict.resolution).toBe("manual-choice");
  });

  it("메타데이터 충돌만 마지막 저장을 쓴다", () => {
    const conflict = classifyCoEditingConflict({
      mine: { targetKind: "metadata", targetId: "title", mode: "editing" },
      theirs: { targetKind: "metadata", targetId: "title", mode: "editing" },
    });
    expect(conflict.resolution).toBe("last-writer");
  });
});
