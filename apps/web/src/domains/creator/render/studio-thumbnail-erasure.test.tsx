import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { buildStudioProjectThumbnailSvg } from "../project/project-thumbnail";
import { buildThumbNodes, type ThumbElement, type ThumbPageLike } from "../studio-page-thumbs";
import { StudioPageThumbnail } from "../StudioPageThumbnails";

import { thumbMaskStrokes, type ThumbTree } from "./studio-thumbnail-erasure";

import type { LayerGroup } from "../layer/layers";

const pageOf = (elements: readonly Record<string, unknown>[], groups: LayerGroup[] = []): ThumbPageLike =>
  ({ id: "p", bg: "#ffffff", bgGrad: null, canvasH: 1080, groups, elements: elements as unknown as ThumbElement[] });
const line = (id: string, y: number, extra: Record<string, unknown> = {}) => ({ id, type: "draw", mode: "pen", points: [100, y, 400, y], stroke: "#111111", strokeWidth: 8, ...extra });
const erase = (id: string, y: number, extra: Record<string, unknown> = {}) => line(id, y, { mode: "eraser", points: [200, y, 300, y], strokeWidth: 30, ...extra });
/** 지운 장은 `[안에 든 것] - 지우개`로, 나머지는 노드의 이름으로 적는다. */
const outline = (tree: ThumbTree): unknown[] => tree.map((item) => (item.kind === "sheet" ? { in: outline(item.children), erased: item.erasures.map(({ key }) => key) } : item.key));
const drawn = (elements: readonly Record<string, unknown>[], groups?: LayerGroup[]) => outline(buildThumbNodes(pageOf(elements, groups)).tree);

