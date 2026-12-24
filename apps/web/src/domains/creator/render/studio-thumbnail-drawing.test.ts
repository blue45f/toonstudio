import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { effectiveCornerRadius, pathPointsToSvg, polygonPathPointsInBounds, starPathPoints } from "../brush/studio-stroke-shapes";
import { buildStudioProjectThumbnailSvg } from "../project/project-thumbnail";
import { buildThumbNodes, type ThumbElement, type ThumbNode, type ThumbPageLike } from "../studio-page-thumbs";
import { StudioPageThumbnail } from "../StudioPageThumbnails";

const pageOf = (...elements: readonly Record<string, unknown>[]): ThumbPageLike =>
  ({ id: "p", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: elements as unknown as ThumbElement[] });
const drawing = (extra: Record<string, unknown>) => ({ id: "d", type: "draw", mode: "pen", stroke: "#111111", strokeWidth: 8, ...extra });
const nodesOf = (extra: Record<string, unknown>) => buildThumbNodes(pageOf(drawing(extra))).nodes;
type Of<Kind extends ThumbNode["kind"]> = Extract<ThumbNode, { kind: Kind }>;
const only = <Kind extends ThumbNode["kind"]>(nodes: readonly ThumbNode[], kind: Kind) => nodes.filter((node): node is Of<Kind> => node.kind === kind);

describe("목록 썸네일의 채운 면", () => {
  const SQUARE = [0, 0, 100, 0, 100, 100, 0, 100];

  it("올가미로 칠한 면을 닫아 채운다. 선 두께가 없는 채움도 빠지지 않는다", () => {
    const [painted] = nodesOf({ points: SQUARE, stroke: "#8fce7c", fill: "#8fce7c" });
    expect(painted).toMatchObject({ kind: "path", d: "M 0 0 L 100 0 L 100 100 L 0 100 Z", fill: "#8fce7c", stroke: "#8fce7c", strokeWidth: 8 });
    const [bare] = nodesOf({ points: SQUARE, stroke: "#8fce7c", strokeWidth: 0, fill: "#8fce7c" });
    expect(bare).toMatchObject({ kind: "path", fill: "#8fce7c", strokeWidth: 0 });
    expect(nodesOf({ points: SQUARE, fill: "#8fce7c", mode: "eraser" })).toEqual([]);
  });

  it("겹친 면을 비우는 채움은 목록과 작품 표지에서도 비운다", () => {
    const hole = drawing({ points: SQUARE, stroke: "transparent", fill: "#8fce7c", fillRule: "evenodd" });
    expect(only(buildThumbNodes(pageOf(hole)).nodes, "path")[0]!.fillRule).toBe("evenodd");
    expect(renderToStaticMarkup(createElement(StudioPageThumbnail, { page: pageOf(hole) }))).toContain('fill-rule="evenodd"');
    expect(buildStudioProjectThumbnailSvg(pageOf(hole))).toContain('fill-rule="evenodd"');
    expect(renderToStaticMarkup(createElement(StudioPageThumbnail, { page: pageOf({ ...hole, fillRule: undefined }) }))).not.toContain("fill-rule");
  });

  it("점이 많은 둘레는 모양을 지키며 정해진 수만큼만 쓴다", () => {
    const ring = Array.from({ length: 6000 }, (_, index) => {
      const angle = (Math.floor(index / 2) / 3000) * Math.PI * 2;
      return index % 2 === 0 ? 360 + Math.cos(angle) * 300 : 500 + Math.sin(angle) * 300;
    });
    const [{ d }] = only(nodesOf({ points: ring, fill: "#8fce7c" }), "path") as [Of<"path">];
    const corners = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/gu)].map(([, x, y]) => [Number(x), Number(y)] as const);
    expect(corners.length).toBeGreaterThan(100);
    expect(corners.length).toBeLessThanOrEqual(256);
    for (const [x, y] of corners) expect(Math.hypot(x - 360, y - 500)).toBeCloseTo(300, 0);
  });
});

