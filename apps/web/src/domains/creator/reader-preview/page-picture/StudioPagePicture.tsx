/**
 * 독자에게 보일 모습을 살피는 미리보기의 페이지 한 장.
 *
 * 가까이 오면 캔버스와 같은 그림을 그려 넣는다. 그동안에는 목록에서 쓰는 간단한 그림을 보여 주고, 지금 보이는 것이 독자가 볼 것과
 * 다를 수 있을 때만 그렇다고 적는다. 색보정은 캔버스처럼 그림 위에 얹는다.
 */
import { useRef, useState, type ReactElement } from "react";

import { visibleStudioDraftIds } from "../../export/studio-draft-export";
import { normalizePageGrade, pageGradeToCssFilter, vignetteCss, type PageGrade } from "../../project/page-grade";
import { StudioPageThumbnail } from "../../StudioPageThumbnails";

import { studioPagePictureSource } from "./studio-page-picture-source";
import { StudioPagePictureNote } from "./StudioPagePictureNote";
import { useStudioPagePicture } from "./use-studio-page-picture";

import type { PageState } from "../../project/page-state";
import type { ThumbPageLike } from "../../studio-page-thumbs";
import type { StudioPagePictureSource } from "./StudioPagePictureStage";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const isMoving = (page: ThumbPageLike) => (page as PageState).elements.some((el) =>
  el.type === "image" && !el.hidden && (el.isAnimatedGif || (el.frames?.length ?? 0) > 1));

export interface StudioPagePictureProps {
  /** 공통 요소를 합친 페이지. */
  readonly page: ThumbPageLike;
  /** 그 가운데 페이지 자신의 요소 수. 없으면 모두 페이지의 것으로 본다. */
  readonly ownElementCount?: number;
  readonly theme?: StudioPagePictureSource["theme"];
  readonly className?: string;
}

export function StudioPagePicture({ page, ownElementCount = page.elements.length, theme = "soft", className }: StudioPagePictureProps): ReactElement {
  const bt = useBilingual("studio.pagePicture");
  const box = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState(() => studioPagePictureSource(page, ownElementCount, theme));
  const [given, setGiven] = useState({ page, ownElementCount, theme });
  if (given.page !== page || given.ownElementCount !== ownElementCount || given.theme !== theme) {
    setGiven({ page, ownElementCount, theme });
    setSource(studioPagePictureSource(page, ownElementCount, theme));
  }
  const { picture, isDrawing } = useStudioPagePicture(box, source);

  const grade = normalizePageGrade(page.grade as Partial<PageGrade> | undefined);
  const note = picture.status === "failed"
    ? bt("똑같이 그리지 못해 간단한 그림으로 보여 드려요. 글과 말풍선은 원고에서 확인하세요.", "This page couldn't be drawn exactly, so it's simplified. Check text and balloons on the canvas.")
    : picture.status === "waiting"
      ? isDrawing && (picture.url ? bt("바뀐 내용을 그리는 중이에요", "Drawing your changes") : bt("원고와 똑같이 그리는 중이에요", "Drawing it exactly like the canvas"))
      : picture.missingImages > 0
        ? formatI18nTemplate(bt(
            "그림 {count}개를 받지 못해 빼고 그렸어요. 다시 열면 한 번 더 받아 볼게요.",
            "Images that couldn't be loaded and were left out: {count}. Reopen the preview to try again.",
          ), { count: picture.missingImages })
        : isMoving(page)
          ? bt("움직이는 그림은 한 장면만 보여요", "Moving images show a single frame")
          : visibleStudioDraftIds(page as PageState).length > 0
            && bt("보이는 밑그림도 함께 나와요. 게시할 때 뺄 수 있어요.", "Visible drafts show here too. You can leave them out when you publish.");
  return (
    <div ref={box} data-page-picture={picture.status} className={cn("relative overflow-hidden", className)}>
      {picture.url ? (
        <>
          <img
            src={picture.url}
            alt=""
            decoding="async"
            draggable={false}
            className="block h-full w-full"
            style={{ filter: pageGradeToCssFilter(grade) || undefined }}
          />
          {grade.vignette > 0 ? (
            <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: vignetteCss(grade.vignette) }} />
          ) : null}
        </>
      ) : (
        <StudioPageThumbnail page={page} className="h-full w-full rounded-none border-0" />
      )}
      {note ? <StudioPagePictureNote>{note}</StudioPagePictureNote> : null}
    </div>
  );
}
