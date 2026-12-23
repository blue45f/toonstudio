import { describe, expect, it } from "vitest";
import type { ClipVectorStrokeLine } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-stroke";
import type { ClipInk } from "./clip-ink";
import type { ClipPagePicture } from "./clip-page-picture";
import { clipLineEraser, clipPictureEraser, type ClipStrokeEraser } from "./clip-stroke-eraser";

const PLACE = { scale: 1, offsetX: 0, offsetY: 0 };
const budget = () => ({ checks: 1_000_000 });

const lineOf = (points: readonly (readonly [x: number, y: number, radius: number, density?: number])[]): ClipVectorStrokeLine => ({
  x: Float64Array.from(points, ([x]) => x),
  y: Float64Array.from(points, ([, y]) => y),
  radius: Float64Array.from(points, ([, , radius]) => radius),
  density: Float64Array.from(points, ([, , , density]) => density ?? 1),
});
/** x가 0에서 100까지 가는 폭 4의 선. */
const LINE: ClipInk = { x: [0, 100], y: [0, 0], radius: [2, 2] };

/** `alphaAt`이 정하는 알파의 그림. */
const pictureOf = (width: number, height: number, place: Partial<ClipPagePicture>, alphaAt: (x: number, y: number) => number = () => 255): ClipPagePicture => ({
  width,
  height,
  data: Uint8Array.from({ length: width * height * 4 }, (_value, index) => (index % 4 === 3 ? alphaAt((index >> 2) % width, Math.floor((index >> 2) / width)) : 9)),
  x: 0,
  y: 0,
  pixel: 1,
  ...place,
});
const alphasOf = (picture: ClipPagePicture | null): number[] | null => (picture === null ? null : [...picture.data.filter((_value, index) => index % 4 === 3)]);
/** 남은 선마다 양 끝의 x. */
const endsOf = (inks: readonly ClipInk[] | null): number[][] | undefined => inks?.map(({ x }) => [x[0]!, x.at(-1)!].map((value) => Math.round(value * 10) / 10));

function made({ eraser }: { readonly eraser: ClipStrokeEraser | null }): ClipStrokeEraser {
  if (eraser === null) throw new Error("지우개가 없다");
  return eraser;
}

describe("clipLineEraser", () => {
  /** 캔버스의 (100, −40)에서 (100, 40)까지, 반지름이 20인 지우개. */
  const across = lineOf([[100, -40, 20], [100, 40, 20]]);

  it("페이지 좌표로 옮긴 자리만큼 선을 자르고 그림을 지운다", () => {
    const eraser = made(clipLineEraser(across, 1, { scale: 0.5, offsetX: 0, offsetY: 0 }, budget()));
    expect([eraser.left, eraser.top, eraser.right, eraser.bottom]).toEqual([40, -30, 60, 30]);
    // 잘린 끝은 둥글어서 가운데 자리가 지우개의 가장자리에서 조금 물러난다.
    expect(endsOf(eraser.eraseInk(LINE))).toEqual([[0, 39.8], [60.2, 100]]);
    expect(alphasOf(eraser.erasePicture(pictureOf(6, 1, { x: 37 })))).toEqual([255, 255, 255, 0, 0, 0]);
    expect(eraser.erasePicture(pictureOf(3, 3, { x: 48, y: 1 }))).toBeNull();
  });

  it("닿지 않는 선은 받은 그대로 돌려주고, 계산 횟수가 모자라면 null이다", () => {
    const eraser = made(clipLineEraser(across, 1, PLACE, budget()));
    const far: ClipInk = { x: [0, 50], y: [0, 0], radius: [2, 2] };
    expect(eraser.eraseInk(far)?.[0]).toBe(far);
    expect(made(clipLineEraser(across, 1, PLACE, { checks: 1 })).eraseInk({ ...LINE, x: [0, 200] })).toBeNull();
  });

  it("진하기가 절반이 안 되는 자리는 지우지 않고, 지우는 양의 절반 넘게가 그러면 알린다", () => {
    expect(clipLineEraser(across, 1, PLACE, budget()).isFaint).toBe(false);
    expect(clipLineEraser(across, 0.4, PLACE, budget())).toEqual({ eraser: null, isFaint: true });
    // 점 하나로 찍은 지우개도 같다.
    expect(clipLineEraser(lineOf([[0, 0, 5, 0.4]]), 1, PLACE, budget())).toEqual({ eraser: null, isFaint: true });
    expect(clipLineEraser(lineOf([[0, 0, 0], [9, 0, 0]]), 1, PLACE, budget())).toEqual({ eraser: null, isFaint: false });
    // 페이지에서 반지름 × 진하기가 0.05px도 안 되는 지우개는 지우지 않아도 눈에 띄지 않는다.
    const hair = lineOf([[0, 0, 0.5, 0.4], [90, 0, 0.5, 0.4]]);
    expect([1, 0.25, 0.24].map((scale) => clipLineEraser(hair, 1, { ...PLACE, scale }, budget()).isFaint)).toEqual([true, true, false]);
    // 폭이 없는 꼭짓점과 가늘어진 끝은 연해도 세지 않는다.
    expect(clipLineEraser(lineOf([[0, 0, 0, 0], [9, 0, 5]]), 1, PLACE, budget()).isFaint).toBe(false);
    const tapered = clipLineEraser(lineOf([[0, 0, 0.4, 0.3], [9, 0, 5], [18, 0, 0.4, 0.3]]), 1, PLACE, budget());
    expect(tapered.isFaint).toBe(false);
    expect(made(tapered).eraseInk({ x: [9, 9], y: [-20, 20], radius: [1, 1] })).toHaveLength(2);
    // 지우는 양은 이웃까지의 길이와 반지름과 진하기로 잰다: 연한 쪽 5 × 0.4 × (5 + 20), 진한 쪽 5 × 1 × (5 + 길이의 절반).
    const half = (length: number): boolean => clipLineEraser(lineOf([[0, 0, 5, 0.4], [40, 0, 5, 0.4], [40 + length, 0, 5]]), 1, PLACE, budget()).isFaint;
    expect([half(4), half(80)]).toEqual([true, false]);
  });
});

