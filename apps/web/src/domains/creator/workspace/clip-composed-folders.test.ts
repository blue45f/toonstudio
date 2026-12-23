/** 내용을 한 장으로 합쳐 얹을 폴더를 고르는 규칙. */
import { STUDIO_COMPOSITE_PATH_MAX_DEPTH } from "@toonstudio/contracts/studio-composite-folder";
import { describe, expect, it } from "vitest";

import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { findClipComposedFolders } from "./clip-composed-folders";
import { clipEdgeEffects, clipLayer, clipStroke, clipVectorList, clipWithinDeepFolders } from "./clip-convert-test-kit";

type Layer = Omit<Partial<ClipLayer>, "index" | "parentIndex" | "clipBase"> & Pick<ClipLayer, "kind">;
/** 폴더 안의 것까지 적은 레이어. 위에 있는 것부터 적는다. */
interface Node {
  readonly layer: Layer;
  /** 바로 아래에서 가장 가까운, 클리핑되지 않은 형제에 클리핑한다. */
  readonly isClipped?: boolean;
  readonly inside?: readonly Node[];
}

const picture = (partial: Partial<Layer> = {}): Node => ({ layer: { kind: "raster", storedBlocks: 1, ...partial } });
const strokes = (partial: Partial<Layer> = {}): Node => ({
  layer: { kind: "vector", vector: { vectorType: 0, source: "index", lists: [clipVectorList("stroke", [clipStroke([{ x: 0, y: 0 }, { x: 9, y: 0 }])])], listsTruncated: false }, ...partial },
});
const text = (): Node => ({ layer: { kind: "text", text: { groups: [] } } });
const fill = (partial: Partial<Layer> = {}): Node => ({ layer: { kind: "fill", ...partial } });
const folder = (inside: readonly Node[], partial: Partial<Layer> = {}): Node => ({ layer: { kind: "folder", ...partial }, inside });
const passing = (inside: readonly Node[], partial: Partial<Layer> = {}): Node => folder(inside, { passThrough: true, ...partial });
const invert = (partial: Partial<Layer> = {}): Node => ({ layer: { kind: "adjustment", adjustment: { typeCode: 6, kind: "invert", settings: null, parameters: { kind: "invert" } }, ...partial } });
/** 읽지 못한 보정. 설정이 아예 없거나, 종류만 알고 값을 풀지 못했다. */
const UNREAD = [{ adjustment: null }, { adjustment: { typeCode: 6, kind: "invert", settings: null, parameters: null } }] satisfies readonly Partial<Layer>[];
const onto = (node: Node): Node => ({ ...node, isClipped: true });

/** 적은 것을 문서의 레이어 순서(깊이 우선, 위에 있는 것부터)로 늘어놓는다. */
function layersOf(nodes: readonly Node[]): readonly ClipLayer[] {
  const layers: ClipLayer[] = [];
  const add = (siblings: readonly Node[], parentIndex: number | null, isShown: boolean): void => {
    const placed = siblings.map(({ layer, inside }) => {
      const index = layers.length;
      const effectiveVisible = isShown && layer.visible !== false;
      layers.push(clipLayer({ ...layer, index, parentIndex, effectiveVisible }));
      add(inside ?? [], index, effectiveVisible);
      return index;
    });
    siblings.forEach(({ isClipped }, order) => {
      if (isClipped !== true) return;
      const base = placed.find((_index, below) => below > order && siblings[below]?.isClipped !== true);
      layers[placed[order]!] = { ...layers[placed[order]!]!, clipToBelow: true, clipBase: base ?? null };
    });
  };
  add(nodes, null, true);
  return layers;
}
/** 합치는 폴더의 순번. */
const composed = (nodes: readonly Node[]): readonly number[] => [...findClipComposedFolders(layersOf(nodes)).folders];

const MULTIPLY = { compositeMode: "multiply" };
const FAINT = { opacity: 0.5 };

