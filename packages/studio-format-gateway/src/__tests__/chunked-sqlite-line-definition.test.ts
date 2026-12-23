/** 선 추출을, 설계 문서 3.24절의 정의를 화소마다 그대로 셈한 값과 무작위 그림에서 견준다. */
import { describe, expect, it } from "vitest";

import { clipLayerLine, paintClipLine, type ClipLineSite } from "../chunked-sqlite-line-paint";

import type { ClipLayerEffects } from "../chunked-sqlite-effect-types";
import type { ClipPicture } from "../chunked-sqlite-picture";

type LineSettings = NonNullable<ClipLayerEffects["line"]>;
/** 자리마다의 진한 정도. */
type Field = (x: number, y: number) => number;

const LEVELS = [{ threshold: 64, density: 75 }, { threshold: 128, density: 50 }, { threshold: 192, density: 25 }];
const SHIFTS = [[1, 0], [0, 1], [-1, 0], [0, -1], [-1, 1], [1, 1], [1, -1], [-1, -1]] as const;
/** 아래, 위, 오른쪽, 왼쪽이 더 진한 곳을 찾는 3×3 무게. */
const WEIGHTS = [
  [[-1, -1, -1], [-1, 2, -1], [1, 1, 1]],
  [[1, 1, 1], [-1, 2, -1], [-1, -1, -1]],
  [[-1, -1, 1], [-1, 2, 1], [-1, -1, 1]],
  [[1, -1, -1], [1, 2, -1], [1, -1, -1]],
] as const;

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const lay = (under: number, over: number): number => under + Math.floor(((255 - under) * over + 127) / 255);
/** 세 무게의 합이 1보다 조금 커서 흰색은 255에서 자른다. */
const brightness = (r: number, g: number, b: number): number => Math.min(255, 0.298912 * r + 0.586611 * g + 0.114478 * b);
/** 포스터화한 농도. 어두운 정도가 문턱 표의 밝기보다 어두울수록 진하고, 양 끝은 그대로다. */
const posterized = (darkness: number): number =>
  darkness === 0 || darkness === 255 ? darkness : Math.floor((Math.max(0, ...LEVELS.filter(({ threshold }) => 256 - darkness <= threshold).map(({ density }) => density)) * 255.999) / 100);

/** 3×3 무게로 찾은 선. 가장자리의 화소는 바깥으로 되풀이된다. */
function stepLines(depth: Field, width: number, height: number, { threshold, directions }: LineSettings, strength: number): Field {
  return (x, y) => {
    let [found, laid] = [0, 0];
    WEIGHTS.forEach((weights, direction) => {
      if (directions[direction] !== true) return;
      const sum = weights.flatMap((row, dy) => row.map((weight, dx) => weight * depth(clamp(x + dx - 1, 0, width - 1), clamp(y + dy - 1, 0, height - 1)))).reduce((total, value) => total + value, 0);
      const step = clamp(sum, 0, 255);
      if (step > threshold) found = Math.max(found, Math.floor(step * strength));
      laid = lay(laid, found);
    });
    return laid;
  };
}

