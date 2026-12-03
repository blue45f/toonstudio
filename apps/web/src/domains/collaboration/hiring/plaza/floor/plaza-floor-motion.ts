/**
 * '나'의 걷기. 속도·반경은 화면 px 기준으로 정하고 배율 s로 나눠 세계 단위로 바꾼다
 * (1440과 폰에서 손에 느껴지는 빠르기가 같게). 관성·overshoot 없음.
 */

import type { FloorPoint } from "./plaza-floor-world";

export const WALK_SPEED_PX = 300;
export const KEY_SPEED_PX = 240;
export const KEY_FAST_SPEED_PX = 420;
export const WALK_ACCEL_SEC = 0.08;
export const KEY_RAMP_SEC = 0.09;
export const COAST_STOP_SEC = 0.1;
export const WALK_MIN_SEC = 0.16;
export const WALK_MAX_SEC = 1.2;
export const ARRIVE_EASE_PX = 40;
export const ARRIVE_EPS_PX = 1;
export const DRAG_THRESHOLD_PX = 8;

export interface MotionBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface MotionState {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  /** 누르기 걷기의 목표(없으면 null). */
  readonly target: FloorPoint | null;
  /** 이번 걷기의 순항 속도(세계 단위/s). */
  readonly cruise: number;
  /** 감속을 시작할 남은 거리(세계 단위). */
  readonly easeRadius: number;
}

export interface MotionKeys {
  readonly up: boolean;
  readonly down: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly fast: boolean;
}

export interface MotionInput {
  readonly keys: MotionKeys;
  /** 끌기 조향 중이면 포인터 아래 세계 좌표. */
  readonly steer: FloorPoint | null;
}

export interface MotionOptions {
  readonly scale: number;
  readonly reducedMotion: boolean;
  readonly bounds: MotionBounds;
}

export const NO_KEYS: MotionKeys = Object.freeze({ up: false, down: false, left: false, right: false, fast: false });
export const NO_INPUT: MotionInput = Object.freeze({ keys: NO_KEYS, steer: null });

export function restingMotion(p: FloorPoint): MotionState {
  return { x: p.x, y: p.y, vx: 0, vy: 0, target: null, cruise: 0, easeRadius: 0 };
}

function clampPoint(p: FloorPoint, b: MotionBounds): FloorPoint {
  return { x: Math.min(b.maxX, Math.max(b.minX, p.x)), y: Math.min(b.maxY, Math.max(b.minY, p.y)) };
}

