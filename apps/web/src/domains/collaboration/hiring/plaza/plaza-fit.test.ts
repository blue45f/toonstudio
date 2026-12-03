import { describe, expect, it } from "vitest";

import {
  comparePlazaCandidates,
  evaluatePlazaFit,
  matchingPersonIds,
  plazaAssignBlocker,
  plazaAssignGate,
  sortPeopleByFit,
  visibleAxes,
} from "./plaza-fit";
import type { PlazaFit, PlazaPerson, PlazaPost, PlazaSlot } from "./plaza-types";

// 001.003 선화 작가(character-art), 필요 도구 clip-studio-ex
const SLOT: PlazaSlot = { slotId: "s1", roleCode: "001.003", requiredCount: 1, filledIds: [], budgetPerCutKrw: 20000, urgent: false };
const POST: PlazaPost = {
  postId: "p1", provenance: "server", sync: "synced", mine: true, title: "선화 대타", studioName: null,
  genre: null, slots: [SLOT],
};

function person(over: Partial<PlazaPerson> = {}): PlazaPerson {
  return {
    id: "u1", provenance: "server", name: "하린", roleCode: "001.003", zone: "character-art",
    availability: "now", freshness: "fresh", updatedAtMs: 1000, tools: ["clip-studio-ex"], cutRateKrw: 18000,
    genres: undefined, secondaryRoleCodes: [], utcOffsetHours: undefined, trust: undefined, ...over,
  };
}

describe("evaluatePlazaFit 네 축", () => {
  it("직군: 같은 코드 fits · 같은 분야 partly · 보조 직군 partly · 아니면 no", () => {
    expect(evaluatePlazaFit(POST, SLOT, person()).role).toBe("fits");
    expect(evaluatePlazaFit(POST, SLOT, person({ roleCode: "001.009" })).role).toBe("partly");
    expect(evaluatePlazaFit(POST, SLOT, person({ roleCode: "001.013", secondaryRoleCodes: ["001.003"] })).role).toBe("partly");
    expect(evaluatePlazaFit(POST, SLOT, person({ roleCode: "001.013" })).role).toBe("no");
  });

  it("장르: 서버 사람은 unknown, 모집 장르가 없으면(서버 장르 무시) unknown", () => {
    expect(evaluatePlazaFit({ ...POST, genre: "martial-arts" }, SLOT, person()).genre).toBe("unknown");
    expect(evaluatePlazaFit(POST, SLOT, person({ genres: ["martial-arts"] })).genre).toBe("unknown");
  });

  it("장르: 내 모집에 저장된 장르와 사람 장르를 비교한다", () => {
    const mine = { ...POST, genre: "martial-arts" as const };
    expect(evaluatePlazaFit(mine, SLOT, person({ genres: ["martial-arts"] })).genre).toBe("fits");
    expect(evaluatePlazaFit(mine, SLOT, person({ genres: ["bl-gl"] })).genre).toBe("no");
  });

  it("도구: 비었으면 unknown · 전부 fits · 일부 partly · 없음 no", () => {
    expect(evaluatePlazaFit(POST, SLOT, person({ tools: [] })).tools).toBe("unknown");
    expect(evaluatePlazaFit(POST, SLOT, person()).tools).toBe("fits");
    const vfx: PlazaSlot = { ...SLOT, roleCode: "001.019" }; // clip-studio-ex + photoshop
    expect(evaluatePlazaFit(POST, vfx, person({ tools: ["photoshop"] })).tools).toBe("partly");
    expect(evaluatePlazaFit(POST, SLOT, person({ tools: ["blender"] })).tools).toBe("no");
  });

  it("예산: 없음 unknown · 이하 fits · 1.15배 경계 partly · 넘으면 no", () => {
    expect(evaluatePlazaFit(POST, SLOT, person({ cutRateKrw: undefined })).budget).toBe("unknown");
    expect(evaluatePlazaFit(POST, SLOT, person({ cutRateKrw: 20000 })).budget).toBe("fits");
    const edge = evaluatePlazaFit(POST, SLOT, person({ cutRateKrw: 23000 }));
    expect(edge.budget).toBe("partly");
    expect(edge.reasons).toContainEqual({ code: "budget.over-small", amount: 3000 });
    expect(evaluatePlazaFit(POST, SLOT, person({ cutRateKrw: 23001 })).budget).toBe("no");
  });
});

