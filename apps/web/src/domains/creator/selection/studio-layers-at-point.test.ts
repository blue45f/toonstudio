import { describe, expect, it } from "vitest";

import { studioLayersAtPoint } from "./studio-layers-at-point";

import type { LayerGroup } from "../layer/layers";
import type { El } from "../studio-element-model";

const picture = (id: string, box: readonly [number, number, number, number], extra: object = {}): El =>
  ({ id, type: "image", src: "", x: box[0], y: box[1], width: box[2], height: box[3], rotation: 0, ...extra }) as unknown as El;
const line = (id: string, points: number[], extra: object = {}): El =>
  ({ id, type: "draw", kind: "freehand", mode: "pen", points, stroke: "#111111", strokeWidth: 6, ...extra }) as unknown as El;
const balloon = (id: string, extra: object = {}): El =>
  ({ id, type: "bubble", variant: "speech", text: "어서 와", x: 40, y: 40, width: 120, height: 80, fill: "#ffffff", textFill: "#111111", rotation: 0, ...extra }) as unknown as El;
const cut = (id: string, box: readonly [number, number, number, number], extra: object = {}): El =>
  ({ id, type: "frame", x: box[0], y: box[1], width: box[2], height: box[3], ...extra }) as unknown as El;

const at = (elements: readonly El[], x: number, y: number, extra: { groups?: LayerGroup[]; scale?: number; activeGroupId?: string | null; hiddenIds?: ReadonlySet<string>; transparent?: readonly string[] } = {}) =>
  studioLayersAtPoint({
    elements, groups: extra.groups ?? [], point: { x, y }, scale: extra.scale ?? 1, activeGroupId: extra.activeGroupId ?? null, hiddenIds: extra.hiddenIds ?? new Set(),
    isTransparent: ({ id }) => extra.transparent?.includes(id) ?? false, measurer: { measureWidth: (text, size) => text.length * size },
  });
const ids = (...args: Parameters<typeof at>) => at(...args).map(({ elementId }) => elementId);

describe("누른 자리에 겹친 레이어", () => {
  const page = [cut("cut", [0, 0, 300, 300]), picture("room", [0, 0, 300, 300]), line("ink", [50, 60, 150, 60]), balloon("said")];

  it("눌러서는 고를 수 없던 말풍선 뒤의 것까지 위에서부터 모은다", () => {
    expect(ids(page, 100, 60)).toEqual(["said", "ink", "room", "cut"]);
    expect(ids(page, 100, 100)).toEqual(["said", "room", "cut"]);
    expect(ids(page, 250, 250)).toEqual(["room", "cut"]);
    expect(ids(page, 400, 400)).toEqual([]);
  });

  it("그림의 투명한 곳, 숨긴 것, 나만 숨긴 것, 완전히 비치는 것, 지우개와 보정은 여기 없다", () => {
    expect(ids(page, 250, 250, { transparent: ["room"] })).toEqual(["cut"]);
    expect(ids([picture("a", [0, 0, 99, 99], { hidden: true }), picture("b", [0, 0, 99, 99]), picture("c", [0, 0, 99, 99], { opacity: 0 })], 9, 9, { hiddenIds: new Set(["b"]) })).toEqual([]);
    const plain = [line("erased", [0, 9, 99, 9], { mode: "eraser" }), picture("tone", [0, 0, 99, 99], { adjustmentLayer: {} }), { id: "curve", type: "adjustment", x: 0, y: 0, width: 99, height: 99 } as unknown as El];
    expect(ids(plain, 9, 9)).toEqual([]);
  });

  it("컷에 잘려 보이지 않는 곳에는 없고, 가두지 않은 것은 컷 밖에서도 있다", () => {
    const wide = [40, 10, 90, 20] as const;
    const cuts = [cut("cut", [0, 0, 100, 100])];
    expect(ids([...cuts, picture("art", wide, { frameClipId: "cut" })], 120, 20)).toEqual([]);
    expect(ids([...cuts, picture("art", wide, { frameClipId: "cut", noClip: true })], 120, 20)).toEqual(["art"]);
    const slanted = cut("slant", [0, 0, 100, 100], { points: [0, 0, 100, 0, 50, 100, 0, 100] });
    expect(ids([slanted, picture("art", [0, 0, 100, 100], { frameClipId: "slant" })], 95, 95)).toEqual([]);
    expect(ids([slanted, picture("art", [0, 0, 100, 100], { frameClipId: "slant" })], 20, 90)).toEqual(["art", "slant"]);
  });

  it("돌린 것은 보이는 자리로 보고, 가는 선은 화면에서 몇 px 안이면 눌린 것으로 본다", () => {
    const turned = picture("turned", [100, 100, 100, 20], { rotation: 90 });
    expect(ids([turned], 90, 180)).toEqual(["turned"]);
    expect(ids([turned], 180, 110)).toEqual([]);
    const hair = line("hair", [0, 50, 200, 50], { strokeWidth: 1 });
    expect(ids([hair], 100, 52)).toEqual(["hair"]);
    expect(ids([hair], 100, 58)).toEqual([]);
    expect(ids([hair], 100, 58, { scale: 0.25 })).toEqual(["hair"]);
  });

  it("말풍선의 빈 윤곽 모서리는 제외하고 상자 밖의 실제 꼬리도 고른다", () => {
    const triangle = balloon("triangle", { customShapePoints: [0, 0, 120, 0, 0, 80], tail: "none" });
    expect(ids([triangle], 150, 110)).toEqual([]);
    expect(ids([triangle], 50, 50)).toEqual(["triangle"]);
    const speech = balloon("speech", { tail: "left", tailDirection: "bottom", tailXRatio: 0.5, tailHeight: 40 });
    expect(ids([speech], 100, 136)).toEqual(["speech"]);
  });

  it("합성 폴더 전체가 투명하면 들어가 있는 그림도 고르지 않는다", () => {
    const groups: LayerGroup[] = [{ id: "off", name: "투명 폴더", compositePath: [{ id: "outer", opacity: 0 }, { id: "inner", opacity: 1 }] }];
    expect(ids([picture("art", [0, 0, 100, 100], { groupId: "off" })], 40, 40, { groups })).toEqual([]);
  });

  it("한 레이어에 그은 획은 한 줄로 묶고, 들어가 있는 그룹에서는 하나씩 보인다. 잠긴 것은 잠겼다고 적는다", () => {
    const groups: LayerGroup[] = [{ id: "sketch", name: "스케치" }, { id: "off", name: "끈 폴더", hidden: true }, { id: "fixed", name: "고정", locked: true }];
    const strokes = [line("a", [0, 9, 99, 9], { groupId: "sketch" }), line("b", [0, 10, 99, 10], { groupId: "sketch" }), line("c", [0, 9, 99, 9], { groupId: "off" }), line("d", [0, 9, 99, 9], { groupId: "fixed" })];
    expect(at(strokes, 50, 9, { groups })).toEqual([{ elementId: "d", groupId: "fixed", locked: true }, { elementId: "b", groupId: "sketch", locked: false }]);
    expect(ids(strokes, 50, 9, { groups, activeGroupId: "sketch" })).toEqual(["d", "b", "a"]);
  });
});