function hypot(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

/**
 * 누른 곳으로 걷기 시작. 이동 시간은 clamp(d/v, 0.16s, 1.2s)라 먼 길은 속도를 올린다.
 * 걷는 중이면 지금 속도 크기는 그대로 두고 방향만 새 목표로 바꾼다.
 * reduced-motion이면 그 자리로 바로 옮긴다.
 */
export function walkTo(state: MotionState, target: FloorPoint, opts: MotionOptions): MotionState {
  const goal = clampPoint(target, opts.bounds);
  const d = hypot(goal.x - state.x, goal.y - state.y);
  if (opts.reducedMotion || d < ARRIVE_EPS_PX / opts.scale) return restingMotion(goal);
  const base = WALK_SPEED_PX / opts.scale;
  const seconds = Math.min(WALK_MAX_SEC, Math.max(WALK_MIN_SEC, d / base));
  const speed = hypot(state.vx, state.vy);
  return {
    ...state,
    vx: speed > 0 ? ((goal.x - state.x) / d) * speed : 0,
    vy: speed > 0 ? ((goal.y - state.y) / d) * speed : 0,
    target: goal,
    cruise: d / seconds,
    easeRadius: Math.min(ARRIVE_EASE_PX / opts.scale, d / 3),
  };
}

export function stopMotion(state: MotionState): MotionState {
  return restingMotion({ x: state.x, y: state.y });
}

function smoothstep(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/** 한 프레임 진행. dtSec는 0.05 이하로 잘라서 넘긴다. */
export function stepMotion(state: MotionState, input: MotionInput, dtSec: number, opts: MotionOptions): MotionState {
  const { keys } = input;
  const kx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const ky = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);

  if (kx !== 0 || ky !== 0) {
    const len = hypot(kx, ky);
    const vmax = (keys.fast ? KEY_FAST_SPEED_PX : KEY_SPEED_PX) / opts.scale;
    const tvx = (kx / len) * vmax;
    const tvy = (ky / len) * vmax;
    let vx = tvx;
    let vy = tvy;
    if (!opts.reducedMotion) {
      const maxDelta = (vmax / KEY_RAMP_SEC) * dtSec;
      const dvx = tvx - state.vx;
      const dvy = tvy - state.vy;
      const dlen = hypot(dvx, dvy);
      const k = dlen > maxDelta ? maxDelta / dlen : 1;
      vx = state.vx + dvx * k;
      vy = state.vy + dvy * k;
    }
    const p = clampPoint({ x: state.x + vx * dtSec, y: state.y + vy * dtSec }, opts.bounds);
    return { x: p.x, y: p.y, vx, vy, target: null, cruise: 0, easeRadius: 0 };
  }

  if (input.steer) {
    const steered = state.target && state.target.x === input.steer.x && state.target.y === input.steer.y ? state : walkTo(state, input.steer, opts);
    return advanceToTarget({ ...steered, cruise: WALK_SPEED_PX / opts.scale }, dtSec, opts);
  }

  if (state.target) return advanceToTarget(state, dtSec, opts);

  const speed = hypot(state.vx, state.vy);
  if (speed === 0) return state;
  if (opts.reducedMotion) return stopMotion(state);
  // 키를 놓았거나 끌기를 끝냈을 때: 남은 속도를 0.09–0.1초 안에 0으로.
  const decel = (Math.max(speed, WALK_SPEED_PX / opts.scale) / COAST_STOP_SEC) * dtSec;
  const next = Math.max(0, speed - decel);
  if (next === 0) return stopMotion(state);
  const vx = (state.vx / speed) * next;
  const vy = (state.vy / speed) * next;
  const p = clampPoint({ x: state.x + vx * dtSec, y: state.y + vy * dtSec }, opts.bounds);
  return { ...state, x: p.x, y: p.y, vx, vy };
}

function advanceToTarget(state: MotionState, dtSec: number, opts: MotionOptions): MotionState {
  const target = state.target;
  if (!target) return state;
  if (opts.reducedMotion) return restingMotion(target);
  const dx = target.x - state.x;
  const dy = target.y - state.y;
  const remaining = hypot(dx, dy);
  if (remaining < ARRIVE_EPS_PX / opts.scale) return restingMotion(target);
  const current = hypot(state.vx, state.vy);
  // 출발: 0 → 순항 속도를 80ms 동안 선형으로.
  let speed = Math.min(state.cruise, current + (state.cruise / WALK_ACCEL_SEC) * dtSec);
  // 도착: 남은 거리 min(40px, d/3) 안에서 smoothstep 감속(끝까지 1px/프레임 이상은 움직인다).
  if (state.easeRadius > 0 && remaining < state.easeRadius) {
    const floor = state.cruise * 0.12;
    speed = Math.min(speed, Math.max(floor, state.cruise * smoothstep(remaining / state.easeRadius)));
  }
  const travel = speed * dtSec;
  if (travel >= remaining) return restingMotion(target);
  const ux = dx / remaining;
  const uy = dy / remaining;
  const p = clampPoint({ x: state.x + ux * travel, y: state.y + uy * travel }, opts.bounds);
  return { ...state, x: p.x, y: p.y, vx: ux * speed, vy: uy * speed };
}

export function isIdle(state: MotionState, input: MotionInput): boolean {
  const k = input.keys;
  return !k.up && !k.down && !k.left && !k.right && input.steer === null && state.target === null && state.vx === 0 && state.vy === 0;
}

export type DragIntent = "pending" | "steer" | "scroll";

/**
 * 끌기 해석. 마우스는 8px 넘게 움직이면 조향.
 * 터치는 '나' 토큰에서 시작한 끌기, 또는 처음 8px이 가로 우세일 때만 조향하고 세로 우세는 페이지 스크롤에 양보한다.
 */
export function classifyDrag(input: { readonly pointerType: string; readonly startedOnMe: boolean; readonly dx: number; readonly dy: number }): DragIntent {
  const dist = hypot(input.dx, input.dy);
  if (dist <= DRAG_THRESHOLD_PX) return "pending";
  if (input.pointerType !== "touch" && input.pointerType !== "pen") return "steer";
  if (input.startedOnMe) return "steer";
  return Math.abs(input.dx) > Math.abs(input.dy) ? "steer" : "scroll";
}
