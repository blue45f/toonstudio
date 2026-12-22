/**
 * 그리는 갈필 — 획이 늘어난 만큼만 침착해 이어 붙인다.
 *
 * 예전에는 포인터가 움직일 때마다 획 전체를 처음부터 다시 침착했다. 다 풀기 전에 다음 움직임이 오면 버리고 다시
 * 시작했으므로 준비된 그림이 있는 순간이 드물었고, 갈필과 베이스 워시가 번갈아 보였다. 갈필은 물이 흐르지 않아 이미
 * 앉은 먹이 다시 움직이지 않는다. 그래서 획 끝에서 붓 지름보다 뒤에 있는 dab은 한 번만 놓고, 획이 자라면 달라지는
 * 끝부분(획 끝에서 잘리는 현의 길이, 아직 흔들리는 미리보기 끝점)만 걷어냈다 다시 놓는다. 물 스텝도, 기다림도 없다.
 *
 * 셀에 앉는 양의 식은 정착 굽기(`applyWetPaperDepositEvent`)와 같다. 다만 정착 굽기는 끝난 획의 평균으로 셀 크기·강모
 * 지도 축척·필압 기준을 정하는데, 그리는 동안 평균이 움직이면 이미 그은 결까지 흔들린다. 여기서는 굵기는 기준값으로
 * 고정하고, 필압 기준은 놓는 순간까지의 평균으로 정해 그 dab에 묶는다.
 */

import { getStudioPaperPresetV1, samplePaperHeightV1 } from "../studio-paper-media-profile";

import { createWetLiveInkTiles, wetLiveKey, wetLiveKeyX, wetLiveKeyY } from "./studio-wet-live-ink";
import { sampleWetPaperBristle, wetPaperBristleField, wetPaperDryBrushMask } from "./studio-wet-paper-bristle";
import {
  WET_PAPER_PROFILE_FLAT,
  wetPaperDepositProfile,
  wetPaperOpticalDensity,
  wetPaperWaterProfile,
} from "./studio-wet-paper-deposit";
import { clamp01, clampNumber, detExp, wetPaperHash01 } from "./studio-wet-paper-math";
import { STUDIO_WET_PAPER_BAKE_PROGRAMS } from "./studio-wet-paper-programs";
import { WET_PAPER_COVERAGE_WATER } from "./studio-wet-paper-solver";
import { STUDIO_WET_PAPER_GRID_LIMITS, WET_PAPER_TILE } from "./studio-wet-paper-state";

import type { StudioWetLiveSource, WetLiveInkTiles } from "./studio-wet-live-ink";
import type { WetPaperInputDab } from "./studio-wet-paper-deposit";

export interface StudioDryLiveStrokeOptions {
  /** 획 고정 시드(정착 굽기와 같은 값). 강모 지도의 위상을 정한다. */
  readonly seed: number;
  /** 획의 기준 core 반지름(px)과 불투명도. */
  readonly coreRadiusPx: number;
  readonly coreOpacity: number;
}

export interface StudioDryLiveStroke extends StudioWetLiveSource {
  /** dab 계획 전체를 받아 늘어난 만큼만 놓는다. 앞의 `stable`개는 다시 바뀌지 않고, 그 뒤는 미리보기 끝점이다. */
  place(dabs: readonly WetPaperInputDab[], stable: number): void;
}

/** 필압 기준(평균 불투명도)에 기준값을 이만큼의 dab으로 섞는다. 획을 시작할 때 눌리는 구간이 기준을 흔들지 않게 한다. */
const OPACITY_PRIOR = 12;
const MIN_RADIUS = 0.05;

/** 획 중심선을 따라가며 누적하는 값. */
interface Track {
  along: number;
  lastX: number;
  lastY: number;
  dirX: number;
  dirY: number;
  /** 진행 방향을 아는가. 두 번째 core dab이 와야 안다. */
  oriented: boolean;
  spacing: number;
  opacitySum: number;
  count: number;
}

interface Placed {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly pigment: number;
  readonly along: number;
  readonly load: number;
  readonly pressure: number;
  /** 방향을 알기 전에 온 dab이면 null 이고, 처음 알게 된 진행 방향을 쓴다. */
  readonly direction: readonly [number, number] | null;
}

