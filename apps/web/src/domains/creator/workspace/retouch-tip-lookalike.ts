/**
 * 붓끝을 그대로 가져올 수 없는 브러시가 픽셀 붓에 빌려주는 기본 모양.
 *
 * 펜, 수채, 유화, 형광펜, 재질 브러시, 획의 윤곽을 채우는 붓에는 가져올 그림이 없다. 실제로 그은 획을 재서, 오른쪽과 아래와 두 대각선으로 그은 띠의
 * 폭과 고르기가 가장 비슷한 기본 모양을 골랐다. 띠로 가려지지 않으면 톡 찍은 자국을 보았다. 잰 값은 `retouch-tip-lookalike.test.ts` 에 있고, 패널은
 * 비슷한 모양이라고 알려 준다.
 */
import { contactMode, type BrushStudioV6MaterialProgram } from "../brush/stroke-sandbox/brush-studio-material-engine";
import { resolveStudioBrushRuntimeContract, type StudioBrushRuntimeEngine } from "../brush/studio-brush-runtime-contract";
import { resolveStudioCalligraphyAuthoringTip } from "../brush/studio-calligraphy-nib-profile";
import { isStudioInkwashFluidBrush } from "../brush/studio-inkwash-fluid-brushes";
import { resolveStudioMarkerNibProfile } from "./marker-nib-profile";

import type { StudioBrushSnapshot } from "../brush/studio-brush-library";
import type { StudioBrushTipSettings } from "../brush/studio-brush-tip-stamp";

export interface RetouchLookalike {
  readonly tip: StudioBrushTipSettings;
  /** 세로에 곱하는 배율. 1보다 작으면 납작하고, 크면 길쭉하다. */
  readonly roundness?: number;
  /** 시계 방향으로 돌려 둔 각도(도)와, 획이 가는 쪽으로 도는지. */
  readonly degrees?: number;
  readonly follows?: boolean;
  /** 도장마다 아무렇게나 더 도는 폭(도). */
  readonly wanderDegrees?: number;
}

const HARD: RetouchLookalike = { tip: { shape: "hard", softness: 0.1 } };
/** 가운데에서 가장자리로 갈수록 옅다. */
const ROUND: RetouchLookalike = { tip: { shape: "round", softness: 0.2 } };
/** 잔 빈틈이 고루 나 있다. */
const SPONGE: RetouchLookalike = { tip: { shape: "sponge", softness: 0 } };
const HALFTONE: RetouchLookalike = { tip: { shape: "halftone", softness: 0 } };
/** 점들이 원을 고루 채우는 씨앗을 골랐다. 도장마다 돌려, 점이 줄로 이어지지 않게 한다. */
const DROPS: RetouchLookalike = { tip: { shape: "spatter", parametric: { seed: 104, count: 14 } }, wanderDegrees: 180 };

/** 획을 가로막고 서서 획과 함께 돈다. 그래서 어느 쪽으로 그어도 붓의 폭만큼 넓다. */
const ACROSS = { degrees: 90, follows: true } as const;
const FLAT_BRUSH: RetouchLookalike = { ...HARD, roundness: 0.42, ...ACROSS };
const HAIR: RetouchLookalike = { tip: { shape: "bristle", softness: 0 }, ...ACROSS };
/** 빗살을 획을 따라 길게 늘인다. */
const COMB: RetouchLookalike = { tip: { shape: "rake" }, roundness: 2, ...ACROSS };

/** 손에 쥔 각도 그대로 있는 납작한 촉. */
function nib(roundness: number, degrees: number): RetouchLookalike {
  return { ...HARD, roundness, degrees };
}

/** 재질 엔진의 모난 촉. 엔진은 네모로 찍으므로, 타원을 엔진의 두께(0.28)보다 조금 두껍게 잡아야 띠의 폭이 가깝다. */
const CHISEL = nib(0.35, 45);
/** 납작붓의 리본에는 두께가 거의 없다. 띠는 얇을수록 가깝지만, 더 얇으면 태우기나 문지르기가 처음 두께(0.28)의 절반도 듣지 않는다. */
const RIBBON = nib(0.18, -30);

/** 적지 않은 엔진(펜, 연필, 형광펜, 수채, 획의 윤곽을 채우는 붓)은 어느 쪽으로 그어도 끝까지 고르게 칠하므로 또렷한 원을 빌린다. */
const BY_ENGINE: Readonly<Partial<Record<StudioBrushRuntimeEngine, RetouchLookalike>>> = {
  "angled-ribbon": RIBBON, "oil-ribbon": HAIR, "glow-halo": ROUND, "neon-halo": ROUND, "particle-scatter": DROPS, "screentone-dots": HALFTONE,
};

/** 모양마다, 그 모양을 빌리는 이름들. */
type Borrowers = readonly (readonly [shape: RetouchLookalike, names: readonly string[]])[];

/** 같은 엔진의 다른 브러시와 달리 그려지는 브러시. 목록의 이름으로 적는다(목록에 없는 이름은 시험이 잡는다). */
export const RETOUCH_LOOKALIKES_BY_BRUSH: Borrowers = [
  [ROUND, ["soft-pencil", "pencil--side-shade", "web-radial-burst"]],
  [SPONGE, ["erodible-pencil"]],
  [FLAT_BRUSH, ["oil-filbert", "bristle-round-loaded", "paint-roller"]],
  [COMB, ["bristle-flat-streak", "bristle-fan-dry"]],
];

