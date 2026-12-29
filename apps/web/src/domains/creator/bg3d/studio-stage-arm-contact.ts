import type { BufferGeometry } from "three";

export type StageSleeveTurn = readonly [xDegrees: number, zDegrees: number];

interface SleeveFit {
  readonly LeftForeArm: StageSleeveTurn;
  readonly RightForeArm: StageSleeveTurn;
  readonly LeftArm?: StageSleeveTurn;
  readonly RightArm?: StageSleeveTurn;
}

type Pair = readonly [left: number, right: number];

// 인물 정면을 +Z로 두고 상완과 손목의 기준 각도를 각각 도 단위로 보정한다.
export type SeatedArmFit = readonly [
  shoulderX: number, shoulderZ: number, wristX: number, wristY: number, wristZ: number,
];

export interface StageArmClearance {
  readonly stand: Pair;
  readonly dialogue: number;
  readonly point: number;
  readonly lap?: readonly [left: SeatedArmFit, right: SeatedArmFit];
}

interface ArmContact {
  readonly waistContact: number;
  readonly freeArmDegrees: number;
  readonly armClearance: StageArmClearance;
  readonly crossedSleeves: SleeveFit;
}

// 검수한 원본과 그 복제본만 접촉값을 공유한다. 파일의 userData는 읽지 않는다.
const contacts = new WeakMap<BufferGeometry, ArmContact>();

export function rememberStageArmContact(
  geometry: BufferGeometry, { waistContact, freeArmDegrees, armClearance, crossedSleeves }: ArmContact,
): void {
  const { stand, dialogue, point, lap } = armClearance;
  const angles = [freeArmDegrees, ...stand, dialogue, point];
  const { LeftForeArm, RightForeArm, LeftArm, RightArm } = crossedSleeves;
  const turns = [LeftForeArm, RightForeArm, LeftArm, RightArm, ...(lap ?? [])];
  if (turns.every(turn => turn === undefined || turn.every(value => Number.isFinite(value) && Math.abs(value) <= 30))
    && Number.isFinite(waistContact) && waistContact >= 0.25 && waistContact <= 0.85
    && angles.every(angle => Number.isFinite(angle) && angle >= 0 && angle <= 30)) {
    contacts.set(geometry, { waistContact, freeArmDegrees, armClearance, crossedSleeves });
  }
}

export function readStageArmContact(geometry: BufferGeometry) {
  return contacts.get(geometry);
}

export function stageSleeveTurn(fit: ArmContact, bone: string): StageSleeveTurn | undefined {
  const key = bone.replace(/^mixamorig:?/u, "");
  if (key === "LeftForeArm" || key === "RightForeArm" || key === "LeftArm" || key === "RightArm") {
    return fit.crossedSleeves[key];
  }
}