describe("한 장으로 합칠 폴더", () => {
  it("하나씩 얹어도 결과가 같은 폴더는 합치지 않는다. 합성 폴더가 든 페이지는 GPU 화면이 맡지 못한다", () => {
    expect(composed([folder([picture(), folder([picture(FAINT), strokes()]), picture()]), picture(MULTIPLY)])).toEqual([]);
  });

  describe("다른 레이어를 자르는 기준", () => {
    it.each([
      { name: "요소가 여럿", nodes: [onto(picture()), folder([picture(), picture()])], expected: [1] },
      { name: "획이 든 레이어 하나", nodes: [onto(picture()), folder([strokes()])], expected: [1] },
      { name: "요소가 하나", nodes: [onto(picture()), folder([picture()])], expected: [] },
      { name: "보이는 것은 하나지만 숨은 것이 있다", nodes: [onto(picture()), folder([picture(), picture({ visible: false })])], expected: [1] },
      { name: "요소와 폴더의 테두리", nodes: [onto(picture()), folder([picture()], clipEdgeEffects())], expected: [1] },
      { name: "보정과 요소", nodes: [onto(picture()), folder([invert(), picture()])], expected: [1] },
      { name: "보정이 클리핑돼 있다", nodes: [onto(invert()), folder([picture(), picture()])], expected: [1] },
      { name: "그리는 것이 없다", nodes: [onto(picture()), folder([picture({ storedBlocks: 0 }), picture({ visible: false })])], expected: [] },
      { name: "클리핑된 레이어가 숨었다", nodes: [onto(picture({ visible: false })), folder([picture(), picture()])], expected: [] },
      { name: "클리핑된 레이어가 비었다", nodes: [onto(picture({ storedBlocks: 0 })), folder([picture(), picture()])], expected: [] },
      ...UNREAD.map((unread) => ({ name: `클리핑된 보정을 읽지 못했다(${unread.adjustment === null ? "설정 없음" : "값 없음"})`, nodes: [onto(invert(unread)), folder([picture(), picture()])], expected: [] })),
    ] satisfies readonly { name: string; nodes: readonly Node[]; expected: readonly number[] }[])("$name", ({ nodes, expected }) => {
      expect(composed(nodes)).toEqual(expected);
    });
  });

  it("클리핑된 폴더는 요소가 하나여도 합친다. 기준이 비었으면 보이지 않으므로 합치지 않는다", () => {
    expect(composed([onto(folder([picture()])), picture()])).toEqual([0]);
    expect(composed([onto(passing([picture()])), picture()])).toEqual([0]);
    expect(composed([onto(folder([picture()])), picture({ storedBlocks: 0 })])).toEqual([]);
    expect(composed([onto(folder([picture({ visible: false })])), picture()])).toEqual([]);
  });

  describe("불투명도나 합성 모드가 있는 폴더", () => {
    it.each([
      { name: "보이는 것이 여럿", nodes: [folder([picture(), picture()], FAINT), picture()], expected: [0] },
      { name: "보이는 것이 하나", nodes: [folder([picture(), picture({ visible: false })], FAINT), picture()], expected: [] },
      { name: "보정은 보이는 것으로 세지 않는다", nodes: [folder([invert(), picture()], FAINT), picture()], expected: [] },
      { name: "합성 모드", nodes: [folder([picture(), picture()], MULTIPLY), picture()], expected: [0] },
      { name: "불투명도가 있는 통과 폴더", nodes: [passing([picture(), picture()], FAINT), picture()], expected: [0] },
      { name: "안쪽 폴더의 것까지 센다", nodes: [folder([folder([picture()]), folder([picture()])], FAINT), picture()], expected: [0] },
      { name: "컷 틀의 테두리도 센다", nodes: [folder([picture()], { kind: "frame-folder", ...FAINT }), picture()], expected: [0] },
      { name: "빈 컷에서는 테두리만 보인다", nodes: [folder([folder([], { kind: "frame-folder" })], FAINT), picture()], expected: [] },
      { name: "글자가 든 레이어 하나", nodes: [folder([text()], FAINT), picture()], expected: [0] },
      { name: "채움과 채움의 테두리", nodes: [folder([fill(clipEdgeEffects())], FAINT), picture()], expected: [0] },
      { name: "테두리가 없는 채움 하나", nodes: [folder([fill()], FAINT), picture()], expected: [] },
      { name: "그림의 테두리는 그림에 합쳐진다", nodes: [folder([picture(clipEdgeEffects())], FAINT), picture()], expected: [] },
      { name: "숨은 폴더", nodes: [folder([picture(), picture()], { ...FAINT, visible: false }), picture()], expected: [] },
      { name: "색을 뒤집어야 하는 합성 모드는 폴더에 걸 수 없다", nodes: [folder([picture(), picture()], { compositeMode: "subtract" }), folder([picture(), picture()], { compositeMode: "divide" }), picture()], expected: [] },
    ] satisfies readonly { name: string; nodes: readonly Node[]; expected: readonly number[] }[])("$name", ({ nodes, expected }) => {
      expect(composed(nodes)).toEqual(expected);
    });

    it("바깥 폴더를 합치면 안쪽 폴더는 바깥의 값을 물려받지 않는다. 합치지 않으면 물려받은 값까지 본다", () => {
      expect(composed([folder([folder([picture(), picture()])], FAINT), picture()])).toEqual([0]);
      // 합성 모드가 든 통과 폴더는 합칠 수 없어서, 안쪽 폴더가 바깥의 불투명도를 나눠 받는다.
      expect(composed([passing([picture(MULTIPLY), folder([picture(), picture()])], FAINT), picture()])).toEqual([2]);
    });

    it("따로 합치는 폴더의 맨 아래에서는 섞일 바탕이 없으므로 합성 모드를 보지 않는다", () => {
      expect(composed([folder([folder([picture(), picture()], MULTIPLY)]), picture()])).toEqual([]);
    });
  });

  describe("합성 모드가 있는 레이어를 담은 폴더", () => {
    it.each([
      { name: "아래에 섞일 것이 있다", nodes: [folder([picture(MULTIPLY), picture()]), picture()], expected: [0] },
      { name: "맨 아래에 있다", nodes: [folder([picture(), picture(MULTIPLY)]), picture()], expected: [] },
      { name: "아래에 있는 것이 비었거나 숨었다", nodes: [folder([picture(MULTIPLY), picture({ storedBlocks: 0 }), picture({ visible: false })]), picture()], expected: [] },
      { name: "숨은 레이어의 합성 모드", nodes: [folder([picture({ ...MULTIPLY, visible: false }), picture()]), picture()], expected: [] },
      { name: "클리핑된 레이어는 기준과 먼저 섞인다", nodes: [folder([onto(picture(MULTIPLY)), picture(), picture()]), picture()], expected: [] },
      { name: "통과 폴더는 바탕과 섞여야 한다", nodes: [passing([picture(MULTIPLY), picture()]), picture()], expected: [] },
      { name: "반투명한 통과 폴더도 바탕과 섞여야 한다", nodes: [passing([picture(MULTIPLY), picture()], FAINT), picture()], expected: [] },
      { name: "통과 폴더에 든 것은 바깥 폴더에서 섞인다", nodes: [folder([passing([picture(MULTIPLY)]), picture()]), picture()], expected: [0] },
      { name: "안쪽 폴더의 합성 모드", nodes: [folder([folder([picture()], MULTIPLY), picture()]), picture()], expected: [0] },
    ] satisfies readonly { name: string; nodes: readonly Node[]; expected: readonly number[] }[])("$name", ({ nodes, expected }) => {
      expect(composed(nodes)).toEqual(expected);
    });
  });

  describe("보정이 든 폴더", () => {
    it.each([
      { name: "보정할 것이 모두 같은 그룹에 있다", nodes: [folder([invert(), picture(), picture()]), picture()], expected: [] },
      { name: "안쪽 폴더의 것까지 보정한다", nodes: [folder([invert(), folder([picture()]), picture()]), picture()], expected: [0] },
      { name: "안쪽 폴더가 보정보다 위에 있다", nodes: [folder([folder([picture()]), invert(), picture()]), picture()], expected: [] },
      { name: "안쪽 폴더가 비었다", nodes: [folder([invert(), folder([]), picture()]), picture()], expected: [] },
      { name: "보정이 안쪽 통과 폴더에 있다", nodes: [folder([passing([invert(), picture()]), picture()]), picture()], expected: [0] },
      { name: "자기 그룹에 담길 레이어를 보정한다", nodes: [folder([invert(), strokes(FAINT)]), picture()], expected: [0] },
      { name: "요소 하나인 옅은 레이어를 보정한다", nodes: [folder([invert(), picture(FAINT)]), picture()], expected: [] },
      { name: "폴더에 합성 모드가 있다", nodes: [folder([invert(), picture()], MULTIPLY), picture()], expected: [0] },
      { name: "읽지 못한 보정은 가져오지 않는다", nodes: [folder([...UNREAD.map((unread) => invert(unread)), folder([picture()])]), picture()], expected: [] },
      { name: "숨은 보정", nodes: [folder([invert({ visible: false }), folder([picture()])]), picture()], expected: [] },
      { name: "통과 폴더의 보정은 바탕까지 바꾼다", nodes: [passing([invert(), folder([picture()])]), picture()], expected: [] },
    ] satisfies readonly { name: string; nodes: readonly Node[]; expected: readonly number[] }[])("$name", ({ nodes, expected }) => {
      expect(composed(nodes)).toEqual(expected);
    });

    it("클리핑된 보정은 기준이 다른 그룹에 놓일 때만 폴더를 합친다. 바탕에는 닿지 않으므로 통과 폴더도 합친다", () => {
      expect(composed([folder([onto(invert()), picture(), folder([picture()])]), picture()])).toEqual([]);
      expect(composed([folder([onto(invert()), folder([picture()])]), picture()])).toEqual([0]);
      expect(composed([passing([onto(invert()), folder([picture()])]), picture()])).toEqual([0]);
      // 같은 묶음에 있는 다른 레이어까지 바꾼다.
      expect(composed([folder([onto(invert()), onto(strokes(MULTIPLY)), picture()]), picture()])).toEqual([0]);
      // 합성 모드가 든 통과 폴더는 바탕과 섞여야 하므로 합치지 않는다.
      expect(composed([passing([picture(MULTIPLY), onto(invert()), folder([picture()])]), picture()])).toEqual([]);
    });
  });

  it("그룹이 적을 수 있는 겹까지만 합친다. 거기에 든 레이어는 더 합칠 수 없다", () => {
    const nest = (depth: number): Node => folder([depth <= 1 ? picture() : nest(depth - 1), picture()], FAINT);
    const layers = layersOf([nest(STUDIO_COMPOSITE_PATH_MAX_DEPTH + 1), picture()]);
    const { folders, hasRoom } = findClipComposedFolders(layers);
    expect([...folders]).toEqual(Array.from({ length: STUDIO_COMPOSITE_PATH_MAX_DEPTH }, (_value, index) => index));
    const roomy = layers.filter(hasRoom);
    expect(roomy.map(({ index }) => index)).toEqual([...folders, ...layers.slice(-STUDIO_COMPOSITE_PATH_MAX_DEPTH).map(({ index }) => index)]);
    // 다른 시험이 쓰는 깊은 폴더도 꼭 그만큼 겹친다.
    const deep = clipWithinDeepFolders([clipLayer({ index: 0, kind: "raster", storedBlocks: 1 })]);
    expect(findClipComposedFolders(deep).hasRoom(deep[STUDIO_COMPOSITE_PATH_MAX_DEPTH]!)).toBe(false);
  });
});

