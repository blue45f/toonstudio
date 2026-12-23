/**
 * 그리는 동안 번지는 젖은 획 — 놓인 dab을 종이에 바로 올리고, 획이 끝나기 전부터 물·안료를 흘린다.
 *
 * 물리(물 패스·안료 패스·커널·종이)는 정착 굽기와 같은 함수다. 다른 점은 입력의 모양이다. 정착 굽기는 끝난 획 전체를
 * 정해진 스텝에 나눠 놓지만, 그리는 동안에는 획이 얼마나 길어질지, 펜이 얼마나 빠를지 모른다. 그래서 다음을 바꿨다.
 *
 * - 안료: 정착 굽기는 셀을 지나는 dab마다 "간격 / 덮는 구간"만큼 나눠 더한다. 라이브는 그 합이 닿을 값(중심 밀도 ×
 *   그 셀을 지나는 현에서 침착 프로파일의 평균)을 처음 닿을 때 바로 채우고, 붓이 떠날 때까지 모자란 만큼만 더한다.
 *   그래서 펜 끝이 옅어졌다 진해지지 않고, 펜 빠르기에 따라 먹 양이 달라지지 않는다. 멀리 갔다 돌아오면 새로 더한다.
 * - 물: 스며든 만큼 다시 채우되 한 번 지나가는 동안 넣는 물에 상한을 둔다(느린 펜이 종이를 적시고 또 적시지 않게).
 * - 건조: 정착 굽기는 모든 셀이 같은 시계로 마른다. 라이브는 타일마다 젖은 지 몇 스텝인지 세어 먼저 그은 자리가
 *   먼저 마른다. 번져 나간 자리는 물을 준 이웃과 같이 늙는다.
 * - 뗀 뒤: 획이 얼마나 짧은지는 붓을 떼야 안다. 정착 굽기에서 짧은 획은 한 자리가 오래 붓 밑에 있어 물도 먹도 더
 *   먹는다. 그래서 떼는 순간 끝난 획을 정착 굽기의 침착 그대로 놓아 보고, 모자란 만큼을 이어지는 스텝에 나눠 준다.
 *   획 끝에 고이는 물웅덩이도 정착 굽기와 같은 때에 떨어뜨린다.
 * - 자리: 계산은 획 끝을 따라가는 창 안에서만 한다. 창을 떠나는 타일은 물기를 버리고 광학 밀도와 덮임만 남긴다.
 *   밀도는 그대로 더해지므로 떠난 자리와 이음매 없이 이어지고, 다시 그으면 남은 잉크 위에 쌓인다.
 *
 * 결과는 화면에만 쓴다. 저장·내보내기와 획이 끝난 뒤의 그림은 정착 굽기가 정한다.
 */

import {
  applyWetPaperDepositEvent,
  buildWetPaperDepositEvents,
  WET_PAPER_PROFILE_FLAT,
  WET_PAPER_PROFILE_SOFT,
  wetPaperDepositProfile,
  wetPaperOpticalDensity,
  wetPaperWaterProfile,
} from "./studio-wet-paper-deposit";
import { createWetLiveInkTiles } from "./studio-wet-live-ink";
import {
  copyWetLivePlane,
  moveWetLiveState,
  planWetLiveWindow,
  wetLiveWindowGrid,
  wetLiveWindowOverlap,
} from "./studio-wet-live-window";
import { createWetPaperKernel } from "./studio-wet-paper-kernel";
import { clamp01, clampNumber, smoothstep } from "./studio-wet-paper-math";
import { createWetPaperTileFiller } from "./studio-wet-paper-paper";
import { stepWetPaperPigment } from "./studio-wet-paper-pigment";
import { STUDIO_WET_PAPER_BAKE_PROGRAMS, studioWetPaperProgramSteps } from "./studio-wet-paper-programs";
import { WET_PAPER_COVERAGE_WATER } from "./studio-wet-paper-solver";
import {
  createWetPaperState,
  prepareWetPaperStep,
  STUDIO_WET_PAPER_GRID_LIMITS,
  swapWetPaperBuffers,
  wakeWetPaperTile,
  WET_PAPER_SPECIES,
  WET_PAPER_TILE,
} from "./studio-wet-paper-state";
import { stepWetPaperWater } from "./studio-wet-paper-water";

