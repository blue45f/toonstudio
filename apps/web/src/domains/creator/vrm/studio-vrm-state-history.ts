import { jsonStructuresEqual } from "../contracts/studio-vrm-scene-document-normalize";
import { POSER_FINGER_BONES } from "../studio-pose-presets";
import {
  canRestoreFullVrmHistoryState,
  type FingerRotationMap,
  type FullVrmState,
} from "./studio-vrm-poser-utils";

export const STUDIO_VRM_FULL_STATE_HISTORY_LIMIT = 60;

export type StudioVrmFullStateHistory = Readonly<{
  entries: readonly FullVrmState[];
  index: number;
  generation: number;
}>;

export type StudioVrmFullStateHistoryStep = Readonly<{
  history: StudioVrmFullStateHistory;
  snapshot: FullVrmState | null;
}>;

export function createStudioVrmFullStateHistory(): StudioVrmFullStateHistory {
  return { entries: [], index: -1, generation: 0 };
}

export function resetStudioVrmFullStateHistory(
  history: StudioVrmFullStateHistory,
): StudioVrmFullStateHistory {
  return {
    entries: [],
    index: -1,
    generation: history.generation + 1,
  };
}

/** 복제나 원고 투영으로 키 순서와 반올림만 달라졌다면 같은 손이다. 마디가 빠진 것은 초기화다. */
export function studioVrmFingerEditsMatch(left: FingerRotationMap = {}, right: FingerRotationMap = {}): boolean {
  return left === right || POSER_FINGER_BONES.every(name => {
    const a = left[name], b = right[name];
    return a === b || (a && b && a.every((angle, axis) => Math.abs(angle - b[axis]) < 1e-7));
  });
}

const STAGE_INPUTS = ["props", "sceneProps", "lighting", "lightingTone", "env", "materialFx", "physics"] as const;

/** 자동 기록 전에 실행 취소할 수 있는 손가락·소품·연출 입력만 비교한다. */
export function studioVrmStageInputsMatch(recorded: FullVrmState, current: FullVrmState) {
  return studioVrmFingerEditsMatch(recorded.fingerOverrides, current.fingerOverrides)
    && STAGE_INPUTS.every(key => jsonStructuresEqual(recorded[key], current[key]));
}

function fullStateSnapshotsMatch(left: FullVrmState, right: FullVrmState): boolean {
  try {
    return studioVrmFingerEditsMatch(left.fingerOverrides, right.fingerOverrides)
      && JSON.stringify({ ...left, fingerOverrides: undefined }) === JSON.stringify({ ...right, fingerOverrides: undefined });
  } catch {
    return false;
  }
}

/**
 * Debounced capture가 예약됐던 세대와 현재 세대가 다르면 이전 모델의 늦은 결과이므로 무시한다.
 * 같은 세대라도 모델 소유권이 맞지 않으면 timeline 전체를 폐기한다.
 */
export function appendStudioVrmFullStateHistory(
  history: StudioVrmFullStateHistory,
  snapshot: FullVrmState,
  capturedGeneration: number,
  activeModelId: unknown,
  limit = STUDIO_VRM_FULL_STATE_HISTORY_LIMIT,
): StudioVrmFullStateHistory {
  if (capturedGeneration !== history.generation) return history;
  if (!canRestoreFullVrmHistoryState(snapshot, activeModelId)) {
    return resetStudioVrmFullStateHistory(history);
  }

  const safeLimit = Number.isSafeInteger(limit) && limit > 0
    ? limit
    : STUDIO_VRM_FULL_STATE_HISTORY_LIMIT;
  const entries = history.entries.slice(0, history.index + 1);
  const last = entries.at(-1);
  if (last && fullStateSnapshotsMatch(last, snapshot)) return history;

  entries.push(snapshot);
  if (entries.length > safeLimit) {
    entries.splice(0, entries.length - safeLimit);
  }
  return {
    entries,
    index: entries.length - 1,
    generation: history.generation,
  };
}

/**
 * Commits one user command as an explicit before/after pair.
 *
 * The regular poser history is intentionally debounced for sliders, but discrete commands such as
 * applying a portable pose material must be undoable immediately—even when the initial 450 ms
 * snapshot has not fired yet. Both snapshots use the same generation and model-ownership checks;
 * any invalid owner resets the timeline through the existing fail-closed append path.
 */
export function commitStudioVrmFullStateHistoryTransaction(
  history: StudioVrmFullStateHistory,
  before: FullVrmState,
  after: FullVrmState,
  activeModelId: unknown,
  limit = STUDIO_VRM_FULL_STATE_HISTORY_LIMIT,
): StudioVrmFullStateHistory {
  const generation = history.generation;
  const withBefore = appendStudioVrmFullStateHistory(
    history,
    before,
    generation,
    activeModelId,
    limit,
  );
  if (withBefore.generation !== generation) return withBefore;
  return appendStudioVrmFullStateHistory(
    withBefore,
    after,
    generation,
    activeModelId,
    limit,
  );
}

/**
 * 화면은 그대로이고 적는 방식만 바뀐 상태를 지금 기록에 덮어쓴다(조준 방향 → 각도).
 * 새 항목을 만들지 않으므로 다시 실행할 기록이 남는다. 지금 기록이 `current`가 아니면 손대지 않는다.
 */
export function amendStudioVrmFullStateHistory(
  history: StudioVrmFullStateHistory,
  current: FullVrmState,
  amended: FullVrmState,
): StudioVrmFullStateHistory {
  const entry = history.entries[history.index];
  if (!entry || !fullStateSnapshotsMatch(entry, current)) return history;
  return { ...history, entries: history.entries.map((item, index) => index === history.index ? amended : item) };
}

/**
 * Undo/redo target을 선택하면서 현재 모델의 소유권을 다시 확인한다. 오염된 timeline에서는
 * 스냅샷을 반환하지 않고 전체 history를 초기화한다.
 */
export function stepStudioVrmFullStateHistory(
  history: StudioVrmFullStateHistory,
  direction: -1 | 1,
  activeModelId: unknown,
): StudioVrmFullStateHistoryStep {
  const targetIndex = history.index + direction;
  if (targetIndex < 0 || targetIndex >= history.entries.length) {
    return { history, snapshot: null };
  }

  const snapshot = history.entries[targetIndex];
  if (!snapshot || !canRestoreFullVrmHistoryState(snapshot, activeModelId)) {
    return {
      history: resetStudioVrmFullStateHistory(history),
      snapshot: null,
    };
  }

  return {
    history: { ...history, index: targetIndex },
    snapshot,
  };
}
