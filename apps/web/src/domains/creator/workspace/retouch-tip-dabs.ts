/**
 * 그리기 엔진이 펜이 놓인 한 자리에 찍는 도장들과, 그 도장들이 도는 방식.
 *
 * 대부분의 브러시는 도장 하나를 찍는다. 마른 재료는 엔진이 도장 하나를 가는 가닥 다섯 줄로 나눠 찍는다. 웹 그리기 키트의 붓은 설정 대신 키트가
 * 도장의 수와 자리와 각도를 정한다. 어느 쪽이든 적힌 값을 읽지 않고, 끝까지 누른 펜을 주어 그릴 때 쓰는 함수에 묻는다.
 *
 * 도장마다 자리가 달라지는 붓은 한 자리에 여러 번 찍는다. 한 번만 찍으면 성긴 점과 빈 줄이 남는데, 획에서는 이웃한 도장이 그 자리를 메운다.
 */
import { resolveStudioBrushDynamicsForNormalizedSettings } from "../brush/studio-brush-dynamics";
import { studioBrushTipFlipChanceOf } from "../brush/studio-brush-dynamics-scatter-count";
import { bridgeStudioDynamicDabsToDryMediaV1 } from "../brush/studio-dry-media-dynamic-bridge";
import { planStudioWebDrawingKitOwnedDabs, studioWebDrawingKitOwnsStrokeGeometry } from "./web-drawing-stroke-bridge";

import type { StudioDynamicBrushDab } from "../brush/studio-brush-dynamics";
import type { StudioBrushSnapshot } from "../brush/studio-brush-library";

export interface RetouchBrushDabs {
  /** 펜은 (0, 0)에 있고 오른쪽으로 간다. */
  readonly dabs: readonly StudioDynamicBrushDab[];
  /** 획이 가는 쪽으로 도는지, 늘 더 돌려 두는 각도와 도장마다 아무렇게나 더 도는 폭(도, 시계 방향). */
  readonly follows: boolean;
  readonly degrees: number;
  readonly wanderDegrees: number;
}

/** 이보다 크게 아무렇게나 도는 브러시만 도장마다 돌린다(도). 내장 브러시는 40도 이하이거나 90도 이상이다. */
const LEAST_WANDER = 45;
/** 마른 재료의 도장을 겹치는 차례. 가닥의 자리와 굵기와 결은 도장마다 다르다. */
const DRY_DABS = [0, 1, 2, 3];
/** 여덟 표본 동안 (0, 0)에서 쉬는 펜. */
const RESTING = new Array<number>(16).fill(0);
/**
 * 키트가 표본마다 도장을 새로 흩뿌리는 붓과, 도장마다 배치를 더 돌리는 폭(도). 펜 둘레에 뿌린 배치를 그대로 끌고 가면 줄이 남아서 돌린다. 선을
 * 겹치는 붓과 털을 가로로 늘어놓는 붓은 그대로 끈다. 스파이로와 방사 붓은 작가가 촉에 그림을 넣었을 때만 여기로 온다.
 */
const SCATTERING: Readonly<Partial<Record<string, number>>> = {
  "web-multi-agent": 180, "web-soft-cloud": 180, "web-scatter-stamp": 180, "web-rough-ink": 0, "web-fur-strand": 0, "web-spiro-orbit": 180,
  "web-radial-burst": 180,
};

function kitDabs({ brushId, strokeWidth, brushDynamics }: StudioBrushSnapshot): RetouchBrushDabs {
  const plan = (...points: readonly number[]) => (
    planStudioWebDrawingKitOwnedDabs({ brushId, points, pressures: points.map(() => 1), baseWidth: strokeWidth }, brushDynamics) ?? []
  );
  const turnedBy = (x: number, y: number) => plan(0, 0, x, y).at(-1)?.angle, wanderDegrees = SCATTERING[brushId];
  const tap = wanderDegrees === undefined ? plan(0, 0) : plan(...RESTING);
  // 바느질 붓은 톡 찍으면 아무것도 남기지 않아서, 짧게 그은 획에 묻는다.
  const laid = tap.length > 0 ? tap : plan(-0.5, 0, 0.5, 0);
  // 잔상 붓은 촉을 네 크기로 겹쳐 찍는다. 가져온 촉 그림까지 그렇게 뭉개지 않는다.
  const dabs = brushDynamics.tip.alphaMapBase64 ? laid.slice(0, 1) : laid, [first] = dabs, only = dabs.length === 1 ? first : undefined;
  return {
    dabs: only ? [{ ...only, x: 0, y: 0, angle: 0 }] : dabs,
    follows: turnedBy(0, 1) !== turnedBy(1, 0),
    degrees: only?.angle ?? 0,
    // 그림 하나에는 돌릴 배치가 없다. 키트가 늘 바로 세우는 그림은 돌리지 않는다.
    wanderDegrees: only?.angle === 0 ? 0 : wanderDegrees ?? 0,
  };
}

function ownDabs({ brushId, sourcePresetId, brushDynamics }: StudioBrushSnapshot): RetouchBrushDabs {
  const { angle, roundness, opacity, flow, seed } = brushDynamics;
  const still = <Property extends object>(property: Property) => ({ ...property, jitter: null });
  // 도장마다 흔들리는 몫은 뺀다.
  const steady = { ...brushDynamics, angle: still(angle), roundness: still(roundness), opacity: still(opacity), flow: still(flow) };
  const heading = (direction: number) => resolveStudioBrushDynamicsForNormalizedSettings({ pressure: 1, direction }, steady);
  const right = heading(0), turned = ((heading(90).angle - right.angle + 540) % 360) - 180;
  const isFlipped = (axis: "tipFlipX" | "tipFlipY") => studioBrushTipFlipChanceOf(brushDynamics, axis) > 0.5;
  const dab: StudioDynamicBrushDab = {
    index: 0, progress: 0, sourceX: 0, sourceY: 0, x: 0, y: 0, size: 2, opacity: right.opacity, flow: right.flow, spacing: 0, scatter: 0,
    angle: 0, roundness: right.roundness, flipX: isFlipped("tipFlipX"), flipY: isFlipped("tipFlipY"),
  };
  const strands = bridgeStudioDynamicDabsToDryMediaV1({
    brushId, brushCatalogId: sourcePresetId ?? brushId, seed, dabs: DRY_DABS.map((index) => ({ ...dab, index })),
  });
  return {
    dabs: strands.ok ? strands.receipt.adjustedDabs : [dab],
    // 반만 따라 돌거나 거꾸로 도는 촉은 그대로 흉내 낼 수 없어서, 오른쪽으로 그을 때의 각도로 세워 둔다.
    follows: turned > 45,
    degrees: right.angle,
    // 조금씩 흔들리는 각도는 도장이 이어지지 않게 끊어 놓기만 하므로 쓰지 않는다. 곱하는 흔들림은 1을 넘지 않아 함께 빠진다.
    wanderDegrees: angle.jitter && angle.jitter.amount >= LEAST_WANDER ? angle.jitter.amount : 0,
  };
}

/** 이 브러시를 끝까지 눌러 톡 찍었을 때의 도장들. */
export function retouchDabsOf(brush: StudioBrushSnapshot): RetouchBrushDabs {
  return studioWebDrawingKitOwnsStrokeGeometry(brush.brushId) ? kitDabs(brush) : ownDabs(brush);
}
