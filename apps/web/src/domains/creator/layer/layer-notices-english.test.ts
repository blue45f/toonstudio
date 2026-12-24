// @vitest-environment jsdom

/** 영어 화면에서 레이어를 고친 뒤 뜨는 안내와 그때 지은 이름이 영어인지, 실제 레이어 명령을 돌려 지킨다. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { findFrameFolderGroup } from "../comic/studio-panel-knife-pointer";
import { createFrameFolderGroupForNewFrame, formatFrameFolderGroupName } from "../studio-frame-folder";

import { layerOperationsContext } from "./__fixtures__/layer-operations-context";
import { createLayerGroup } from "./layers";
import { resolveNextArtistLayerName } from "./studio-drawing-layer-name";
import { planStudioLayerFlattenVisible, planStudioLayerMergeDown, planStudioLayerMergeSelected } from "./studio-layer-merge";
import { layerNames, layerNotices } from "./studio-layer-notices";
import { createStudioLayerOperations } from "./studio-layer-operations";

import type { StudioLayerNavigatorAction } from "./StudioLayerNavigator";
import type { StudioLayerOperationsContext } from "./studio-layer-operations";
import type { El, FrameEl } from "../studio-element-model";

const HANGUL = /[가-힣]/u;
const image = (id: string, extra: object = {}) =>
  ({ id, type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 10, height: 10, rotation: 0, ...extra }) as unknown as El;
const stroke = (id: string, extra: object = {}) =>
  ({ id, type: "draw", kind: "freehand", points: [1, 1, 9, 9], stroke: "#111111", strokeWidth: 2, ...extra }) as unknown as El;
const cut: FrameEl = { id: "cut", type: "frame", x: 0, y: 0, width: 100, height: 100 };
const PAGE: readonly El[] = [image("a"), stroke("b"), image("c", { groupId: "ink" }), stroke("d", { groupId: "ink" }), cut];

/** 레이어 명령 하나를 돌리고 화면에 뜬 글과 새로 생긴 그룹 이름을 모은다. */
function act(action: StudioLayerNavigatorAction | null, elements: readonly El[] = PAGE, overrides: Partial<StudioLayerOperationsContext> = {}) {
  const ctx = layerOperationsContext({
    elements: [...elements], elementById: new Map(elements.map((el) => [el.id, el])), groups: [createLayerGroup("ink", "Ink")],
    ...overrides,
  });
  const operations = createStudioLayerOperations(ctx);
  if (action) operations.handleLayerNavigatorAction(action);
  const texts = [...ctx.announceDrawingShortcut.mock.calls, ...ctx.setError.mock.calls].flat().filter((text): text is string => typeof text === "string");
  return { operations, texts, groups: ctx.updateActivePage.mock.calls.flatMap(([patch]) => patch.groups?.map(({ name }) => name) ?? []) };
}

beforeEach(() => showStudioIn("en"));
afterEach(() => showStudioIn("ko"));

