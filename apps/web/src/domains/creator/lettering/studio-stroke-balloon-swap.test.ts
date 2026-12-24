import { describe, expect, it } from "vitest";

import { containingPanel } from "../workspace/element-geometry";
import { planStrokeBalloon } from "./studio-stroke-balloon";
import { replaceStrokeWithBalloon, strokeBalloonPlace } from "./studio-stroke-balloon-swap";

import type { LayerGroup } from "../layer/layers";
import type { DrawEl, El } from "../studio-element-model";

const stroke = (id: string, points: number[], extra: Partial<DrawEl> = {}): DrawEl =>
  ({ id, type: "draw", kind: "freehand", mode: "pen", points, stroke: "#111111", strokeWidth: 4, ...extra });
/** 가운데 (300, 260)에 그린 닫힌 선. */
const line = stroke("line", Array.from({ length: 80 }, (_, index) => {
  const angle = (index / 78) * Math.PI * 2;
  return [300 + 120 * Math.cos(angle), 260 + 80 * Math.sin(angle)];
}).flat());
const inside = [250, 250, 340, 270];
const outside = [600, 700, 660, 720];
const eraser = (id: string, extra: Partial<DrawEl> = {}, points = inside): DrawEl => stroke(id, points, { mode: "eraser", strokeWidth: 20, ...extra });
const art = (id: string, points: number[], extra: Partial<DrawEl> = {}): DrawEl => stroke(id, points, extra);
const layer = (id: string, isOwnSheet = false): LayerGroup => ({ id, name: id, ...(isOwnSheet ? { compositePath: [{ id: `erase:${id}` }] } : {}) }) as LayerGroup;

async function swapped(elements: readonly El[], groups: LayerGroup[] = []): Promise<string[]> {
  const source = elements.find(({ id }) => id === "line") as DrawEl;
  const balloon = (await planStrokeBalloon(source, "balloon"))!;
  return replaceStrokeWithBalloon(elements, groups, source, balloon)!.map(({ id }) => id);
}
const placeOf = (elements: readonly El[], groups: LayerGroup[] = []) => strokeBalloonPlace(elements, groups, elements.find(({ id }) => id === "line") as DrawEl);

describe("선을 그린 뒤에 지우개로 지운 자리", () => {
  it("말풍선은 그 선을 지나간 마지막 지우개 위로 올라가, 대사와 테두리가 지워지지 않는다", async () => {
    expect(await swapped([art("below", inside), line, eraser("clean"), eraser("trim", {}, [290, 170, 310, 190]), art("elsewhere", outside)]))
      .toEqual(["below", "clean", "trim", "balloon", "elsewhere"]);
  });

  it("지우개가 다른 곳을 지났거나 숨겨져 있거나 선보다 먼저 쓴 것이면 제자리에 놓는다", async () => {
    expect(await swapped([eraser("before"), line, eraser("far", {}, outside), eraser("hidden", { hidden: true })])).toEqual(["before", "balloon", "far", "hidden"]);
  });

  it("한 장으로 합친 레이어 안에서도 그 레이어의 지우개 위로 올라간다", async () => {
    const mine = { ...line, groupId: "ink" } as El;
    expect(await swapped([mine, eraser("clean", { groupId: "ink" }), art("tone", inside, { groupId: "tone" })], [layer("ink", true), layer("tone")])).toEqual(["clean", "balloon", "tone"]);
  });

  it("따로 합친 다른 레이어의 지우개는 이 선을 지우지 않으므로 보지 않는다", () => {
    const elements = [line, art("tone", inside, { groupId: "tone" }), eraser("clean", { groupId: "tone" })] as El[];
    expect(placeOf(elements, [layer("tone", true)])).toEqual({ above: 0, isErased: false });
  });

  it.each([
    ["다른 레이어의 지우개가 아래까지 지운다", [line, eraser("clean", { groupId: "tone" })], [layer("tone")]],
    ["사이에 그린 그림을 말풍선이 가리게 된다", [line, art("hand", inside), eraser("clean")], []],
    ["선에 클리핑한 그림이 있다", [line, art("shade", inside, { clipBelow: true }), eraser("clean")], []],
    ["선이 아래 그림에 클리핑돼 있다", [art("base", inside), { ...line, clipBelow: true }, eraser("clean")], []],
    ["지우개 위의 그림이 클리핑돼 있다", [line, eraser("clean"), art("shade", inside, { clipBelow: true })], []],
  ] as const)("올릴 수 없으면 제자리에 두고 지워진다고 알린다: %s", async (_why, elements, groups) => {
    const list = elements as unknown as El[];
    expect(placeOf(list, [...groups])).toEqual({ above: list.findIndex(({ id }) => id === "line"), isErased: true });
    expect(await swapped(list, [...groups])).toEqual(list.map(({ id }) => (id === "line" ? "balloon" : id)));
  });

  it("사이에 있어도 말풍선과 떨어진 그림이면 가리지 않으므로 올린다", async () => {
    expect(await swapped([line, art("elsewhere", outside), eraser("clean")])).toEqual(["elsewhere", "clean", "balloon"]);
  });
});

describe("선이 놓인 컷", () => {
  const cut = (id: string, y: number, extra: object = {}) =>
    ({ id, type: "frame", x: 40, y, width: 640, height: 400, bg: "#ffffff", stroke: "#111111", strokeWidth: 4, rotation: 0, ...extra }) as unknown as El;
  const cuts = [cut("upper", 40), cut("lower", 480)];
  /** 본체는 위 컷에, 꼬리 끝은 아래 컷에 있는 선. */
  const speaking = stroke("line", Array.from({ length: 80 }, (_, index) => {
    const angle = (index / 78) * Math.PI * 2 - Math.PI / 2;
    return index === 42 ? [300, 600] : [360 + 120 * Math.cos(angle), 370 + 70 * Math.sin(angle)];
  }).flat());
  const balloonIn = async (elements: readonly El[], source: DrawEl) => {
    const balloon = (await planStrokeBalloon(source, "balloon"))!;
    return replaceStrokeWithBalloon(elements, [], source, balloon)!.find(({ id }) => id === "balloon")!;
  };
  /** 화면과 내보내기가 요소를 자를 컷. */
  const clipOf = (element: El, elements: readonly El[]) => (element.noClip ? null : containingPanel(element, elements)?.id ?? null);

  it("컷 밖까지 보이던 선은 말풍선이 돼도 컷에서 잘리지 않는다", async () => {
    const small = cut("small", 200, { x: 215, y: 175, width: 170, height: 170 });
    for (const [elements, source] of [[[...cuts, speaking], speaking], [[small, line], line]] as const) {
      expect(clipOf(source, elements)).toBeNull();
      expect(clipOf(await balloonIn(elements, source), elements)).toBeNull();
    }
  });

  it("컷에 담겨 있던 선은 말풍선이 돼도 그 컷에 담긴다", async () => {
    const elements = [...cuts, line];
    expect(clipOf(line, elements)).toBe("upper");
    const balloon = await balloonIn(elements, line);
    expect(balloon.noClip).toBeUndefined();
    expect(clipOf(balloon, elements)).toBe("upper");
  });
});
