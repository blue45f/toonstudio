import { Group, Rect } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { followStudioClipBase, STUDIO_CLIP_BASE_COPY } from "./studio-clip-base-follow";

import type Konva from "konva";
import type { ReactNode } from "react";

/** 요소를 끄는 노드 하나. 획은 안에도 같은 이름의 노드가 있다. */
const element = (id: string, x: number, inner?: ReactNode) => (
  <Group key={id} studioElementId={id} x={x}><Rect studioElementId={id} width={4} height={4} fill="#000" />{inner}</Group>
);
const copies = (key: string, children: ReactNode) => <Group key={key} id={key} name={STUDIO_CLIP_BASE_COPY}>{children}</Group>;

function show(node: ReactNode) {
  const pixels = createStudioKonvaPixels(60, 20);
  pixels.render(node);
  const group = (id: string) => pixels.layer.findOne(`#${id}`) as Konva.Group;
  /** `holder` 안의 요소들이 놓인 자리. */
  const places = (holder: string) => group(holder).find((node: Konva.Node) => node.getClassName() === "Group" && node.getAttr("studioElementId") !== undefined)
    .map((node) => [node.getAttr("studioElementId") as string, node.x()]);
  const element = (id: string) => pixels.layer.findOne((node: Konva.Node) => node.getAttr("studioElementId") === id)!;
  return { ...pixels, group, places, element };
}

describe("followStudioClipBase", () => {
  it("기준의 요소마다 화면에 있는 노드를 따라가고, 멈추면 두고 간다", () => {
    const page = show([element("나", 2), <Group key="폴더">{element("가", 1)}{element("다른 것", 40)}</Group>, element("위", 9), copies("사본", <Group>{element("가", 1)}{element("나", 2)}</Group>)]);
    const stop = followStudioClipBase(page.group("사본"));
    page.element("가").setAttrs({ x: 11, scaleX: 2, rotation: 30, skewY: 0.1, offsetX: 3 });
    page.element("나").setAttrs({ x: 12 });
    page.layer.draw();
    expect(page.places("사본")).toEqual([["가", 11], ["나", 12]]);
    expect(page.group("사본").findOne((node: Konva.Node) => node.getAttr("studioElementId") === "가")!.getAttrs()).toMatchObject({ scaleX: 2, rotation: 30, skewY: 0.1, offsetX: 3 });
    // 획의 안쪽 노드는 끄는 노드를 따라 움직이므로 건드리지 않는다.
    expect(page.group("사본").find("Rect").map((node) => node.x())).toEqual([0, 0]);
    page.element("가").setAttrs({ x: 1 });
    page.layer.draw();
    expect(page.places("사본")).toEqual([["가", 1], ["나", 12]]);
    stop();
    page.element("가").setAttrs({ x: 30 });
    page.layer.draw();
    expect(page.places("사본")).toEqual([["가", 1], ["나", 12]]);
    expect(page.layer.eventListeners.beforeDraw ?? []).toEqual([]);
  });

  it("다른 사본이 아니라 화면에 있는 노드를 따라가고, 감싼 그룹 밖에 있어도 찾는다", () => {
    const page = show([element("가", 1), copies("앞", element("가", 5)), <Group key="묶음"><Group>{copies("안", element("가", 1))}</Group></Group>]);
    followStudioClipBase(page.group("안"));
    page.element("가").setAttrs({ x: 21 });
    page.layer.draw();
    expect([page.places("앞"), page.places("안")]).toEqual([[["가", 5]], [["가", 21]]]);
  });

  it("이 레이어에 원래 노드가 없으면 그대로 두고, 그림을 다 읽어 노드가 생기면 그때부터 따라간다", () => {
    const page = show([copies("사본", null)]);
    followStudioClipBase(page.group("사본"));
    page.layer.draw();
    page.render([copies("사본", element("가", 7))]);
    page.layer.draw();
    expect(page.places("사본")).toEqual([["가", 7]]);
    page.render([element("가", 7), copies("사본", element("가", 7))]);
    page.element("가").setAttrs({ x: 12 });
    page.layer.draw();
    expect(page.places("사본")).toEqual([["가", 12]]);
  });

  it("사본과 기준 사이만 살피고, 움직이지 않으면 다시 그리게 하지 않는다", () => {
    const [below, above] = ["아래", "위"].map((id) => <Group key={id} id={id}>{element(`${id}에 놓인 것`, 3)}</Group>);
    const page = show([below, element("가", 1), copies("사본", element("가", 1)), above]);
    followStudioClipBase(page.group("사본"));
    const [searches, request] = [["아래", "위"].map((id) => vi.spyOn(page.group(id), "getChildren")), vi.spyOn(page.layer, "batchDraw")];
    page.layer.draw();
    expect(request).not.toHaveBeenCalled();
    page.element("가").setAttrs({ x: 9 });
    page.layer.draw();
    expect(page.places("사본")).toEqual([["가", 9]]);
    for (const search of searches) expect(search).not.toHaveBeenCalled();
  });
});
