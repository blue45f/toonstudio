/** 레이어 효과 '수채 경계'를 거는 식. 빠르게 거는 함수를, 화소마다 네모를 다 훑는 느린 식과 견준다. */
import { describe, expect, it } from "vitest";

import {
  CLIP_WATER_EDGE_MAX_REACH,
  clipLayerWaterEdge,
  paintClipWaterEdge,
  type ClipColorPicture,
  type ClipWaterEdge,
  type ClipWaterEdgePicture,
  type ClipWaterEdgeSite,
} from "../chunked-sqlite-water-edge-paint";

import type { ClipLayerEffects } from "../chunked-sqlite-effect-types";
import type { ClipPreviewColor } from "../chunked-sqlite-layer-color";

const pace = async (): Promise<void> => {};

type Vivid = Extract<ClipWaterEdge, { style: "vivid" }>;
type Standard = Extract<ClipWaterEdge, { style: "standard" }>;
type Box = NonNullable<ClipWaterEdgeSite["canvas"]>;

const vivid = (partial: Partial<Vivid> = {}): Vivid => ({ style: "vivid", radius: 1, followsPreviewColor: false, strength: 1, vividness: 0.5, ...partial });
const standard = (partial: Partial<Standard> = {}): Standard => ({ style: "standard", radius: 1, followsPreviewColor: false, opacity: 0.5, darkness: 0, blurWidth: 0, ...partial });

/** 씨앗이 같으면 같은 수를 내는 난수. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return (state >>> 8) / 0x100_0000;
  };
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const round = (value: number): number => Math.floor(value + 0.500_000_01);
const covers = (box: Box, x: number, y: number): boolean => x >= box.x && y >= box.y && x < box.x + box.width && y < box.y + box.height;
/** 자리 (x, y)의 화소. 그림의 밖은 투명하다. */
const pixelAt = ({ width, height, data }: ClipColorPicture, x: number, y: number): readonly number[] => (x < 0 || y < 0 || x >= width || y >= height ? [0, 0, 0, 0] : [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)]);

/** 비비드의 식 그대로, 화소마다 네모를 다 훑는다. */
function washSlowly(picture: ClipColorPicture, { radius, strength, vividness }: Vivid, canvas: Box): Uint8Array {
  const out = picture.data.slice();
  const reach = Math.ceil(radius);
  const side = 2 * reach + 1;
  const deep = (alpha: number): number => Math.floor((alpha * 257 + 1) / 2);
  const within = (value: number, start: number, size: number): number => Math.min(start + size - 1, Math.max(start, value));
  for (let y = 0; y < picture.height; y += 1) {
    for (let x = 0; x < picture.width; x += 1) {
      const [red, green, blue, stored] = pixelAt(picture, x, y) as [number, number, number, number];
      if (stored === 0 || !covers(canvas, x, y)) continue;
      let total = 0;
      let holes = 0;
      for (let dy = -reach; dy <= reach; dy += 1) {
        let line = 0;
        for (let dx = -reach; dx <= reach; dx += 1) {
          const alpha = pixelAt(picture, within(x + dx, canvas.x, canvas.width), within(y + dy, canvas.y, canvas.height))[3]!;
          line += deep(alpha);
          if (alpha === 0) holes += 1;
        }
        total += Math.floor(line / side);
      }
      const pool = Math.min(1, (Math.floor((holes * 16_384) / (side * side - 1)) + 4 * Math.max(0, deep(stored) - Math.floor(total / side))) / 32_768);
      if (pool === 0) continue;
      // 흰 종이에 얹었을 때 어두워지는 정도로 셈한다.
      const alpha = deep(stored) / 32_768;
      const color = [red / 255, green / 255, blue / 255];
      const [most, least] = [Math.max(...color), Math.min(...color)];
      const depth = clamp01(alpha * (1.5 + most / 2));
      const pull = 1.6 * vividness;
      const light = clamp01(depth - alpha * (1.5 - (0.5 + pull) * most - (1 - pull) * least));
      const steep = depth - alpha * (2 + (1 - pull / 2) * most - (2.5 - pull / 2) * least);
      const gentle = depth - alpha * (1.5 + (3.5 - pull) * most - (5 - pull) * least);
      const dark = most === least ? light : clamp01((most - least) * (5 - pull) >= 1 ? steep : gentle);
      const amount = pool * strength;
      const mixed = alpha * (1 - amount) + depth * amount;
      const at = (y * picture.width + x) * 4;
      color.forEach((value, channel) => {
        const pooled = most === least ? light : dark + ((light - dark) * (value - least)) / (most - least);
        out[at + channel] = round(clamp01((value * alpha * (1 - amount) + pooled * amount) / mixed) * 255);
      });
      out[at + 3] = (round(mixed * 32_768) - 1) >> 7;
    }
  }
  return out;
}

