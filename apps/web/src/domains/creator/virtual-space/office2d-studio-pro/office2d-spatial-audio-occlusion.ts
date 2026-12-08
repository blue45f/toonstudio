/**
 * O(1) 공간 해시 근접 쿼리 · 프라이빗 회의실 자동 방음 격리(gain = 0) · 벽체 슬랩 레이캐스트 음향 차폐 엔진.
 *
 * 보안·안정성 불변식:
 * - 방음 격리 판정은 항상 실제 좌표의 기하 영역(findPrivateRoomForPoint)을 정본으로 사용한다.
 *   호출자가 넘긴 privateRoomId 힌트가 기하 결과와 불일치하거나 미등록 ID이면 fail-closed(gain = 0)로 격리한다.
 * - 공간 해시 조회는 셀 스팬이 상한을 넘으면 점유 버킷만 순회해 초대형 반경 DoS/프리징을 원천 차단한다.
 * - 벽체 레이캐스트는 스치기(tMax - tMin <= 1e-6) 및 끝점이 박스 내부에 있는 경우를 오탐하지 않는다.
 */

import type { StudioWasm64ExtendedSuiteRuntime } from "../../wasm64-runtime-bridge/wasm64-extended-suite-types";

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
  /** 검증용 힌트(정본은 항상 좌표 기하 판정이며, 불일치 시 fail-closed 격리). */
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
const MAX_HASH_GRID_SCAN_CELLS = 256;
const MAX_SPATIAL_HEAR_RADIUS_PX = 10_000;
const RAYCAST_GRAZE_EPS = 1e-6;

let activeAudioWasmRuntime: StudioWasm64ExtendedSuiteRuntime | null = null;
let sharedAudioWarmUpPromise: Promise<boolean> | null = null;

/** 2D 공간 음향 차폐 계산이 사용할 Rust WASM64 런타임을 설정한다. */
export function setSpatialAudioWasm64Runtime(
  runtime: StudioWasm64ExtendedSuiteRuntime | null,
): void {
  activeAudioWasmRuntime = runtime;
}

/** 현재 등록된 2D 공간 음향 WASM64 런타임을 반환한다. */
export function getSpatialAudioWasm64Runtime(): StudioWasm64ExtendedSuiteRuntime | null {
  return activeAudioWasmRuntime;
}

/** 비동기 동적 로더로 2D 공간 음향 WASM64 커널을 예열한다. */
export function warmUpSpatialAudioWasm64(): Promise<boolean> {
  if (activeAudioWasmRuntime?.virtualSpaceSim) return Promise.resolve(true);
  if (typeof fetch !== "function") return Promise.resolve(false);
  if (!sharedAudioWarmUpPromise) {
    sharedAudioWarmUpPromise = import("../../wasm64-runtime-bridge/wasm64-extended-suite-loader")
      .then((mod) => mod.loadStudioWasm64ExtendedSuiteRuntime())
      .then((runtime) => {
        if (!runtime?.virtualSpaceSim) return false;
        activeAudioWasmRuntime = runtime;
        return true;
      })
      .catch(() => false);
  }
  return sharedAudioWarmUpPromise;
}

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

function pointInsideAabb(
  x: number,
  y: number,
  box: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number },
): boolean {
  return x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
}

