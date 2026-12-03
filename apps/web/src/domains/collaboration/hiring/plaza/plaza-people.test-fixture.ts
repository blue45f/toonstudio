/** 사람 탭·후보 줄·내 상태 시트 시험이 함께 쓰는 가짜 값. 화면 코드는 import 하지 않는다. */

import type { PlazaPerson, PlazaPost, PlazaSlot } from "./plaza-types";

export function makePerson(overrides: Partial<PlazaPerson> = {}): PlazaPerson {
  return {
    id: "u-hana",
    provenance: "server",
    name: "하나",
    roleCode: "001.003",
    zone: "character-art",
    availability: "now",
    freshness: "fresh",
    updatedAtMs: 1_000_000,
    tools: ["clip-studio-ex"],
    cutRateKrw: 20_000,
    genres: undefined,
    secondaryRoleCodes: [],
    utcOffsetHours: undefined,
    trust: undefined,
    ...overrides,
  };
}

export function makeSlot(overrides: Partial<PlazaSlot> = {}): PlazaSlot {
  return { slotId: "s-1", roleCode: "001.003", requiredCount: 1, filledIds: [], budgetPerCutKrw: 18_000, urgent: false, ...overrides };
}

export function makePost(overrides: Partial<PlazaPost> = {}): PlazaPost {
  return {
    postId: "p-mine",
    provenance: "server",
    sync: "synced",
    mine: true,
    title: "주간 액션물 선화 대타",
    studioName: null,
    genre: null,
    slots: [makeSlot()],
    ...overrides,
  };
}
