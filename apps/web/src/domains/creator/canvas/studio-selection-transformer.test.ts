/** 고른 요소에 손잡이가 붙는지 실제 Konva 노드로 본다. */
import Konva from "konva/napi-backend";
import { Rect } from "konva/lib/shapes/Rect";
import { Transformer } from "konva/lib/shapes/Transformer";
import { describe, expect, it } from "vitest";

import { createStudioSelectionTransformer } from "./studio-selection-transformer";

function openCanvas() {
  const stage = new Konva.Stage({ width: 100, height: 100, container: undefined as unknown as HTMLDivElement });
  const layer = new Konva.Layer(), transformer = new Transformer();
  stage.add(layer); layer.add(transformer);
  const nodes: Record<string, Konva.Node | null> = {};
  const handles = createStudioSelectionTransformer({ transformer: () => transformer, nodeOf: (id) => nodes[id] });
  /** 화면에 요소가 생긴다. */
  const mount = (id: string) => {
    const node = new Rect({ id, width: 10, height: 10 });
    layer.add(node); nodes[id] = node;
    handles.nodeMounted(id, node);
    return node;
  };
  return { handles, mount, attached: () => transformer.nodes().map((node) => node.id()) };
}

describe("고른 요소의 손잡이", () => {
  it("이미 있는 노드에는 바로 붙고, 고른 것이 없으면 뗀다", () => {
    const { handles, mount, attached } = openCanvas();
    mount("a"); mount("b");
    handles.show("a");
    expect(attached()).toEqual(["a"]);
    handles.show(null);
    expect(attached()).toEqual([]);
  });

  // 그림 요소는 그림을 다 읽은 뒤에야 노드가 생긴다. 그때 붙이지 않으면 그림을 한 번 더 눌러야 손잡이가 나온다.
  it("고른 요소의 노드가 나중에 생기면 그때 붙는다", () => {
    const { handles, mount, attached } = openCanvas();
    handles.show("picture");
    expect(attached()).toEqual([]);
    mount("other");
    expect(attached()).toEqual([]);
    mount("picture");
    expect(attached()).toEqual(["picture"]);
  });

  it("노드가 새로 만들어지면 새 노드로 옮겨 붙는다", () => {
    const { handles, mount } = openCanvas();
    const first = mount("a");
    handles.show("a");
    first.destroy();
    const second = mount("a");
    expect(second.getStage()?.findOne<Transformer>("Transformer")?.nodes()).toEqual([second]);
  });

  it("고른 것을 푼 뒤에 생긴 노드에는 붙지 않는다", () => {
    const { handles, mount, attached } = openCanvas();
    handles.show("a");
    handles.show(null);
    mount("a");
    expect(attached()).toEqual([]);
  });
});
