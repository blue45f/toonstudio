/**
 * @file chunked-sqlite-water-edge-vivid.ts
 * @description 수채 경계의 스타일 '비비드'를 CLIP STUDIO PAINT 5.1.5(macOS)가 그리는 식대로 그림에 건다(33차 개정, 설계 문서 3.22절).
 *
 * 화소마다 한 변이 2R + 1인 네모를 본다. 네모에 투명한 화소가 많을수록, 그리고 화소가 네모의 평균보다 진할수록 물감이 많이 고인다. 그래서 그림의 둘레만이
 * 아니라 안쪽의 진한 결도 또렷해진다. 고인 곳에는 물감을 1.5배로 겹친 색을 섞는다. 흰 종이에 얹었을 때의 어두운 정도로 셈하므로 색이 탁해지지 않는다.
 */
import type { ClipColorPicture, ClipWaterEdgeArea } from "./chunked-sqlite-water-edge-paint";

/** 쉴지 확인하는 간격(줄). */
const PACED_ROWS = 64;
/** 알파 255를 셈하는 값. */
const FULL = 32_768;
/** 네모의 평균보다 진한 만큼 고이는 배수. */
const CONTRAST = 4;
const TINY = 1e-8;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
/** 반올림. CSP처럼 아주 조금 더해, 절반인 값이 계산 오차로 내려가지 않게 한다. */
const round = (value: number): number => Math.floor(value + 0.5 + TINY);

/** 화소마다 물감이 고인 정도(0~32768)를 줄 단위로 구한다. */
function createPoolMeter({ width: stride, data }: ClipColorPicture, { left, top, width, height, room }: ClipWaterEdgeArea, reach: number): (row: number, alphas: Uint16Array, pools: Uint16Array) => void {
  const side = 2 * reach + 1;
  /** 네모에 드는 줄마다 가로로 잰 평균과 투명한 화소의 수. */
  const means = new Uint16Array(side * width);
  const holes = new Uint16Array(side * width);
  const meanSums = new Uint32Array(width);
  const holeSums = new Uint32Array(width);
  const alphas = new Uint16Array(width + 2 * reach);

  /** `row`번째 줄을 네모에 넣고, 네모를 벗어난 줄을 뺀다. 캔버스 밖의 줄은 캔버스의 끝줄과 같다고 본다. */
  const enter = (row: number): void => {
    const line = row < 0 && room.top === 0 ? 0 : row >= height && room.bottom === 0 ? height - 1 : row;
    const slot = ((row + reach) % side) * width;
    if (line < 0 || line >= height) alphas.fill(0);
    else {
      for (let column = 0, at = ((top + line) * stride + left) * 4 + 3; column < width; column += 1, at += 4) alphas[reach + column] = (data[at]! * 257 + 1) >> 1;
      alphas.fill(room.left === 0 ? alphas[reach]! : 0, 0, reach);
      alphas.fill(room.right === 0 ? alphas[reach + width - 1]! : 0, reach + width);
    }
    let sum = 0;
    let empty = 0;
    for (let column = 0; column < side - 1; column += 1) {
      sum += alphas[column]!;
      if (alphas[column] === 0) empty += 1;
    }
    for (let column = 0; column < width; column += 1) {
      const entering = alphas[column + side - 1]!;
      const leaving = alphas[column]!;
      sum += entering;
      if (entering === 0) empty += 1;
      const mean = Math.floor(sum / side);
      meanSums[column] = meanSums[column]! + mean - means[slot + column]!;
      holeSums[column] = holeSums[column]! + empty - holes[slot + column]!;
      means[slot + column] = mean;
      holes[slot + column] = empty;
      sum -= leaving;
      if (leaving === 0) empty -= 1;
    }
  };

  let entered = -reach;
  return (row, rowAlphas, pools) => {
    for (; entered <= row + reach; entered += 1) enter(entered);
    for (let column = 0, at = ((top + row) * stride + left) * 4 + 3; column < width; column += 1, at += 4) {
      const alpha = (data[at]! * 257 + 1) >> 1;
      rowAlphas[column] = alpha;
      const around = Math.floor((holeSums[column]! * (FULL / 2)) / (side * side - 1));
      pools[column] = alpha === 0 ? 0 : Math.min(FULL, around + CONTRAST * Math.max(0, alpha - Math.floor(meanSums[column]! / side)));
    }
  };
}

/**
 * 그림에 비비드 수채 경계를 건 새 화소들. `radius`는 그림의 화소로 잰 거리다.
 */
export async function paintVividWaterEdge(
  picture: ClipColorPicture,
  area: ClipWaterEdgeArea,
  { radius, strength, vividness }: { readonly radius: number; readonly strength: number; readonly vividness: number },
  pace: () => Promise<void>,
): Promise<Uint8Array> {
  const painted = picture.data.slice();
  const reach = Math.ceil(radius - TINY);
  if (reach < 1) return painted;
  const meter = createPoolMeter(picture, area, reach);
  const alphas = new Uint16Array(area.width);
  const pools = new Uint16Array(area.width);
  // 선명도가 높을수록 가장 밝은 채널을 덜 어둡게 하고 가장 어두운 채널과의 차이를 벌린다.
  const pull = 1.6 * vividness;

  for (let row = 0; row < area.height; row += 1) {
    if (row % PACED_ROWS === 0) await pace();
    meter(row, alphas, pools);
    for (let column = 0, at = ((area.top + row) * picture.width + area.left) * 4; column < area.width; column += 1, at += 4) {
      if (pools[column] === 0) continue;
      const alpha = alphas[column]! / FULL;
      const amount = (pools[column]! / FULL) * strength;
      const [r, g, b] = [painted[at]! / 255, painted[at + 1]! / 255, painted[at + 2]! / 255];
      const most = Math.max(r, g, b);
      const least = Math.min(r, g, b);
      const spread = most - least;
      /** 고인 물감의 알파. 아래의 색은 여기에 곱해 둔 값이다. */
      const depth = clamp01((most / 2 + 1.5) * alpha);
      const lightest = clamp01(depth - (1.5 - (pull + 0.5) * most - (1 - pull) * least) * alpha);
      const flat = Math.max(0, (1 - spread * (5 - pull)) / 2);
      const darkest = clamp01(depth - (2 + (1 - pull / 2) * most - (2.5 - pull / 2) * least - flat) * alpha);
      const mixed = alpha * (1 - amount) + depth * amount;
      const shade = (value: number): number => {
        const pooled = spread === 0 ? lightest : darkest + (lightest - darkest) * ((value - least) / spread);
        return round(clamp01((value * alpha * (1 - amount) + pooled * amount) / mixed) * 255);
      };
      painted[at] = shade(r);
      painted[at + 1] = shade(g);
      painted[at + 2] = shade(b);
      painted[at + 3] = (round(mixed * FULL) - 1) >> 7;
    }
  }
  return painted;
}