/** 16×16 베이어 행렬의 값(0~255): 자리의 비트를 엇갈려 섞은 것이다. */
function grain(x: number, y: number): number {
  let value = 0;
  for (let bit = 0; bit < 4; bit += 1) value += ([0, 2, 3, 1][((y >> bit) & 1) * 2 + ((x >> bit) & 1)]!) * 4 ** (3 - bit);
  return value;
}

/** 표준의 식 그대로, 화소마다 더할 알파(0~32768의 배수). 투명하거나 닿지 않으면 0이다. */
function rimSlowly(picture: ClipColorPicture, { radius, opacity }: Standard, canvas: Box, x: number, y: number): number {
  if (pixelAt(picture, x, y)[3] === 0 || !covers(canvas, x, y)) return 0;
  const reach = Math.ceil(radius);
  let nearest = Infinity;
  let peak = 0;
  for (let dy = -reach; dy <= reach; dy += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      if (!covers(canvas, x + dx, y + dy)) continue;
      const alpha = pixelAt(picture, x + dx, y + dy)[3]!;
      if (alpha === 0) nearest = Math.min(nearest, Math.hypot(dx, dy));
      peak = Math.max(peak, alpha);
    }
  }
  if (nearest > radius + 1) return 0;
  const gain = nearest <= 1 ? 3 : (10 * (radius + 1 - nearest)) / (radius + 1);
  return halved(peak) * gain * Math.max(0.01, opacity) * (0.95 + 0.0004 * grain((x - canvas.x) & 15, (y - canvas.y) & 15));
}
const halved = (alpha: number): number => Math.floor(alpha / 2) * 256 + alpha;
/** 가장 밝은 채널에서 `amount`를 빼고 나머지는 같은 비율로 줄인다. */
const dimmed = (color: readonly number[], amount: number): readonly number[] => {
  const most = Math.max(...color);
  return amount === 0 ? color : color.map((value) => (most <= amount ? 0 : (value * (most - amount)) / most));
};

function rimmedSlowly(picture: ClipColorPicture, edge: Standard, canvas: Box): Uint8Array {
  const out = picture.data.slice();
  for (let y = 0; y < picture.height; y += 1) {
    for (let x = 0; x < picture.width; x += 1) {
      const rim = rimSlowly(picture, edge, canvas, x, y);
      if (rim === 0) continue;
      const [red, green, blue, alpha] = pixelAt(picture, x, y) as [number, number, number, number];
      const whole = halved(alpha) + rim;
      const color = dimmed([red, green, blue], (round(edge.darkness * 200) * rim) / whole);
      out.set([...color.map(round), (Math.min(32_768, round(whole)) - 1) >> 7], (y * picture.width + x) * 4);
    }
  }
  return out;
}

