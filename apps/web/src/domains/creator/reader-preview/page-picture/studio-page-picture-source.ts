import type { PageState } from "../../project/page-state";
import type { ThumbPageLike } from "../../studio-page-thumbs";
import type { StudioPagePictureSource } from "./StudioPagePictureStage";

const DEFAULT_PAGE_HEIGHT = 1080;

/**
 * 미리보기는 공통 요소를 앞에 붙인 페이지를 받는다. 캔버스처럼 페이지 아래에 따로 깔도록 다시 나눈다.
 *
 * `ownElementCount`는 그 가운데 페이지 자신의 요소 수다.
 */
export function studioPagePictureSource(page: ThumbPageLike, ownElementCount: number, theme: StudioPagePictureSource["theme"]): StudioPagePictureSource {
  const composed = page as PageState;
  const commonCount = Math.max(0, composed.elements.length - ownElementCount);
  return {
    theme,
    masterElements: composed.elements.slice(0, commonCount),
    page: {
      ...composed,
      canvasH: composed.canvasH > 0 ? composed.canvasH : DEFAULT_PAGE_HEIGHT,
      elements: composed.elements.slice(commonCount),
    },
  };
}
