import { describe, expect, it, vi } from "vitest";

import { clipDrawnLimits } from "../chunked-sqlite-layer-color";
import { paintClipRibbon, type ClipRibbonColors, type ClipRibbonPicture } from "../chunked-sqlite-ribbon-paint";

import type { ClipBrushTipImage } from "../chunked-sqlite-brush-tips";
import type { ClipRibbon, ClipRibbonPiece, ClipRibbonSection, ClipRibbonTurn } from "../chunked-sqlite-ribbon";

type Pixel = readonly [r: number, g: number, b: number, a: number];

const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };
const INK: ClipRibbonColors = { main: BLACK, sub: WHITE };
const noPace = (): Promise<void> => Promise.resolve();

function imageOf(width: number, height: number, pixelAt: (x: number, y: number) => Pixel, isColored = true): ClipBrushTipImage {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(pixelAt(x, y), (y * width + x) * 4);
  return { id: 1, width, height, data, isColored };
}
/** 화소마다 값이 다른 그림. */
const distinct = (width: number, height: number): ClipBrushTipImage => imageOf(width, height, (x, y) => [x * 40, y * 20, 100 + x + y * 5, 255 - x * 10 - y]);

const section = (x: number, y: number, direction: number, halfWidth: number, source: number): ClipRibbonSection => ({ x, y, direction, halfWidth, source });
const pieceOf = (image: ClipBrushTipImage, from: ClipRibbonSection, to: ClipRibbonSection, extra: Partial<ClipRibbonPiece> = {}): ClipRibbonPiece => ({
  image,
  from,
  to,
  isMirrored: false,
  turn: 0,
  flow: 1,
  opacity: 1,
  ...extra,
});
const ribbonOf = (pieces: readonly ClipRibbonPiece[], extra: Partial<ClipRibbon> = {}): ClipRibbon => ({ pieces, antiAlias: 1, buildsUp: true, ...extra });

async function painted(ribbon: ClipRibbon, colors: ClipRibbonColors = INK): Promise<ClipRibbonPicture> {
  const picture = await paintClipRibbon(ribbon, colors, noPace);
  if (picture === null) throw new Error("칠한 것이 없다");
  return picture;
}
/** 획의 좌표 (x, y)에 있는 화소. */
const at = ({ x: left, y: top, width, data }: ClipRibbonPicture, x: number, y: number): number[] => [...data.subarray(((y - top) * width + x - left) * 4, ((y - top) * width + x - left) * 4 + 4)];
const row = (picture: ClipRibbonPicture, y: number): number[][] => Array.from({ length: picture.width }, (_value, x) => at(picture, picture.x + x, y));