/** 흐린 표준의 식 그대로: 더할 그림을 따로 그려 가로와 세로로 흐린 뒤 겹친다. 결과는 그림보다 사방으로 `floor(blurWidth)`만큼 넓되 캔버스를 벗어나지 않는다. */
function blurredSlowly(picture: ClipColorPicture, edge: Standard, canvas: Box): ClipWaterEdgePicture {
  const reach = Math.floor(edge.blurWidth);
  const weights = Array.from({ length: reach + 1 }, (_value, offset) => Math.floor(65_535 * Math.exp((-offset * offset * Math.log(255)) / edge.blurWidth ** 2)));
  const x = Math.min(0, Math.max(canvas.x, -reach));
  const y = Math.min(0, Math.max(canvas.y, -reach));
  const width = Math.max(picture.width, Math.min(canvas.x + canvas.width, picture.width + reach)) - x;
  const height = Math.max(picture.height, Math.min(canvas.y + canvas.height, picture.height + reach)) - y;
  const cells = Array.from({ length: width * height }, (_value, index) => [(index % width) + x, Math.floor(index / width) + y] as const);
  let layer = cells.map(([cx, cy]): readonly number[] => {
    const rim = rimSlowly(picture, edge, canvas, cx, cy);
    return [...dimmed(pixelAt(picture, cx, cy).slice(0, 3), round(edge.darkness * 200)).map(round), Math.min(255, round((rim * 255) / 32_768))];
  });
  for (const [stepX, stepY] of [[1, 0], [0, 1]] as const) {
    const before = layer;
    layer = cells.map(([cx, cy]) => {
      if (!covers(canvas, cx, cy)) return [0, 0, 0, 0];
      const sums = [0, 0, 0, 0];
      let whole = 0;
      for (let offset = -reach; offset <= reach; offset += 1) {
        const [ox, oy] = [cx + offset * stepX, cy + offset * stepY];
        if (!covers(canvas, ox, oy)) continue;
        const weight = weights[Math.abs(offset)]!;
        whole += weight;
        const [red, green, blue, alpha] = (ox < x || oy < y || ox >= x + width || oy >= y + height ? [0, 0, 0, 0] : before[(oy - y) * width + ox - x]!) as [number, number, number, number];
        [red * alpha, green * alpha, blue * alpha, alpha].forEach((value, channel) => { sums[channel] = sums[channel]! + value * weight; });
      }
      return sums[3] === 0 ? [0, 0, 0, 0] : [sums[0]! / sums[3]!, sums[1]! / sums[3]!, sums[2]! / sums[3]!, sums[3]! / whole].map(Math.floor);
    });
  }
  const data = Uint8Array.from(cells.flatMap(([cx, cy], index) => {
    const [red, green, blue, alpha] = pixelAt(picture, cx, cy) as [number, number, number, number];
    const [addedRed, addedGreen, addedBlue, added] = layer[index]! as [number, number, number, number];
    if (added === 0) return [red, green, blue, alpha];
    const rim = Math.floor((added * 257 + 1) / 2);
    if (alpha === 0) return [addedRed, addedGreen, addedBlue, (Math.min(32_768, rim + 1) - 1) >> 7];
    const share = rim / (rim + halved(alpha));
    return [red * (1 - share) + addedRed * share, green * (1 - share) + addedGreen * share, blue * (1 - share) + addedBlue * share].map(round).concat((Math.min(32_768, rim + halved(alpha)) - 1) >> 7);
  }));
  return { x, y, width, height, data };
}

/** 여러 가지 그림: 결이 있는 옅은 덩어리, 또렷한 덩어리, 흩어진 점, 빈틈없이 칠한 것. */
function randomPicture(random: () => number, kind: number): ClipColorPicture {
  const [width, height] = [5 + Math.floor(random() * 20), 5 + Math.floor(random() * 20)];
  const [cx, cy, size] = [width * random(), height * random(), 3 + random() * 9];
  const data = new Uint8Array(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    const isInside = Math.hypot((index % width) - cx, Math.floor(index / width) - cy) < size;
    const alpha = [isInside ? 60 + random() * 120 : 0, isInside ? 255 : 0, random() < 0.3 ? random() * 256 : 0, 255][kind % 4]!;
    const red = random() * 256;
    data.set(alpha < 1 ? [0, 0, 0, 0] : [red, kind % 3 === 0 ? red : random() * 256, kind % 3 === 0 ? red : random() * 256, alpha], index * 4);
  }
  return { width, height, data };
}

