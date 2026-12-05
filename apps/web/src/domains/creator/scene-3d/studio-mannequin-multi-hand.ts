/**
 * Studio 3D 데생 인형 — 다중 손 동시 조절.
 *
 * Clip Studio 5.2처럼 여러 3D 손 모델을 한 번에 바꾸는 기능의 순수 모델이다.
 * 포저 씬에는 손 모델이 최대 4개 있다(주인공 왼손·오른손, 상대 왼손·오른손).
 * 기존 양손 선택은 주인공 한 인형의 두 손만 묶었고, 상대 손은 포즈 적용
 * 경로로만 통째로 들어갔다. 이 모듈은 4개 손을 각각 골라 한 번에 적용하는
 * 선택·적용 계획을 만든다. 실제 3D 반영은 씬 핸들과 2인 구도 훅이 맡는다.
 *
 * - 미러는 기존 계약을 그대로 쓴다. 오른손 대상에 미러를 켜면 왼손 프리셋을
 *   반사해 싣고, 왼손 대상은 그대로 적용한다.
 * - Three.js/R3F를 import하지 않는 순수 데이터+로직 모듈이다.
 */

import {
  applyStudioMannequinHandPreset,
  applyStudioMannequinHandPresetMirrored,
  type StudioHandFingerCurl,
  type StudioMannequinHandPreset,
} from "./studio-mannequin-hand-presets";
import type { StudioMannequinJointId, StudioMannequinVec3 } from "./studio-mannequin-model";
import type { StudioMannequinFigureId } from "./studio-mannequin-scene";
import type { StudioMannequinHandSide } from "./studio-mannequin-hand-tracking";

/** 다중 손 선택에서 고르는 손 모델 하나. `인형-손` 형태다. */
export type StudioMannequinHandTargetId =
  | "lead-left"
  | "lead-right"
  | "partner-left"
  | "partner-right";

/** 선택할 수 있는 손 모델 4개. */
export const STUDIO_MANNEQUIN_MULTI_HAND_TARGETS: readonly StudioMannequinHandTargetId[] =
  Object.freeze(["lead-left", "lead-right", "partner-left", "partner-right"]);

/** 손 모델 선택 칩에 쓰는 한글 이름. */
export const STUDIO_MANNEQUIN_MULTI_HAND_TARGET_LABELS: Readonly<
  Record<StudioMannequinHandTargetId, string>
> = Object.freeze({
  "lead-left": "주인공 왼손",
  "lead-right": "주인공 오른손",
  "partner-left": "상대 왼손",
  "partner-right": "상대 오른손",
});

/** 손 모델 ID에서 인형을 읽는다. */
export function studioMannequinHandTargetFigure(
  target: StudioMannequinHandTargetId,
): StudioMannequinFigureId {
  return target.startsWith("partner-") ? "partner" : "lead";
}

/** 손 모델 ID에서 좌우를 읽는다. */
export function studioMannequinHandTargetSide(
  target: StudioMannequinHandTargetId,
): StudioMannequinHandSide {
  return target.endsWith("-left") ? "left" : "right";
}

/** 다중 손 선택 — 고른 손 모델 ID 집합. */
export type StudioMannequinMultiHandSelection = ReadonlySet<StudioMannequinHandTargetId>;

/**
 * 다중 손 선택을 만든다. 비워 두면 주인공 오른손 하나가 기본값이다(기존 손 탭 기본값).
 * 알 수 없는 ID는 버린다.
 */
export function createStudioMannequinMultiHandSelection(
  ids: readonly StudioMannequinHandTargetId[] = ["lead-right"],
): StudioMannequinMultiHandSelection {
  const valid = ids.filter((id): id is StudioMannequinHandTargetId =>
    (STUDIO_MANNEQUIN_MULTI_HAND_TARGETS as readonly string[]).includes(id),
  );
  const fallback: readonly StudioMannequinHandTargetId[] = ["lead-right"];
  return Object.freeze(new Set(valid.length > 0 ? valid : fallback));
}

/**
 * 손 모델 하나를 선택하거나 해제한다. 마지막 1개는 해제하지 않고 그대로 둔다
 * (적용 대상이 없는 상태를 만들지 않는다).
 */
export function toggleStudioMannequinMultiHandTarget(
  selection: StudioMannequinMultiHandSelection,
  target: StudioMannequinHandTargetId,
): StudioMannequinMultiHandSelection {
  const next = new Set(selection);
  if (next.has(target)) {
    if (next.size <= 1) return selection;
    next.delete(target);
  } else {
    next.add(target);
  }
  return Object.freeze(next);
}

/**
 * 선택을 적용 순서(주인공 왼손·오른손, 상대 왼손·오른손)로 푼다.
 * 상대가 없으면 상대 손은 빼고 돌려준다.
 */
export function resolveStudioMannequinMultiHandTargets(
  selection: StudioMannequinMultiHandSelection,
  hasPartner: boolean,
): readonly StudioMannequinHandTargetId[] {
  return STUDIO_MANNEQUIN_MULTI_HAND_TARGETS.filter(
    (target) =>
      selection.has(target) &&
      (hasPartner || studioMannequinHandTargetFigure(target) === "lead"),
  );
}

/** 손 프리셋을 손 모델 하나에 적용한 결과. */
export interface StudioMannequinMultiHandPresetApplication {
  readonly target: StudioMannequinHandTargetId;
  readonly figure: StudioMannequinFigureId;
  readonly side: StudioMannequinHandSide;
  /** 손목 관절 각도 맵(`leftHand`/`rightHand`). */
  readonly angles: Partial<Record<StudioMannequinJointId, StudioMannequinVec3>>;
  /** 손가락별 컬. */
  readonly curl: StudioHandFingerCurl;
  /** 손가락 벌림 각도. */
  readonly splayDeg: StudioMannequinHandPreset["splayDeg"];
}

/** 손 모델을 데생 인형에 놓으면 그 인형의 양손이 그 모델로 바뀐다. */
export function replaceFigureHandsPlan(
  preset: StudioMannequinHandPreset,
  figure: "lead" | "partner",
  mirrored: boolean,
): readonly StudioMannequinMultiHandPresetApplication[] {
  const targets = figure === "partner"
    ? (["partner-left", "partner-right"] as const)
    : (["lead-left", "lead-right"] as const);
  return applyStudioMannequinHandPresetToTargets(preset, targets, mirrored);
}

/**
 * 프리셋을 고른 손 모델마다 적용한 계획을 돌린다. 기존 프리셋·미러 메커니즘을
 * 그대로 재사용한다. 미러를 켜면 오른손 대상에만 왼손 프리셋을 반사해 싣는다.
 */
export function applyStudioMannequinHandPresetToTargets(
  preset: StudioMannequinHandPreset,
  targets: readonly StudioMannequinHandTargetId[],
  mirrored: boolean,
): readonly StudioMannequinMultiHandPresetApplication[] {
  return targets.map((target) => {
    const side = studioMannequinHandTargetSide(target);
    const applied =
      mirrored && side === "right"
        ? applyStudioMannequinHandPresetMirrored(preset, "left")
        : applyStudioMannequinHandPreset(preset, side);
    return {
      target,
      figure: studioMannequinHandTargetFigure(target),
      side,
      angles: applied.angles,
      curl: applied.curl,
      splayDeg: preset.splayDeg,
    };
  });
}