export function findPrivateRoomForPoint(
  x: number,
  y: number,
  privateRooms: readonly Office2dPrivateRoomZone[],
): Office2dPrivateRoomZone | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  for (const room of privateRooms) {
    if (!room.soundproof) continue;
    if (!Number.isFinite(room.minX) || !Number.isFinite(room.maxX) || !Number.isFinite(room.minY) || !Number.isFinite(room.maxY)) {
      continue;
    }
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

/** O(1) 셀 조회 기반 2D 공간 해시 그리드 (대형 반경 시 점유 버킷 폴백으로 DoS 방지). */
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
    const spanX = maxCx - minCx + 1;
    const spanY = maxCy - minCy + 1;

    // 셀 스팬이 상한을 넘으면 빈 셀을 순회하지 않고 점유된 버킷만 검사한다.
    if (spanX <= 0 || spanY <= 0 || spanX * spanY > MAX_HASH_GRID_SCAN_CELLS) {
      const results: T[] = [];
      const rSq = radiusPx * radiusPx;
      for (const bucket of this.cells.values()) {
        for (const item of bucket) {
          const dx = safeFinite(item.x, 0) - x;
          const dy = safeFinite(item.y, 0) - y;
          if (dx * dx + dy * dy <= rSq) results.push(item);
        }
      }
      return results;
    }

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

/**
 * 선분 (ax,ay) -> (bx,by) 와 AABB의 실질 내부 관통 여부(Kay-Kajiya slab method).
 * - 끝점이 박스 내부에 있으면 차폐 벽체로 오인하지 않는다.
 * - 모서리·경계 스치기(tMax - tMin <= 1e-6)는 벽체 관통으로 취급하지 않는다.
 */
function segmentIntersectsAabb(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  box: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number },
): boolean {
  if (pointInsideAabb(ax, ay, box) || pointInsideAabb(bx, by, box)) {
    return false;
  }
  const dx = bx - ax;
  const dy = by - ay;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (ax <= box.minX || ax >= box.maxX) return false;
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
    if (tMax - tMin <= RAYCAST_GRAZE_EPS) return false;
  }

  if (Math.abs(dy) < 1e-8) {
    if (ay <= box.minY || ay >= box.maxY) return false;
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
    if (tMax - tMin <= RAYCAST_GRAZE_EPS) return false;
  }

  return tMax > 0 && tMin < 1 && tMax - tMin > RAYCAST_GRAZE_EPS;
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
 * 공간 해시 근접 쿼리 + 기하 기반 프라이빗 회의실 완전 방음(gain = 0) + 벽체 음향 차폐 계산.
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
  const talkRadiusPx = clamp(safeFinite(input.talkRadiusPx ?? 160, 160), 24, MAX_SPATIAL_HEAR_RADIUS_PX);
  const maxHearRadiusPx = clamp(
    safeFinite(input.maxHearRadiusPx ?? 380, 380),
    talkRadiusPx,
    MAX_SPATIAL_HEAR_RADIUS_PX,
  );
  const cellSizePx = Math.max(32, safeFinite(input.cellSizePx ?? talkRadiusPx, talkRadiusPx));

  const lx = safeFinite(input.listener.x, 0);
  const ly = safeFinite(input.listener.y, 0);
  // 항상 실제 좌표의 룸 기하 영역에서 파생하며, 호출자 힌트가 불일치하면 fail-closed 격리한다.
  const listenerRoom = findPrivateRoomForPoint(lx, ly, input.privateRooms)?.id ?? null;
  const listenerClaimMismatch =
    input.listener.privateRoomId !== undefined && input.listener.privateRoomId !== listenerRoom;

  const grid = new Office2dSpatialHashGrid<Office2dSpatialPeerPoint>(cellSizePx);
  for (const peer of input.peers) {
    if (peer.id !== input.listener.id) grid.insert(peer);
  }
  const nearCandidates = new Set(grid.queryRadius(lx, ly, maxHearRadiusPx).map((p) => p.id));

  if (activeAudioWasmRuntime?.virtualSpaceSim && input.peers.length > 0) {
    try {
      const roomIndexById = new Map<string, number>();
      let nextRoomIndex = 0;
      for (const room of input.privateRooms) {
        if (!roomIndexById.has(room.id)) {
          roomIndexById.set(room.id, nextRoomIndex);
          nextRoomIndex += 1;
        }
      }
      const otherPeers = input.peers.filter((peer) => peer.id !== input.listener.id);
      const peersInSoa = new Float32Array(otherPeers.length * 3);
      for (let i = 0; i < otherPeers.length; i += 1) {
        const peer = otherPeers[i]!;
        const px = safeFinite(peer.x, 0);
        const py = safeFinite(peer.y, 0);
        const peerRoom = findPrivateRoomForPoint(px, py, input.privateRooms)?.id ?? null;
        const mismatch = peer.privateRoomId !== undefined && peer.privateRoomId !== peerRoom;
        const base = i * 3;
        peersInSoa[base] = px;
        peersInSoa[base + 1] = py;
        peersInSoa[base + 2] = mismatch ? -2 : peerRoom ? (roomIndexById.get(peerRoom) ?? -2) : -1;
      }
      const wallsSoa = new Float32Array(input.walls.length * 5);
      for (let w = 0; w < input.walls.length; w += 1) {
        const wall = input.walls[w]!;
        const box = normalizeWallAabb(wall);
        const base = w * 5;
        wallsSoa[base] = box.minX;
        wallsSoa[base + 1] = box.minY;
        wallsSoa[base + 2] = box.maxX;
        wallsSoa[base + 3] = box.maxY;
        wallsSoa[base + 4] = clamp(
          safeFinite(wall.acousticAttenuationDb ?? DEFAULT_WALL_ATTENUATION_DB, DEFAULT_WALL_ATTENUATION_DB),
          0,
          48,
        );
      }
      const listenerRoomIdx = listenerClaimMismatch
        ? -2
        : listenerRoom
          ? (roomIndexById.get(listenerRoom) ?? -2)
          : -1;
      const wasmAudio = activeAudioWasmRuntime.virtualSpaceSim.evalSpatialAudioOcclusion2d({
        peersInSoa,
        peerCount: otherPeers.length,
        wallsSoa,
        wallCount: input.walls.length,
        listenerX: lx,
        listenerY: ly,
        listenerRoomIdx,
        talkRadiusPx,
        maxHearRadiusPx,
        cellSizePx,
      });

      const peerAudios: Office2dSpatialPeerAudio[] = [];
      const nearbyTalkPeerIds: string[] = [];
      for (let i = 0; i < otherPeers.length; i += 1) {
        const peer = otherPeers[i]!;
        const px = safeFinite(peer.x, 0);
        const py = safeFinite(peer.y, 0);
        const peerRoom = findPrivateRoomForPoint(px, py, input.privateRooms)?.id ?? null;
        const peerClaimMismatch = peer.privateRoomId !== undefined && peer.privateRoomId !== peerRoom;
        const isolated = listenerClaimMismatch || peerClaimMismatch || listenerRoom !== peerRoom;
        const b = i * 7;
        const distancePx = wasmAudio.peerAudioOutSoa[b] ?? 0;
        const audible = (wasmAudio.peerAudioOutSoa[b + 1] ?? 0) >= 0.5;
        const inTalkRadius = (wasmAudio.peerAudioOutSoa[b + 2] ?? 0) >= 0.5;
        const gain = wasmAudio.peerAudioOutSoa[b + 3] ?? 0;
        const pan = wasmAudio.peerAudioOutSoa[b + 4] ?? 0;
        const wallOcclusionCount = Math.round(wasmAudio.peerAudioOutSoa[b + 5] ?? 0);
        const lowpassCutoffHz = wasmAudio.peerAudioOutSoa[b + 6] ?? LOWPASS_BY_WALL_COUNT[0];
        if (inTalkRadius) nearbyTalkPeerIds.push(peer.id);
        peerAudios.push({
          peerId: peer.id,
          distancePx,
          audible,
          inTalkRadius,
          gain,
          pan,
          wallOcclusionCount,
          lowpassCutoffHz,
          isolatedByPrivateRoom: isolated,
          occludedWallIds: wallOcclusionCount > 0 && !isolated
            ? raycastWallOcclusions(lx, ly, px, py, input.walls).map((w) => w.id)
            : [],
        });
      }
      peerAudios.sort((a, b) => {
        const diff = a.distancePx - b.distancePx;
        if (diff !== 0) return diff;
        return a.peerId < b.peerId ? -1 : a.peerId > b.peerId ? 1 : 0;
      });
      return {
        listenerPrivateRoomId: listenerRoom,
        peers: peerAudios,
        nearbyTalkPeerIds,
        hashCellSizePx: cellSizePx,
        candidateCount: nearCandidates.size,
      };
    } catch {
      // 런타임 실패 시 순수 TS 공간 해시·슬랩 레이캐스트로 투명하게 폴백한다.
    }
  }

  const peerAudios: Office2dSpatialPeerAudio[] = [];
  const nearbyTalkPeerIds: string[] = [];

  for (const peer of input.peers) {
    if (peer.id === input.listener.id) continue;
    const px = safeFinite(peer.x, 0);
    const py = safeFinite(peer.y, 0);
    const dx = px - lx;
    const dy = py - ly;
    const distancePx = Math.hypot(dx, dy);
    const peerRoom = findPrivateRoomForPoint(px, py, input.privateRooms)?.id ?? null;
    const peerClaimMismatch =
      peer.privateRoomId !== undefined && peer.privateRoomId !== peerRoom;

    if (listenerClaimMismatch || peerClaimMismatch || listenerRoom !== peerRoom) {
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

  peerAudios.sort((a, b) => {
    const diff = a.distancePx - b.distancePx;
    if (diff !== 0) return diff;
    return a.peerId < b.peerId ? -1 : a.peerId > b.peerId ? 1 : 0;
  });

  return {
    listenerPrivateRoomId: listenerRoom,
    peers: peerAudios,
    nearbyTalkPeerIds,
    hashCellSizePx: cellSizePx,
    candidateCount: nearCandidates.size,
  };
}