/** 그림과 어긋나게 놓인 캔버스. 절반은 그림과 꼭 같다. */
function randomCanvas(random: () => number, { width, height }: ClipColorPicture): Box {
  if (random() < 0.5) return { x: 0, y: 0, width, height };
  const [x, y] = [Math.floor(random() * 9) - 6, Math.floor(random() * 9) - 6];
  return { x, y, width: width - x + Math.floor(random() * 9) - 4, height: height - y + Math.floor(random() * 9) - 4 };
}

describe("비비드 수채 경계", () => {
  it("느린 식과 같은 그림을 만든다", async () => {
    const random = createRandom(11);
    for (let round = 0; round < 60; round += 1) {
      const picture = randomPicture(random, round);
      const canvas = randomCanvas(random, picture);
      const edge = vivid({ radius: [0.4, 1, 1.5, 3, 7][round % 5]!, strength: random(), vividness: random() });
      const painted = await paintClipWaterEdge(picture, edge, { scale: 1, canvas }, pace);
      expect({ round, ...painted, data: [...painted.data] }).toEqual({ round, x: 0, y: 0, width: picture.width, height: picture.height, data: [...washSlowly(picture, edge, canvas)] });
    }
  });

  it("외딴 화소에는 물감이 가득 고인다", async () => {
    // 네모의 나머지 여덟 화소가 비었고 평균보다 훨씬 진하므로 고인 정도가 1이다. 세기 0.5만큼만 섞는다.
    // 가장 밝은 채널: 1 − (1.5 − 1.3 × 0.7843 − 0.2 × 0.1961) = 0.5588, 가장 어두운 채널: 0, 가운데: 0.5588 ÷ 3 = 0.1863.
    const { data } = await paintClipWaterEdge({ width: 1, height: 1, data: Uint8Array.of(200, 100, 50, 255) }, vivid({ strength: 0.5 }), { scale: 1, canvas: { x: -1, y: -1, width: 3, height: 3 } }, pace);
    expect([...data]).toEqual([171, 74, 25, 255]);
  });

  it("고르게 칠한 안쪽은 바꾸지 않고, 둘레에서 멀어질수록 덜 고인다", async () => {
    const [width, height] = [24, 9];
    const picture = { width, height, data: Uint8Array.from({ length: width * height * 4 }, (_value, at) => [180, 90, 60, 100][at % 4]!) };
    const { data } = await paintClipWaterEdge(picture, vivid({ radius: 4 }), { scale: 1, canvas: { x: -20, y: 0, width: 44, height } }, pace);
    const row = Array.from({ length: width }, (_value, x) => data[(4 * width + x) * 4 + 3]!);
    expect(row.slice(4)).toEqual(new Array(20).fill(100));
    expect(row[0]).toBeGreaterThan(row[1]!);
    expect([...row.slice(0, 5)].sort((a, b) => b - a)).toEqual(row.slice(0, 5));
    expect(row[3]).toBeGreaterThan(100);
  });

  it("흰색은 흰색으로 남고 검정은 검정으로 남는다. 선명도가 높을수록 가장 밝은 채널이 밝다", async () => {
    const paint = async (color: readonly number[], vividness = 0.5): Promise<readonly number[]> =>
      [...(await paintClipWaterEdge({ width: 1, height: 1, data: Uint8Array.from([...color, 255]) }, vivid({ vividness }), { scale: 1, canvas: null }, pace)).data];
    expect(await paint([255, 255, 255])).toEqual([255, 255, 255, 255]);
    expect(await paint([0, 0, 0])).toEqual([0, 0, 0, 255]);
    // 회색은 어두운 정도가 1.5배가 된다: 255 − 1.5 × 55 = 172.5.
    expect(await paint([200, 200, 200])).toEqual([173, 173, 173, 255]);
    const [dull, bright] = [await paint([220, 60, 60], 0), await paint([220, 60, 60], 1)];
    expect(bright[0]).toBeGreaterThan(dull[0]!);
    expect([dull[1], bright[1]]).toEqual([0, 0]);
  });
});

