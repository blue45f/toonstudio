import { describe, expect, it } from "vitest";

import { mergeStudioPendingStrokeElements } from "../workspace/pending-stroke-durability";
import { isNewerStudioLayer, newStudioLayerId } from "./studio-layer-age";
import { createLayerGroup } from "./layers";
import { DEFAULT_STUDIO_LAYER_NAVIGATOR_FILTERS, buildStudioLayerNavigatorNodes, filterStudioLayerNavigatorItems, type StudioLayerNavigatorItem } from "./studio-layer-navigator";

import type { LayerGroup } from "./layers";

type Stroke = { id: string; groupId?: string };

/** 뒤에서 앞으로 놓인 요소들을 패널의 줄로 바꾼다. 패널은 앞의 것부터 보여 준다. */
function panel(elements: readonly Stroke[], groups: readonly LayerGroup[]): string[] {
  const items = elements.map((element, zIndex): StudioLayerNavigatorItem => ({ id: element.id, type: "draw", label: element.id, zIndex, groupId: element.groupId })).reverse();
  const entries = filterStudioLayerNavigatorItems(items, groups, "", DEFAULT_STUDIO_LAYER_NAVIGATOR_FILTERS);
  return buildStudioLayerNavigatorNodes(entries, groups, { filterActive: false })
    .map((node) => (node.kind === "group" ? node.group.name : node.entry.item.id));
}
const layers = (...names: string[]) => names.map((name) => createLayerGroup(newStudioLayerId(), name));
const drawOn = (elements: readonly Stroke[], group: LayerGroup, id: string): Stroke[] =>
  mergeStudioPendingStrokeElements(elements, [{ id, groupId: group.id }]);

describe("새 레이어의 ID", () => {
  it("같은 순간에 여러 개를 만들어도 만든 순서대로 글자순이 된다", () => {
    const ids = Array.from({ length: 5_000 }, () => newStudioLayerId(1_766_000_000_000));
    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids.slice(0, 3)) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
  });

  it("예전 레이어는 나이를 모르므로 새 레이어보다 먼저 만든 것으로 본다", () => {
    const [a, b] = [newStudioLayerId(), newStudioLayerId()];
    const legacy = "9f1c3b0e-6b1a-4c55-9d0f-3f5f3f2a1b77";
    expect([isNewerStudioLayer(b, a), isNewerStudioLayer(a, b), isNewerStudioLayer(a, legacy), isNewerStudioLayer(legacy, a), isNewerStudioLayer(undefined, a)])
      .toEqual([true, false, true, false, false]);
  });
});

describe("빈 레이어의 자리", () => {
  it("밑그림, 선화, 채색을 차례로 만들면 나중 것이 위에 있고, 어느 것부터 그려도 순서가 그대로다", () => {
    const groups = layers("밑그림", "선화", "채색");
    const expected = ["채색", "선화", "밑그림"];
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      let elements: Stroke[] = [];
      expect(panel(elements, groups)).toEqual(expected);
      for (const index of order) {
        elements = drawOn(elements, groups[index]!, `획-${index}`);
        expect(panel(elements, groups), `그린 순서 ${order}`).toEqual(expected);
      }
      expect(elements.map(({ id }) => id)).toEqual(["획-0", "획-1", "획-2"]);
    }
  });

  it("그림 위에 새 레이어를 만들면 맨 위에 보이고, 첫 획도 그 자리에 들어간다", () => {
    const [layer] = layers("새 레이어");
    const elements: Stroke[] = [{ id: "배경 그림" }, { id: "인물" }];
    expect(panel(elements, [layer!])).toEqual(["새 레이어", "인물", "배경 그림"]);
    expect(panel(drawOn(elements, layer!, "획"), [layer!])).toEqual(["새 레이어", "인물", "배경 그림"]);
  });

  it("예전 원고의 빈 레이어도 첫 획이 들어갈 자리에 보인다", () => {
    const legacy = createLayerGroup("9f1c3b0e-6b1a-4c55-9d0f-3f5f3f2a1b77", "예전 레이어");
    const [fresh] = layers("새 레이어");
    const before: Stroke[] = [{ id: "그림" }, { id: "획", groupId: fresh!.id }];
    const groups = [fresh!, legacy];
    expect(panel(before, groups)).toEqual(["새 레이어", "예전 레이어", "그림"]);
    expect(panel(drawOn(before, legacy, "첫 획"), groups)).toEqual(["새 레이어", "예전 레이어", "그림"]);
  });

  it("협업에서 빈 레이어 목록의 순서가 섞여 와도 보이는 순서는 같다", () => {
    const groups = layers("하나", "둘", "셋", "넷");
    const elements: Stroke[] = [{ id: "획", groupId: groups[1]!.id }];
    const expected = ["넷", "셋", "둘", "하나"];
    expect(panel(elements, groups)).toEqual(expected);
    expect(panel(elements, [groups[2]!, groups[0]!, groups[3]!, groups[1]!])).toEqual(expected);
  });
});
