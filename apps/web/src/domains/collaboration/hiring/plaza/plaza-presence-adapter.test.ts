import { describe, expect, it } from "vitest";

import type { PlazaPresenceItem, PlazaTrustBadgeView } from "@/platform/studio-ecosystem-client";

import { adaptParties, adaptPresence, adaptTrust, attachTrust, FRESH_MS, STALE_MS } from "./plaza-presence-adapter";

const NOW = Date.parse("2026-12-03T10:00:00.000Z");

function item(patch: Partial<PlazaPresenceItem>): PlazaPresenceItem {
  return {
    userId: "u-1",
    nickname: "하린",
    roleCode: "001.003",
    availability: "urgent-sub-ready",
    tools: ["clip-studio-ex"],
    cutRateKrw: 17000,
    updatedAt: new Date(NOW - 60_000).toISOString(),
    ...patch,
  };
}

describe("adaptPresence", () => {
  it("상태 변환과 모르는 값은 undefined", () => {
    const { people } = adaptPresence(
      [item({}), item({ userId: "u-2", availability: "online-ready" }), item({ userId: "u-3", availability: "busy" })],
      { nowMs: NOW, selfUserId: null },
    );
    expect(people.map((p) => p.availability)).toEqual(["now", "with-notice", "on-deadline"]);
    const first = people[0];
    expect(first.provenance).toBe("server");
    expect(first.zone).toBe("character-art");
    expect(first.genres).toBeUndefined();
    expect(first.utcOffsetHours).toBeUndefined();
    expect(first.secondaryRoleCodes).toEqual([]);
    expect(first.trust).toBeUndefined();
  });

  it("10분·30분 경계: 10분까지 fresh, 30분까지 recent, 넘으면 빼고 센다", () => {
    const at = (ms: number) => new Date(NOW - ms).toISOString();
    const { people, hiddenStaleCount } = adaptPresence(
      [
        item({ userId: "a", updatedAt: at(FRESH_MS) }),
        item({ userId: "b", updatedAt: at(FRESH_MS + 1) }),
        item({ userId: "c", updatedAt: at(STALE_MS) }),
        item({ userId: "d", updatedAt: at(STALE_MS + 1) }),
        item({ userId: "e", updatedAt: "깨진 시각" }),
      ],
      { nowMs: NOW, selfUserId: null },
    );
    expect(people.map((p) => [p.id, p.freshness])).toEqual([
      ["a", "fresh"],
      ["b", "recent"],
      ["c", "recent"],
    ]);
    expect(hiddenStaleCount).toBe(2);
  });

  it("내 id·예시 카탈로그 id는 빼고, 모르는 직군은 사람을 버리고, 모르는 도구는 그 도구만 버린다", () => {
    const { people } = adaptPresence(
      [
        item({ userId: "me" }),
        item({ userId: "av-1" }),
        item({ userId: "x", roleCode: "999.999" }),
        item({ userId: "y", tools: ["photoshop", "ms-paint", "photoshop"] }),
      ],
      { nowMs: NOW, selfUserId: "me" },
    );
    expect(people.map((p) => p.id)).toEqual(["y"]);
    expect(people[0].tools).toEqual(["photoshop"]);
  });
});

describe("adaptTrust · attachTrust", () => {
  const badge = (patch: Partial<PlazaTrustBadgeView>): PlazaTrustBadgeView => ({
    avatarId: "u-1",
    nickname: "하린",
    verifiedHandoffCount: 4,
    onTimeDeliveryRatePct: 75,
    cleanPassRatePct: 50,
    medianResponseMinutes: 5,
    badgeTier: "verified-handoff",
    badgeLabelKo: "검증",
    ...patch,
  });

  it("시드·예시 기록과 0회는 빼고 avatarId === userId일 때만 붙인다", () => {
    const trust = adaptTrust([badge({}), badge({ avatarId: "av-2" }), badge({ avatarId: "u-9", nickname: "펜선장인_루나" }), badge({ avatarId: "u-0", verifiedHandoffCount: 0 })]);
    expect([...trust.keys()]).toEqual(["u-1"]);
    const { people } = adaptPresence([item({}), item({ userId: "u-2" })], { nowMs: NOW, selfUserId: null });
    const withTrust = attachTrust(people, trust);
    expect(withTrust[0].trust).toEqual({ handoffs: 4, onTimePct: 75, cleanPassPct: 50 });
    expect(withTrust[1].trust).toBeUndefined();
  });
});

describe("adaptParties", () => {
  const party = (partyId: string, patch: Record<string, unknown> = {}) => ({
    partyId,
    title: "주간 선화",
    studioName: "독립 스튜디오",
    genre: "modern-fantasy",
    slots: [{ slotId: `${partyId}-s`, roleCode: "001.003", requiredCount: 1, filledAvatarIds: [], budgetPerCutKrw: 18000, urgent: true }],
    ...patch,
  });

  it("시드·숨긴 모집과 틀린 레코드는 빼고, 서버 장르는 쓰지 않고 이 기기 기록의 장르만", () => {
    const posts = adaptParties(
      [party("party-gate-01"), party("p-1"), party("p-2", { studioName: "하린 스튜디오" }), party("p-3"), { partyId: 3 }, party("p-4", { slots: [] })],
      [
        { partyId: "p-1", genre: "romance-fantasy", hidden: false },
        { partyId: "p-3", genre: null, hidden: true },
      ],
    );
    expect(posts.map((p) => p.postId)).toEqual(["p-1", "p-2"]);
    expect(posts[0]).toMatchObject({ mine: true, genre: "romance-fantasy", studioName: null, provenance: "server", sync: "synced" });
    expect(posts[1]).toMatchObject({ mine: false, genre: null, studioName: "하린 스튜디오" });
    expect(posts[0].slots[0]).toEqual({ slotId: "p-1-s", roleCode: "001.003", requiredCount: 1, filledIds: [], budgetPerCutKrw: 18000, urgent: true });
  });
});