describe("자리에 넣기 판정", () => {
  it("판정 순서 example → not-mine → deadline → full → no-slot", () => {
    const fullSlot = { ...SLOT, filledIds: ["x"] };
    const notMine = { ...POST, mine: false };
    const ex = person({ provenance: "example", availability: "on-deadline" });
    expect(plazaAssignBlocker(notMine, fullSlot, ex)).toBe("example");
    expect(plazaAssignBlocker(notMine, fullSlot, person({ availability: "on-deadline" }))).toBe("not-mine");
    expect(plazaAssignBlocker(POST, fullSlot, person({ availability: "on-deadline" }))).toBe("deadline");
    expect(plazaAssignBlocker(POST, fullSlot, person())).toBe("full");
    expect(plazaAssignBlocker(POST, null, person())).toBe("no-slot");
    expect(plazaAssignBlocker(null, null, person())).toBe("no-slot");
    expect(plazaAssignBlocker(POST, SLOT, person())).toBeUndefined();
  });

  it("invitable 은 서버 사람 · 내 모집 · 마감 아님 · 빈자리일 때만", () => {
    expect(evaluatePlazaFit(POST, SLOT, person()).invitable).toBe(true);
    const notMine = evaluatePlazaFit({ ...POST, mine: false }, SLOT, person());
    expect(notMine.invitable).toBe(false);
    expect(notMine.blocker).toBe("not-mine");
  });

  it("게이트는 예시 다음에 손님·오프라인을 본다", () => {
    const actor = { userId: "me", displayName: "나" };
    expect(plazaAssignGate({ post: POST, slot: SLOT, person: person({ provenance: "example" }), actor: { userId: null, displayName: null }, online: true }))
      .toEqual({ ok: false, reason: "example" });
    expect(plazaAssignGate({ post: { ...POST, mine: false }, slot: SLOT, person: person(), actor: { userId: null, displayName: null }, online: true }))
      .toEqual({ ok: false, reason: "guest" });
    expect(plazaAssignGate({ post: POST, slot: SLOT, person: person(), actor, online: false })).toEqual({ ok: false, reason: "offline" });
    expect(plazaAssignGate({ post: { ...POST, mine: false }, slot: SLOT, person: person(), actor, online: true }))
      .toEqual({ ok: false, reason: "not-mine" });
    expect(plazaAssignGate({ post: POST, slot: SLOT, person: person(), actor, online: true })).toEqual({ ok: true });
  });
});

describe("가장 안 맞는 축·보이는 축·순서", () => {
  it("no 가 partly 보다 먼저, 같으면 직군 > 예산 > 도구 > 장르", () => {
    const a = evaluatePlazaFit(POST, SLOT, person({ roleCode: "001.009", cutRateKrw: 40000 }));
    expect(a.worst).toEqual({ axis: "budget", code: "budget.over", amount: 20000 });
    const b = evaluatePlazaFit(POST, SLOT, person({ roleCode: "001.009", cutRateKrw: 21000 }));
    expect(b.worst).toEqual({ axis: "role", code: "role.guild" });
    const c = evaluatePlazaFit(POST, SLOT, person({ tools: ["blender"], cutRateKrw: 22000 }));
    expect(c.worst).toEqual({ axis: "tools", code: "tools.none" });
    expect(evaluatePlazaFit(POST, SLOT, person()).worst).toBeUndefined();
  });

  it("visibleAxes 는 후보 전원이 모름인 축을 뺀다", () => {
    const fits = [person(), person({ id: "u2", tools: [] })].map((p) => evaluatePlazaFit(POST, SLOT, p));
    expect(visibleAxes(fits)).toEqual(["role", "tools", "budget"]);
    expect(visibleAxes([])).toEqual([]);
  });

  it("rank 순서: 직군 → 예산 → 도구 → 장르, 같으면 최근 소식 먼저", () => {
    const people = [
      person({ id: "other", roleCode: "001.013", cutRateKrw: 10000 }),
      person({ id: "pricey", cutRateKrw: 40000 }),
      person({ id: "cheap-old", updatedAtMs: 1 }),
      person({ id: "cheap-new", updatedAtMs: 5 }),
      person({ id: "guild", roleCode: "001.009" }),
    ];
    const fits = new Map<string, PlazaFit>(people.map((p) => [p.id, evaluatePlazaFit(POST, SLOT, p)]));
    expect(sortPeopleByFit(people, (id) => fits.get(id)).map((p) => p.id)).toEqual([
      "cheap-new", "cheap-old", "pricey", "guild", "other",
    ]);
    const unknownFit = { person: person({ id: "z" }), fit: undefined };
    expect(comparePlazaCandidates(unknownFit, { person: person({ id: "a" }), fit: fits.get("cheap-new") })).toBeGreaterThan(0);
  });

  it("matchingPersonIds 는 직군이 안 맞는 사람을 뺀다", () => {
    const people = [person({ id: "a" }), person({ id: "b", roleCode: "001.013" })];
    const ids = matchingPersonIds(people, (id) => evaluatePlazaFit(POST, SLOT, people.find((p) => p.id === id) ?? people[0]));
    expect([...ids]).toEqual(["a"]);
  });
});