describe("표준 수채 경계", () => {
  it("느린 식과 같은 그림을 만든다", async () => {
    const random = createRandom(23);
    for (let round = 0; round < 60; round += 1) {
      const picture = randomPicture(random, round);
      const canvas = randomCanvas(random, picture);
      const edge = standard({ radius: [0.4, 1, 1.5, 3, 7][round % 5]!, opacity: random(), darkness: round % 4 === 0 ? 0 : random() });
      const painted = await paintClipWaterEdge(picture, edge, { scale: 1, canvas }, pace);
      expect({ round, ...painted, data: [...painted.data] }).toEqual({ round, x: 0, y: 0, width: picture.width, height: picture.height, data: [...rimmedSlowly(picture, edge, canvas)] });
    }
  });

  it("흐림 폭이 있으면 더할 것만 흐려 겹친다. 느린 식과 같은 그림을 만든다", async () => {
    const random = createRandom(37);
    for (let round = 0; round < 40; round += 1) {
      const picture = randomPicture(random, round);
      const canvas = randomCanvas(random, picture);
      const edge = standard({ radius: [0.4, 1, 2.5, 5][round % 4]!, opacity: random(), darkness: round % 3 === 0 ? 0 : random(), blurWidth: [1, 2.5, 4][round % 3]! });
      const painted = await paintClipWaterEdge(picture, edge, { scale: 1, canvas }, pace);
      const expected = blurredSlowly(picture, edge, canvas);
      expect({ round, ...painted, data: [...painted.data] }).toEqual({ round, ...expected, data: [...expected.data] });
    }
  });

  it("투명한 곳에 붙은 화소에는 불투명도의 3배만큼 알파를 더하고, 더한 비율만큼 어둡게 한다", async () => {
    // 알파 100은 15비트로 12900이다. 더하는 양은 12900 × 3 × 0.25 × 0.95 = 9191.25이고, 합 22091의 8비트 값은 172다.
    // 어둡기 0.5는 가장 밝은 채널에서 100 × 9191.25 ÷ 22091.25 = 41.6을 뺀다. 200은 158.4가 되고 나머지는 같은 비율로 준다.
    const { data } = await paintClipWaterEdge({ width: 1, height: 1, data: Uint8Array.of(200, 100, 50, 100) }, standard({ opacity: 0.25, darkness: 0.5 }), { scale: 1, canvas: { x: 0, y: 0, width: 9, height: 9 } }, pace);
    expect([...data]).toEqual([158, 79, 40, 172]);
  });

  it("캔버스를 모르면 그림의 왼쪽 위에서 결을 세고, 그림의 밖을 모두 투명하게 본다", async () => {
    const picture = randomPicture(createRandom(31), 3);
    const edge = standard({ radius: 3, opacity: 0.2, darkness: 0.4 });
    expect((await paintClipWaterEdge(picture, edge, { scale: 1, canvas: null }, pace)).data).toEqual(rimmedSlowly(picture, edge, { x: -160, y: -160, width: 640, height: 640 }));
  });

  it("더하는 양은 닿는 거리에서 0이 되고, 둘레에서 가장 진한 화소를 따른다", async () => {
    const width = 12;
    const rowOf = async (alphas: readonly number[], radius: number): Promise<readonly number[]> => {
      const data = Uint8Array.from(alphas.flatMap((alpha) => [90, 90, 90, alpha]));
      const painted = await paintClipWaterEdge({ width, height: 1, data }, standard({ radius, opacity: 0.1 }), { scale: 1, canvas: { x: -5, y: 0, width: width + 5, height: 1 } }, pace);
      return Array.from({ length: width }, (_value, x) => painted.data[x * 4 + 3]! - alphas[x]!);
    };
    const even = await rowOf(new Array<number>(width).fill(60), 4);
    // 거리 1에서 5까지가 닿는 곳이고, 거리 5에서는 0이다.
    expect(even.slice(0, 4).every((value) => value > 0)).toBe(true);
    expect(even.slice(4)).toEqual(new Array(8).fill(even[4]));
    expect(Math.abs(even[4]!)).toBeLessThanOrEqual(1);
    const pale = await rowOf([60, 60, 60, 60, 240, ...new Array<number>(7).fill(60)], 4);
    expect(pale[0]).toBeGreaterThan(3 * even[0]!);
  });

  it("흐린 경계는 그림 밖으로 번지고, 캔버스를 벗어나지는 않는다", async () => {
    const data = new Uint8Array(16 * 4).fill(255);
    const spread = await paintClipWaterEdge({ width: 4, height: 4, data }, standard({ blurWidth: 3, opacity: 1 }), { scale: 1, canvas: { x: -2, y: 0, width: 20, height: 5 } }, pace);
    expect([spread.x, spread.y, spread.width, spread.height]).toEqual([-2, 0, 9, 5]);
    expect(spread.data[(1 * 9 + 1) * 4 + 3]).toBeGreaterThan(0);
    const free = await paintClipWaterEdge({ width: 4, height: 4, data }, standard({ blurWidth: 3, opacity: 1 }), { scale: 1, canvas: null }, pace);
    expect([free.x, free.y, free.width, free.height]).toEqual([-3, -3, 10, 10]);
  });
});

