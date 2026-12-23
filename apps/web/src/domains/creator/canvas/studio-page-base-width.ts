import { STUDIO_CANVAS_WIDTH } from "./studio-canvas-constants";
import { studioPageCanvasWidth } from "./studio-page-canvas-size";

interface StudioVerticalElement {
  readonly y?: number;
  readonly height?: number;
  readonly points?: readonly number[];
}

/**
 * 독자 화면에서는 모든 페이지가 같은 폭으로 보인다. 폭이 다른 페이지의 세로 길이를 기본 폭 기준으로
 * 맞춰, 화면 수와 여백을 페이지끼리 견줄 수 있게 한다. 원고는 바꾸지 않는다.
 */
export function studioPageAtBaseWidth<Page extends {
  readonly canvasW?: number;
  readonly canvasH: number;
  readonly elements: readonly StudioVerticalElement[];
}>(page: Page): Page {
  const scale = STUDIO_CANVAS_WIDTH / studioPageCanvasWidth(page);
  if (scale === 1) return page;
  return {
    ...page,
    canvasH: page.canvasH * scale,
    elements: page.elements.map((element) => ({
      ...element,
      ...(element.y === undefined ? {} : { y: element.y * scale }),
      ...(element.height === undefined ? {} : { height: element.height * scale }),
      ...(element.points ? { points: element.points.map((value) => value * scale) } : {}),
    })),
  };
}
