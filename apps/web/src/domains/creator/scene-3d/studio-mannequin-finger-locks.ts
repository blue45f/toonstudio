import { STUDIO_MANNEQUIN_FINGER_NAMES, type StudioMannequinFingerName } from "./studio-mannequin-model";
import { clampStudioHandCurlValue, type StudioMannequinHandSide } from "./studio-mannequin-hand-presets";
import type { StudioMannequinHandState } from "./studio-mannequin-ecorche-anatomy";
import type { StudioMannequinHandTargetId } from "./studio-mannequin-multi-hand";
import type { StudioMannequinFigureId } from "./studio-mannequin-scene";

export type StudioLockedFinger = `${StudioMannequinHandTargetId}-${StudioMannequinFingerName}`;
export type StudioFingerLocks = ReadonlySet<StudioLockedFinger>;
export type StudioGripTarget = StudioMannequinHandSide | "both";

export interface StudioFingerLockControls {
  readonly locks: StudioFingerLocks;
  readonly toggle: (key: StudioLockedFinger) => void;
  readonly clear: (figure?: StudioMannequinFigureId) => void;
  readonly protect: (figure: StudioMannequinFigureId, before: StudioMannequinHandState, next: StudioMannequinHandState) => StudioMannequinHandState;
}

const SIDES = ["left", "right"] as const;

/**
 * 잠금은 손가락의 값을 따로 기억하지 않는다. 실행 취소로 돌아온 실제 마디와 벌림을
 * 다음 편집의 기준으로 삼아야 하며, 손목과 다른 손가락은 그대로 편집할 수 있다.
 */
export function protectMannequinFingers(
  locks: StudioFingerLocks,
  figure: StudioMannequinFigureId,
  before: StudioMannequinHandState,
  next: StudioMannequinHandState,
): StudioMannequinHandState {
  if (!locks.size || before === next) return next;
  let result = next;
  let changed = false;
  for (const side of SIDES) {
    const splay = side === "left" ? "leftSplayDeg" : "rightSplayDeg";
    const keep: StudioMannequinFingerName[] = [];
    for (const finger of STUDIO_MANNEQUIN_FINGER_NAMES) {
      if (locks.has(`${figure}-${side}-${finger}`)) {
        keep.push(finger);
      } else if (!changed) {
        const current = before.fingerPose[side]?.[finger];
        const proposed = next.fingerPose[side]?.[finger];
        changed = (before[splay][finger] ?? 0) !== (next[splay][finger] ?? 0)
          || [0, 1, 2].some(i => (current?.[i] ?? 0) !== (proposed?.[i] ?? 0));
      }
    }
    if (!keep.length) continue;
    const curls = { ...next.fingerPose[side] };
    const spread = { ...next[splay] };
    for (const finger of keep) {
      const original = before.fingerPose[side]?.[finger];
      if (original) curls[finger] = original;
      else delete curls[finger];
      const angle = before[splay][finger];
      if (angle !== undefined) spread[finger] = angle;
      else delete spread[finger];
    }
    result = { ...result, fingerPose: { ...result.fingerPose, [side]: curls }, [splay]: spread };
  }
  return !changed && result !== next ? before : result;
}

/** 손가락을 펴거나 쥘 때 손목·벌림은 그대로 두고, 고정은 다른 편집과 같은 경로에서 처리한다. */
export function setMannequinGrip(
  hands: StudioMannequinHandState,
  target: StudioGripTarget,
  value: number,
): StudioMannequinHandState {
  const amount = clampStudioHandCurlValue(value);
  const fingerPose = { ...hands.fingerPose };
  for (const side of SIDES) {
    if (target !== "both" && target !== side) continue;
    const curls = { ...fingerPose[side] };
    for (const finger of STUDIO_MANNEQUIN_FINGER_NAMES) curls[finger] = [amount, amount, amount];
    fingerPose[side] = curls;
  }
  return { ...hands, fingerPose };
}

/** 조절할 수 있는 모든 마디의 평균을 표시한다. 선택 범위가 모두 고정됐다면 슬라이더를 막는다. */
export function readMannequinGrip(
  figures: ReadonlyArray<readonly [StudioMannequinFigureId, StudioMannequinHandState]>,
  target: StudioGripTarget,
  locks: StudioFingerLocks,
): number | null {
  let sum = 0;
  let count = 0;
  for (const [figure, hands] of figures) {
    for (const side of SIDES) {
      if (target !== "both" && target !== side) continue;
      for (const finger of STUDIO_MANNEQUIN_FINGER_NAMES) {
        if (locks.has(`${figure}-${side}-${finger}`)) continue;
        const segments = hands.fingerPose[side]?.[finger];
        if (segments) sum += segments[0] + segments[1] + segments[2];
        count += 3;
      }
    }
  }
  return count ? Math.round(sum / count) : null;
}
