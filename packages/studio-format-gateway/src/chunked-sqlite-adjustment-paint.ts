/**
 * `.clip` 색조 보정이 화소 값을 바꾸는 식. 사실의 출처는 설계 문서 3.10절에 있다(R1). 톤 커브·컬러 밸런스는 저장된 미리보기와 맞춰 보았다(R0).
 *
 * CSP는 보정을 R·G·B마다의 표로 만들어 색에 적용하고, 알파는 바꾸지 않는다. 밝기·대비와 레벨 보정과 컬러 밸런스는 모두 레벨 한 벌씩으로 나타난다.
 * 채널의 표를 먼저, 마스터의 표를 나중에 거친다. 값은 여기서 0~255로 돌려주고, 저장된 값은 0~65535다.
 */
import type { ClipAdjustmentParameters, ClipLevelsChannel } from "./chunked-sqlite-document-types";

/** 레벨 한 벌: 입력 `black`~`white`를 0~1로 펴서 `exponent`제곱한 뒤 출력 `outBlack`~`outWhite`로 옮긴다. 값은 0~255이고 소수일 수 있다. */
export interface ClipToneLevels {
  readonly black: number;
  readonly white: number;
  readonly exponent: number;
  readonly outBlack: number;
  readonly outWhite: number;
}

type ColorBalance = Extract<ClipAdjustmentParameters, { kind: "color-balance" }>;
type CurvePoint = { readonly x: number; readonly y: number };
type Channel = "r" | "g" | "b";

/** 저장된 값의 끝. */
const FULL = 65_535;
/** 8비트 한 단계가 저장된 값에서 차지하는 크기. */
const STEP = 257;
/** 밝기·대비가 가장 클 때 옮기는 거리. 전체의 반이다. */
const HALF = 32_767;
/** 가운데 밝기를 옮기는 지수의 한도. */
const EXPONENT_RANGE = { least: 1 / 4096, most: 65_535 / 4096 } as const;
/** 안쪽 점 하나마다 곡선을 나누는 구간의 수. */
const CURVE_STEPS = 32;

const limit = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value));

/** 레벨 보정의 채널 하나. 감마점은 감마 값이 아니라, 결과가 한가운데가 되는 입력의 자리다. */
export function clipToneLevels({ inputBlack, gamma, inputWhite, outputBlack, outputWhite }: ClipLevelsChannel): ClipToneLevels {
  const out = { outBlack: outputBlack / STEP, outWhite: outputWhite / STEP };
  if (inputWhite - inputBlack < STEP) {
    // 두 점이 8비트 한 단계보다 가까우면 흰색점부터 한 번에 바뀐다.
    const white = limit(Math.ceil(inputWhite / STEP), 1, 255);
    return { black: white - 1, white, exponent: 1, ...out };
  }
  const middle = (gamma - inputBlack) / (inputWhite - inputBlack);
  const exponent = middle > 0 && middle < 1 ? limit(Math.log(0.5) / Math.log(middle), EXPONENT_RANGE.least, EXPONENT_RANGE.most) : 1;
  return { black: inputBlack / STEP, white: inputWhite / STEP, exponent, ...out };
}

/** 밝기·대비. 둘 다 곧은 선이라 레벨 한 벌로 합친다. 대비를 올릴 때는 밝기를, 내릴 때는 대비를 먼저 적용한다. */
export function clipBrightnessContrastLevels(brightness: number, contrast: number): ClipToneLevels {
  const lift = limit((brightness * HALF) / 127, -HALF, HALF);
  const squeeze = limit((contrast * HALF) / 100, -HALF, HALF);
  let [left, right, bottom, top] = squeeze > 0 ? [squeeze - lift, FULL - squeeze - lift, 0, FULL] : [0, FULL, lift - squeeze, FULL + squeeze + lift];
  const slope = (top - bottom) / (right - left);
  // 선에서 0~65535 밖으로 나간 곳을 잘라 낸다.
  if (bottom < 0) [left, bottom] = [left - bottom / slope, 0];
  if (top > FULL) [right, top] = [right - (top - FULL) / slope, FULL];
  if (left < 0) [left, bottom] = [0, bottom - left * slope];
  if (right > FULL) [right, top] = [FULL, top - (right - FULL) * slope];
  return clipToneLevels({ inputBlack: left, gamma: (left + right) / 2, inputWhite: right, outputBlack: bottom, outputWhite: top });
}