import type { StudioWetPaperEnvironment } from "@toonstudio/contracts/studio-wet-paper-environment";
import type { StudioWetLiveSource } from "./studio-wet-live-ink";
import type { WetLiveWindow } from "./studio-wet-live-window";
import type { WetPaperDepositEvents, WetPaperInputDab } from "./studio-wet-paper-deposit";
import type { StudioWetPaperBakeProgramId } from "./studio-wet-paper-program-ids";
import type { WetPaperState } from "./studio-wet-paper-state";

export interface StudioWetLiveSpreadOptions {
  readonly programId: StudioWetPaperBakeProgramId;
  /** 획에 기록된 젖은 종이 환경(기울기·건조). 없으면 중립이다. */
  readonly wetPaperEnvironment?: StudioWetPaperEnvironment;
  /** 획의 기준 core 반지름(px). 셀 크기를 정하고 획이 끝날 때까지 바뀌지 않는다. */
  readonly coreRadiusPx: number;
}

export interface StudioWetLiveSpread extends StudioWetLiveSource {
  /** 새로 확정된 dab `[from, to)`을 종이에 올린다. */
  deposit(dabs: readonly WetPaperInputDab[], from: number, to: number): void;
  /** 붓을 뗐다. 정착 굽기가 이 획(모든 dab)에 마저 주는 물을 이어지는 스텝에 나눠 준다. 획마다 한 번만 부른다. */
  lift(dabs: readonly WetPaperInputDab[]): void;
  /** 물과 안료를 한 스텝 흘린다. 젖은 자리가 없으면 false 다. */
  step(): boolean;
}

/** 한 번 지나가는 동안 셀에 넣는 물의 상한(붓 적심 목표의 배수). 정착 굽기가 한 자리에 넣는 물의 양과 맞춘 값이다. */
const PASS_WATER = 1.25;
/** 후광 물의 같은 상한. 붓보다 넓어 오래 머무르므로 더 크다. 없으면 천천히 그을수록 둘레가 계속 젖어 넓게 번진다. */
const HALO_PASS_WATER = 2.5;
/** 셀이 처음 닿은 자리에서 획을 따라 이만큼(반지름 배수) 멀어지면 다음 지나감으로 본다. */
const PASS_LENGTH = 2.2;
/** 물이 번져 나간 타일이 물을 준 이웃보다 앞서 늙는 스텝 수. */
const SPREAD_AGE = 4;
/** 붓을 뗀 뒤 더 적시는 스텝 수: 정착 굽기에서 한 자리가 붓 밑에 있는 스텝 수의 이 비율. 번진 넓이가 맞는 값이다. */
const SOAK_SHARE = 0.4;
/** 정착 굽기의 스텝 수를 넘겨서도 젖어 있으면 이 기울기로 빨리 말린다. */
const LATE_DRYING = 400;
/** 젖은 붓은 강모를 읽지 않는다. */
const NO_BRISTLE = Object.freeze({ bristle: 1, tuft: 1 });
/** 한 번도 젖지 않은 자리의 나이와, 아직 붓이 지나가지 않은 자리의 획 위치. */
const NEVER_WET = 1e6;
const NEVER_PASSED = -1e9;

const CHORD_SAMPLES = 256;
let chordMeans: Float64Array | null = null;

/** 가로 오프셋(반지름 비)마다 그 현을 지나는 침착 프로파일의 평균. 간격이 촘촘한 dab 합이 닿는 값이다. */
function chordMeanTable(): Float64Array {
  if (chordMeans) return chordMeans;
  const table = new Float64Array(CHORD_SAMPLES + 1);
  for (let index = 0; index <= CHORD_SAMPLES; index += 1) {
    const lateral = index / CHORD_SAMPLES;
    const half = Math.sqrt(Math.max(0, 1 - lateral * lateral));
    let sum = 0;
    for (let sample = 0; sample < 64; sample += 1) {
      const along = ((sample + 0.5) / 64) * half;
      sum += wetPaperDepositProfile(WET_PAPER_PROFILE_FLAT, Math.sqrt(lateral * lateral + along * along));
    }
    table[index] = sum / 64;
  }
  chordMeans = table;
  return table;
}

