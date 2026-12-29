import { MathUtils, type Vector3 } from "three";

import type { StageGripRig } from "./studio-stage-grip-rig";

export const coneGripShape = { height: 0.082, depth: 0.018, reach: 0.966, bottom: 0, top: 0.15 } as const;

/** 27cm 젤라토 원본의 단면을 근사한다. 14cm부터 콘 윗단과 크림이 급격히 넓어진다. */
export function coneRadius(height: number) {
  if (height < 0.14) return 0.00272 + (0.14 + 0.29 * height) * height;
  if (height < 0.145) return 0.028 + (height - 0.14);
  return 0.033 + 3.6 * (height - 0.145);
}

/** 한 손의 이번 배치에만 쓰는 보정값이다. 장면이나 원본 리그에는 기록하지 않는다. */
export class StageConeGrip {
  private readonly thumbSlope: number;
  private readonly narrow: number;
  private readonly maxHeight: number;
  private readonly thumbTurn: number;
  private lift = 1;
  private bend = 0;
  private highestThumb = 0;

  constructor(arm: StageGripRig["left"], scale: number, center: Vector3) {
    // 작은 콘은 손을 조금 내려 검지가 윗단을 넘지 않도록 한다.
    // 가는 콘일수록 엄지는 올리고 네 손가락은 내려 검지와 엄지 사이의 공간을 남긴다.
    this.narrow = 1 - MathUtils.smoothstep(scale, 0.72, 0.94);
    center.y += Math.max(0, 0.9 - scale) * 0.024;
    this.thumbTurn = -0.73 + 0.35 * (1 - MathUtils.smoothstep(scale, 0.72, 0.98));
    this.maxHeight = Math.min(0.142, coneGripShape.height + 0.05 / scale);
    const [thumb, index] = arm.fingers;
    const rise = index[0].position.clone().sub(thumb[0].position).dot(arm.axes.across) + 0.014;
    // 검지 위를 향해 엄지 끝 두 마디만 살짝 올려, 가는 콘을 감싸도 두 손끝이 교차하지 않게 한다.
    this.thumbSlope = (1.65 + 0.22 * this.narrow) * MathUtils.clamp(rise / thumb[3].position.distanceTo(thumb[0].position), 0, 0.42);
  }

  /** 크림과 닿을 수 있는 엄지 표면만 추적한다. 바깥으로 벌어진 쪽은 높아도 무방하다. */
  sampleThumb(v: Vector3, height: number, scale: number) {
    if (v.x * v.x + v.z * v.z < (0.055 * scale) ** 2) this.highestThumb = Math.max(this.highestThumb, height);
  }

  aim(direction: Vector3, digit: number, joint: number) {
    if (joint === 1) this.bend = Math.atan2(direction.z, direction.x);
    if (joint === 2) {
      // 아래로 가늘어지는 콘을 따라가느라 끝마디가 과하게 접히지 않도록 한다.
      // 엄지를 내렸다면 검지 끝과 같은 위치를 차지하지 않도록 마지막 마디를 펼친다.
      const limit = digit === 0 ? Math.max(this.thumbTurn, -0.04 - Math.max(this.lift, 0) * 0.75) : 1.12;
      const angle = Math.atan2(direction.z, direction.x);
      if (Math.cos(angle - this.bend) < Math.cos(limit)) {
        direction.set(Math.cos(this.bend + limit), 0, Math.sin(this.bend + limit));
      }
    }
    // 검지는 중지보다 조금 덜 내려 두 손가락의 피부가 포개지지 않게 한다.
    direction.y = digit === 0
      ? (joint === 0 ? 0.01 : this.thumbSlope * this.lift)
      : -0.025 - this.narrow * (digit === 1 ? 0.049 : 0.072);
  }

  /** 다섯 손가락이 닿았으면 종료한다. 엄지와 검지가 함께 움직이는 피부는 손바닥과의 간격도 조정한다. */
  adjust(gaps: readonly number[], scale: number, center: Vector3): number | null {
    const excess = this.highestThumb - this.maxHeight;
    this.highestThumb = 0;
    if (excess > 0) this.lift = Math.max(-0.16, this.lift - excess * 55 * scale);
    else if (gaps.every((gap, i) => gap > -0.0007 && gap < (i === 0 ? 0.006 : 0.0015))) return null;
    const [palm, , index] = gaps;
    if (index < -0.002) center.x += 0.0015;
    const support = Math.min(palm - 0.009, index + 0.0002);
    return Math.min(palm, Math.max(Math.min(...gaps) + 0.0002, support));
  }
}
