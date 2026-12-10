import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InMemoryEducationStore } from "./education.store.memory";

const JOINED_AT = new Date("2026-12-10T00:00:00.123Z");

async function setup() {
  const store = new InMemoryEducationStore();
  const member = await store.createClassMember({ id: "member-one", classId: "class-one", userId: "student-one",
    role: "student", status: "active", joinedAt: JOINED_AT });
  return { store, member };
}

describe("반 참여 상태·역할 전환의 동의 세대", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(JOINED_AT); });
  afterEach(() => { vi.useRealTimers(); });

  it("같은 밀리초의 탈퇴·재가입·역할 왕복을 각각 다른 세대로 만든다", async () => {
    const { store, member } = await setup();
    let previous = member.joinedAt.getTime();
    for (const patch of [{ status: "removed" }, { status: "active" }, { role: "instructor" }, { role: "student" }] as const) {
      const updated = await store.updateClassMember(member.id, patch);
      if (!updated) throw new Error("Membership is missing");
      expect(updated.joinedAt.getTime()).toBeGreaterThan(previous);
      previous = updated.joinedAt.getTime();
    }
  });

  it("오래된 재가입 요청 둘이 뒤늦게 저장돼도 현재 세대를 되돌리지 않는다", async () => {
    const { store, member } = await setup();
    const staleJoinedAt = new Date(member.joinedAt.getTime() + 1);
    await store.updateClassMember(member.id, { status: "removed" });
    await store.updateClassMember(member.id, { status: "active" });
    await store.updateClassMember(member.id, { status: "removed" });
    const current = await store.updateClassMember(member.id, { status: "active" });
    if (!current) throw new Error("Membership is missing");
    const stale = await Promise.all([
      store.updateClassMember(member.id, { role: "student", status: "active", joinedAt: staleJoinedAt }),
      store.updateClassMember(member.id, { role: "student", status: "active", joinedAt: staleJoinedAt }),
    ]);
    expect(stale.map((row) => row?.joinedAt)).toEqual([current.joinedAt, current.joinedAt]);
    expect((await store.findClassMember(member.classId, member.userId))?.joinedAt).toEqual(current.joinedAt);
  });

  it("시계가 뒤로 가도 상태 전환은 이전 참여 시각보다 뒤의 세대를 사용한다", async () => {
    const { store, member } = await setup();
    vi.setSystemTime(new Date("2026-12-01T00:00:00.000Z"));
    const removed = await store.updateClassMember(member.id, { status: "removed" });
    const active = await store.updateClassMember(member.id, { status: "active" });
    if (!removed || !active) throw new Error("Membership is missing");
    expect(removed.joinedAt.getTime()).toBeGreaterThan(member.joinedAt.getTime());
    expect(active.joinedAt.getTime()).toBeGreaterThan(removed.joinedAt.getTime());
  });

  it("역할·상태가 같은 재조회성 갱신은 현재 공유 동의를 유지한다", async () => {
    const { store, member } = await setup();
    vi.setSystemTime(new Date("2026-12-12T00:00:00.000Z"));
    const repeated = await store.updateClassMember(member.id, { role: "student", status: "active" });
    expect(repeated?.joinedAt).toEqual(member.joinedAt);
    const staleMetadata = await store.updateClassMember(member.id, { joinedAt: new Date("2026-11-01T00:00:00.000Z") });
    expect(staleMetadata?.joinedAt).toEqual(member.joinedAt);
  });
});
