/**
 * 모집 쪽지 배치. 모집의 빈자리마다 그 직군 분야 칸 간판 띠 오른쪽에 쪽지 하나(오른쪽부터 왼쪽으로).
 * 칸 폭이 좁으면 간판 이름 자리를 남기고 들어가는 만큼만(최대 3장), 넘치면 마지막 자리를 +N 쪽지로 바꾼다.
 * 쪽지가 없는 칸에는 "여기에 모집이 붙는다"는 점선 빈 쪽지 윤곽 하나.
 */

import { isSlotFull } from "../plaza-fit";
import { zoneOfRole } from "../plaza-guild-icons";
import type { PlazaPost, PlazaZoneId, Provenance, SyncState } from "../plaza-types";

import { FLOOR_SIGN_BAND } from "./plaza-floor-world";
import type { FloorWorld } from "./plaza-floor-world";

export const NOTE_SPACING_PX = 52;
export const NOTE_MAX_PER_ZONE = 3;
/** 간판(아이콘 + 분야 이름)이 쓰는 폭(px). */
export const NOTE_SIGN_RESERVE_PX = 120;
const NOTE_RIGHT_INSET_PX = 30;

export interface FloorNote {
  readonly kind: "note";
  readonly key: string;
  readonly zone: PlazaZoneId;
  readonly postId: string;
  readonly slotId: string;
  readonly title: string;
  readonly open: number;
  readonly total: number;
  readonly urgent: boolean;
  readonly sync: SyncState;
  readonly provenance: Provenance;
  /** 세계 좌표(쪽지 가운데). */
  readonly x: number;
  readonly y: number;
}

export interface FloorNoteOverflow {
  readonly kind: "more";
  readonly key: string;
  readonly zone: PlazaZoneId;
  readonly count: number;
  /** 누르면 열 모집(넘친 것 중 첫 번째). */
  readonly postId: string;
  readonly x: number;
  readonly y: number;
}

export interface FloorNotePlaceholder {
  readonly kind: "placeholder";
  readonly key: string;
  readonly zone: PlazaZoneId;
  readonly x: number;
  readonly y: number;
}

export type FloorNoteItem = FloorNote | FloorNoteOverflow | FloorNotePlaceholder;

interface OpenSpot {
  readonly post: PlazaPost;
  readonly slotId: string;
  readonly open: number;
  readonly total: number;
  readonly urgent: boolean;
}

/** 칸 폭(px)에 들어가는 쪽지 수(1–3). */
export function notesPerZone(zoneWidthPx: number): number {
  return Math.min(NOTE_MAX_PER_ZONE, Math.max(1, Math.floor((zoneWidthPx - NOTE_SIGN_RESERVE_PX) / NOTE_SPACING_PX)));
}

export function layoutNotes(world: FloorWorld, posts: readonly PlazaPost[], scale: number): readonly FloorNoteItem[] {
  if (!(scale > 0)) return [];
  const byZone = new Map<PlazaZoneId, OpenSpot[]>();
  for (const post of posts) {
    for (const slot of post.slots) {
      if (isSlotFull(slot)) continue;
      const zone = zoneOfRole(slot.roleCode);
      const list = byZone.get(zone) ?? [];
      list.push({ post, slotId: slot.slotId, open: slot.requiredCount - slot.filledIds.length, total: slot.requiredCount, urgent: slot.urgent });
      byZone.set(zone, list);
    }
  }
  const items: FloorNoteItem[] = [];
  for (const zone of world.zones) {
    const right = zone.rect.x + zone.rect.w - NOTE_RIGHT_INSET_PX / scale;
    const y = zone.rect.y + FLOOR_SIGN_BAND / 2;
    const xAt = (i: number) => right - (i * NOTE_SPACING_PX) / scale;
    const spots = byZone.get(zone.id) ?? [];
    if (spots.length === 0) {
      items.push({ kind: "placeholder", key: `placeholder:${zone.id}`, zone: zone.id, x: xAt(0), y });
      continue;
    }
    const cap = notesPerZone(zone.rect.w * scale);
    const shown = spots.length > cap ? spots.slice(0, cap - 1) : spots;
    shown.forEach((spot, i) => {
      items.push({
        kind: "note",
        key: `note:${spot.post.postId}:${spot.slotId}`,
        zone: zone.id,
        postId: spot.post.postId,
        slotId: spot.slotId,
        title: spot.post.title,
        open: spot.open,
        total: spot.total,
        urgent: spot.urgent,
        sync: spot.post.sync,
        provenance: spot.post.provenance,
        x: xAt(i),
        y,
      });
    });
    if (spots.length > cap) {
      const rest = spots.slice(cap - 1);
      items.push({ kind: "more", key: `more:${zone.id}`, zone: zone.id, count: rest.length, postId: rest[0].post.postId, x: xAt(cap - 1), y });
    }
  }
  return items;
}
