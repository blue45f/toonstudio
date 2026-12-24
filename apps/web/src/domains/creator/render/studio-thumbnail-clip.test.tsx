import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { buildStudioProjectThumbnailSvg } from "../project/project-thumbnail";
import { buildThumbNodes, type ThumbElement, type ThumbPageLike } from "../studio-page-thumbs";
import { StudioPageThumbnail } from "../StudioPageThumbnails";

const PANEL = { id: "panel", type: "frame", x: 100, y: 100, width: 300, height: 200 };
const PHOTO = { id: "photo", type: "image", src: "data:image/png;base64,AA", x: 50, y: 80, width: 400, height: 260 };
const pageOf = (...elements: readonly Record<string, unknown>[]): ThumbPageLike =>
  ({ id: "p", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: elements as unknown as ThumbElement[] });
const nodesIn = (...elements: readonly Record<string, unknown>[]) => buildThumbNodes(pageOf(...elements)).nodes;

describe("목록 썸네일의 컷", () => {
  it("컷 안에 든 그림을 캔버스와 같은 기준으로 컷 모양대로 자른다", () => {
    const clipOf = (elements: readonly Record<string, unknown>[], key: string) => nodesIn(...elements).find((node) => node.key === key)?.clip;
    expect(clipOf([PANEL, PHOTO], "photo")).toEqual({ frameId: "panel", d: "M 100 100 L 400 100 L 400 300 L 100 300 Z" });
    expect(clipOf([{ ...PANEL, points: [0, 0, 300, 40, 260, 200, 0, 160] }, PHOTO], "photo")?.d).toBe("M 100 100 L 400 140 L 360 300 L 100 260 Z");
    expect(clipOf([PANEL, { ...PHOTO, noClip: true }], "photo")).toBeUndefined();
    expect(clipOf([PANEL, { ...PHOTO, x: 600 }], "photo")).toBeUndefined();
    expect(clipOf([PANEL, PHOTO], "panel")).toBeUndefined();
  });

  it("숨긴 컷에 연결한 그림은 캔버스처럼 그리지 않는다", () => {
    expect(nodesIn({ ...PANEL, hidden: true }, { ...PHOTO, frameClipId: "panel" })).toEqual([]);
  });

  it("컷마다 자르는 모양 하나를 만들어 목록과 작품 표지에 함께 쓴다", () => {
    const page = pageOf(PANEL, PHOTO, { id: "in", type: "text", text: "컷 안", x: 120, y: 120, width: 200, fontSize: 24 }, { id: "out", type: "text", text: "컷 밖", x: 40, y: 800, width: 200, fontSize: 24 });
    for (const svg of [renderToStaticMarkup(<StudioPageThumbnail page={page} />), buildStudioProjectThumbnailSvg(page)]) {
      expect(svg.match(/<clipPath /gu)).toHaveLength(1);
      const id = /<clipPath id="([^"]+)"/u.exec(svg)![1];
      expect(svg.split(`clip-path="url(#${id})"`)).toHaveLength(3);
      expect(svg).toMatch(/<\/g><text[^>]*><tspan[^>]*>컷 밖/u);
    }
  });

  it("같은 페이지가 한 화면에 두 번 나오고 한쪽에만 공통 컷이 있어도 자르는 모양이 엇갈리지 않는다", () => {
    const shared = { ...PANEL, id: "shared", y: 600 };
    const html = renderToStaticMarkup(<>
      <StudioPageThumbnail page={pageOf(PANEL, PHOTO)} />
      <StudioPageThumbnail page={pageOf(shared, { ...PHOTO, id: "logo", y: 580 }, PANEL, PHOTO)} />
    </>);
    const shapes = [...html.matchAll(/<clipPath id="([^"]+)"><path d="([^"]+)"/gu)].map(([, id, d]) => `${id} ${d}`);
    expect(shapes).toHaveLength(3);
    // 브라우저는 문서에서 먼저 나온 것을 쓴다. 이름이 같으면 모양도 같아야 한다.
    expect(new Set(shapes).size).toBe(new Set(shapes.map((shape) => shape.split(" ")[0])).size);
  });
});
