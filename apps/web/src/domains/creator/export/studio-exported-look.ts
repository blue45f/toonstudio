import { createContext, useContext, useMemo } from "react";

import { studioPagePictureSource } from "../reader-preview/page-picture/studio-page-picture-source";
import { hideStudioDrafts } from "./studio-draft-export";
import { useStudioDraftExportChoice } from "./use-studio-draft-export";

import type { PageState } from "../project/page-state";
import type { StudioPagePictureSource } from "../reader-preview/page-picture/StudioPagePictureStage";
import type { ThumbPageLike } from "../studio-page-thumbs";
import type { StudioExportPreviewPageLike } from "./studio-export-composite-preview";

/** 내보내기 창이 페이지를 캔버스와 똑같이 보여 주는 데 드는 것. 편집기가 건넨다. */
export interface StudioExportedStage {
  /** 전체 페이지 공통 요소를 앞에 붙이고, 함께 쓰는 이미지의 주소를 푼 페이지를 준다. */
  readonly compose: (page: PageState) => PageState;
  /** 원고에서 고른 컷의 모양. */
  readonly theme: StudioPagePictureSource["theme"];
}

export const StudioExportedStageContext = createContext<StudioExportedStage | null>(null);

export interface StudioExportedLook {
  /** 공통 요소를 앞에 붙인 페이지. 밑그림을 빼기로 골랐으면 공통 요소의 밑그림까지 숨긴 것으로 적혀 있다. */
  readonly page: StudioExportPreviewPageLike;
  /** 그 가운데 페이지 자신의 요소 수. */
  readonly ownElementCount: number;
  readonly theme: StudioPagePictureSource["theme"];
}

/** `page`를 지금 내보내면 나갈 모습. */
export function useStudioExportedLook(page: StudioExportPreviewPageLike): StudioExportedLook {
  const stage = useContext(StudioExportedStageContext);
  const isLeavingDraftsOut = useStudioDraftExportChoice() === "exclude";
  return useMemo(() => {
    const own = page as unknown as PageState;
    const composed = stage ? stage.compose(own) : own;
    return {
      page: (isLeavingDraftsOut ? hideStudioDrafts(composed) : composed) as unknown as StudioExportPreviewPageLike,
      ownElementCount: page.elements.length,
      theme: stage?.theme ?? "soft",
    };
  }, [isLeavingDraftsOut, page, stage]);
}

/** 내보내기 창에 놓을 그림. `size`는 내보낼 페이지의 크기, `frameWidth`는 그림을 놓을 자리의 폭이다. */
export function studioExportedPictureSource(
  { page, ownElementCount, theme }: StudioExportedLook,
  { size, isTransparent, frameWidth }: { readonly size: { readonly width: number; readonly height: number }; readonly isTransparent: boolean; readonly frameWidth: number },
): StudioPagePictureSource {
  const sized = { ...page, bg: page.bg || "#ffffff", canvasW: size.width, canvasH: size.height } as ThumbPageLike;
  return { ...studioPagePictureSource(sized, ownElementCount, theme), use: "export", isTransparent, frameWidth };
}
