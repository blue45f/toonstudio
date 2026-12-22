/**
 * 획의 한 점에 도장이 몇 번 겹쳐 묻는지 어림한다. 거리 농도 곡선이 "보이는 농도"를 맞추는 데 쓴다.
 *
 * 렌더러가 도장을 그리는 방식을 그대로 센다.
 * - 둥근 팁은 꽉 찬 타원이고, 나머지는 듀얼 브러시까지 합친 알파 맵이다.
 * - 평균은 폭 전체가 아니라 잉크가 묻는 결을 기준으로 낸다. 갈퀴처럼 빈틈이 많은 팁도 묻는 자리는 여러 번 겹친다.
 * - 납작한 팁은 긴 쪽으로 끌면 많이, 짧은 쪽으로 끌면 적게 겹친다.
 * - 덧팁(`tipLayers`)은 도장마다 함께 찍히고, 흩뿌린 도장은 더 넓은 띠에 나뉘어 묻는다.
 *
 * 종이 결·질감이 덜어 내는 양과 도장마다 다른 흔들림은 셈하지 않는다.
 *
 * 저장된 그림을 열 때마다 이 어림을 다시 셈한다. 상수나 식을 바꾸면 이미 그린 획의 농도가 달라지므로, 바꿔야 하면
 * 적층 파이프라인 판을 새로 나눠 새 획에만 쓴다.
 */
import {
  composeStudioBrushDualTipAlphaMap,
  studioBrushDualTipUsesSolidEllipse,
  type NormalizedStudioBrushDualBrushSettings,
  type NormalizedStudioBrushTipLayerSettings,
} from "./studio-brush-tip-composition";
import {
  buildStudioBrushTipAlphaMap,
  studioBrushTipUsesSolidEllipse,
  type NormalizedStudioBrushTipSettings,
  type StudioBrushTipAlphaMap,
} from "./studio-brush-tip-stamp";

/** 정규화한 동역학 설정에서 이 모듈이 읽는 부분. 타입 파일을 가져오지 않으려고 구조로만 적는다. */
export interface StudioBrushStampOverlapSettings {
  readonly tip: NormalizedStudioBrushTipSettings;
  readonly tipLayers: readonly NormalizedStudioBrushTipLayerSettings[];
  readonly dualBrush?: NormalizedStudioBrushDualBrushSettings;
  readonly grain: { readonly amount: number };
  readonly stampsPerPosition?: number;
  readonly dryMediaKernelProgram?: unknown;
}

/** 도장 하나의 모양과 농도. 두 도장 계획기가 가진 레시피를 그대로 받는다. */
export interface StudioBrushOverlapStamp {
  readonly size: number;
  readonly opacity: number;
  readonly flow: number;
  readonly spacing: number;
  readonly scatter: number;
  readonly angle: number;
  readonly roundness: number;
}

/** 팁을 제 가로축으로 끌 때와 세로축으로 끌 때, 잉크가 묻는 결에서 도장 지름의 얼마가 잉크인지. */
interface TipInk {
  readonly along: number;
  readonly across: number;
}

const MIN_LENGTH = 0.05;
const MIN_ROUNDNESS = 0.08;
/** 흩뿌린 도장이 묻는 띠는 흩뿌림 반지름의 이만큼 넓어진 것으로 본다. */
const SCATTER_BAND = 1.5;
/** 꽉 찬 원에서 ∫현² ÷ ∫현 ÷ 지름. */
const SOLID_INK = 8 / (3 * Math.PI);
const SOLID_TIP: TipInk = { along: SOLID_INK, across: SOLID_INK };
/**
 * 분필·파스텔(스펀지 팁)과 목탄·오일 파스텔(붓결 팁)은 렌더러가 도장 하나를 이만큼 겹쳐 찍은 농도로 그린다
 * (`linearizeStudioDryMediaKernelDepositionAlpha`). 설정에는 재질 이름이 없어 팁 모양으로 나누고 두 재질의
 * 가운데 값을 쓴다. 크레용은 종이 결에 걸리는 양이 따로 있어 넣지 않는다.
 */