describe("paintClipWaterEdge", () => {
  it("줄인 그림에서는 거리와 흐림 폭도 줄인다", async () => {
    const picture = randomPicture(createRandom(5), 0);
    const site = { canvas: null };
    expect(await paintClipWaterEdge(picture, vivid({ radius: 6 }), { ...site, scale: 0.5 }, pace)).toEqual(await paintClipWaterEdge(picture, vivid({ radius: 3 }), { ...site, scale: 1 }, pace));
    expect(await paintClipWaterEdge(picture, standard({ radius: 6, blurWidth: 4 }), { ...site, scale: 0.5 }, pace)).toEqual(await paintClipWaterEdge(picture, standard({ radius: 3, blurWidth: 2 }), { ...site, scale: 1 }, pace));
  });

  it("걸 것이 없으면 같은 그림을 주고, 받은 그림은 고치지 않는다", async () => {
    const picture = randomPicture(createRandom(9), 1);
    const kept = picture.data.slice();
    const same = { ...picture, x: 0, y: 0 };
    for (const edge of [vivid({ radius: 0 }), standard({ radius: 0 }), vivid({ radius: 1e-9 })]) expect(await paintClipWaterEdge(picture, edge, { scale: 1, canvas: null }, pace)).toEqual(same);
    expect(await paintClipWaterEdge(picture, vivid({ strength: 0 }), { scale: 1, canvas: null }, pace)).toEqual(same);
    expect(await paintClipWaterEdge(picture, vivid(), { scale: 0, canvas: null }, pace)).toEqual(same);
    expect(await paintClipWaterEdge(picture, vivid(), { scale: 1, canvas: { x: 100, y: 0, width: 10, height: 10 } }, pace)).toEqual(same);
    for (const edge of [vivid(), standard({ darkness: 1 }), standard({ darkness: 1, blurWidth: 2 })]) expect((await paintClipWaterEdge(picture, edge, { scale: 1, canvas: null }, pace)).data).not.toEqual(kept);
    expect(picture.data).toEqual(kept);
  });

  it("줄을 옮겨 가며 틈틈이 쉰다", async () => {
    const tall = { width: 1, height: 130, data: new Uint8Array(130 * 4).fill(255) };
    for (const edge of [vivid(), standard(), standard({ blurWidth: 1 })]) {
      let rests = 0;
      await paintClipWaterEdge(tall, edge, { scale: 1, canvas: { x: 0, y: 0, width: 1, height: 130 } }, async () => { rests += 1; });
      expect(rests).toBe(3);
    }
  });
});

