/** 셸·모집 탭 시험용 가짜 값. */

import type { PlazaData, PlazaPerson, PlazaPost } from "./plaza-types";

export function fakePerson(overrides: Partial<PlazaPerson> = {}): PlazaPerson {
  return {
    id: "p1",
    provenance: "server",
    name: "하린",
    roleCode: "001.003",
    zone: "character-art",
    availability: "now",
    freshness: "fresh",
    updatedAtMs: 1,
    tools: [],
    cutRateKrw: undefined,
    genres: undefined,
    secondaryRoleCodes: [],
    utcOffsetHours: undefined,
    trust: undefined,
    ...overrides,
  };
}

export function fakePost(overrides: Partial<PlazaPost> = {}): PlazaPost {
  return {
    postId: "post-mine",
    provenance: "server",
    sync: "synced",
    mine: true,
    title: "주간 액션물 선화 대타",
    studioName: null,
    genre: null,
    slots: [{ slotId: "s1", roleCode: "001.003", requiredCount: 1, filledIds: [], budgetPerCutKrw: 18000, urgent: true }],
    ...overrides,
  };
}

export function fakePlazaData(overrides: Partial<PlazaData> = {}): PlazaData {
  return {
    people: [],
    posts: [],
    liveness: "live",
    asOfMs: 0,
    hiddenStaleCount: 0,
    self: { visible: false, roleCode: null, availability: null, tools: [], cutRateKrw: undefined },
    actor: { userId: "me-1", displayName: "나작가" },
    streamEvents: [],
    reload: () => undefined,
    postOpening: () => Promise.resolve(),
    retryPost: () => Promise.resolve(),
    discardPost: () => undefined,
    hidePost: () => undefined,
    assign: () => Promise.resolve({}),
    assignedToMe: [],
    setSelf: () => Promise.resolve(),
    leavePlaza: () => undefined,
    ...overrides,
  };
}