export function createStudioDryLiveStroke(options: StudioDryLiveStrokeOptions): StudioDryLiveStroke | null {
  const { seed, coreRadiusPx, coreOpacity } = options;
  if (!(coreRadiusPx > 0) || !Number.isFinite(coreRadiusPx) || !Number.isFinite(coreOpacity)) return null;
  const program = STUDIO_WET_PAPER_BAKE_PROGRAMS["chu-tai-dry-brush"];
  const limits = STUDIO_WET_PAPER_GRID_LIMITS;
  const brushWidth = coreRadiusPx * 2;
  const across = clampNumber(program.cellsAcross, limits.minCellsAcross, limits.maxCellsAcross);
  const cellPx = Math.max(limits.minCellPx, brushWidth / across);
  const alongScale = 1 / Math.max(1, brushWidth * 24);
  const alongPhase = wetPaperHash01(seed, 0x0b15, 0x7e11);
  const dryLength = Math.max(1, program.dryLengthWidths) * brushWidth;
  const dryStrength = clamp01(program.dryBrush);
  const preset = getStudioPaperPresetV1(program.sheet.heightPresetId);
  const paperSeed = program.sheet.seed >>> 0;
  const field = wetPaperBristleField();
  const bristle = { bristle: 0, tuft: 0 };

  const settled = createWetLiveInkTiles();
  const tip = createWetLiveInkTiles();
  const changed = new Set<number>();
  const heights = new Map<number, Float32Array>();
  const track: Track = {
    along: 0, lastX: Number.NaN, lastY: Number.NaN, dirX: 1, dirY: 0, oriented: false,
    spacing: 0, opacitySum: coreOpacity * OPACITY_PRIOR, count: OPACITY_PRIOR,
  };
  /** 확정됐지만 획이 더 자라면 양이 달라지는 dab. */
  const open: Placed[] = [];
  let consumed = 0;

  function follow(line: Track, dab: WetPaperInputDab): Placed | null {
    if (dab.role !== "core" || ![dab.x, dab.y, dab.radius, dab.opacity].every(Number.isFinite)) return null;
    const dx = dab.x - line.lastX;
    const dy = dab.y - line.lastY;
    const gap = Math.sqrt(dx * dx + dy * dy);
    if (gap > 1e-6) {
      line.along += gap;
      line.dirX = dx / gap;
      line.dirY = dy / gap;
      line.oriented = true;
      line.spacing = Math.max(line.spacing, gap);
    }
    line.lastX = dab.x;
    line.lastY = dab.y;
    const opacity = clamp01(dab.opacity);
    line.opacitySum += opacity;
    line.count += 1;
    return {
      x: dab.x,
      y: dab.y,
      radius: Math.max(MIN_RADIUS, dab.radius),
      pigment: program.pigmentLoad * wetPaperOpticalDensity(opacity),
      along: line.along,
      load: 1 - dryStrength * (1 - detExp(-line.along / dryLength)),
      pressure: clampNumber((opacity * line.count) / Math.max(1e-6, line.opacitySum), 0.4, 1.6),
      direction: line.oriented ? [line.dirX, line.dirY] : null,
    };
  }

  function paperHeights(tileX: number, tileY: number): Float32Array {
    const key = wetLiveKey(tileX, tileY);
    const known = heights.get(key);
    if (known) return known;
    const created = new Float32Array(WET_PAPER_TILE * WET_PAPER_TILE);
    for (let at = 0; at < created.length; at += 1) {
      const cellX = tileX * WET_PAPER_TILE + (at % WET_PAPER_TILE);
      const cellY = tileY * WET_PAPER_TILE + Math.floor(at / WET_PAPER_TILE);
      created[at] = samplePaperHeightV1(preset, (cellX + 0.5) * cellPx, (cellY + 0.5) * cellPx, paperSeed);
    }
    heights.set(key, created);
    return created;
  }

  /** dab 하나를 놓는다. `line`은 방향을 모르던 dab의 방향과 dab 간격·획 끝을 정한다. */
  function deposit(target: WetLiveInkTiles, dab: Placed, line: Track): void {
    const [dirX, dirY] = dab.direction ?? [line.dirX, line.dirY];
    const gx = dab.x / cellPx;
    const gy = dab.y / cellPx;
    const exact = dab.radius / cellPx;
    // 지름이 2셀보다 작은 dab은 담긴 셀 하나에만, 같은 면적만큼 놓는다(정착 굽기와 같은 규칙).
    const single = exact < 1;
    const reach = Math.max(0.5, exact);
    const inverse = 1 / reach;
    const spacing = line.spacing / cellPx;
    const disc = Math.PI * exact * exact;
    const area = single ? (spacing > 0 ? Math.min(disc, 2 * exact * spacing) : disc) : 1;
    const x0 = Math.floor(single ? gx : gx - reach);
    const y0 = Math.floor(single ? gy : gy - reach);
    const x1 = single ? x0 : Math.ceil(gx + reach);
    const y1 = single ? y0 : Math.ceil(gy + reach);
    for (let tileY = Math.floor(y0 / WET_PAPER_TILE); tileY <= Math.floor(y1 / WET_PAPER_TILE); tileY += 1) {
      for (let tileX = Math.floor(x0 / WET_PAPER_TILE); tileX <= Math.floor(x1 / WET_PAPER_TILE); tileX += 1) {
        const paper = paperHeights(tileX, tileY);
        const ink = target.at(tileX, tileY);
        changed.add(wetLiveKey(tileX, tileY));
        for (let at = 0; at < WET_PAPER_TILE * WET_PAPER_TILE; at += 1) {
          const cellX = tileX * WET_PAPER_TILE + (at % WET_PAPER_TILE);
          const cellY = tileY * WET_PAPER_TILE + Math.floor(at / WET_PAPER_TILE);
          if (cellX < x0 || cellX > x1 || cellY < y0 || cellY > y1) continue;
          const dx = cellX + 0.5 - gx;
          const dy = cellY + 0.5 - gy;
          const distance = single ? 0 : Math.sqrt(dx * dx + dy * dy) * inverse;
          let water = single ? Math.min(1, 2 * exact) : wetPaperWaterProfile(distance);
          if (water <= 0) continue;
          const across = dx * -dirY + dy * dirX;
          const forward = dx * dirX + dy * dirY;
          const lateral = single ? 0 : across * inverse;
          sampleWetPaperBristle(
            field, lateral, (dab.along + (single ? 0 : forward * cellPx)) * alongScale + alongPhase, bristle,
          );
          const mask = wetPaperDryBrushMask(bristle, dab.load, dab.pressure, lateral, paper[at] as number);
          water *= mask;
          if (water <= 1e-4) continue;
          if (program.coreWater * water > WET_PAPER_COVERAGE_WATER) ink.wet[at] = 1;
          let mass = dab.pigment * wetPaperDepositProfile(WET_PAPER_PROFILE_FLAT, distance) * mask * area;
          if (!single && spacing > 0) {
            // 겹치는 dab의 합이 한 dab의 밀도로 고르게 되도록, 그 셀을 지나는 구간 길이로 나눈다.
            const half = Math.sqrt(Math.max(0, reach * reach - across * across));
            const place = dab.along / cellPx + forward;
            const run = Math.min(place + half, line.along / cellPx) - Math.max(place - half, 0);
            if (run > spacing) mass *= spacing / run;
          }
          ink.density[at] = (ink.density[at] as number) + mass;
        }
      }
    }
  }

  return {
    program,
    cellPx,
    drainChangedTiles(visit) {
      for (const key of changed) visit(wetLiveKeyX(key), wetLiveKeyY(key));
      changed.clear();
    },
    readCells(cellX, cellY, columns, rows, density, wet) {
      settled.readCells(cellX, cellY, columns, rows, density, wet);
      tip.readCells(cellX, cellY, columns, rows, density, wet);
    },
    place(dabs, stable) {
      for (const key of tip.keys()) changed.add(key);
      tip.clear();
      for (; consumed < Math.min(stable, dabs.length); consumed += 1) {
        const placed = follow(track, dabs[consumed] as WetPaperInputDab);
        if (!placed) continue;
        open.push(placed);
        // 획 끝이 붓 지름만큼 지나가면 그 dab이 놓는 양은 더 바뀌지 않는다.
        for (let first = open[0]; first && first.along + 2 * first.radius <= track.along; first = open[0]) {
          deposit(settled, first, track);
          open.shift();
        }
      }
      const line = { ...track };
      const preview = dabs.slice(stable).map((dab) => follow(line, dab)).filter((dab) => dab !== null);
      for (const dab of [...open, ...preview]) deposit(tip, dab, line);
    },
  };
}