describe("clipLayerWaterEdge", () => {
  const settings = { edgeType: 1, radius: 4, opacity: 50, darkness: 20, blurWidth: 10, style: null, strength: null, vividness: null } as const;
  const source = (waterEdge: Partial<NonNullable<ClipLayerEffects["waterEdge"]>> = {}, enabled: ClipLayerEffects["enabled"] = ["water-edge"], followsPreviewColor = false) => ({
    effects: {
      version: 2,
      enabled,
      edge: { enabled: true, width: 1, color: { r: 0, g: 0, b: 0 }, antiAlias: true, followsOpacity: false, followsPreviewColor },
      tone: null,
      textureMap: null,
      waterEdge: { ...settings, ...waterEdge },
      line: null,
    } satisfies ClipLayerEffects,
    previewColor: null as ClipPreviewColor | null,
  });

  it("새 칸이 없거나 스타일이 1이 아니면 표준이고, 1이면 비비드다", () => {
    const plain = { style: "standard", radius: 4, followsPreviewColor: false, opacity: 0.5, darkness: 0.2, blurWidth: 10 };
    expect(clipLayerWaterEdge(source())).toEqual(plain);
    expect(clipLayerWaterEdge(source({ style: 0, strength: 80, vividness: 30 }))).toEqual(plain);
    expect(clipLayerWaterEdge(source({ style: 1, strength: 80, vividness: 30 }))).toEqual({ style: "vivid", radius: 4, followsPreviewColor: false, strength: 0.8, vividness: 0.3 });
    expect(clipLayerWaterEdge(source({ style: 1 }))).toMatchObject({ strength: 1, vividness: 0.5 });
  });

  it("꺼져 있거나 설정이 없거나 톤을 켠 레이어에는 없다. 선 추출은 상관없다", () => {
    expect(clipLayerWaterEdge(source({}, []))).toBeNull();
    expect(clipLayerWaterEdge(source({}, ["edge"]))).toBeNull();
    expect(clipLayerWaterEdge(source({}, ["water-edge", "tone"]))).toBeNull();
    expect(clipLayerWaterEdge(source({}, ["water-edge", "line"]))).not.toBeNull();
    expect(clipLayerWaterEdge({ effects: null, previewColor: null })).toBeNull();
    expect(clipLayerWaterEdge({ ...source(), effects: { ...source().effects, waterEdge: null } })).toBeNull();
  });

  it("값을 쓸 수 있는 범위로 맞춘다", () => {
    expect(CLIP_WATER_EDGE_MAX_REACH).toBe(500);
    expect(clipLayerWaterEdge(source({ radius: 1e6, opacity: 300, darkness: -5, blurWidth: 1e6 }))).toMatchObject({ radius: CLIP_WATER_EDGE_MAX_REACH, opacity: 1, darkness: 0, blurWidth: CLIP_WATER_EDGE_MAX_REACH });
    expect(clipLayerWaterEdge(source({ radius: -3, blurWidth: -3 }))).toMatchObject({ radius: 0, blurWidth: 0 });
    expect(clipLayerWaterEdge(source({ style: 1, strength: 300, vividness: -5 }))).toMatchObject({ strength: 1, vividness: 0 });
  });

  it("표현색 미리보기를 건 그림에 거는 것은 그 설정과 미리보기가 모두 켜졌을 때뿐이다", () => {
    const previewColor: ClipPreviewColor = { mode: "gray", black: true, white: true, colorToAlpha: false, applyOpacity: false, imageThreshold: 128, alphaThreshold: 128 };
    expect(clipLayerWaterEdge({ ...source({}, ["water-edge"], true), previewColor })?.followsPreviewColor).toBe(true);
    expect(clipLayerWaterEdge({ ...source({}, ["water-edge"], false), previewColor })?.followsPreviewColor).toBe(false);
    expect(clipLayerWaterEdge(source({}, ["water-edge"], true))?.followsPreviewColor).toBe(false);
  });
});