/** 캐니로 찾은 선. 그림의 밖은 비어 있다. */
function cannyLines(inside: Field, width: number, height: number, { canny }: LineSettings): Field {
  const [columns, rows] = [Array.from({ length: width }, (_value, x) => x), Array.from({ length: height }, (_value, y) => y)];
  // 둘레의 빈 화소 한 줄까지 기울기를 재고, 그 바깥은 둘레와 같다.
  const depth: Field = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : inside(x, y));
  const slope = (x: number, y: number): readonly [number, number] => [
    depth(clamp(x - 1, -1, width), y) - depth(clamp(x + 1, -1, width), y),
    depth(x, clamp(y - 1, -1, height)) - depth(x, clamp(y + 1, -1, height)),
  ];
  const size: Field = (x, y) => Math.floor(Math.hypot(...slope(x, y)) + 0.5);
  /**
   * 기울기를 따라 이웃 여덟의 네모에 닿는 자리의 기울기가 여기보다 얼마나 큰지. `sign`이 1이면 밝아지는 쪽이다. 둘이 같은 자리는 배정밀도의 끝수로 갈리므로
   * 나눗셈의 차례까지 맞춘다.
   */
  const rise = (x: number, y: number, sign: number): number => {
    const [across, down] = slope(x, y);
    const [stepX, stepY] = [(across < 0 ? -1 : 1) * sign, (down < 0 ? -1 : 1) * sign];
    const isWide = Math.abs(across) >= Math.abs(down);
    const side = isWide ? size(x + stepX, y) : size(x, y + stepY);
    const [major, minor] = (isWide ? [across, down] : [down, across]).map((slant) => Math.abs(slant) / size(x, y));
    return (side - size(x, y)) * major! + (size(x + stepX, y + stepY) - side) * minor!;
  };
  const ridges = rows.flatMap((y) => columns.filter((x) => size(x, y) > 0 && rise(x, y, -1) <= 0 && rise(x, y, 1) < 0).map((x) => ({ x, y, size: size(x, y) })));
  const sizes = ridges.map((ridge) => ridge.size).sort((left, right) => left - right);
  const start = Math.max(1, Math.min((sizes.at(-1) ?? 0) - 1, sizes[Math.floor(sizes.length * (canny.high / 10) + 0.5) - 1] ?? 1));
  const reach = Math.floor(start * (canny.low / 10) + 0.5);
  const lines = new Set(ridges.filter((ridge) => ridge.size >= start));
  for (let before = -1; before !== lines.size; ) {
    before = lines.size;
    for (const ridge of ridges) if (ridge.size > reach && [...lines].some(({ x, y }) => Math.abs(x - ridge.x) <= 1 && Math.abs(y - ridge.y) <= 1)) lines.add(ridge);
  }
  const drawn = new Set([...lines].map(({ x, y }) => y * width + x));
  return (x, y) => (drawn.has(y * width + x) ? 255 : 0);
}

/** 정의대로 셈한 선 그림. */
function definedLine({ width, height, data }: ClipPicture, settings: LineSettings, { coverage, isBare, halvings }: ClipLineSite): Uint8Array {
  const alphaOf: Field = (x, y) => {
    const stored = data[(y * width + x) * 4 + 3]!;
    return settings.posterize.enabled ? posterized(stored) : stored;
  };
  const depth: Field = (x, y) => {
    if (coverage !== null) return alphaOf(x, y);
    const at = (y * width + x) * 4;
    const exact = brightness(data[at]!, data[at + 1]!, data[at + 2]!);
    const dark = 255 - Math.floor(exact);
    const deep = settings.posterize.enabled ? posterized(dark) : dark;
    if (settings.algorithm === 0) return Math.floor((alphaOf(x, y) * deep) / 255);
    // 캐니에는 끝수를 버리지 않은 밝기를 32비트로 펼쳐 곱한다.
    const light = settings.posterize.enabled ? 255 - deep : exact;
    return Math.floor(((1 - light / 255) * alphaOf(x, y) * 257 * 65537 + 0.5) / 2 ** 24);
  };
  const strength = 2 ** -halvings;
  const cells = Array.from({ length: width * height }, (_value, index) => [index % width, Math.floor(index / width)] as const);
  const found = settings.algorithm === 0 ? stepLines(depth, width, height, settings, strength) : cannyLines(depth, width, height, settings);
  const lines = cells.map(([x, y]) => (settings.black.enabled && depth(x, y) >= Math.max(1, settings.black.threshold) ? 255 : found(x, y)));
  const tuned = [...lines];
  const shifts = Math.abs(settings.widthTune) * strength;
  for (let step = 0; step < shifts; step += 1) {
    const [dx, dy] = SHIFTS[step % 8]!;
    const share = Math.floor(Math.min(1, shifts - step) * 256);
    cells.forEach(([x, y], index) => {
      const [fromX, fromY] = [x - dx, y - dy];
      if (fromX < 0 || fromY < 0 || fromX >= width || fromY >= height) return;
      const over = Math.floor((lines[fromY * width + fromX]! * share) / 256);
      if (over > 0) tuned[index] = settings.widthTune > 0 ? lay(tuned[index]!, over) : Math.floor(((255 - over) * tuned[index]! + 127) / 255);
    });
  }
  return Uint8Array.from(cells.flatMap(([x, y], index) => {
    const line = tuned[index]!;
    if (coverage !== null) return line === 0 ? [0, 0, 0, 0] : [coverage, coverage, coverage, line];
    const alpha = alphaOf(x, y);
    if (isBare) return [0, 0, 0, Math.round((alpha * line) / 255)];
    return alpha === 0 ? [0, 0, 0, 0] : [255 - line, 255 - line, 255 - line, alpha];
  }));
}