describe("목록 썸네일의 지우개", () => {
  it("지우개가 지나간 그림만 가리고, 지운 자리에 다시 그린 그림은 남긴다", () => {
    expect(drawn([line("old", 100), line("far", 600), erase("gone", 100), line("new", 100)])).toEqual([{ in: ["old"], erased: ["gone"] }, "far", "new"]);
    expect(drawn([line("old", 100), erase("gone", 600)])).toEqual(["old"]);
    expect(drawn([erase("first", 100), line("old", 100)])).toEqual(["old"]);
  });

  it("앞서 지운 것이 뒤에 그린 그림에 닿지 않으면 한 장에서 함께 지우고, 닿으면 겹쳐서 순서를 지킨다", () => {
    expect(drawn([line("a", 100), erase("e1", 100), line("b", 130), line("c", 300), erase("e2", 300)])).toEqual([{ in: ["a"], erased: ["e1"] }, "b", { in: ["c"], erased: ["e2"] }]);
    expect(drawn([line("a", 100), erase("e1", 100), line("b", 300), erase("e2", 100), erase("e3", 300)])).toEqual([{ in: ["a"], erased: ["e1", "e2"] }, { in: ["b"], erased: ["e3"] }]);
    const long = { points: [250, 80, 250, 320] };
    expect(drawn([line("a", 100), erase("e1", 100), line("b", 300), erase("e2", 200, long)])).toEqual([{ in: ["a", "b"], erased: ["e1", "e2"] }]);
    expect(drawn([line("a", 100), erase("e1", 100), line("redrawn", 100), erase("e2", 200, long)])).toEqual([{ in: [{ in: ["a"], erased: ["e1"] }, "redrawn"], erased: ["e2"] }]);
  });

  it("합성 폴더 안의 지우개는 그 폴더의 그림만 지운다", () => {
    const groups: LayerGroup[] = [{ id: "color", name: "채색" }, { id: "ink", name: "선화", compositePath: [{ id: "folder" }] }];
    expect(drawn([line("under", 100, { groupId: "color" }), line("ink", 100, { groupId: "ink" }), erase("gone", 100, { groupId: "ink" })], groups)).toEqual(["under", { in: ["ink"], erased: ["gone"] }]);
    expect(drawn([line("under", 100, { groupId: "color" }), line("ink", 100, { groupId: "ink" }), erase("gone", 100)], groups)).toEqual([{ in: ["under", "ink"], erased: ["gone"] }]);
  });

  it("컷 안의 지우개는 컷 밖에 닿지 않고, 지운 자리에는 컷의 종이가 보인다", () => {
    const panel = { id: "panel", type: "frame", x: 50, y: 50, width: 400, height: 200, bgColor: "#ffeeaa" };
    const { tree } = buildThumbNodes(pageOf([panel, line("ink", 100), erase("gone", 100)]));
    expect(outline(tree)).toEqual(["panel-paper", { in: ["panel", "ink"], erased: ["gone"] }]);
    expect(tree[0]).toMatchObject({ fill: "#ffeeaa", stroke: null });
    expect(tree[1]).toMatchObject({ erasures: [{ clip: { frameId: "panel" } }] });
    // 비치는 컷은 캔버스에서도 종이를 남기지 않는다.
    expect(drawn([{ ...panel, opacity: 0.5 }, line("ink", 100), erase("gone", 100)])[0]).toEqual({ in: ["panel", "ink"], erased: ["gone"] });
  });

  it("숨긴 지우개는 지우지 않고, 옅은 지우개는 그만큼만 지운다", () => {
    expect(drawn([line("old", 100), erase("gone", 100, { hidden: true })])).toEqual(["old"]);
    const { tree } = buildThumbNodes(pageOf([line("old", 100), erase("gone", 100, { opacity: 0.4 })]));
    expect(tree[0]).toMatchObject({ erasures: [{ stroke: "#000000", opacity: 0.4 }] });
  });

  it("목록에서 보이지 않을 만큼 얇은 지우개는 셈하지 않고, 같은 굵기의 지우개는 경로 하나로 합친다", () => {
    expect(drawn([line("old", 100), erase("hair", 100, { strokeWidth: 3 })])).toEqual(["old"]);
    const { tree } = buildThumbNodes(pageOf([line("old", 100), erase("e1", 100), erase("e2", 104), erase("wide", 100, { strokeWidth: 60 }), erase("soft", 100, { opacity: 0.4 }), erase("softer", 100, { opacity: 0.4 })]));
    const [sheet] = tree;
    if (sheet?.kind !== "sheet") throw new Error("지운 장이 아님");
    // 옅은 지우개는 겹칠수록 더 지워지므로 합치지 않는다.
    expect(thumbMaskStrokes(sheet).map((node) => (node.kind === "path" ? node.d : node.key))).toEqual(["M200,100L300,100M200,104L300,104", "wide", "soft", "softer"]);
  });

  it("요소 수 한도를 넘긴 뒤의 지우개도 그려 둔 그림을 지운다", () => {
    const { tree, skipped } = buildThumbNodes(pageOf([line("old", 100), line("over", 300), erase("gone", 100)]), { maxNodes: 1 });
    expect([outline(tree), skipped]).toEqual([[{ in: ["old"], erased: ["gone"] }], 1]);
  });

  it("페이지와 요소의 이름에 특수문자가 있어도 가리개와 컷 모양을 바르게 가리킨다", () => {
    const panel = { id: "컷 (1)", type: "frame", x: 50, y: 50, width: 400, height: 200 };
    const page = { ...pageOf([panel, line("선 'a'", 100), erase("지움)", 100)]), id: "페이지 (1)" };
    const svg = renderToStaticMarkup(<StudioPageThumbnail page={page} />);
    const names = [...svg.matchAll(/ id="([^"]+)"/gu)].map(([, id]) => id!);
    const used = [...svg.matchAll(/url\(#([^)]*)\)/gu)].map(([, id]) => id!);
    expect(names.length).toBeGreaterThanOrEqual(2);
    for (const id of [...names, ...used]) expect(id).toMatch(/^[\w-]+$/u);
    for (const id of used) expect(names).toContain(id);
  });

  it("목록과 작품 표지의 SVG에서 지운 자리를 검게 칠한 가리개로 옮긴다", () => {
    const page = pageOf([line("old", 100), erase("gone", 100), line("new", 100)]);
    for (const svg of [renderToStaticMarkup(<StudioPageThumbnail page={page} />), buildStudioProjectThumbnailSvg(page)]) {
      const [, id, shade] = /<mask id="([^"]+)" maskUnits="userSpaceOnUse" x="0" y="0" width="720" height="1080">(.*?)<\/mask>/u.exec(svg)!;
      expect(shade).toMatch(/^<rect width="720" height="1080" fill="#ffffff"\/?>/u);
      expect(shade).toContain('stroke="#000000"');
      const erased = svg.slice(svg.indexOf(`<g mask="url(#${id})">`), svg.lastIndexOf("</g>"));
      expect(erased).toContain('points="100,100 400,100"');
      expect(svg.slice(svg.lastIndexOf("</g>"))).toContain('points="100,100 400,100"');
    }
  });
});
