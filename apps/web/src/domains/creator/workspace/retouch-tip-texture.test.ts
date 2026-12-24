import { describe, expect, it } from "vitest";

import { createRetouchDabPath, type RetouchDabPoint } from "./retouch-dab-path";
import { cropRetouchTip, openRetouchTip, RETOUCH_TIP_SIDE, type RetouchTextureLayer, type RetouchTextureRead, type RetouchTip } from "./retouch-tip";

const SIDE = RETOUCH_TIP_SIDE;
const straight = Uint8Array.from({ length: 256 }, (_, value) => value);
const read = (values: Partial<RetouchTextureRead>): RetouchTextureRead => ({ uX: 1, uY: 0, u0: -0.5, vX: 0, vY: 1, v0: -0.5, weight: 1, ...values });

/** 가운데가 꽉 찬 둥근 붓끝에 결을 얹는다. */
function disc(layers: readonly RetouchTextureLayer[]): RetouchTip {
  const middle = (SIDE - 1) / 2;
  const cells = Uint8Array.from({ length: SIDE * SIDE }, (_, index) => (Math.hypot(index % SIDE - middle, Math.floor(index / SIDE) - middle) < middle - 1 ? 255 : 0));
  return { cells, follows: false, rest: 0, angle: 0, wander: 0, layers };
}

function weightsOf(tip: RetouchTip, points: readonly RetouchDabPoint[], radius: number, width: number, height: number): Float64Array {
  const gap = radius * 0.35, path = createRetouchDabPath(gap, 100_000), sums = new Float64Array(width * height);
  path.extend(points);
  path.end();
  const brush = openRetouchTip(tip, path.dabs, { radius, gap, width, height });
  for (let index = brush.start(true)!; index < path.dabs.length; index += 1) {
    const { minX, minY, maxX, maxY, weights } = brush.lay(index);
    let at = 0;
    for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1, at += 1) sums[y * width + x]! += weights[at]!;
  }
  return sums;
}

const tap = [{ x: 40, y: 40 }];

describe("문서에 붙은 결", () => {
  it("그 자리의 결만큼만 남고, 결은 사방으로 되풀이된다", () => {
    const layer = { width: 4, height: 1, texels: Uint8Array.from([0, 85, 170, 255]), kept: straight, reads: [read({})] };
    const sums = weightsOf(disc([layer]), tap, 20, 80, 80);
    for (let x = 32; x < 48; x += 1) expect(sums[40 * 80 + x]).toBeCloseTo([0, 85, 170, 255][x % 4]! / 255, 6);
    // 톡 찍은 자리의 앞쪽(음수 자리)에서도 같은 차례로 되풀이된다.
    const shifted = weightsOf(disc([{ ...layer, reads: [read({ u0: -400.5 })] }]), tap, 20, 80, 80);
    expect(Array.from(shifted.subarray(40 * 80 + 32, 40 * 80 + 48))).toEqual(Array.from(sums.subarray(40 * 80 + 32, 40 * 80 + 48)));
  });

  it("두 칸 사이는 이어서 읽고, 여러 자리를 읽으면 무게대로 더한다", () => {
    const texels = Uint8Array.from([0, 200]);
    const between = weightsOf(disc([{ width: 2, height: 1, texels, kept: straight, reads: [read({ u0: 0 })] }]), tap, 20, 80, 80);
    expect(between[40 * 80 + 40]).toBeCloseTo(100 / 255, 6);
    const two = weightsOf(disc([{
      width: 2, height: 1, texels, kept: straight, reads: [read({ weight: 0.25 }), read({ u0: 0.5, weight: 0.75 })],
    }]), tap, 20, 80, 80);
    expect(two[40 * 80 + 40]).toBeCloseTo(150 / 255, 6);
  });

  it("읽은 값마다 남길 양은 표를 따르고, 두 겹이면 곱한다", () => {
    const kept = Uint8Array.from({ length: 256 }, (_, value) => (value > 128 ? 255 : 51));
    const layer = { width: 2, height: 1, texels: Uint8Array.from([0, 255]), kept, reads: [read({})] };
    const one = weightsOf(disc([layer]), tap, 20, 80, 80), both = weightsOf(disc([layer, layer]), tap, 20, 80, 80);
    expect([one[40 * 80 + 40], one[40 * 80 + 41]].map((value) => value!.toFixed(4))).toEqual(["0.2000", "1.0000"]);
    expect(both[40 * 80 + 40]).toBeCloseTo(0.04, 6);
  });

  it.each([2 / 3, 0.4, 0.7])("그림의 일부만 떼어 계산해도 결이 같은 자리에 남는다(한 픽셀에 %d칸)", (scale) => {
    const width = 220, height = 160, left = 31, top = 23;
    const texels = Uint8Array.from({ length: 24 * 40 }, (_, index) => (index * 37) % 256);
    const turned = { uX: scale * 0.94, uY: scale * -0.34, u0: 7.3, vX: scale * 0.34, vY: scale * 0.94, v0: -11.9 };
    const tip = disc([{ width: 24, height: 40, texels, kept: straight, reads: [read({ ...turned, weight: 0.7 }), read({ ...turned, u0: 3.1, weight: 0.3 })] }]);
    const points = [{ x: 60.4, y: 58.2 }, { x: 120.7, y: 90.1 }, { x: 170.2, y: 70.6 }];
    const whole = weightsOf(tip, points, 17, width, height);
    const part = weightsOf(cropRetouchTip(tip, left, top), points.map(({ x, y }) => ({ x: x - left, y: y - top })), 17, width - left, height - top);
    let worst = 0;
    for (let y = 0; y < height - top; y += 1) for (let x = 0; x < width - left; x += 1) {
      worst = Math.max(worst, Math.abs(part[y * (width - left) + x]! - whole[(y + top) * width + x + left]!));
    }
    expect(worst).toBe(0);
    expect(Math.max(...whole)).toBeGreaterThan(0.5);
  });

  it("두 칸의 꼭 가운데를 읽는 자리에서도 떼어 낸 그림과 반올림이 갈리지 않는다", () => {
    // 한 픽셀에 0.1칸이면 다섯 픽셀마다 두 칸의 가운데를 읽는다. 두 칸의 합이 홀수라 거기서 값이 꼭 반이 된다.
    const texels = Uint8Array.from({ length: 16 * 16 }, (_, index) => (index * 7 + Math.floor(index / 16)) % 256);
    const tip = disc([{ width: 16, height: 16, texels, kept: straight, reads: [read({ uX: 0.1, u0: 0.05, vY: 0.1, v0: 0.05 })] }]);
    for (let left = 1; left <= 20; left += 1) {
      const whole = weightsOf(tip, [{ x: 70, y: 70 }], 40, 140, 140);
      const part = weightsOf(cropRetouchTip(tip, left, left), [{ x: 70 - left, y: 70 - left }], 40, 140 - left, 140 - left);
      let apart = 0;
      for (let y = 0; y < 140 - left; y += 1) for (let x = 0; x < 140 - left; x += 1) {
        if (part[y * (140 - left) + x] !== whole[(y + left) * 140 + x + left]) apart += 1;
      }
      expect(apart).toBe(0);
    }
  });

  it("결이 없는 붓끝은 떼어도 그대로다", () => {
    const tip = disc([]);
    expect(cropRetouchTip(tip, 30, 40)).toBe(tip);
  });
});
