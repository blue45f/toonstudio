import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { buildStudioProjectThumbnailSvg } from "../project/project-thumbnail";
import { buildThumbNodes, type ThumbElement, type ThumbPageLike } from "../studio-page-thumbs";
import { StudioPageThumbnail } from "../StudioPageThumbnails";
import { linearGradientPoints } from "../workspace/gradient-engine";

const pageOf = (...elements: readonly Record<string, unknown>[]): ThumbPageLike =>
  ({ id: "p", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: elements as unknown as ThumbElement[] });
const markups = (...elements: readonly Record<string, unknown>[]) => [renderToStaticMarkup(<StudioPageThumbnail page={pageOf(...elements)} />), buildStudioProjectThumbnailSvg(pageOf(...elements))];
const balloon = (extra: Record<string, unknown> = {}) => ({
  id: "b", type: "bubble", variant: "speech", text: "", x: 40, y: 60, width: 300, height: 200, fill: "#ffffff", tail: "none", ...extra,
});
const SUNSET = { type: "linear", angleDeg: 90, stops: [{ offset: 0, color: "#7b1fa2" }, { offset: 0.4, color: "#ff7043" }, { offset: 1, color: "#ffd54f" }] } as const;

describe("목록 썸네일의 그라데이션", () => {
  it("말풍선, 글자, 도형을 캔버스와 같은 방향과 색으로 채운다", () => {
    const vector = (box: Parameters<typeof linearGradientPoints>[1]) => {
      const { start, end } = linearGradientPoints(SUNSET, box);
      return { x1: start.x, y1: start.y, x2: end.x, y2: end.y };
    };
    const [body] = buildThumbNodes(pageOf(balloon({ gradient: SUNSET }))).nodes;
    expect(body!.gradient).toEqual({ stops: SUNSET.stops, line: vector({ x: 0, y: 0, width: 300, height: 200 }) });
    const [shape] = buildThumbNodes(pageOf({ id: "d", type: "draw", kind: "rect", points: [100, 100, 400, 200], stroke: "#111111", strokeWidth: 4, gradient: SUNSET })).nodes;
    expect(shape!.gradient!.line).toEqual(vector({ x: 100, y: 100, width: 300, height: 100 }));
    const [words] = buildThumbNodes(pageOf({ id: "t", type: "text", text: "빛", x: 100, y: 200, width: 260, fontSize: 40, fillType: "gradient", gradientColorStart: "#ff0000", gradientColorEnd: "#0000ff" })).nodes;
    expect(words!.gradient!.stops).toEqual([{ offset: 0, color: "#ff0000" }, { offset: 1, color: "#0000ff" }]);
    expect(words!.gradient!.line).toMatchObject({ y1: 200 });
    for (const svg of markups(balloon({ gradient: SUNSET }))) {
      const id = /<linearGradient id="([^"]+)" gradientUnits="userSpaceOnUse"/u.exec(svg)![1];
      expect(svg).toContain(`fill="url(#${id})"`);
      expect(svg.match(/<stop /gu)).toHaveLength(3);
    }
  });

  it("가운데에서 퍼지는 그라데이션도 그린다", () => {
    for (const svg of markups(balloon({ gradient: { ...SUNSET, type: "radial" } }))) expect(svg).toMatch(/<radialGradient id="[^"]+" gradientUnits="userSpaceOnUse" cx="150" cy="100" r="180\.\d+"/u);
  });
});

describe("목록 썸네일의 그림자와 점선", () => {
  const SHADOW = { shadowColor: "#223344", shadowBlur: 8, shadowOffsetX: -4, shadowOffsetY: 5, shadowOpacity: 0.5 };

  it("그림자를 켠 말풍선, 글자, 이미지에만 그림자를 단다", () => {
    const shaded = [
      balloon(SHADOW),
      { id: "t", type: "text", text: "소리", x: 0, y: 0, width: 200, fontSize: 40, ...SHADOW },
      { id: "i", type: "image", src: "data:image/png;base64,AA", x: 0, y: 0, width: 100, height: 100, ...SHADOW },
    ];
    for (const element of shaded) {
      for (const svg of markups(element)) {
        const id = /<filter id="([^"]+)"/u.exec(svg)![1];
        expect(svg).toContain(`filter="url(#${id})"`);
        expect(svg).toContain('<feDropShadow dx="-4" dy="5" stdDeviation="4" flood-color="#223344" flood-opacity="0.5"');
      }
      for (const off of [{ shadowColor: undefined }, { shadowOpacity: 0 }]) for (const svg of markups({ ...element, ...off })) expect(svg).not.toContain("<filter");
    }
  });

  it("점선은 두꺼워진 선에 맞춰 간격도 넓힌다", () => {
    const [body] = buildThumbNodes(pageOf(balloon({ strokeWidth: 2, strokeStyle: { dash: "dash", lineCap: "butt", arrowStart: "none", arrowEnd: "none" } })), { minStroke: 6 }).nodes;
    const [thin] = buildThumbNodes(pageOf(balloon({ strokeWidth: 2, strokeStyle: { dash: "dash", lineCap: "butt", arrowStart: "none", arrowEnd: "none" } })), { minStroke: 1 }).nodes;
    if (body?.kind !== "path" || thin?.kind !== "path") throw new Error("path 노드가 아님");
    expect(thin.dash!.length).toBeGreaterThanOrEqual(2);
    expect(body.dash).toEqual(thin.dash!.map((length) => length * 3));
    for (const svg of markups(balloon({ variant: "whisper" }))) expect(svg).toMatch(/stroke-dasharray="[\d.]+ [\d.]+"/u);
  });
});