describe("영어 화면에서 레이어를 고친 뒤의 안내", () => {
  it.each<[string, string, StudioLayerNavigatorAction]>([
    ["맨 앞으로", "Layers brought to front: 1", { type: "reorder-items", ids: ["a"], direction: "front" }],
    ["맨 뒤로", "Layers sent to back: 1", { type: "reorder-items", ids: ["b"], direction: "back" }],
    ["한 단계 앞으로", "Layers moved one step forward: 1", { type: "reorder-items", ids: ["a"], direction: "forward" }],
    ["한 단계 뒤로", "Layers moved one step backward: 1", { type: "reorder-items", ids: ["b"], direction: "backward" }],
    ["끌어서 순서 바꾸기", "Layers reordered: 1", { type: "drop-items", ids: ["a"], targetId: "b", side: "front", mode: "units" }],
    ["그룹에 넣기", "Layers moved into the group: 1", { type: "drop-items", ids: ["a"], targetId: "c", side: "front", mode: "into-group", groupId: "ink" }],
    ["그룹 밖으로 빼기", "Layers moved out of the group: 1", { type: "drop-items", ids: ["c"], targetId: "a", side: "back", mode: "to-root" }],
    ["아래에 맞춰 넣기", "Layers clipped to the layer below: 1", { type: "clip-items-to-target", ids: ["b"], targetId: "a", targetGroupId: null }],
  ])("%s", (_name, notice, action) => {
    expect(act(action).texts).toEqual([notice]);
  });

  it("그룹으로 묶고 풀 때", () => {
    const grouped = act({ type: "group-selection" }, PAGE, { marqueeIdsRef: { current: ["a", "b"] } });
    expect(grouped.texts).toEqual(["Grouped 2 items"]);
    expect(grouped.groups).toEqual(["Ink", "Group 2"]);
    const again = act({ type: "group-selection" }, PAGE, { marqueeIdsRef: { current: ["a", "c"] } });
    expect(again.texts).toContain("Ungroup the existing group first, then group again");
    expect(act({ type: "ungroup-selection" }, PAGE, { currentCanvasSelectionIds: () => ["c", "d"] }).texts).toEqual(["Ungrouped"]);
    const partly = act({ type: "ungroup-selection" }, PAGE, { currentCanvasSelectionIds: () => ["c"] });
    const seeded = act({ type: "create-group", seedIds: ["c"] });
    const child = act(null);
    child.operations.addLayerGroup("c");
    const inside = act(null, PAGE, { currentCanvasSelectionIds: () => ["c", "d"] });
    inside.operations.enterCompleteSelectedGroup();
    for (const { texts } of [again, partly, seeded]) {
      expect(texts.length).toBeGreaterThan(0);
      expect(texts.filter((text) => HANGUL.test(text))).toEqual([]);
    }
  });

  it("새 레이어를 만들고 컷 폴더로 묶을 때", () => {
    const drawn = act({ type: "create-group", seedIds: [], activateForDrawing: true });
    expect(drawn.texts).toEqual(["Drawing on Group 2"]);
    expect(drawn.groups).toEqual(["Ink", "Group 2"]);
    const folder = act({ type: "create-frame-folder", frameId: "cut", seedIds: ["a", "b"] });
    expect(folder.texts).toEqual(["Cut folder · 2 layers"]);
    expect(folder.groups).toEqual(["Ink", "Cut folder · Cut"]);
    expect(act({ type: "create-frame-folder", frameId: "cut", seedIds: ["a", "b"] }, [image("a", { noClip: true }), stroke("b"), cut]).texts)
      .toEqual(["Cut folder · 2 layers · clipped to the cut"]);
  });

  it("합칠 수 없는 까닭", () => {
    const refusals = [
      act({ type: "merge-down", id: "a" }), act({ type: "merge-down", id: "gone" }),
      act({ type: "merge-down", id: "b" }, [image("a", { locked: true }), stroke("b")]), act({ type: "merge-down", id: "b" }, [image("a", { hidden: true }), stroke("b")]),
      act({ type: "merge-selected", ids: ["a"] }), act({ type: "merge-selected", ids: ["a", "b"] }, [image("a", { locked: true }), stroke("b")]),
      act({ type: "merge-selected", ids: ["a", "b"] }, [image("a", { hidden: true }), stroke("b")]),
      act({ type: "flatten-visible" }, [image("a", { locked: true }), stroke("b")]), act({ type: "flatten-visible" }, [image("a")]),
      act({ type: "merge-down", id: "b" }, [image("a", { bg3dLtBundleId: "scene" }), stroke("b")]),
    ].map(({ texts }) => texts);
    expect(refusals.every((texts) => texts.length === 1)).toBe(true);
    expect(refusals.flat().filter((text) => HANGUL.test(text))).toEqual([]);
    expect(refusals[2]).toEqual(["Locked layers can't be merged."]);
  });

  it("합친 레이어의 이름", () => {
    const named = (items: readonly El[], ids?: readonly string[]) => {
      const result = ids ? planStudioLayerMergeSelected({ items, selectedIds: ids }) : planStudioLayerFlattenVisible({ items });
      return result.ok ? result.plan.resultName : result.reason;
    };
    expect(named([image("a"), image("b", { name: "Sky" })])).toBe("Sky (merged)");
    expect(named([image("a"), stroke("b")])).toBe("Drawing (grouped, not merged)");
    const types = ["image", "draw", "text", "bubble", "sticker", "frame", "focusLines", "speedLines", "adjustment"];
    expect(types.map((type) => named([image("a"), { ...image("b"), type } as El], ["a", "b"])).filter((name) => HANGUL.test(name))).toEqual([]);
    const erased = planStudioLayerMergeDown({
      items: [image("a"), stroke("b", { groupId: "ink" })], selectedId: "b",
      groups: [{ ...createLayerGroup("ink", "Ink"), compositePath: [{ id: "erase:ink" }] }],
    });
    expect(erased.ok ? erased.plan.resultName : erased.reason).not.toMatch(HANGUL);
  });

  it("다른 안내와 이름도 모두 영어다", () => {
    const written = [...Object.values(layerNotices), ...Object.values(layerNames)].map((write) => (write as (...values: unknown[]) => string)(3, "front", true));
    expect(written.length).toBeGreaterThan(20);
    expect(written.filter((text) => HANGUL.test(text) || /\{\w+\}/u.test(text))).toEqual([]);
  });
});

describe("원고에 남는 이름", () => {
  it("새 레이어 이름은 화면 언어로 짓고 겹치지 않는다", () => {
    expect(resolveNextArtistLayerName([createLayerGroup("one", "Ink")])).toBe("Layer 2");
    expect(resolveNextArtistLayerName([createLayerGroup("one", "Ink"), createLayerGroup("two", "Layer 3")])).toBe("Layer 4");
    showStudioIn("ko");
    expect(resolveNextArtistLayerName([createLayerGroup("one", "Ink")])).toBe("레이어 2");
  });

  it("다른 언어 화면에서 만든 컷 폴더도 컷의 폴더로 알아본다", () => {
    const english = createFrameFolderGroupForNewFrame({ frameLabel: "Hero", groupId: "folder" })!;
    showStudioIn("ko");
    const korean = createFrameFolderGroupForNewFrame({ frameLabel: "Hero", groupId: "folder" })!;
    expect([english.name, korean.name]).toEqual(["Cut folder · Hero", "컷 폴더 · Hero"]);
    const frame = { ...cut, name: "Hero" };
    const member = stroke("in", { groupId: "folder", frameClipId: "cut" });
    for (const lang of ["ko", "en"] as const) {
      showStudioIn(lang);
      for (const folder of [english, korean]) {
        expect(findFrameFolderGroup(frame, [frame], [folder]), `${lang} ${folder.name}`).toBe(folder);
        const renamed = { ...folder, name: `${formatFrameFolderGroupName("")} · other` };
        expect(findFrameFolderGroup(cut, [cut, member], [renamed]), `${lang} ${renamed.name}`).toBe(renamed);
      }
    }
  });
});