const DRY_MEDIA_STAMPS: Readonly<Partial<Record<string, number>>> = { sponge: 6.25, bristle: 4.5 };

interface StampInk {
  readonly tip: TipInk;
  readonly layers: readonly TipInk[];
}

/** 정규화한 설정은 바뀌지 않는 값이다. 팁 지도는 브러시마다 한 번만 훑고 도장마다 다시 보지 않는다. */
const stampInkCache = new WeakMap<StudioBrushStampOverlapSettings, StampInk>();

function inkedMean(lines: Float64Array): number {
  let squares = 0;
  let total = 0;
  for (const line of lines) {
    squares += line * line;
    total += line;
  }
  return total > 0 ? squares / total : 0;
}

function mapInk(map: StudioBrushTipAlphaMap): TipInk {
  const rows = new Float64Array(map.size);
  const columns = new Float64Array(map.size);
  for (let y = 0; y < map.size; y += 1) {
    for (let x = 0; x < map.size; x += 1) {
      const alpha = map.alphas[y * map.size + x]! / map.size;
      rows[y]! += alpha;
      columns[x]! += alpha;
    }
  }
  return { along: inkedMean(rows), across: inkedMean(columns) };
}

function stampInk(settings: StudioBrushStampOverlapSettings): StampInk {
  const cached = stampInkCache.get(settings);
  if (cached) return cached;
  const plain = settings.grain.amount <= 0;
  const ink = {
    tip: plain && studioBrushDualTipUsesSolidEllipse(settings.tip, settings.dualBrush)
      ? SOLID_TIP
      : mapInk(composeStudioBrushDualTipAlphaMap(settings.tip, settings.dualBrush)),
    layers: settings.tipLayers.map((layer) => (
      plain && studioBrushTipUsesSolidEllipse(layer.tip) ? SOLID_TIP : mapInk(buildStudioBrushTipAlphaMap(layer.tip))
    )),
  };
  stampInkCache.set(settings, ink);
  return ink;
}

/** 도장 지름 가운데 획 방향으로 겹치는 데 드는 몫. `degrees`는 팁의 가로축과 획 방향이 이루는 각이다. */
function inkAlongStroke(ink: TipInk, roundness: number, degrees: number): number {
  const flat = Math.min(1, Math.max(MIN_ROUNDNESS, roundness));
  const across = Math.sin((degrees * Math.PI) / 180) ** 2;
  const along = flat * flat * (1 - across);
  const share = along / (along + across);
  return (flat / Math.sqrt(along + across)) * (ink.along * share + ink.across * (1 - share));
}

/**
 * `direction`은 획이 나아가는 방향(도), `gap`은 앞 도장과의 실제 거리다. 도장 수 상한에 걸린 긴 획은 간격이 설정보다
 * 벌어지므로 둘 중 넓은 쪽으로 센다.
 */
export function studioBrushStampOverlap(
  settings: StudioBrushStampOverlapSettings,
  stamp: StudioBrushOverlapStamp,
  direction: number,
  gap = 0,
): number {
  const { tip, layers } = stampInk(settings);
  const turn = direction - stamp.angle;
  let ink = inkAlongStroke(tip, stamp.roundness, turn);
  settings.tipLayers.forEach((layer, index) => {
    ink += layer.opacity * layer.scale
      * inkAlongStroke(layers[index]!, stamp.roundness * layer.roundness, turn - layer.angle);
  });
  const size = Math.max(MIN_LENGTH, stamp.size);
  const spread = size / (size + SCATTER_BAND * Math.max(0, stamp.scatter));
  const perPosition = (settings.stampsPerPosition ?? 1)
    * (settings.dryMediaKernelProgram === undefined ? 1 : DRY_MEDIA_STAMPS[settings.tip.shape] ?? 1);
  return (size / Math.max(MIN_LENGTH, stamp.spacing, gap)) * perPosition * spread * ink;
}
