import { describe, expect, it } from "vitest";

import { extendStudioLasso, selectIdsByLasso, startStudioLasso, studioLassoBounds } from "./studio-object-lasso";
import { studioElementOutline, studioOutlineBounds } from "./studio-element-outline";

import type { El } from "../studio-element-model";

/** 한 글자가 글자 크기만큼 넓은 글꼴. */
const MEASURER = { measureWidth: (text: string, px: number) => Array.from(text).length * px, baselineEm: () => 0.35 };
const outlineOf = (el: El) => studioElementOutline(el, MEASURER);
const stroke = (id: string, points: number[], extra: object = {}): El => ({ id, type: "draw", points, stroke: "#111111", strokeWidth: 4, ...extra }) as El;
const box = (id: string, x: number, y: number, width: number, height: number, extra: object = {}): El =>
  ({ id, type: "image", src: "data:,", x, y, width, height, rotation: 0, ...extra }) as El;
/** 손으로 그린 것처럼 촘촘한 길. */
function loop(corners: readonly (readonly [number, number])[]) {
  const [first, ...rest] = corners;
  const path = startStudioLasso(first![0], first![1]);
  let [x, y] = first!;
  for (const [nextX, nextY] of rest) {
    for (let step = 1; step <= 20; step += 1) extendStudioLasso(path, x + (nextX - x) * step / 20, y + (nextY - y) * step / 20);
    [x, y] = [nextX, nextY];
  }
  return path;
}
const SQUARE = loop([[100, 100], [200, 100], [200, 200], [100, 200]]);
const picked = (elements: El[], path = SQUARE, include?: (el: El) => boolean) => selectIdsByLasso(elements, outlineOf, path, include);

describe("올가미로 고르기", () => {
  it("선은 길이의 절반 넘게 둘러싸이면 고른다", () => {
    expect(picked([
      stroke("안", [120, 120, 150, 160, 180, 180]), stroke("거의 안", [150, 150, 230, 150]), stroke("거의 밖", [180, 150, 320, 150]), stroke("밖", [10, 10, 40, 40]),
    ])).toEqual(["안", "거의 안"]);
  });

  it("점의 빽빽함이 아니라 길이로 센다", () => {
    // 안쪽 10px에 점 100개, 바깥으로 200px에 점 두 개.
    const dense = Array.from({ length: 100 }, (_, index) => [190 + index / 10, 150]).flat();
    expect(picked([stroke("긴 선", [...dense, 400, 150])])).toEqual([]);
  });

  it("점 하나를 찍은 획도 고른다", () => {
    expect(picked([stroke("점", [150, 150]), stroke("먼 점", [250, 150])])).toEqual(["점"]);
  });

  it("그림은 넓이의 절반 넘게 둘러싸여야 하고, 페이지를 덮는 바탕은 고르지 않는다", () => {
    expect(picked([box("바탕", 0, 0, 720, 1080), box("얼굴", 110, 110, 100, 60), box("반쯤 걸침", 170, 110, 100, 60)])).toEqual(["얼굴"]);
  });

  it("돌린 그림은 돌린 자리로 잰다", () => {
    // 왼쪽 위를 축으로 90° 돌리면 (180, 110)에서 왼쪽 아래로 눕는다.
    const turned = box("돌린 그림", 180, 110, 70, 60, { rotation: 90 });
    expect(studioOutlineBounds(outlineOf(turned))).toMatchObject({ x: 120, y: 110, w: 60 });
    expect(picked([turned])).toEqual(["돌린 그림"]);
    expect(picked([box("그대로", 180, 110, 70, 60)])).toEqual([]);
  });

  it("두 점으로 적는 도형은 넓이로, 직선은 길이로 잰다", () => {
    expect(picked([stroke("네모", [120, 120, 180, 180], { kind: "rect" }), stroke("큰 네모", [100, 100, 400, 400], { kind: "ellipse" }), stroke("직선", [110, 110, 190, 190], { kind: "line" })]))
      .toEqual(["네모", "직선"]);
  });

  it("접힌 글은 줄을 모두 센 높이로 잰다", () => {
    const text = { id: "글", type: "text", text: "가나다 라마바 사아자", x: 110, y: 60, width: 70, fontSize: 20, lineHeight: 1.5, fill: "#111111", rotation: 0 } as El;
    expect(studioOutlineBounds(outlineOf(text))).toEqual({ x: 110, y: 60, w: 70, h: 90 });
    // 첫 줄은 밖이지만 나머지 두 줄은 안이다. 셋째 줄까지 재야 절반을 넘는다.
    expect(picked([text])).toEqual(["글"]);
  });

  it("스스로 엇갈린 길도 둘러싼 곳은 모두 안이다", () => {
    const crossed = loop([[100, 100], [200, 200], [200, 100], [100, 200]]);
    expect(picked([stroke("왼쪽", [105, 150, 125, 150]), stroke("오른쪽", [175, 150, 195, 150]), stroke("위", [145, 105, 155, 105])], crossed)).toEqual(["왼쪽", "오른쪽"]);
    // 한 바퀴를 넘겨 겹쳐 그린 자리도 구멍이 되지 않는다.
    const twice = loop([[100, 100], [200, 100], [200, 200], [100, 200], [100, 100], [200, 100], [200, 200], [100, 200]]);
    expect(picked([stroke("안", [140, 150, 160, 150])], twice)).toEqual(["안"]);
  });

  it("고를 수 없는 요소는 빼고, 문서 차례대로 준다", () => {
    const elements = [stroke("셋", [150, 150, 160, 160]), stroke("잠김", [150, 150, 160, 160]), stroke("하나", [120, 120, 130, 130])];
    expect(picked(elements, SQUARE, (el) => el.id !== "잠김")).toEqual(["셋", "하나"]);
  });

  it("손이 떨린 누름은 올가미로 치지 않는다", () => {
    const wobble = startStudioLasso(150, 150);
    extendStudioLasso(wobble, 151, 151);
    extendStudioLasso(wobble, 152, 150);
    expect(picked([stroke("점", [150.5, 150.4])], wobble)).toEqual([]);
  });
});

describe("올가미의 길", () => {
  it("거의 움직이지 않은 점은 버리고, 숫자가 아닌 자리는 받지 않는다", () => {
    const path = startStudioLasso(10, 10);
    extendStudioLasso(path, 10.2, 10.2);
    extendStudioLasso(path, Number.NaN, 40);
    extendStudioLasso(path, 30, 40);
    expect(path).toEqual([10, 10, 30, 40]);
    expect(studioLassoBounds(path)).toEqual({ x: 10, y: 10, w: 20, h: 30 });
  });

  it("오래 그려도 점이 끝없이 늘지 않고 모양은 남는다", () => {
    const path = startStudioLasso(500, 0);
    for (let turn = 1; turn <= 40_000; turn += 1) {
      const angle = turn / 40_000 * Math.PI * 2;
      extendStudioLasso(path, Math.cos(angle) * 500 * (1 + (turn % 2) / 50), Math.sin(angle) * 500);
    }
    expect(path.length / 2).toBeLessThanOrEqual(2_000);
    const { x, w } = studioLassoBounds(path);
    expect(x).toBeLessThan(-495);
    expect(w).toBeGreaterThan(990);
  });
});