describe("정의대로 셈한 선 추출", () => {
  /** 되풀이해도 같은 그림이 나오는 난수. */
  const randomOf = (seed: number): ((limit: number) => number) => {
    let state = seed;
    return (limit) => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      return Math.floor((state / 2 ** 32) * limit);
    };
  };

  it.each([["방향마다 찾기", 0], ["캐니", 1]] as const)("%s: 색, 투명도, 설정을 섞은 그림에서 모든 화소가 같다", async (_name, algorithm) => {
    const pick = randomOf(35 + algorithm);
    for (let run = 0; run < 300; run += 1) {
      const [width, height] = [1 + pick(11), 1 + pick(11)];
      const coverage = ([null, null, null, 0, 255] as const)[pick(5)]!;
      // 잡음, 옅은 잡음(진한 정도 0~4), 그리고 밝은 바탕에 어두운 원과 반투명한 자리가 있는 그림.
      const look = (["noise", "faint", "shape"] as const)[pick(3)]!;
      const data = Uint8Array.from({ length: width * height * 4 }, (_value, at) => {
        const [x, y] = [(at >> 2) % width, Math.floor((at >> 2) / width)];
        if (look === "noise") return pick(256);
        if (look === "faint") return coverage !== null && at % 4 === 3 ? pick(5) : 255 - (at % 4 === 3 ? 0 : pick(5));
        if (at % 4 === 3) return pick(9) === 0 ? 0 : x > 7 ? 120 : 255;
        return (Math.hypot(x - 5, y - 4) < 3.4 ? [40, 90, 20] : [210, 180, 230])[at % 4]! + pick(12);
      });
      const settings: LineSettings = {
        enabled: true, black: { enabled: pick(3) > 0, threshold: [240, 200, 0, pick(256)][pick(4)]! }, posterize: { enabled: pick(3) === 0, levels: LEVELS }, smooths: false,
        widthTune: [0, 0, 1, 3, 9, -1, -2][pick(7)]!, algorithm, threshold: [15, 0, 120, 255][pick(4)]!, canny: { high: [5, 0, 10, 0.6, 8][pick(5)]!, low: [5, 0, 10, 0.6, 2][pick(5)]! },
        directions: [pick(4) > 0, pick(4) > 0, pick(4) > 0, pick(4) > 0],
      };
      const site: ClipLineSite = { coverage, isBare: pick(3) === 0, halvings: pick(3) === 0 ? 1 + pick(2) : 0 };
      const line = clipLayerLine({ effects: { version: 2, enabled: ["line"], edge: null, tone: null, textureMap: null, waterEdge: null, line: settings } })!;
      const picture = { width, height, data };
      expect(await paintClipLine(picture, line, site, async () => {}), JSON.stringify({ run, width, height, settings, site })).toEqual(definedLine(picture, settings, site));
    }
  });
});