describe("paintClipRibbon: 그림을 옮기기", () => {
  it("아래로 가는 띠에 그림이 바로 놓이고, 배율이 1이면 화소를 그대로 옮긴다", async () => {
    const image = distinct(4, 10);
    const cuts = [0, 4, 8, 10];
    const pieces = cuts.slice(1).map((end, index) => pieceOf(image, section(12, 20 + cuts[index]!, 90, 2, cuts[index]!), section(12, 20 + end, 90, 2, end)));
    expect(await painted(ribbonOf(pieces))).toEqual({ x: 10, y: 20, scale: 1, width: 4, height: 10, data: image.data });
    // 안티에일리어싱이 없을 때도 같다.
    expect((await painted(ribbonOf(pieces, { antiAlias: 0 }))).data).toEqual(image.data);
  });

  it("오른쪽으로 가는 띠에서는 그림의 왼쪽이 아래로 간다. 표본 자리 때문에 반 화소 밀린다", async () => {
    const image = imageOf(4, 6, (x) => [x * 40, 0, 0, 255]);
    const picture = await painted(ribbonOf([pieceOf(image, section(0, 2, 0, 2, 0), section(6, 2, 0, 2, 6))]));
    expect([picture.x, picture.y, picture.width, picture.height]).toEqual([0, 0, 6, 4]);
    // 줄의 위쪽 가장자리와 반 화소 아래에서 뽑은 두 열의 평균이다. 맨 윗줄의 위쪽 표본은 그림의 바깥이다.
    expect([0, 1, 2, 3].map((y) => at(picture, 3, y))).toEqual([[120, 0, 0, 128], [100, 0, 0, 255], [60, 0, 0, 255], [20, 0, 0, 255]]);
  });

  it("화소 가운데에 걸친 띠는 가장자리 화소를 반만 칠하고, 안티에일리어싱이 없으면 버림으로 자른다", async () => {
    const image = imageOf(4, 4, () => [0, 0, 0, 255]);
    const piece = pieceOf(image, section(2.5, 0, 90, 2, 0), section(2.5, 4, 90, 2, 4));
    expect(row(await painted(ribbonOf([piece])), 1).map(([, , , alpha]) => alpha)).toEqual([128, 255, 255, 255, 128]);
    expect(row(await painted(ribbonOf([piece], { antiAlias: 0 })), 1).map(([, , , alpha]) => alpha)).toEqual([255, 255, 255, 255, 0]);
  });

  /** 네 귀퉁이의 색이 다른 그림(왼쪽 위 빨강, 오른쪽 위 초록, 왼쪽 아래 파랑, 오른쪽 아래 흰색). */
  const corners = imageOf(4, 4, (x, y) => (y < 2 ? (x < 2 ? [255, 0, 0, 255] : [0, 255, 0, 255]) : x < 2 ? [0, 0, 255, 255] : [255, 255, 255, 255]));
  const NAMES = new Map([["255,0,0", "빨강"], ["0,255,0", "초록"], ["0,0,255", "파랑"], ["255,255,255", "흰색"]]);
  const nameAt = (picture: ClipRibbonPicture, x: number, y: number): string | undefined => NAMES.get(at(picture, x, y).slice(0, 3).join(","));

  it.each<{ turn: ClipRibbonTurn; isMirrored: boolean; expected: readonly string[] }>([
    { turn: 0, isMirrored: false, expected: ["빨강", "초록", "파랑", "흰색"] },
    { turn: 0, isMirrored: true, expected: ["초록", "빨강", "흰색", "파랑"] },
    { turn: 1, isMirrored: false, expected: ["파랑", "빨강", "흰색", "초록"] },
    { turn: 1, isMirrored: true, expected: ["빨강", "파랑", "초록", "흰색"] },
    { turn: 2, isMirrored: false, expected: ["흰색", "파랑", "초록", "빨강"] },
    { turn: 2, isMirrored: true, expected: ["파랑", "흰색", "빨강", "초록"] },
    { turn: 3, isMirrored: false, expected: ["초록", "흰색", "빨강", "파랑"] },
    { turn: 3, isMirrored: true, expected: ["흰색", "초록", "파랑", "빨강"] },
  ])("방향 $turn, 뒤집음 $isMirrored: 아래로 가는 띠의 네 귀퉁이", async ({ turn, isMirrored, expected }) => {
    const picture = await painted(ribbonOf([pieceOf(corners, section(8, 0, 90, 8, 0), section(8, 16, 90, 8, 4), { turn, isMirrored })]));
    expect([nameAt(picture, 3, 3), nameAt(picture, 12, 3), nameAt(picture, 3, 12), nameAt(picture, 12, 12)]).toEqual(expected);
  });

  it.each([0, 30, 77, 135, 200, 311])("%s도로 기운 띠의 안쪽 화소는 네 자리에서 뽑은 화소의 평균이다", async (direction) => {
    const image = distinct(6, 12);
    const [centerX, centerY, half, length] = [40, 40, 9, 24];
    const [cos, sin] = [Math.cos((direction * Math.PI) / 180), Math.sin((direction * Math.PI) / 180)];
    const picture = await painted(ribbonOf([pieceOf(image, section(centerX, centerY, direction, half, 0), section(centerX + length * cos, centerY + length * sin, direction, half, 12))]));
    let checked = 0;
    for (let y = picture.y; y < picture.y + picture.height; y += 1) {
      for (let x = picture.x; x < picture.x + picture.width; x += 1) {
        // 선을 따라간 거리와 오른쪽으로 벗어난 거리에서 그림의 자리를 곧바로 구한다(모듈은 줄마다 두 변 사이를 나눈다).
        const spots = [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]].map(([dx = 0, dy = 0]) => {
          const [px, py] = [x + dx - centerX, y + dy - centerY];
          return { u: ((half - (py * cos - px * sin)) / (2 * half)) * 6, v: ((px * cos + py * sin) / length) * 12 };
        });
        // 화소의 경계에 가까운 표본은 고정 소수점의 버림에 따라 갈리므로 뺀다. 가장자리의 화소도 뺀다.
        const isClear = ({ u, v }: { u: number; v: number }): boolean => u > 0.4 && u < 5.6 && v > 0.8 && v < 11.2 && Math.abs(u - Math.round(u)) > 0.01 && Math.abs(v - Math.round(v)) > 0.01;
        if (!spots.every(isClear)) continue;
        checked += 1;
        const samples = spots.map(({ u, v }) => [...image.data.subarray((Math.floor(v) * 6 + Math.floor(u)) * 4, (Math.floor(v) * 6 + Math.floor(u)) * 4 + 4)]);
        const mean = (k: number): number => samples.reduce((sum, sample) => sum + sample[k]!, 0) / 4;
        for (const [k, value] of at(picture, x, y).entries()) expect(Math.abs(value - mean(k))).toBeLessThanOrEqual(0.51);
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it.each([0, 30, 77, 135, 200, 311])("%s도로 기운 띠를 나눠 칠해도 안쪽 화소는 한 번에 칠한 것과 같다", async (direction) => {
    const [centerX, centerY, half] = [40.3, 40.4, 8];
    const [cos, sin] = [Math.cos((direction * Math.PI) / 180), Math.sin((direction * Math.PI) / 180)];
    const image = imageOf(4, 40, () => [0, 0, 0, 128]);
    const sections = Array.from({ length: 11 }, (_value, index) => section(centerX + index * 4 * cos, centerY + index * 4 * sin, direction, half, index * 4));
    const whole = await painted(ribbonOf([pieceOf(image, sections[0]!, sections.at(-1)!)]));
    const cut = await painted(ribbonOf(sections.slice(1).map((end, index) => pieceOf(image, sections[index]!, end))));
    expect([cut.x, cut.y, cut.width, cut.height]).toEqual([whole.x, whole.y, whole.width, whole.height]);
    let differing = 0;
    for (let y = whole.y; y < whole.y + whole.height; y += 1) {
      for (let x = whole.x; x < whole.x + whole.width; x += 1) {
        // 반투명한 그림이라 두 번 칠한 화소는 더 진하고, 건너뛴 화소는 비어 있다.
        if (at(cut, x, y)[3] === at(whole, x, y)[3]) continue;
        differing += 1;
        // 다른 화소는 띠의 옆선에 걸친 것뿐이다. 토막마다 옆선의 끝을 따로 자르기 때문이다.
        expect(Math.abs((y + 0.5 - centerY) * cos - (x + 0.5 - centerX) * sin)).toBeGreaterThan(half - 1);
      }
    }
    expect(differing).toBeLessThan(20);
  });

  it("꼬인 사각형은 줄마다 두 날개만 칠한다", async () => {
    const half = Math.hypot(1, 5);
    const tilt = (Math.atan2(1, 5) * 180) / Math.PI;
    // 모서리는 (0.3, 0), (2.3, 10), (10.3, 0), (8.3, 10)이다.
    const twisted = pieceOf(imageOf(4, 4, () => [0, 0, 0, 255]), section(1.3, 5, 180 - tilt, half, 0), section(9.3, 5, tilt, half, 4));
    const filled = async (antiAlias: number, y: number): Promise<string> => row(await painted(ribbonOf([twisted], { antiAlias })), y).map(([, , , alpha]) => (alpha! > 0 ? "#" : ".")).join("");
    // y가 5인 줄은 x가 1.3, 4.3, 6.3, 9.3인 곳에서 변과 만난다. 둘째 날개의 왼쪽 끝에는 그림의 바깥(폭의 끝)이 걸린다.
    expect(await filled(0, 5)).toBe(".###...##..");
    expect(await filled(1, 5)).toBe(".####.###..");
    expect(await filled(1, 8)).toBe(".###...#...");
  });
});

describe("paintClipRibbon: 줄인 그림", () => {
  /** 한 칸씩 번갈아 검고 흰 그림. */
  const checker = imageOf(16, 16, (x, y) => ((x + y) % 2 === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
  const drawn = async (antiAlias: number, half: number): Promise<number[][]> => {
    const picture = await painted(ribbonOf([pieceOf(checker, section(8, 0, 90, half, 0), section(8, half * 2, 90, half, 16))], { antiAlias }));
    return row(picture, 1);
  };

  it("AntiAlias 2부터 배율보다 작지 않은 가장 작은 단계에서 뽑고, 3은 배율을 반으로 친다", async () => {
    const [mean, black] = [[128, 128, 128, 255], [0, 0, 0, 255]];
    // 폭 4px(배율 0.25): 원본에서 뽑으면 두 칸 건너의 화소만 걸려 모두 검다.
    expect(await drawn(1, 2)).toEqual([black, black, black, black]);
    expect(await drawn(2, 2)).toEqual([mean, mean, mean, mean]);
    // 배율이 1이면 AntiAlias 2는 원본을, 3은 반으로 줄인 단계를 쓴다.
    expect((await drawn(2, 8)).slice(0, 3)).toEqual([[255, 255, 255, 255], black, [255, 255, 255, 255]]);
    expect((await drawn(3, 8)).slice(0, 3)).toEqual([mean, mean, mean]);
  });

  it("줄인 단계는 셋까지다", async () => {
    // 네 화소를 한 덩이로 번갈아 칠한 그림이라, 25 %에서는 화소가 번갈아 나오고 12.5 %에서는 평균만 남는다.
    const blocks = imageOf(16, 16, (x, y) => ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const picture = await painted(ribbonOf([pieceOf(blocks, section(1, 0, 90, 1, 0), section(1, 2, 90, 1, 16))], { antiAlias: 2 }));
    // 배율 0.125: 25 % 단계(4×4)에서 표본 넷이 2×2칸을 고르게 뽑는다.
    expect(row(picture, 0)).toEqual([[128, 128, 128, 255], [128, 128, 128, 255]]);
    const single = await painted(ribbonOf([pieceOf(blocks, section(0.5, 0, 90, 0.5, 0), section(0.5, 1, 90, 0.5, 16))], { antiAlias: 2 }));
    // 배율 0.0625: 더 줄이지 않아 표본이 두 칸 건너의 같은 색만 뽑는다.
    expect(row(single, 0)).toEqual([[0, 0, 0, 255]]);
  });

  it("아주 큰 띠는 화소 수의 한도에 맞춰 줄여 칠하고 배율을 알린다", async () => {
    const image = imageOf(2, 2, (x) => [x * 200, 0, 0, 255]);
    const picture = await painted(ribbonOf([pieceOf(image, section(6000, 100, 90, 6000, 0), section(6000, 6100, 90, 6000, 2))], { antiAlias: 0 }));
    expect(picture.scale).toBeCloseTo(Math.sqrt(2 ** 24 / (12_000 * 6_000)), 10);
    expect(picture.width * picture.height).toBeLessThanOrEqual(2 ** 24 * 1.001);
    expect(Math.abs(picture.y - 100)).toBeLessThan(1 / picture.scale);
    const middle = Math.floor(picture.height / 2) * picture.width;
    const quarter = (share: number): number => picture.data[(middle + Math.floor(picture.width * share)) * 4]!;
    expect([quarter(0.25), quarter(0.75)]).toEqual([0, 200]);
  });
});

describe("paintClipRibbon: 진하기와 색", () => {
  const solid = (pixel: Pixel, isColored = false): ClipBrushTipImage => imageOf(4, 4, () => pixel, isColored);
  const square = (image: ClipBrushTipImage, extra: Partial<ClipRibbonPiece> = {}): ClipRibbonPiece => pieceOf(image, section(2, 0, 90, 2, 0), section(2, 4, 90, 2, 4), extra);
  const pixelOf = async (pieces: readonly ClipRibbonPiece[], colors?: ClipRibbonColors, extra?: Partial<ClipRibbon>): Promise<number[]> => at(await painted(ribbonOf(pieces, extra), colors), 1, 1);

  it("그림의 불투명도에 흐름과 불투명도를 곱한다", async () => {
    expect(await pixelOf([square(solid([0, 0, 0, 204]))])).toEqual([0, 0, 0, 204]);
    expect(await pixelOf([square(solid([0, 0, 0, 204]), { flow: 0.5 })])).toEqual([0, 0, 0, 102]);
    expect(await pixelOf([square(solid([0, 0, 0, 204]), { flow: 0.5, opacity: 0.5 })])).toEqual([0, 0, 0, 51]);
  });

  it("겹친 토막은 불투명도를 넘지 않게 쌓이고, 쌓지 않는 설정에서는 진한 쪽만 남는다", async () => {
    const twice = (extra: Partial<ClipRibbonPiece>): ClipRibbonPiece[] => [square(solid([0, 0, 0, 255]), extra), square(solid([0, 0, 0, 255]), extra)];
    expect(await pixelOf(twice({ flow: 0.5 }))).toEqual([0, 0, 0, 191]);
    expect(await pixelOf(twice({ opacity: 0.5 }))).toEqual([0, 0, 0, 128]);
    expect(await pixelOf(twice({ flow: 0.5 }), INK, { buildsUp: false })).toEqual([0, 0, 0, 128]);
    // 불투명도가 낮은 토막이 진한 토막을 옅게 만들지 않는다.
    expect((await pixelOf([square(solid([0, 0, 0, 255])), square(solid([0, 0, 0, 255]), { opacity: 0.25 })]))[3]).toBe(255);
  });

  it("그림의 검은 곳은 주색, 흰 곳은 보조색이고, 색이 있는 그림은 제 색이다", async () => {
    const colors = { main: { r: 200, g: 0, b: 40 }, sub: { r: 0, g: 100, b: 240 } };
    expect(await pixelOf([square(solid([0, 0, 0, 255]))], colors)).toEqual([200, 0, 40, 255]);
    expect(await pixelOf([square(solid([255, 255, 255, 255]))], colors)).toEqual([0, 100, 240, 255]);
    expect(await pixelOf([square(solid([51, 51, 51, 255]))], colors)).toEqual([160, 20, 80, 255]);
    expect(await pixelOf([square(solid([10, 20, 30, 255], true))], colors)).toEqual([10, 20, 30, 255]);
  });

  it("겹친 토막의 색은 이번에 더한 몫만큼 섞인다", async () => {
    const red = square(solid([255, 0, 0, 255], true));
    const blue = square(solid([0, 0, 255, 255], true), { flow: 0.25 });
    expect(await pixelOf([red, blue])).toEqual([191, 0, 64, 255]);
    // 반만 덮은 빨강 위의 파랑: 덮은 정도는 0.75, 파랑의 몫은 0.5 ÷ 0.75다.
    expect(await pixelOf([square(solid([255, 0, 0, 255], true), { flow: 0.5 }), square(solid([0, 0, 255, 255], true), { flow: 0.5 })])).toEqual([85, 0, 170, 191]);
  });

  it("색을 담지 않는 레이어에서는 밝은 곳일수록 옅어지고 모두 주색이다", async () => {
    const coverage: ClipRibbonColors = { main: { r: 9, g: 8, b: 7 }, sub: WHITE, isCoverageOnly: true };
    expect(await pixelOf([square(solid([51, 51, 51, 255]))], coverage)).toEqual([9, 8, 7, 204]);
    expect(await pixelOf([square(solid([255, 0, 0, 255], true))], coverage)).toEqual([9, 8, 7, 179]);
    expect(await paintClipRibbon(ribbonOf([square(solid([255, 255, 255, 255]))]), coverage, noPace)).toBeNull();
  });

  it("칠할 것이 없으면 null이다", async () => {
    expect(await paintClipRibbon(ribbonOf([]), INK, noPace)).toBeNull();
    expect(await paintClipRibbon(ribbonOf([square(solid([0, 0, 0, 0]))]), INK, noPace)).toBeNull();
    expect(await paintClipRibbon(ribbonOf([pieceOf(solid([0, 0, 0, 255]), section(2, 3, 90, 2, 0), section(2, 3, 90, 2, 0))]), INK, noPace)).toBeNull();
  });

  it("토막 열여섯 개마다 차례를 넘기고, 중단하면 그만둔다", async () => {
    const pieces = new Array<ClipRibbonPiece>(33).fill(square(solid([0, 0, 0, 255])));
    const pace = vi.fn(noPace);
    await paintClipRibbon(ribbonOf(pieces), INK, pace);
    expect(pace).toHaveBeenCalledTimes(3);
    await expect(paintClipRibbon(ribbonOf(pieces), INK, () => Promise.reject(new DOMException("취소", "AbortError")))).rejects.toThrow("취소");
  });
});

describe("clipDrawnLimits", () => {
  const limits = (expressionColor: Parameters<typeof clipDrawnLimits>[0]["expressionColor"]) => clipDrawnLimits({ expressionColor });

  it("모노크롬은 안티에일리어싱 없이 그리고, 검정이나 흰색 하나만 쓰는 표현색은 덮은 정도만 담는다", () => {
    expect(limits(null)).toEqual({ isAliased: false, isCoverageOnly: false });
    expect(limits({ index: 0, black: true, white: false })).toEqual({ isAliased: false, isCoverageOnly: false });
    expect(limits({ index: 1, black: true, white: true })).toEqual({ isAliased: false, isCoverageOnly: false });
    expect(limits({ index: 1, black: true, white: false })).toEqual({ isAliased: false, isCoverageOnly: true });
    expect(limits({ index: 2, black: true, white: true })).toEqual({ isAliased: true, isCoverageOnly: false });
    expect(limits({ index: 2, black: false, white: true })).toEqual({ isAliased: true, isCoverageOnly: true });
    expect(limits({ index: 2, black: false, white: false })).toEqual({ isAliased: true, isCoverageOnly: false });
  });
});
