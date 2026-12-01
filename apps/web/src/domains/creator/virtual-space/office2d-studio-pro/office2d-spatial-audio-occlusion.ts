/**
 * O(1) 공간 해시 근접 쿼리 · 프라이빗 회의실 자동 방음 격리(gain = 0) · 벽체 슬랩 레이캐스트 음향 차폐 엔진.
 */

export interface Office2dWallAabb {
  readonly id: string;
  readonly labelKo?: string;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly blocksMovement: boolean;
  /** 벽체 1겹 통과 시 감쇠 데시벨(기본 9 dB). */
  readonly acousticAttenuationDb?: number;
}

export interface Office2dPrivateRoomZone {
  readonly id: string;
  readonly labelKo: string;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly soundproof: boolean;
}

export interface Office2dSpatialPeerPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly privateRoomId?: string | null;
}

export interface Office2dSpatialPeerAudio {
  readonly peerId: string;
  readonly distancePx: number;
  readonly audible: boolean;
  readonly inTalkRadius: boolean;
  readonly gain: number;
  readonly pan: number;
  readonly wallOcclusionCount: number;
  readonly lowpassCutoffHz: number;
  readonly isolatedByPrivateRoom: boolean;
  readonly occludedWallIds: readonly string[];
}

export interface Office2dSpatialAudioSnapshot {
  readonly listenerPrivateRoomId: string | null;
  readonly peers: readonly Office2dSpatialPeerAudio[];
  readonly nearbyTalkPeerIds: readonly string[];
  readonly hashCellSizePx: number;
  readonly candidateCount: number;
}

const DEFAULT_WALL_ATTENUATION_DB = 9.0;
const LOWPASS_BY_WALL_COUNT = [20_000, 1_400, 680, 360] as const;

function safeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function normalizeWallAabb(wall: Office2dWallAabb): {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
} {
  const x0 = safeFinite(wall.minX, 0);
  const x1 = safeFinite(wall.maxX, x0);
  const y0 = safeFinite(wall.minY, 0);
  const y1 = safeFinite(wall.maxY, y0);
  return {
    minX: Math.min(x0, x1),
    minY: Math.min(y0, y1),
    maxX: Math.max(x0, x1),
    maxY: Math.max(y0, y1),
  };
}

export function findPrivateRoomForPoint(
  x: number,
  y: number,
  privateRooms: readonly Office2dPrivateRoomZone[],
): Office2dPrivateRoomZone | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  for (const room of privateRooms) {
    if (!room.soundproof) continue;
    const minX = Math.min(room.minX, room.maxX);
    const maxX = Math.max(room.minX, room.maxX);
    const minY = Math.min(room.minY, room.maxY);
    const maxY = Math.max(room.minY, room.maxY);
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
      return room;
    }
  }
  return null;
}

/** O(1) 셀 조회 기반 2D 공간 해시 그리드. */
export class Office2dSpatialHashGrid<
  T extends { readonly id: string; readonly x: number; readonly y: number },
> {
  readonly cellSize: number;
  private readonly cells = new Map<string, T[]>();

  constructor(cellSize = 128) {
    this.cellSize = Math.max(16, safeFinite(cellSize, 128));
  }

  clear(): void {
    this.cells.clear();
  }

  private key(cx: number, cy: number): string {
    return `${cx}:${cy}`;
  }

  insert(item: T): void {
    const cx = Math.floor(safeFinite(item.x, 0) / this.cellSize);
    const cy = Math.floor(safeFinite(item.y, 0) / this.cellSize);
    const k = this.key(cx, cy);
    const bucket = this.cells.get(k);
    if (bucket) bucket.push(item);
    else this.cells.set(k, [item]);
  }

  queryRadius(x: number, y: number, radiusPx: number): readonly T[] {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(radiusPx) || radiusPx < 0) {
      return [];
    }
    const minCx = Math.floor((x - radiusPx) / this.cellSize);
    const maxCx = Math.floor((x + radiusPx) / this.cellSize);
    const minCy = Math.floor((y - radiusPx) / this.cellSize);
    const maxCy = Math.floor((y + radiusPx) / this.cellSize);
    const results: T[] = [];
    for (let cy = minCy; cy <= maxCy; cy += 1) {
      for (let cx = minCx; cx <= maxCx; cx += 1) {
        const bucket = this.cells.get(this.key(cx, cy));
        if (bucket) {
          for (const item of bucket) results.push(item);
        }
      }
    }
    return results;
  }
}

/** 선분 (ax,ay) -> (bx,by) 와 AABB 교차 여부(Kay-Kajiya slab method, t in (0,1)). */
function segmentIntersectsAabb(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  box: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number },
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (ax < box.minX || ax > box.maxX) return false;
  } else {
    const invD = 1 / dx;
    let t1 = (box.minX - ax) * invD;
    let t2 = (box.maxX - ax) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dy) < 1e-8) {
    if (ay < box.minY || ay > box.maxY) return false;
  } else {
    const invD = 1 / dy;
    let t1 = (box.minY - ay) * invD;
    let t2 = (box.maxY - ay) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return tMax > 0 && tMin < 1;
}

/** 두 아바타 사이 선분이 가로지르는 벽체 AABB 목록을 슬랩 레이캐스트로 계산한다. */
export function raycastWallOcclusions(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  walls: readonly Office2dWallAabb[],
): readonly Office2dWallAabb[] {
  if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by)) {
    return [];
  }
  if (Math.hypot(bx - ax, by - ay) < 1e-4) return [];
  const hits: Office2dWallAabb[] = [];
  for (const wall of walls) {
    if (segmentIntersectsAabb(ax, ay, bx, by, normalizeWallAabb(wall))) {
      hits.push(wall);
    }
  }
  return hits;
}