describe("목록 썸네일의 대칭", () => {
  it("대칭 자로 그린 획은 반대편도 그린다", () => {
    const [mirrored, ...rest] = nodesOf({ points: [100, 100, 200, 300], symmetry: { type: "vertical", centerX: 360, centerY: 0 } });
    expect(rest).toEqual([]);
    expect(mirrored).toMatchObject({ kind: "path", d: "M 100 100 L 200 300 M 620 100 L 520 300", fill: null });
  });

  it("여러 갈래로 나뉜 획도 노드 하나로 그린다", () => {
    const [kaleidoscope, ...rest] = nodesOf({
      points: Array.from({ length: 400 }, (_, index) => index), symmetry: { type: "kaleidoscope", centerX: 360, centerY: 540, radialCount: 8 },
    });
    expect(rest).toEqual([]);
    expect((kaleidoscope as Of<"path">).d.match(/M /gu)).toHaveLength(16);
  });

  it("도형과 채운 면은 갈래마다 하나씩 그린다", () => {
    const symmetry = { type: "vertical", centerX: 360, centerY: 0 };
    expect(only(nodesOf({ kind: "rect", points: [100, 100, 200, 180], symmetry }), "rect").map(({ x }) => x)).toEqual([100, 520]);
    expect(only(nodesOf({ points: [0, 0, 100, 0, 100, 100], fill: "#8fce7c", symmetry }), "path")).toHaveLength(2);
  });
});

describe("목록 썸네일의 도형", () => {
  const box = { points: [100, 100, 400, 200] };

  it("삼각형과 다각형을 캔버스처럼 상자에 꽉 차게 그리고 변의 수를 따른다", () => {
    expect(only(nodesOf({ ...box, kind: "triangle" }), "polygon")[0]!.points).toBe(pathPointsToSvg(polygonPathPointsInBounds(100, 100, 300, 100, 3)));
    expect(only(nodesOf({ ...box, kind: "polygon", shapeParams: { polygonSides: 8 } }), "polygon")[0]!.points)
      .toBe(pathPointsToSvg(polygonPathPointsInBounds(100, 100, 300, 100, 8)));
  });

  it("별의 꼭짓점과 깊이, 네모의 둥근 모서리를 따른다", () => {
    const star = { starPoints: 7, starInnerRatio: 0.3 };
    expect(only(nodesOf({ ...box, kind: "star", shapeParams: star }), "polygon")[0]!.points).toBe(pathPointsToSvg(starPathPoints(250, 150, 50, star)));
    expect(only(nodesOf({ ...box, kind: "rect", shapeParams: { cornerRadius: 40 } }), "rect")[0]!.rx).toBe(effectiveCornerRadius(300, 100, 40));
    expect(only(nodesOf({ ...box, kind: "rect" }), "rect")[0]!.rx).toBe(3);
  });

  it("그라데이션으로 채운 네모·원·별은 첫 색으로 채운다", () => {
    const gradient = { type: "linear", angle: 90, stops: [{ offset: 0, color: "#7b1fa2" }, { offset: 1, color: "#ffd54f" }] };
    expect(only(nodesOf({ ...box, kind: "ellipse", gradient }), "ellipse")[0]!.fill).toBe("#7b1fa2");
    // 캔버스는 삼각형과 다각형에 그라데이션을 걸지 않는다.
    expect(only(nodesOf({ ...box, kind: "triangle", gradient, fill: "#00897b" }), "polygon")[0]!.fill).toBe("#00897b");
  });

  it("화살표와 촉을 붙인 직선에 촉을 그린다", () => {
    const [line, head, ...rest] = nodesOf({ kind: "arrow", points: [100, 100, 300, 100] });
    expect(line).toMatchObject({ kind: "polyline", points: "100,100 300,100" });
    expect(head).toMatchObject({ kind: "polygon", fill: "#111111", stroke: null });
    expect((head as Of<"polygon">).points.startsWith("300,100 ")).toBe(true);
    expect(rest).toEqual([]);
    const both = nodesOf({ kind: "line", points: [100, 100, 300, 100], strokeStyle: { arrowStart: "dot", arrowEnd: "arrow" } });
    expect(both.map(({ kind }) => kind)).toEqual(["polyline", "ellipse", "polygon"]);
    expect(nodesOf({ kind: "line", points: [100, 100, 300, 100] })).toHaveLength(1);
  });
});