describe("clipPictureEraser", () => {
  /** 페이지의 x가 40에서 60, y가 −10에서 10인 자리를 덮는 그림. 화소 하나가 0.5px이다. */
  const block = pictureOf(40, 40, { x: 40, y: -10, pixel: 0.5 });

  it("그림이 진한 곳만큼 선을 자른다", () => {
    const eraser = made(clipPictureEraser(block, 1, budget()));
    expect([eraser.left, eraser.top, eraser.right, eraser.bottom]).toEqual([40, -10, 60, 10]);
    const rest = eraser.eraseInk(LINE);
    expect(rest).toHaveLength(2);
    // 잘린 끝은 칸의 크기(0.5px)만큼 어긋날 수 있다.
    const [[start, left], [right, end]] = endsOf(rest) as [[number, number], [number, number]];
    expect([start, end]).toEqual([0, 100]);
    expect(Math.abs(left - 40)).toBeLessThanOrEqual(1);
    expect(Math.abs(right - 60)).toBeLessThanOrEqual(1);
  });

  it("그림의 투명한 곳은 지우지 않는다", () => {
    const striped = pictureOf(40, 40, { x: 40, y: -10, pixel: 0.5 }, (x) => (x >= 10 && x < 30 ? 0 : 255));
    const rest = endsOf(made(clipPictureEraser(striped, 1, budget())).eraseInk(LINE));
    expect(rest).toHaveLength(3);
    const [, [left, right]] = rest as [number[], [number, number], number[]];
    expect(Math.abs(left - 45)).toBeLessThanOrEqual(1);
    expect(Math.abs(right - 55)).toBeLessThanOrEqual(1);
  });

  it("그림 밖의 선은 남고, 닿지 않는 선은 받은 그대로 돌려준다", () => {
    const eraser = made(clipPictureEraser(block, 1, budget()));
    const outside: ClipInk = { x: [0, 100], y: [30, 30], radius: [2, 2] };
    expect(eraser.eraseInk(outside)?.[0]).toBe(outside);
    // 그림에 모두 덮인 선은 사라진다.
    expect(eraser.eraseInk({ x: [45, 55], y: [0, 0], radius: [2, 2] })).toEqual([]);
  });

  it("앞선 그림은 지우개 그림이 덮은 만큼만 옅어진다", () => {
    const half = pictureOf(2, 1, { x: 1 }, (x) => [128, 255][x]!);
    const eraser = made(clipPictureEraser(half, 1, budget()));
    expect(alphasOf(eraser.erasePicture(pictureOf(4, 1, {}, () => 200)))).toEqual([200, 100, 0, 200]);
    expect(alphasOf(made(clipPictureEraser(half, 0.5, budget())).erasePicture(pictureOf(4, 1, {}, () => 200)))).toEqual([200, 150, 100, 200]);
    // 두 그림이 놓인 자리의 차이만큼 옮겨 지운다.
    const spot = made(clipPictureEraser(pictureOf(1, 1, { x: 6, y: 8 }), 1, budget()));
    expect(alphasOf(spot.erasePicture(pictureOf(3, 2, { x: 5, y: 7 }, () => 200)))).toEqual([200, 200, 200, 200, 0, 200]);
  });

  it("지우는 양의 절반 넘게가 연할 때만 연한 지우개로 알린다", () => {
    const isFaint = (alphaAt: (x: number) => number, opacity = 1): boolean => clipPictureEraser(pictureOf(10, 1, {}, alphaAt), opacity, budget()).isFaint;
    expect(isFaint(() => 255)).toBe(false);
    expect(isFaint((x) => (x < 4 ? 100 : 255))).toBe(false);
    expect(isFaint((x) => (x < 8 ? 100 : 255))).toBe(true);
    expect(isFaint(() => 255, 0.4)).toBe(true);
    // 연한 화소 일곱의 합(3.49)이 진한 화소 셋보다 조금 많다.
    expect(isFaint((x) => (x < 7 ? 127 : 255))).toBe(true);
  });
});
