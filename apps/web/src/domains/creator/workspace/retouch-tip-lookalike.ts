/**
 * 붓끝 그림 없이 선으로 그리는 브러시(펜, 수채, 유화, 형광펜, 재질 브러시)가 픽셀 붓에 빌려주는 기본 모양.
 *
 * 그런 브러시에는 옮길 그림이 없다. 톡 찍은 자국과 가장 비슷한 기본 모양을 고르고, 패널이 그렇다고 알려 준다.
 */
import { resolveStudioBrushRuntimeContract, type StudioBrushRuntimeTip } from "../brush/studio-brush-runtime-contract";
import { resolveStudioCalligraphyAuthoringTip } from "../brush/studio-calligraphy-nib-profile";

import type { StudioBrushSnapshot } from "../brush/studio-brush-library";
import type { StudioBrushTipSettings } from "../brush/studio-brush-tip-stamp";

export interface RetouchLookalike {
  readonly tip: StudioBrushTipSettings;
  /** 세로를 이만큼으로 줄인다(0~1). */
  readonly roundness?: number;
  /** 시계 방향으로 돌려 둔 각도(도)와, 획이 가는 쪽으로 도는지. */
  readonly degrees?: number;
  readonly follows?: boolean;
}

const HARD: RetouchLookalike = { tip: { shape: "hard", softness: 0.1 } };
const FLAT: RetouchLookalike = { ...HARD, roundness: 0.28, degrees: -30 };
const SOFT: RetouchLookalike = { tip: { shape: "soft", softness: 0.2 } };
const GRAIN: RetouchLookalike = { tip: { shape: "grain", softness: 0.2 } };
/** 기본 모양의 모는 세로로 서 있다. 획을 따라 눕게 돌린다. */
const HAIR: RetouchLookalike = { tip: { shape: "bristle", softness: 0.35 }, degrees: 90, follows: true };
const LOOKALIKES: Readonly<Partial<Record<StudioBrushRuntimeTip, RetouchLookalike>>> = {
  "soft-diffuse": SOFT, chisel: FLAT, "angled-ribbon": FLAT, bristle: HAIR, grain: GRAIN,
  sponge: { tip: { shape: "sponge", softness: 0.2 } }, spark: { tip: { shape: "spatter" } },
  "tone-dot": { tip: { shape: "halftone", softness: 0 } },
};
/** 재질 브러시의 붓끝 자리(slots.tip)가 둥글지 않을 때. */
const MATERIAL_LOOKALIKES: Readonly<Record<string, RetouchLookalike>> = {
  "tip-chisel-sdf": { ...FLAT, degrees: 45 }, "tip-grain-exemplar": GRAIN, "tip-motif-atlas": { tip: { shape: "spatter" } },
};

/** 이 브러시와 가장 비슷한 기본 모양. */
export function retouchLookalikeOf({ brushId, enginePrograms, tipAngle, tipRoundness }: StudioBrushSnapshot): RetouchLookalike {
  if (enginePrograms?.material) return MATERIAL_LOOKALIKES[enginePrograms.material.slots.tip ?? ""] ?? HARD;
  const nib = resolveStudioCalligraphyAuthoringTip(brushId, { tiltEnabled: false, angleDeg: tipAngle, roundness: tipRoundness });
  if (nib) return { ...HARD, roundness: nib.roundness, degrees: nib.angleDeg };
  return LOOKALIKES[resolveStudioBrushRuntimeContract(brushId)?.tip ?? "round"] ?? HARD;
}