/**
 * 공간 해시 근접 쿼리 + 프라이빗 회의실 완전 방음(gain = 0) + 벽체 음향 차폐(lowpassCutoffHz & gain).
 */
export function computeSpatialAudioAndProximity(input: {
  readonly listener: Office2dSpatialPeerPoint;
  readonly peers: readonly Office2dSpatialPeerPoint[];
  readonly walls: readonly Office2dWallAabb[];
  readonly privateRooms: readonly Office2dPrivateRoomZone[];
  readonly talkRadiusPx?: number;
  readonly maxHearRadiusPx?: number;
  readonly cellSizePx?: number;
}): Office2dSpatialAudioSnapshot {
  const talkRadiusPx = Math.max(24, safeFinite(input.talkRadiusPx ?? 160, 160));
  const maxHearRadiusPx = Math.max(talkRadiusPx, safeFinite(input.maxHearRadiusPx ?? 380, 380));
  const cellSizePx = Math.max(32, safeFinite(input.cellSizePx ?? talkRadiusPx, talkRadiusPx));

  const lx = safeFinite(input.listener.x, 0);
  const ly = safeFinite(input.listener.y, 0);
  const listenerRoom =
    input.listener.privateRoomId !== undefined
      ? input.listener.privateRoomId
      : (findPrivateRoomForPoint(lx, ly, input.privateRooms)?.id ?? null);

  const grid = new Office2dSpatialHashGrid<Office2dSpatialPeerPoint>(cellSizePx);
  for (const peer of input.peers) {
    if (peer.id !== input.listener.id) grid.insert(peer);
  }
  const nearCandidates = new Set(grid.queryRadius(lx, ly, maxHearRadiusPx).map((p) => p.id));

  const peerAudios: Office2dSpatialPeerAudio[] = [];
  const nearbyTalkPeerIds: string[] = [];

  for (const peer of input.peers) {
    if (peer.id === input.listener.id) continue;
    const px = safeFinite(peer.x, 0);
    const py = safeFinite(peer.y, 0);
    const dx = px - lx;
    const dy = py - ly;
    const distancePx = Math.hypot(dx, dy);
    const peerRoom =
      peer.privateRoomId !== undefined
        ? peer.privateRoomId
        : (findPrivateRoomForPoint(px, py, input.privateRooms)?.id ?? null);

    // 프라이빗 방음 회의실 격리: 내부 ↔ 외부 또는 서로 다른 방음실 사이는 gain = 0 완전 차단
    if (listenerRoom !== peerRoom) {
      peerAudios.push({
        peerId: peer.id,
        distancePx,
        audible: false,
        inTalkRadius: false,
        gain: 0,
        pan: 0,
        wallOcclusionCount: 0,
        lowpassCutoffHz: 200,
        isolatedByPrivateRoom: true,
        occludedWallIds: [],
      });
      continue;
    }

    if (!nearCandidates.has(peer.id) || distancePx > maxHearRadiusPx) {
      peerAudios.push({
        peerId: peer.id,
        distancePx,
        audible: false,
        inTalkRadius: false,
        gain: 0,
        pan: clamp(dx / talkRadiusPx, -1, 1),
        wallOcclusionCount: 0,
        lowpassCutoffHz: LOWPASS_BY_WALL_COUNT[0],
        isolatedByPrivateRoom: false,
        occludedWallIds: [],
      });
      continue;
    }

    const occludedWalls = raycastWallOcclusions(lx, ly, px, py, input.walls);
    const wallCount = occludedWalls.length;
    const lowpassCutoffHz =
      LOWPASS_BY_WALL_COUNT[Math.min(wallCount, LOWPASS_BY_WALL_COUNT.length - 1)] ?? 360;

    const intimateRadius = talkRadiusPx * 0.45;
    let distanceGain = 1;
    if (distancePx > intimateRadius) {
      const t = clamp(
        (distancePx - intimateRadius) / Math.max(1, maxHearRadiusPx - intimateRadius),
        0,
        1,
      );
      distanceGain = 0.5 * (1 + Math.cos(Math.PI * t));
    }

    let occlusionFactor = 1;
    for (const wall of occludedWalls) {
      const db = Math.max(
        0,
        safeFinite(wall.acousticAttenuationDb ?? DEFAULT_WALL_ATTENUATION_DB, DEFAULT_WALL_ATTENUATION_DB),
      );
      occlusionFactor *= Math.pow(10, -db / 20);
    }

    const gain = clamp(distanceGain * occlusionFactor, 0, 1);
    const audible = gain > 0.015;
    const inTalkRadius = audible && distancePx <= talkRadiusPx;
    if (inTalkRadius) nearbyTalkPeerIds.push(peer.id);

    peerAudios.push({
      peerId: peer.id,
      distancePx,
      audible,
      inTalkRadius,
      gain,
      pan: clamp(dx / talkRadiusPx, -1, 1),
      wallOcclusionCount: wallCount,
      lowpassCutoffHz,
      isolatedByPrivateRoom: false,
      occludedWallIds: occludedWalls.map((w) => w.id),
    });
  }

  peerAudios.sort((a, b) => a.distancePx - b.distancePx || a.peerId.localeCompare(b.peerId));

  return {
    listenerPrivateRoomId: listenerRoom,
    peers: peerAudios,
    nearbyTalkPeerIds,
    hashCellSizePx: cellSizePx,
    candidateCount: nearCandidates.size,
  };
}
