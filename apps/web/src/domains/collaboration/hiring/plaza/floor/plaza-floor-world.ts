/**
 * 광장 바닥의 세계 좌표. 칸 6개 = 직군 분야 6개(가로형 3×2, 세로형 2×3).
 * 위치는 세계 단위(가로형 1200×800, 세로형 800×1200)이고 화면에는 배율 s를 곱해 transform으로만 쓴다.
 */

import { PLAZA_ZONE_ORDER } from "../plaza-guild-icons";
import type { PlazaZoneId } from "../plaza-types";

export type FloorLayout = "landscape" | "portrait";

export interface FloorPoint {
  readonly x: number;
  readonly y: number;
}

export interface FloorRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface FloorZone {
  readonly id: PlazaZoneId;
  /** 0–5, 키보드 1–6과 같은 순서. */
  readonly index: number;
  readonly rect: FloorRect;
}

export interface FloorWorld {
  readonly layout: FloorLayout;
  readonly width: number;
  readonly height: number;
  readonly zones: readonly FloorZone[];
}

/** 세계 바깥 여백·칸 사이 홈. */
export const FLOOR_OUTER = 24;
export const FLOOR_GUTTER = 24;
/** 칸 위 간판 띠(사람 자리 없음, 쪽지 자리)와 칸 안쪽 여백. */
export const FLOOR_SIGN_BAND = 64;
export const FLOOR_ZONE_PAD = 24;
/** 걸을 수 있는 경계: 세계 가장자리에서 16 안쪽. */
export const FLOOR_EDGE = 16;

function buildWorld(layout: FloorLayout): FloorWorld {
  const landscape = layout === "landscape";
  const width = landscape ? 1200 : 800;
  const height = landscape ? 800 : 1200;
  const cols = landscape ? 3 : 2;
  const rows = landscape ? 2 : 3;
  const cellW = (width - FLOOR_OUTER * 2 - FLOOR_GUTTER * (cols - 1)) / cols;
  const cellH = (height - FLOOR_OUTER * 2 - FLOOR_GUTTER * (rows - 1)) / rows;
  const zones = PLAZA_ZONE_ORDER.map((id, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    return {
      id,
      index,
      rect: { x: FLOOR_OUTER + col * (cellW + FLOOR_GUTTER), y: FLOOR_OUTER + row * (cellH + FLOOR_GUTTER), w: cellW, h: cellH },
    };
  });
  return Object.freeze({ layout, width, height, zones: Object.freeze(zones) });
}

const WORLDS: Readonly<Record<FloorLayout, FloorWorld>> = Object.freeze({
  landscape: buildWorld("landscape"),
  portrait: buildWorld("portrait"),
});

export function floorWorld(layout: FloorLayout): FloorWorld {
  return WORLDS[layout];
}

/** 무대 크기 → 배치. 크기가 0이면 null(배치·자리·rAF를 계산하지 않는다). */
export function pickLayout(stageW: number, stageH: number): FloorLayout | null {
  if (!(stageW > 0) || !(stageH > 0)) return null;
  return stageW >= 600 && stageW / stageH >= 1.0 ? "landscape" : "portrait";
}

export type FloorViewMode = "fit" | "follow";

/** 가로형은 늘 한눈 보기. 세로형은 폭 맞춤 따라가기, [전체 보기]면 한눈 보기. */
export function floorScale(world: FloorWorld, stageW: number, stageH: number, mode: FloorViewMode): number {
  if (world.layout === "portrait" && mode === "follow") return stageW / world.width;
  return Math.min(stageW / world.width, stageH / world.height);
}

export function zoneRect(world: FloorWorld, zone: PlazaZoneId): FloorRect {
  const found = world.zones.find((z) => z.id === zone);
  return found ? found.rect : world.zones[0].rect;
}

export function zoneCenter(world: FloorWorld, zone: PlazaZoneId): FloorPoint {
  const r = zoneRect(world, zone);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/** 사람 자리 영역: 칸에서 위 간판 띠와 나머지 안쪽 여백을 뺀 사각형. */
export function seatArea(rect: FloorRect): FloorRect {
  return {
    x: rect.x + FLOOR_ZONE_PAD,
    y: rect.y + FLOOR_SIGN_BAND,
    w: rect.w - FLOOR_ZONE_PAD * 2,
    h: rect.h - FLOOR_SIGN_BAND - FLOOR_ZONE_PAD,
  };
}

function contains(rect: FloorRect, p: FloorPoint): boolean {
  return p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h;
}

/** 칸 판정. 홈(칸 사이 길) 위에서는 직전 칸을 유지해 깜빡이지 않는다. */
export function zoneAt(world: FloorWorld, p: FloorPoint, prev: PlazaZoneId | null): PlazaZoneId | null {
  for (const zone of world.zones) {
    if (contains(zone.rect, p)) return zone.id;
  }
  return prev;
}

export function clampToWorld(world: FloorWorld, p: FloorPoint): FloorPoint {
  return {
    x: Math.min(world.width - FLOOR_EDGE, Math.max(FLOOR_EDGE, p.x)),
    y: Math.min(world.height - FLOOR_EDGE, Math.max(FLOOR_EDGE, p.y)),
  };
}

/** 가운데 길 교차점. */
export function defaultStart(world: FloorWorld): FloorPoint {
  return world.layout === "landscape" ? { x: 600, y: 400 } : { x: 400, y: 600 };
}

const POS_KEY_PREFIX = "toonstudio.plaza.floor.pos.";

export function readSavedPosition(layout: FloorLayout): FloorPoint | null {
  try {
    const raw = window.sessionStorage.getItem(POS_KEY_PREFIX + layout);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { x, y } = parsed as { x?: unknown; y?: unknown };
    return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  } catch {
    return null;
  }
}

export function writeSavedPosition(layout: FloorLayout, p: FloorPoint): void {
  try {
    window.sessionStorage.setItem(POS_KEY_PREFIX + layout, JSON.stringify({ x: Math.round(p.x), y: Math.round(p.y) }));
  } catch {
    // 비공개 창 등 저장소를 쓸 수 없으면 위치를 기억하지 않는다(다음 방문은 가운데에서 시작).
  }
}

/** 출발점: 주소의 zone(최우선) → 이 세션의 마지막 위치 → 가운데 길 교차점. */
export function startPoint(world: FloorWorld, startZone: PlazaZoneId | null, saved: FloorPoint | null): FloorPoint {
  if (startZone) return zoneCenter(world, startZone);
  if (saved) return clampToWorld(world, saved);
  return defaultStart(world);
}
