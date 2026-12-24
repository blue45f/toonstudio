/**
 * 그리기 엔진이 펜이 놓인 한 자리에 찍는 도장들과, 그 도장들이 도는 방식.
 *
 * 대부분의 브러시는 도장 하나를 찍고 도는 방식을 제 설정에 적어 둔다. 마른 재료는 엔진이 도장 하나를 가는 가닥 다섯 줄로 나눠 찍는다. 웹 그리기
 * 키트의 붓은 설정 대신 키트가 도장의 수와 자리와 각도를 정한다. 어느 쪽이든 그릴 때 쓰는 함수에 묻는다.
 */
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
/** 키트가 도장들을 펜 둘레에 돌리거나 흩뿌리는 붓. 한 배치를 그대로 끌고 가면 줄이 남아서, 도장마다 배치를 돌린다. */
const ROAMING: ReadonlySet<string> = new Set(["web-multi-agent", "web-soft-cloud", "web-scatter-stamp", "web-spiro-orbit"]);

function kitDabs({ brushId, strokeWidth, brushDynamics }: StudioBrushSnapshot): RetouchBrushDabs {
  const plan = (...points: readonly number[]) => (
    planStudioWebDrawingKitOwnedDabs({ brushId, points, pressures: [1, 1], baseWidth: strokeWidth }, brushDynamics) ?? []
  );
  const turnedBy = (x: number, y: number) => plan(0, 0, x, y).at(-1)?.angle;
  // 바느질 붓은 톡 찍으면 아무것도 남기지 않아서, 짧게 그은 획에 묻는다.
  const tap = plan(0, 0), laid = tap.length > 0 ? tap : plan(-0.5, 0, 0.5, 0);
  // 잔상 붓은 촉을 네 크기로 겹쳐 찍는다. 가져온 촉 그림까지 그렇게 뭉개지 않는다.
  const dabs = brushDynamics.tip.alphaMapBase64 ? laid.slice(0, 1) : laid, [first] = dabs, only = dabs.length === 1 ? first : undefined;
  return {
    dabs: only ? [{ ...only, x: 0, y: 0, angle: 0 }] : dabs,
    follows: turnedBy(0, 1) !== turnedBy(1, 0),
    degrees: only?.angle ?? 0,
    wanderDegrees: ROAMING.has(brushId) ? 180 : 0,
  };
}

function ownDabs({ brushId, sourcePresetId, brushDynamics }: StudioBrushSnapshot): RetouchBrushDabs {
  const { angle, roundness, opacity, flow, seed } = brushDynamics;
  const dab: StudioDynamicBrushDab = {
    index: 0, progress: 0, sourceX: 0, sourceY: 0, x: 0, y: 0, size: 2, opacity: opacity.base, flow: flow.base, spacing: 0, scatter: 0,
    angle: 0, roundness: roundness.base,
  };
  const strands = bridgeStudioDynamicDabsToDryMediaV1({ brushId, brushCatalogId: sourcePresetId ?? brushId, seed, dabs: [dab] });
  return {
    dabs: strands.ok ? strands.receipt.adjustedDabs : [dab],
    follows: angle.mappings.some(({ source, amount }) => source === "direction" && amount > 0),
    degrees: angle.base,
    // 조금씩 흔들리는 각도는 도장이 이어지지 않게 끊어 놓기만 하므로 쓰지 않는다. 곱하는 흔들림은 1을 넘지 않아 함께 빠진다.
    wanderDegrees: angle.jitter && angle.jitter.amount >= LEAST_WANDER ? angle.jitter.amount : 0,
  };
}

/** 이 브러시를 끝까지 눌러 톡 찍었을 때의 도장들. */
export function retouchDabsOf(brush: StudioBrushSnapshot): RetouchBrushDabs {
  return studioWebDrawingKitOwnsStrokeGeometry(brush.brushId) ? kitDabs(brush) : ownDabs(brush);
}
