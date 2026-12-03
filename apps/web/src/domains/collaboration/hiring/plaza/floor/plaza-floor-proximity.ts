/**
 * 근접과 카드. 걷는 동안에는 카드를 띄우지 않고(반경 안 사람은 테두리 강조만),
 * 멈춘 지 160ms가 지나면 대화 반경 안 가장 가까운 한 명에게 카드를 연다.
 * 토큰 누르기·키보드로 고른 카드는 즉시 열리고, 걷는 동안 그 토큰에 고정된다.
 */

import type { PlazaZoneId } from "../plaza-types";

import type { FloorPoint } from "./plaza-floor-world";

export const TALK_ENTER_PX = 64;
export const TALK_EXIT_PX = 80;
export const ALERT_PX = 140;
export const STILL_MS = 160;

export type FloorCardTarget = { readonly kind: "person"; readonly id: string } | { readonly kind: "zone"; readonly id: PlazaZoneId };
export type CardOpener = "pointer" | "keyboard";

export interface ProximityState {
  readonly card: FloorCardTarget | null;
  readonly openedBy: CardOpener | null;
  /** 토큰 누르기·키보드로 고른 카드(걷는 동안에도 유지). */
  readonly pinned: boolean;
  /** 멈춘 시각(ms). 걷는 중이면 null. */
  readonly stillSinceMs: number | null;
  /** 한 번이라도 걸었는지. 처음 열었을 때 칸 카드가 저절로 뜨지 않게 한다. */
  readonly hasWalked: boolean;
}

export const INITIAL_PROXIMITY: ProximityState = Object.freeze({ card: null, openedBy: null, pinned: false, stillSinceMs: null, hasWalked: false });

export interface ProximityPerson {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

export interface ProximityInput {
  readonly me: FloorPoint;
  readonly moving: boolean;
  readonly nowMs: number;
  readonly people: readonly ProximityPerson[];
  readonly zoneId: PlazaZoneId | null;
  readonly scale: number;
}

function dist(a: FloorPoint, b: FloorPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 반경 안 사람을 가까운 순(동률이면 id 사전순)으로. 반경은 화면 px. */
export function peopleWithin(me: FloorPoint, people: readonly ProximityPerson[], radiusPx: number, scale: number): readonly ProximityPerson[] {
  const r = radiusPx / scale;
  return people
    .map((p) => ({ p, d: dist(me, p) }))
    .filter((e) => e.d <= r)
    .sort((a, b) => a.d - b.d || (a.p.id < b.p.id ? -1 : a.p.id > b.p.id ? 1 : 0))
    .map((e) => e.p);
}

export function sameCard(a: FloorCardTarget | null, b: FloorCardTarget | null): boolean {
  if (a === null || b === null) return a === b;
  return a.kind === b.kind && a.id === b.id;
}

/** 직접 고른 카드(토큰 누르기·간판·키보드). */
export function pinCard(state: ProximityState, card: FloorCardTarget, openedBy: CardOpener): ProximityState {
  return { ...state, card, openedBy, pinned: true };
}

export function closeCard(state: ProximityState): ProximityState {
  return { ...state, card: null, openedBy: null, pinned: false };
}

/** 프레임마다 부른다. 바뀐 것이 없으면 같은 객체를 돌려준다. */
export function stepProximity(state: ProximityState, input: ProximityInput): ProximityState {
  if (input.moving) {
    const next: ProximityState = {
      card: state.pinned ? state.card : null,
      openedBy: state.pinned ? state.openedBy : null,
      pinned: state.pinned,
      stillSinceMs: null,
      hasWalked: true,
    };
    return next.card === state.card && next.stillSinceMs === null && state.stillSinceMs === null && state.hasWalked ? state : next;
  }
  const stillSince = state.stillSinceMs ?? input.nowMs;
  if (input.nowMs - stillSince < STILL_MS) {
    return state.stillSinceMs === stillSince ? state : { ...state, stillSinceMs: stillSince };
  }
  // 멈춘 상태가 160ms 이어졌다.
  if (state.pinned && state.card) {
    if (state.card.kind === "zone") return state.stillSinceMs === stillSince ? state : { ...state, stillSinceMs: stillSince };
    const pinnedPerson = input.people.find((p) => p.id === state.card?.id);
    if (pinnedPerson && dist(input.me, pinnedPerson) <= TALK_EXIT_PX / input.scale) {
      // 도착했다 — 이제 보통 근접 카드처럼 다룬다(멀어지면 닫힌다).
      return { ...state, pinned: false, stillSinceMs: stillSince };
    }
    return state.stillSinceMs === stillSince ? state : { ...state, stillSinceMs: stillSince };
  }
  const current = state.card && state.card.kind === "person" ? input.people.find((p) => p.id === state.card?.id) : undefined;
  let card: FloorCardTarget | null = null;
  if (current && dist(input.me, current) <= TALK_EXIT_PX / input.scale) {
    card = state.card;
  } else {
    const nearest = peopleWithin(input.me, input.people, TALK_ENTER_PX, input.scale)[0];
    if (nearest) card = { kind: "person", id: nearest.id };
    else if (input.zoneId && state.hasWalked) card = { kind: "zone", id: input.zoneId };
  }
  if (sameCard(card, state.card) && state.stillSinceMs === stillSince) return state;
  return {
    card: sameCard(card, state.card) ? state.card : card,
    openedBy: card ? (sameCard(card, state.card) ? state.openedBy : "pointer") : null,
    pinned: false,
    stillSinceMs: stillSince,
    hasWalked: state.hasWalked,
  };
}

/** 카드 판정을 위해 rAF를 더 돌려야 하는지(멈춘 뒤 160ms를 기다리는 중). */
export function proximityPending(state: ProximityState, nowMs: number): boolean {
  return state.stillSinceMs === null || nowMs - state.stillSinceMs < STILL_MS;
}
