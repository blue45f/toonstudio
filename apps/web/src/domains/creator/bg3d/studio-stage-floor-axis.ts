export type StageGroundAxis = { readonly x: number; readonly z: number };
export interface StagePlanAxes {
  readonly right: StageGroundAxis;
  readonly toward: StageGroundAxis;
}
/** 촬영 구도를 기준으로 반올림한 10 cm 단위의 부호 있는 칸 수. */
export interface StagePlanShift extends StagePlanAxes {
  readonly kind: "plan";
  readonly across: number;
  readonly depth: number;
  /** 발이 닿던 장소에서 화면으로 직접 옮길 때만 단차와 앉은 의자를 반영한다. */
  readonly rise?: number;
  readonly seatId?: string;
}
type Point = readonly [number, number, number];
type View = { readonly position: Point; readonly target: Point };

/** 조감도에서 수평축은 화면 오른쪽, 수직축의 아래는 카메라 쪽이다. */
export function stageScreenRight(view: View, along?: readonly [Point, Point]): StageGroundAxis | null {
  let x = view.position[2] - view.target[2], z = view.target[0] - view.position[0];
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (Math.hypot(x, z) < 0.001) {
    // 촬영 방향을 알 수 없는 수직 구도에서도 대화 배치는 두 사람의 기존 축을 보존한다.
    if (!along) return null;
    const [first, second] = along;
    x = second[0] - first[0];
    z = second[2] - first[2];
  }
  const length = Math.hypot(x, z);
  if (!Number.isFinite(length)) return null;
  return length < 0.001 ? { x: 1, z: 0 } : { x: x / length, z: z / length };
}

export function stageTowardCamera(right: StageGroundAxis): StageGroundAxis {
  return { x: -right.z, z: right.x };
}

function isUnit(axis: StageGroundAxis) {
  return axis && Number.isFinite(axis.x) && Number.isFinite(axis.z)
    && Math.abs(Math.hypot(axis.x, axis.z) - 1) <= 1e-6;
}

export function isStageFloorRise(value: number) {
  return Number.isFinite(value) && Math.abs(value) <= 0.2 + 1e-7;
}

export function stageFloorStep(axis: "x" | "z" | StageGroundAxis | StagePlanShift, sign: -1 | 1): (StageGroundAxis & { y?: number }) | null {
  if (sign !== 1 && sign !== -1) return null;
  if (axis === "x") return { x: sign * 0.1, z: 0 };
  if (axis === "z") return { x: 0, z: sign * 0.1 };
  if (!axis || typeof axis !== "object") return null;
  if ("kind" in axis) {
    const { across, depth, right, toward, rise = 0 } = axis;
    if (!isStageFloorRise(rise)) return null;
    if (axis.kind !== "plan" || !isUnit(right) || !isUnit(toward)
      || Math.abs(right.x * toward.x + right.z * toward.z) > 1e-6
      || !Number.isSafeInteger(across) || !Number.isSafeInteger(depth) || (!across && !depth)) return null;
    return {
      ...(rise ? { y: sign * rise } : {}),
      x: sign * (across * right.x + depth * toward.x) / 10,
      z: sign * (across * right.z + depth * toward.z) / 10,
    };
  }
  if (!isUnit(axis)) return null;
  return { x: axis.x * sign * 0.1, z: axis.z * sign * 0.1 };
}