/** 재질 브러시에서 무늬를 짜는 부품. 이것이 있으면 획에 촉의 모양이 남지 않는다. */
export const RETOUCH_LOOKALIKES_BY_WEAVE: Borrowers = [
  [COMB, [
    "carrier-cpu-pressure-rake-v1", "carrier-cpu-spring-filaments-v1", "carrier-cpu-contour-engraving-v1", "carrier-cpu-harmony-ribbon-v1",
    "carrier-cpu-tapered-fur-v1",
  ]],
  [DROPS, ["carrier-cpu-particle-spray-v1", "carrier-cpu-phyllotaxis-stipple-v1"]],
  [HALFTONE, ["carrier-cpu-cell-grid-v1", "pattern-dot-tone"]],
  // 빗금과 실은 종이에 붙어 있어, 획이 어느 쪽으로 가든 같은 쪽을 본다.
  [SPONGE, [
    "carrier-cpu-hatching-v1", "pattern-cross-hatch", "pattern-weave", "pattern-brick", "pattern-textile-satin", "pattern-textile-twill",
    "pattern-vector-contour", "pattern-vector-flow", "pattern-vector-vortex",
  ]],
  [HARD, [
    "carrier-cpu-braided-cord-v1", "carrier-cpu-cross-embroidery-v1", "carrier-cpu-fern-frond-v1", "carrier-cpu-harmony-squares-v1",
    "carrier-cpu-linked-chain-v1", "carrier-cpu-pearl-strand-v1", "carrier-cpu-woven-ribbon-v1", "carrier-cpu-zipper-teeth-v1",
  ]],
  // 가운데가 진하고 둘레로 성긴 무늬.
  [ROUND, [
    "carrier-cpu-ballistic-spray-v1", "carrier-cpu-curl-advection-v1", "carrier-cpu-curve-trail-v1", "carrier-cpu-dendritic-veins-v1",
    "carrier-cpu-harmony-chrome-v1", "carrier-cpu-harmony-circles-v1", "carrier-cpu-harmony-fur-v1", "carrier-cpu-harmony-grid-v1",
    "carrier-cpu-harmony-longfur-v1", "carrier-cpu-harmony-shaded-v1", "carrier-cpu-harmony-sketchy-v1", "carrier-cpu-harmony-web-v1",
    "carrier-cpu-klecks-chemy-v1", "carrier-cpu-klecks-sketchy-v1", "carrier-cpu-orbital-lace-v1", "carrier-cpu-petal-blossom-v1",
    "carrier-cpu-scalloped-scales-v1", "pattern-foliage", "pattern-kaleido", "pattern-rainbow", "pattern-stitch",
  ]],
];

function borrowedBy(own: readonly string[], borrowers: Borrowers): RetouchLookalike | undefined {
  return borrowers.find(([, names]) => names.some((name) => own.includes(name)))?.[0];
}

/** 재질 브러시는 무늬를 먼저 보고, 무늬가 없으면 엔진이 그리는 방식대로 고른다. */
function materialLookalike(program: BrushStudioV6MaterialProgram): RetouchLookalike {
  const { slots: { carrier, pattern, tip, deposition, physics, finish }, tuning: { wetness, diffusion } } = program;
  const mode = contactMode(program), isChisel = tip === "tip-chisel-sdf";
  // 능직의 실도 종이에 붙어 있지만, 두꺼운 물감은 도장을 훨씬 촘촘히 찍어서 실이 획을 따라 난 줄로 이어진다.
  if (pattern === "pattern-textile-twill" && mode === "relief") return COMB;
  const woven = borrowedBy([carrier, pattern], RETOUCH_LOOKALIKES_BY_WEAVE);
  if (woven) return woven;
  if (mode === "bristle") return HAIR;
  // 네온과 빛은 넓은 빛무리로 촉의 모양을 덮는다.
  if (finish.includes("finish-neon") || deposition === "deposit-light") return ROUND;
  // 뿌리는 알갱이와, 종이의 볼록한 곳에만 묻는 마른 재료.
  if (mode === "particle" || mode === "grain") return SPONGE;
  if (mode === "relief") return CHISEL;
  // 촉보다 넓게 번진 물감도 촉의 모양을 덮는다. 모난 촉은 번지지 않아도 젖은 자리가 둥글어서, 얼마나 젖었는지만 본다.
  if (mode === "wet" && wetness * (isChisel ? 1 : diffusion) > 0.35) return ROUND;
  if (mode === "ink" && physics.includes("physics-barrel-twist-chisel")) return nib(0.16, 0);
  return isChisel ? CHISEL : HARD;
}

/** 이 브러시와 가장 비슷한 기본 모양. */
export function retouchLookalikeOf({ brushId, sourcePresetId, enginePrograms, tipAngle, tipRoundness }: StudioBrushSnapshot): RetouchLookalike {
  if (enginePrograms?.material) return materialLookalike(enginePrograms.material);
  const named = borrowedBy([sourcePresetId ?? brushId], RETOUCH_LOOKALIKES_BY_BRUSH);
  if (named) return named;
  const pen = resolveStudioCalligraphyAuthoringTip(brushId, { tiltEnabled: false, angleDeg: tipAngle, roundness: tipRoundness });
  if (pen) return nib(pen.roundness, pen.angleDeg);
  const marker = resolveStudioMarkerNibProfile(brushId);
  if (marker) return nib(marker.aspect, marker.angleDeg);
  // 물에 풀린 먹은 적힌 엔진 대신 물의 흐름을 셈해 그려서, 가장자리가 옅다.
  if (isStudioInkwashFluidBrush(brushId)) return ROUND;
  const engine = resolveStudioBrushRuntimeContract(brushId)?.engine;
  return (engine && BY_ENGINE[engine]) ?? HARD;
}
