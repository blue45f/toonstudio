/**
 * 다른 사람의 자리. 걷는 위치는 서버에 없으므로 사람은 자기 분야 칸의 격자 자리에 앉는다.
 * 토큰·이름표는 배율과 상관없이 화면 크기가 같아서, 격자 간격을 화면 px로 정하고 세계 단위로 바꾼다.
 * 겹침 0은 격자로 보장한다: 같은 칸 안뿐 아니라 옆 칸 자리와도 가로 104px 또는 세로 68px 이상 떨어진다.
 * 칸 사이 길 위 명소와 겹치는 자리는 쓰지 않는다.
 */

import { dropSeatsUnderLandmarks } from "../avatar/plaza-avatar-catalog";
import type { PlazaAvailability, PlazaPerson, PlazaZoneId } from "../plaza-types";

import { FLOOR_GUTTER, FLOOR_SIGN_BAND, FLOOR_ZONE_PAD, seatArea } from "./plaza-floor-world";
import type { FloorPoint, FloorWorld } from "./plaza-floor-world";

/** 화면 px: 이름표 최대 폭 96 + 여유 8 / 원 40 + 이름표 16 + 여유 12. */
export const SEAT_GAP_X_PX = 104;
export const SEAT_GAP_Y_PX = 68;
const MIN_GAP_WORLD = 64;
/** 옆 칸 자리 영역 사이 세계 거리(가로: 안쪽 여백 둘 + 홈, 세로: 안쪽 여백 + 홈 + 간판 띠). */
const CROSS_GAP_X = FLOOR_ZONE_PAD * 2 + FLOOR_GUTTER;
const CROSS_GAP_Y = FLOOR_ZONE_PAD + FLOOR_GUTTER + FLOOR_SIGN_BAND;

export interface SeatedPerson {
  readonly person: PlazaPerson;
  readonly x: number;
  readonly y: number;
}

export interface CrowdToken {
  readonly zone: PlazaZoneId;
  readonly x: number;
  readonly y: number;
  /** 자리에 앉지 못한 사람 수. */
  readonly count: number;
}

export interface SeatLayout {
  readonly seated: readonly SeatedPerson[];
  readonly crowds: readonly CrowdToken[];
}

const EMPTY_LAYOUT: SeatLayout = Object.freeze({ seated: Object.freeze([]), crowds: Object.freeze([]) });

export function seatSpacing(scale: number): { readonly gx: number; readonly gy: number } {
  return { gx: Math.max(MIN_GAP_WORLD, SEAT_GAP_X_PX / scale), gy: Math.max(MIN_GAP_WORLD, SEAT_GAP_Y_PX / scale) };
}

/** 한 칸의 자리 좌표(위→아래, 왼→오). 격자는 자리 영역 가운데에 놓는다. */
export function zoneSeats(world: FloorWorld, zone: PlazaZoneId, scale: number): readonly FloorPoint[] {
  if (!(scale > 0)) return [];
  const found = world.zones.find((z) => z.id === zone);
  if (!found) return [];
  const area = seatArea(found.rect);
  const { gx, gy } = seatSpacing(scale);
  // cols·gx ≤ 영역 폭 + 옆 칸까지의 거리 → 옆 칸 자리와도 gx 이상 떨어진다(세로도 같다).
  const cols = Math.max(1, Math.floor((area.w + CROSS_GAP_X) / gx));
  const rows = Math.max(1, Math.floor((area.h + CROSS_GAP_Y) / gy));
  const x0 = area.x + (area.w - (cols - 1) * gx) / 2;
  const y0 = area.y + (area.h - (rows - 1) * gy) / 2;
  const seats: FloorPoint[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) seats.push({ x: x0 + c * gx, y: y0 + r * gy });
  }
  return seats;
}

const AVAILABILITY_ORDER: Readonly<Record<PlazaAvailability, number>> = { now: 0, "with-notice": 1, "on-deadline": 2 };

function byStatusThenName(a: PlazaPerson, b: PlazaPerson): number {
  const av = AVAILABILITY_ORDER[a.availability] - AVAILABILITY_ORDER[b.availability];
  if (av !== 0) return av;
  const name = a.name.localeCompare(b.name);
  return name !== 0 ? name : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 문자열 해시(FNV-1a). 새로고침해도 같은 자리에 앉게 한다. */
export function seatHash(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * 사람을 자리에 앉힌다.
 * - rankFor가 값을 주면(고른 자리가 있을 때) 적합 순 → 상태 → 이름 순으로 0번 자리부터.
 * - 아니면 사람마다 hash(id)로 첫 자리를 정하고, 차 있으면 다음 자리.
 * - 자리보다 사람이 많으면 마지막 자리를 무리 토큰(+N)으로 바꾼다(사람 수 합계 보존).
 */
export function layoutSeats(
  world: FloorWorld,
  people: readonly PlazaPerson[],
  scale: number,
  rankFor?: (person: PlazaPerson) => number | undefined,
): SeatLayout {
  if (!(scale > 0) || people.length === 0) return EMPTY_LAYOUT;
  const seated: SeatedPerson[] = [];
  const crowds: CrowdToken[] = [];
  for (const zone of world.zones) {
    const inZone = people.filter((p) => p.zone === zone.id);
    if (inZone.length === 0) continue;
    // 명소는 칸 사이 길에 고정이라, 칸 가장자리 자리가 명소 밑으로 들어가면 그 자리만 비운다(칸마다 자리는 남는다).
    const grid = zoneSeats(world, zone.id, scale);
    const open = dropSeatsUnderLandmarks(world, scale, grid);
    const seats = open.length > 0 ? open : grid;
    const ranked = rankFor !== undefined && inZone.some((p) => rankFor(p) !== undefined);
    const sorted = [...inZone].sort((a, b) => {
      if (ranked) {
        const diff = (rankFor(b) ?? -1) - (rankFor(a) ?? -1);
        if (diff !== 0) return diff;
      }
      return byStatusThenName(a, b);
    });
    if (sorted.length > seats.length) {
      const shown = sorted.slice(0, seats.length - 1);
      shown.forEach((person, i) => seated.push({ person, x: seats[i].x, y: seats[i].y }));
      const last = seats[seats.length - 1];
      crowds.push({ zone: zone.id, x: last.x, y: last.y, count: sorted.length - shown.length });
      continue;
    }
    if (ranked) {
      sorted.forEach((person, i) => seated.push({ person, x: seats[i].x, y: seats[i].y }));
      continue;
    }
    const taken = new Array<boolean>(seats.length).fill(false);
    const byId = [...sorted].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const person of byId) {
      let index = seatHash(person.id) % seats.length;
      while (taken[index]) index = (index + 1) % seats.length;
      taken[index] = true;
      seated.push({ person, x: seats[index].x, y: seats[index].y });
    }
  }
  return { seated, crowds };
}
