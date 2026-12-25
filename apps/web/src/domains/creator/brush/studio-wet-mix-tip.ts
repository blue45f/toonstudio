/** 혼색 붓이 붓끝 모양(`retouch-tip`)으로 바닥색을 머금고 물감을 얹는 계산. 식은 둥근 붓(`studio-wet-mix`)과 같고 감쇠만 붓끝의 진하기를 쓴다. */
import type { RetouchTipDab } from "../workspace/retouch-tip";
import type { WetMixColor } from "./studio-wet-mix";

/** 가중 합이 이보다 작으면 붓끝 아래가 모두 비친 것으로 친다(0으로 나누지 않게). */
const LEAST_PICKUP = 1e-6 * 255;

/** 붓끝 아래 색의 평균을 out 에 적는다. 알파가 옅은 색은 그만큼 덜 친다. 머금을 색이 없으면 false. */
export function averageUnderWetMixTip(
  data: Uint8ClampedArray, width: number, { weights, minX, maxX, minY, maxY }: RetouchTipDab, out: Float64Array,
): boolean {
  let red = 0, green = 0, blue = 0, total = 0, at = 0;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX, from = (y * width + x) * 4; x <= maxX; x += 1, from += 4, at += 1) {
      const weight = weights[at]! * data[from + 3]!;
      if (weight === 0) continue;
      red += data[from]! * weight;
      green += data[from + 1]! * weight;
      blue += data[from + 2]! * weight;
      total += weight;
    }
  }
  if (total <= LEAST_PICKUP) return false;
  out[0] = red / total;
  out[1] = green / total;
  out[2] = blue / total;
  return true;
}

/** 붓끝이 닿은 만큼 color 를 얹는다. textureAt 은 강모 결과 캔버스 결이 남기는 양이다. */
export function layWetMixTip(
  data: Uint8ClampedArray, width: number, { weights, minX, maxX, minY, maxY }: RetouchTipDab, color: WetMixColor, strength: number,
  textureAt: ((x: number, y: number) => number) | null,
): void {
  let at = 0;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX, to = (y * width + x) * 4; x <= maxX; x += 1, to += 4, at += 1) {
      const weight = weights[at]!;
      if (weight === 0) continue;
      const cover = strength * weight * (textureAt ? textureAt(x, y) : 1);
      const alpha = data[to + 3]! / 255, out = cover + alpha * (1 - cover);
      if (out <= 0) continue;
      const keep = (alpha * (1 - cover)) / out, added = cover / out;
      data[to] = color.r * added + data[to]! * keep;
      data[to + 1] = color.g * added + data[to + 1]! * keep;
      data[to + 2] = color.b * added + data[to + 2]! * keep;
      data[to + 3] = out * 255;
    }
  }
}

/** 붓끝이 (x, y)에 닿은 진하기. */
export function weightUnderWetMixTip({ weights, minX, maxX, minY, maxY }: RetouchTipDab, x: number, y: number): number {
  return x < minX || x > maxX || y < minY || y > maxY ? 0 : weights[(y - minY) * (maxX - minX + 1) + x - minX]!;
}