/** 컬러 밸런스의 R·G·B 레벨. */
export function clipColorBalanceLevels({ preserveLuminosity, shadows, midtones, highlights }: ColorBalance): readonly [ClipToneLevels, ClipToneLevels, ClipToneLevels] {
  const channel = (own: Channel, second: Channel, third: Channel): ClipToneLevels => {
    const [shadow, midtone, highlight] = [shadows[own], midtones[own], highlights[own]];
    // 밝기를 유지하면 다른 두 채널과의 차이만 본다. 셋을 똑같이 올리거나 내리면 그림이 바뀌지 않는다.
    const [black, white, middle] = preserveLuminosity
      ? [
          255 * Math.max(0, shadows[second] - shadow, shadows[third] - shadow),
          FULL - 255 * Math.max(0, highlight - highlights[second], highlight - highlights[third]),
          0.5 - 0.000_75 * (2 * midtone - midtones[second] - midtones[third]),
        ]
      : [
          244.8 * Math.max(0, -shadow),
          FULL - 244.8 * Math.max(0, highlight),
          0.5 - (0.2 * midtone + (shadow < 0 ? 0.12 : 0.08) * shadow + (highlight > 0 ? 0.12 : 0.08) * highlight) / 100,
        ];
    const gamma = limit((white - black) * middle + black, black + 1, white - 1);
    return clipToneLevels({ inputBlack: black, gamma, inputWhite: white, outputBlack: 0, outputWhite: FULL });
  };
  return [channel("r", "g", "b"), channel("g", "b", "r"), channel("b", "r", "g")];
}

/** 점이 셋 이상인 톤 커브가 지나는 자리들. 곡선은 양 끝 점에서만 점을 지나고, 안쪽 점에는 끌리기만 한다(균일 2차 B-스플라인). */
function curvePath(points: readonly CurvePoint[]): readonly CurvePoint[] {
  const path: CurvePoint[] = [];
  const last = points.length - 1;
  const mirrored = (end: CurvePoint, inner: CurvePoint): CurvePoint => ({ x: 2 * end.x - inner.x, y: 2 * end.y - inner.y });
  for (let index = 1; index < last; index += 1) {
    const point = points[index]!;
    // 끝 점은 이웃한 안쪽 점을 뒤집은 자리로 바꿔 곡선이 끝 점에 닿게 한다.
    const before = index === 1 ? mirrored(points[0]!, point) : points[index - 1]!;
    const after = index === last - 1 ? mirrored(points[last]!, point) : points[index + 1]!;
    for (let step = 0; step <= CURVE_STEPS; step += 1) {
      const share = step / CURVE_STEPS;
      const [near, own, far] = [(1 - share) ** 2 / 2, 0.5 + share - share ** 2, share ** 2 / 2];
      path.push({ x: near * before.x + own * point.x + far * after.x, y: near * before.y + own * point.y + far * after.y });
    }
  }
  return path;
}

/** 톤 커브 하나의 표: 입력 0~255마다의 결과. 점이 둘보다 적으면 그대로 두고, 둘이면 곧은 선이다. */
export function clipToneCurveTable(points: readonly CurvePoint[]): Uint8Array {
  const [first] = points;
  const last = points.at(-1);
  if (first === undefined || last === undefined || points.length < 2) return Uint8Array.from({ length: 256 }, (_, input) => input);
  const path = points.length === 2 ? points : curvePath(points);
  const reach = (last.x - first.x) / FULL;
  let at = 0;
  return Uint8Array.from({ length: 256 }, (_, input) => {
    const x = first.x + input * STEP * reach;
    while (at < path.length - 2 && path[at + 1]!.x <= x) at += 1;
    const [from, to] = [path[at]!, path[at + 1]!];
    const share = to.x > from.x ? limit((x - from.x) / (to.x - from.x), 0, 1) : 1;
    // 표의 값은 16비트로 만들고 상위 8비트만 쓴다.
    return Math.floor(Math.round(from.y + (to.y - from.y) * share) / 256);
  });
}