describe("합성 폴더를 묻는 물음", () => {
  it("레이어를 담은 가장 안쪽의 합성 폴더를 찾는다. 합치지 않는 폴더는 건너뛴다", () => {
    const layers = layersOf([folder([picture(), folder([picture(), folder([picture(), picture()], FAINT)])], FAINT), picture()]);
    const { folders, homeOf } = findClipComposedFolders(layers);
    expect([...folders]).toEqual([0, 4]);
    expect(layers.map((layer) => homeOf(layer)?.index)).toEqual([undefined, 0, 0, 0, 0, 4, 4, undefined]);
  });

  it("보이는 것이나 읽은 보정이 클리핑된 레이어만 기준으로 본다", () => {
    const isBase = (clipped: Node): boolean => {
      const layers = layersOf([onto(clipped), picture()]);
      return findClipComposedFolders(layers).isBase(layers.at(-1)!);
    };
    expect([picture(), folder([picture()]), invert(), folder([], { kind: "frame-folder" })].map(isBase)).toEqual([true, true, true, true]);
    expect([picture({ visible: false }), picture({ storedBlocks: 0 }), folder([picture({ visible: false })]), ...UNREAD.map((unread) => invert(unread))].map(isBase)).toEqual([false, false, false, false, false]);
  });
});
