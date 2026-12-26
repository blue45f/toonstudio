/**
 * 2D MLS-MPM 격자 상수, 타입, 활성 타일 순회·초기화 커널.
 * 솔버 본체(`solver.ts`)에서 순수 계약과 격자 보조 연산을 분리한다.
 */

/** 주입 결과. `ok` 외에는 입자가 만들어지지 않았고 해당 카운터가 올랐다. */
export type MpmInjectResult = "ok" | "capacity" | "outside" | "invalid";

/** 누적 카운터(입자 수명 동안 쌓인다. `resetCounters`로 0). */
export interface MpmCounters {
  /** 주입된 입자 수. */
  injected: number;
  /** 소거된 입자 수(`clear`). 질량 보존: injected − removed = count. */
  removed: number;
  /** 한도 때문에 주입하지 못한 요청 수. */
  rejectedCapacity: number;
  /** 영역 밖이라 주입하지 못한 요청 수. */
  rejectedOutside: number;
  /** 비유한 입력이라 주입하지 못한 요청 수. */
  rejectedInvalid: number;
  /** 위치 클램프(종이 가장자리 밖으로 나가려던 입자) 횟수. */
  clampPosition: number;
  /** 속도 클램프(셀당 0.5 이동 상한 초과·비유한) 횟수. */
  clampVelocity: number;
  /** 변형 클램프(주 신장 범위 밖·비유한) 횟수. */
  clampDeformation: number;
  /** 진행한 서브스텝 수. */
  steps: number;
  /** `advanceTo`가 진행하지 않고 건너뛴 서브스텝 수(호출당 상한 + 작업 예산). */
  droppedSubsteps: number;
  /** 그중 작업 예산(`setWorkBudget`)이 바닥나 건너뛴 서브스텝 수. */
  budgetDroppedSubsteps: number;
}

export interface MpmHealth {
  count: number;
  /** 최대 속력(px/초). */
  maxSpeed: number;
  /** 제곱평균제곱근 속력(px/초). */
  rmsSpeed: number;
  /** 비유한 값을 가진 입자 수(0이어야 한다). */
  nonFinite: number;
  minJ: number;
  maxJ: number;
  /** 운동 에너지 Σ ½ m |v|². */
  kineticEnergy: number;
}

export interface MpmSettleResult {
  steps: number;
  /** 임계 이하로 가라앉았는가(false = 최대 스텝에서 멈춤). */
  settled: boolean;
  rmsSpeed: number;
}

/** 주 신장 범위. 이 밖은 클램프(+ 카운트)한다. */
export const MPM_STRETCH_MIN = 0.05;
export const MPM_STRETCH_MAX = 8;
/** 주입 초기 체적비 범위. */
export const MPM_J0_MIN = 0.25;
export const MPM_J0_MAX = 4;
/** 정착 검사 주기(스텝). */
export const MPM_SETTLE_CHECK_EVERY = 8;
/** 활성 격자 추적 타일의 한 변(노드 수). 입자가 닿은 타일만 초기화·갱신한다(MP-2: 경계 상자 순회 제거). */
export const MPM_ACTIVE_TILE = 8;

export const clampMpmUnit = (x: number): number => (x > 0 ? (x < 1 ? x : 1) : 0);

export function createMpmCounters(): MpmCounters {
  return {
    injected: 0,
    removed: 0,
    rejectedCapacity: 0,
    rejectedOutside: 0,
    rejectedInvalid: 0,
    clampPosition: 0,
    clampVelocity: 0,
    clampDeformation: 0,
    steps: 0,
    droppedSubsteps: 0,
    budgetDroppedSubsteps: 0,
  };
}

export function resetMpmCounters(c: MpmCounters): void {
  c.injected = 0;
  c.removed = 0;
  c.rejectedCapacity = 0;
  c.rejectedOutside = 0;
  c.rejectedInvalid = 0;
  c.clampPosition = 0;
  c.clampVelocity = 0;
  c.clampDeformation = 0;
  c.steps = 0;
  c.droppedSubsteps = 0;
  c.budgetDroppedSubsteps = 0;
}

/** 활성 타일의 노드 인덱스를 차례로 방문한다(격자 인덱스 k = j * stride + i). */
export function visitMpmActiveNodes(
  tileList: Int32Array,
  tileCount: number,
  tileCols: number,
  stride: number,
  nodeRows: number,
  visit: (k: number) => void,
): void {
  for (let t = 0; t < tileCount; t += 1) {
    const tile = tileList[t];
    const j0 = Math.floor(tile / tileCols) * MPM_ACTIVE_TILE;
    const i0 = (tile % tileCols) * MPM_ACTIVE_TILE;
    const j1 = Math.min(j0 + MPM_ACTIVE_TILE, nodeRows);
    const i1 = Math.min(i0 + MPM_ACTIVE_TILE, stride);
    for (let j = j0; j < j1; j += 1) {
      for (let i = i0; i < i1; i += 1) visit(j * stride + i);
    }
  }
}

/** 직전 활성 타일의 격자 노드를 0으로 되돌린다. */
export function resetMpmActiveGrid(
  gm: Float64Array,
  gvx: Float64Array,
  gvy: Float64Array,
  gc: Float64Array,
  tileMark: Uint8Array,
  tileList: Int32Array,
  tileCount: number,
  tileCols: number,
  stride: number,
  nodeRows: number,
): void {
  for (let t = 0; t < tileCount; t += 1) {
    const tile = tileList[t];
    tileMark[tile] = 0;
    const j0 = Math.floor(tile / tileCols) * MPM_ACTIVE_TILE;
    const i0 = (tile % tileCols) * MPM_ACTIVE_TILE;
    const j1 = Math.min(j0 + MPM_ACTIVE_TILE, nodeRows);
    const i1 = Math.min(i0 + MPM_ACTIVE_TILE, stride);
    for (let j = j0; j < j1; j += 1) {
      const row = j * stride;
      for (let i = i0; i < i1; i += 1) {
        const k = row + i;
        gm[k] = 0;
        gvx[k] = 0;
        gvy[k] = 0;
        gc[k] = 0;
      }
    }
  }
}