/** 창 안의 둥근 자리(셀 단위). */
interface Spot {
  readonly live: WetPaperState;
  readonly gx: number;
  readonly gy: number;
  readonly radius: number;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const usable = (dab: WetPaperInputDab): boolean =>
  dab.radius > 0 && Number.isFinite(dab.x + dab.y + dab.radius + dab.opacity);

/** 셀마다 이번에 지나가기 시작한 획 위치와 그 뒤로 넣은 물. 붓 자리와 후광은 닿는 때가 달라 따로 센다. */
interface Refill { readonly along: Float32Array; readonly water: Float32Array }
/** 그 셀을 지나가며 이미 넣은 물·안료(한 번 지나가는 동안). */
interface PassPlanes { readonly core: Refill; readonly halo: Refill; readonly pigment: Float32Array }

function createPass(cells: number): PassPlanes {
  const refill = (): Refill => ({ along: new Float32Array(cells).fill(NEVER_PASSED), water: new Float32Array(cells) });
  return { core: refill(), halo: refill(), pigment: new Float32Array(cells) };
}

/** 셀 하나의 광학 밀도: 떠 있는 안료와 앉은 안료, 박힌 안료를 모두 더한다. */
function densityAt(state: WetPaperState, cells: number, cell: number): number {
  let sum = 0;
  for (let species = 0; species < WET_PAPER_SPECIES; species += 1) {
    const at = species * cells + cell;
    sum += (state.gCur[at] as number) + (state.dep[at] as number) + (state.fix[at] as number);
  }
  return sum;
}

export function createStudioWetLiveSpread(options: StudioWetLiveSpreadOptions): StudioWetLiveSpread | null {
  const { programId, coreRadiusPx, wetPaperEnvironment } = options;
  const program = STUDIO_WET_PAPER_BAKE_PROGRAMS[programId];
  if (!program || !Number.isFinite(coreRadiusPx)) return null;
  const limits = STUDIO_WET_PAPER_GRID_LIMITS;
  const across = clampNumber(program.cellsAcross, limits.minCellsAcross, limits.maxCellsAcross);
  const cellPx = Math.max(limits.minCellPx, (coreRadiusPx * 2) / across);
  if (coreRadiusPx < cellPx) return null;

  const kernel = createWetPaperKernel(program, wetPaperEnvironment);
  const fillPaper = createWetPaperTileFiller(program.sheet);
  const steps = studioWetPaperProgramSteps(program);
  const depositAge = (steps * clamp01(program.depositFraction)) / 2;
  const [first, second] = program.pigments;
  const firstShare = first.share / Math.max(1e-9, first.share + second.share);
  const secondShare = 1 - firstShare;
  const usesHalo = program.haloWater > 0 || program.haloPigment > 0;
  const chord = chordMeanTable();

  let window: WetLiveWindow | null = null;
  let state: WetPaperState | null = null;
  let pass = createPass(0);
  let ages = new Float32Array(0);
  let nextAges = new Float32Array(0);
  let evaporation = new Float32Array(0);
  let changed = new Uint8Array(0);
  /** 창을 떠난 타일의 잉크와, 떠날 때 아직 알리지 않은 자리. */
  const left = createWetLiveInkTiles();
  const leftUnseen: Array<readonly [number, number]> = [];

  // 획 중심선: core dab 순서대로 잰 거리와 진행 방향.
  let along = 0;
  let lastX = Number.NaN;
  let lastY = Number.NaN;
  let dirX = 0;
  let dirY = 0;
  let spacing = 0;

  /** 붓을 뗀 뒤 더 적실 것: 끝난 획을 한 번에 놓은 상태, 한 스텝에 더할 안료의 비율, 남은 스텝 수. */
  let soak: { readonly whole: WetPaperState; readonly pigment: number; left: number } | null = null;
  /** 획 끝에 떨어뜨릴 물웅덩이와, 떨어질 때까지 남은 스텝 수. */
  let pool: { readonly events: WetPaperDepositEvents; readonly index: number; left: number } | null = null;

  /** 새 창에 담기지 않는 타일의 잉크를 남긴다. */
  function leaveTiles(live: WetPaperState, from: WetLiveWindow, to: WetLiveWindow): void {
    const kept = wetLiveWindowOverlap(from, to);
    const { width, cells } = live.grid;
    for (let tile = 0; tile < live.tilePaper.length; tile += 1) {
      const tx = tile % from.tilesX;
      const ty = Math.floor(tile / from.tilesX);
      const tileX = from.tileX + tx;
      const tileY = from.tileY + ty;
      if (tileX >= kept.x0 && tileX < kept.x1 && tileY >= kept.y0 && tileY < kept.y1) continue;
      // 종이를 채우지 않은 타일은 한 번도 깨지 않아 잉크도 물도 없다.
      if (live.tilePaper[tile] !== 1) continue;
      if (changed[tile] === 1) leftUnseen.push([tileX, tileY]);
      const ink = left.at(tileX, tileY);
      for (let at = 0; at < WET_PAPER_TILE * WET_PAPER_TILE; at += 1) {
        const cell = (ty * WET_PAPER_TILE + Math.floor(at / WET_PAPER_TILE)) * width + tx * WET_PAPER_TILE + (at % WET_PAPER_TILE);
        ink.density[at] = (ink.density[at] as number) + densityAt(live, cells, cell);
        if ((live.wetMax[cell] as number) > WET_PAPER_COVERAGE_WATER) ink.wet[at] = 1;
      }
    }
  }

  function ensureWindow(x: number, y: number, radius: number): WetPaperState {
    const tilePx = WET_PAPER_TILE * cellPx;
    const reach = radius + limits.padCells * cellPx;
    const next = planWetLiveWindow(window, {
      x0: Math.floor((x - reach) / tilePx), y0: Math.floor((y - reach) / tilePx),
      x1: Math.floor((x + reach) / tilePx) + 1, y1: Math.floor((y + reach) / tilePx) + 1,
    });
    if (state && next === window) return state;
    const grid = wetLiveWindowGrid(next, cellPx);
    const tiles = grid.tilesX * grid.tilesY;
    const nextPass = createPass(grid.cells);
    const movedAges = new Float32Array(tiles).fill(NEVER_WET);
    const movedChanged = new Uint8Array(tiles);
    if (state && window) {
      leaveTiles(state, window, next);
      for (const role of ["core", "halo"] as const) {
        copyWetLivePlane(pass[role].along, nextPass[role].along, window, next, WET_PAPER_TILE);
        copyWetLivePlane(pass[role].water, nextPass[role].water, window, next, WET_PAPER_TILE);
      }
      copyWetLivePlane(pass.pigment, nextPass.pigment, window, next, WET_PAPER_TILE);
      copyWetLivePlane(ages, movedAges, window, next, 1);
      copyWetLivePlane(changed, movedChanged, window, next, 1);
      state = moveWetLiveState(state, window, next);
    } else {
      state = createWetPaperState(grid);
    }
    window = next;
    pass = nextPass;
    ages = movedAges;
    nextAges = new Float32Array(tiles);
    evaporation = new Float32Array(tiles);
    changed = movedChanged;
    return state;
  }

  /** 타일을 깨우고 시계를 `clock`으로 되돌려 다시 젖은 자리로 본다. */
  function wakeTile(live: WetPaperState, tileX: number, tileY: number, clock: number): void {
    const tile = tileY * live.grid.tilesX + tileX;
    wakeWetPaperTile(live, tileX, tileY, fillPaper);
    live.tileWet[tile] = 1;
    ages[tile] = Math.min(ages[tile] as number, clock);
    changed[tile] = 1;
  }

  /** 둥근 자리를 담도록 창을 맞추고 닿는 타일을 깨운다. */
  function wake(x: number, y: number, radiusPx: number, clock: number): Spot {
    const live = ensureWindow(x, y, radiusPx);
    const radius = radiusPx / cellPx;
    const gx = (x - live.grid.originXPx) / cellPx;
    const gy = (y - live.grid.originYPx) / cellPx;
    const x0 = Math.floor(gx - radius);
    const x1 = Math.ceil(gx + radius);
    const y0 = Math.floor(gy - radius);
    const y1 = Math.ceil(gy + radius);
    for (let ty = Math.floor(y0 / WET_PAPER_TILE); ty <= Math.floor(y1 / WET_PAPER_TILE); ty += 1) {
      for (let tx = Math.floor(x0 / WET_PAPER_TILE); tx <= Math.floor(x1 / WET_PAPER_TILE); tx += 1) wakeTile(live, tx, ty, clock);
    }
    return { live, gx, gy, radius, x0, y0, x1, y1 };
  }

  /** 셀의 표면 물을 `water`까지 올리고 안료를 더한다. */
  function fill(live: WetPaperState, cell: number, water: number, first: number, second: number): void {
    const { cells } = live.grid;
    live.waterIn += water - (live.wsCur[cell] as number);
    live.wsCur[cell] = water;
    live.gCur[cell] = (live.gCur[cell] as number) + first;
    live.gCur[cells + cell] = (live.gCur[cells + cell] as number) + second;
    live.pigmentIn += first + second;
  }

  /** 붓을 뗀 뒤 이번 스텝에 줄 물과 먹을 준다. 아직 떨어질 물웅덩이가 있으면 true 다. */
  function pourRest(live: WetPaperState): boolean {
    if (soak && soak.left > 0) {
      const { whole, pigment } = soak;
      const { width, cells, tilesX } = live.grid;
      soak.left -= 1;
      for (let tile = 0; tile < whole.tileWet.length; tile += 1) {
        if (whole.tileWet[tile] !== 1) continue;
        const tileX = tile % tilesX;
        const tileY = Math.floor(tile / tilesX);
        wakeTile(live, tileX, tileY, depositAge);
        for (let at = 0; at < WET_PAPER_TILE * WET_PAPER_TILE; at += 1) {
          const cell = (tileY * WET_PAPER_TILE + Math.floor(at / WET_PAPER_TILE)) * width + tileX * WET_PAPER_TILE + (at % WET_PAPER_TILE);
          fill(live, cell, Math.max(live.wsCur[cell] as number, whole.wsCur[cell] as number),
            (whole.gCur[cell] as number) * pigment, (whole.gCur[cells + cell] as number) * pigment);
        }
      }
    }
    if (pool) {
      const { events, index } = pool;
      if (pool.left > 0) {
        pool.left -= 1;
      } else {
        pool = null;
        wake(events.x[index] as number, events.y[index] as number, events.radius[index] as number, events.step[index] as number);
        applyWetPaperDepositEvent(live, events, index, program, fillPaper, NO_BRISTLE);
      }
    }
    return pool !== null;
  }

  function depositOne(dab: WetPaperInputDab): void {
    const core = dab.role === "core";
    const { live, gx, gy, radius, x0, y0, x1, y1 } = wake(dab.x, dab.y, dab.radius, depositAge);
    const { width } = live.grid;
    const mass = program.pigmentLoad * wetPaperOpticalDensity(dab.opacity) * (core ? 1 : program.haloPigment);
    const target = core ? program.coreWater : program.haloWater;
    const refill = core ? pass.core : pass.halo;
    const waterCap = core ? PASS_WATER : HALO_PASS_WATER;
    const alongCells = along / cellPx;
    const spacingCells = spacing / cellPx;
    for (let y = y0; y <= y1; y += 1) {
      const dy = y + 0.5 - gy;
      for (let x = x0; x <= x1; x += 1) {
        const dx = x + 0.5 - gx;
        const distance = Math.sqrt(dx * dx + dy * dy) / radius;
        if (distance >= 1) continue;
        const i = y * width + x;
        const water = target * wetPaperWaterProfile(distance);
        const before = live.wsCur[i] as number;
        // 방향을 아직 모르는 첫 dab은 중심에서 잰 거리를 가로 오프셋으로 본다(둥근 점).
        const lateral = dirX === 0 && dirY === 0 ? distance : Math.min(1, Math.abs(dy * dirX - dx * dirY) / radius);
        if (alongCells - (refill.along[i] as number) > PASS_LENGTH * radius) {
          refill.along[i] = alongCells;
          refill.water[i] = 0;
          if (core) pass.pigment[i] = 0;
        }
        let added: number;
        if (core) {
          added = Math.max(0, mass * (chord[Math.round(lateral * CHORD_SAMPLES)] as number) - (pass.pigment[i] as number));
          pass.pigment[i] = (pass.pigment[i] as number) + added;
        } else {
          const half = radius * Math.sqrt(Math.max(0, 1 - lateral * lateral));
          const run = half + Math.min(half, Math.max(0, alongCells + dx * dirX + dy * dirY));
          const share = spacingCells > 0 && run > spacingCells ? spacingCells / run : 1;
          added = mass * wetPaperDepositProfile(WET_PAPER_PROFILE_SOFT, distance) * share;
        }
        const allowance = Math.max(0, waterCap * water - (refill.water[i] as number));
        const filled = Math.max(before, Math.min(water, before + allowance));
        refill.water[i] = (refill.water[i] as number) + filled - before;
        fill(live, i, filled, added * firstShare, added * secondShare);
      }
    }
  }

  function agePass(live: WetPaperState): void {
    const { tilesX } = live.grid;
    for (let index = 0; index < live.processCount; index += 1) {
      const tile = live.processList[index] as number;
      let youngest = NEVER_WET;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const neighbor = tile + dy * tilesX + dx;
          if (live.tileWet[neighbor] === 1 && (ages[neighbor] as number) < youngest) youngest = ages[neighbor] as number;
        }
      }
      const age = Math.min(ages[tile] as number, youngest + SPREAD_AGE) + 1;
      nextAges[tile] = age;
      const progress = age / steps;
      evaporation[tile] = 1
        + kernel.dryRampGain * smoothstep(kernel.dryRampStart, 1, Math.min(1, progress))
        + Math.max(0, progress - 1) * LATE_DRYING;
    }
    for (let index = 0; index < live.processCount; index += 1) {
      const tile = live.processList[index] as number;
      ages[tile] = nextAges[tile] as number;
    }
  }

  return {
    program,
    cellPx,
    originXPx: 0,
    originYPx: 0,
    drainChangedTiles(visit) {
      for (const [tileX, tileY] of leftUnseen.splice(0)) visit(tileX, tileY);
      if (!window) return;
      for (let tile = 0; tile < changed.length; tile += 1) {
        if (changed[tile] !== 1) continue;
        changed[tile] = 0;
        visit(window.tileX + (tile % window.tilesX), window.tileY + Math.floor(tile / window.tilesX));
      }
    },
    readCells(cellX, cellY, columns, rows, density, wet) {
      left.readCells(cellX, cellY, columns, rows, density, wet);
      if (!state || !window) return;
      const { width, height, cells } = state.grid;
      const offsetX = cellX - window.tileX * WET_PAPER_TILE;
      const offsetY = cellY - window.tileY * WET_PAPER_TILE;
      for (let y = Math.max(0, -offsetY); y < Math.min(rows, height - offsetY); y += 1) {
        for (let x = Math.max(0, -offsetX); x < Math.min(columns, width - offsetX); x += 1) {
          const cell = (y + offsetY) * width + x + offsetX;
          density[y * columns + x] = (density[y * columns + x] as number) + densityAt(state, cells, cell);
          if ((state.wetMax[cell] as number) > WET_PAPER_COVERAGE_WATER) wet[y * columns + x] = 1;
        }
      }
    },
    deposit(dabs, from, to) {
      for (let index = from; index < to; index += 1) {
        const dab = dabs[index];
        if (!dab || !usable(dab) || (dab.role !== "core" && !usesHalo)) continue;
        if (dab.role === "core") {
          const dx = dab.x - lastX;
          const dy = dab.y - lastY;
          const gap = Math.sqrt(dx * dx + dy * dy);
          if (gap > 1e-6) {
            along += gap;
            spacing = Math.max(spacing, gap);
            dirX = dx / gap;
            dirY = dy / gap;
          }
          lastX = dab.x;
          lastY = dab.y;
        }
        depositOne(dab);
      }
    },
    lift(dabs) {
      const events = buildWetPaperDepositEvents(dabs, program, steps, 0);
      const cores = dabs.filter((dab) => dab.role === "core" && usable(dab)).length;
      if (!state || !events || cores === 0) return;
      const depositSteps = Math.max(1, Math.round(steps * clamp01(program.depositFraction)));
      const strokeEvents = program.endPoolWater > 0 ? events.count - 1 : events.count;
      let live = state;
      if (strokeEvents < events.count) {
        const index = strokeEvents;
        // 뒤에 창이 움직이지 않도록 물웅덩이 자리까지 지금 담아 둔다.
        live = ensureWindow(events.x[index] as number, events.y[index] as number, events.radius[index] as number);
        pool = { events, index, left: (events.step[index] as number) - depositSteps };
      }
      // 정착 굽기에서 한 자리가 붓 밑에 있는 스텝 수. 획이 짧을수록 길다.
      const stay = Math.min(depositSteps, cores) * Math.min(1, (2 * coreRadiusPx) / Math.max(1e-6, events.strokeLength));
      const left = Math.floor(stay * SOAK_SHARE);
      if (left === 0) return;
      const whole = createWetPaperState(live.grid);
      for (let index = 0; index < strokeEvents; index += 1) {
        applyWetPaperDepositEvent(whole, events, index, program, fillPaper, NO_BRISTLE);
      }
      const missing = Math.max(0, 1 - live.pigmentIn / Math.max(1e-9, whole.pigmentIn));
      soak = { whole, left, pigment: missing / left };
    },
    step() {
      if (!state) return false;
      const waiting = pourRest(state);
      prepareWetPaperStep(state, fillPaper);
      if (state.processCount === 0) return waiting;
      agePass(state);
      state.waterEvaporated += stepWetPaperWater(state, kernel, 1, evaporation);
      stepWetPaperPigment(state, kernel);
      swapWetPaperBuffers(state);
      state.stepIndex += 1;
      for (let index = 0; index < state.processCount; index += 1) changed[state.processList[index] as number] = 1;
      return true;
    },
  };
}
