/**
 * 독자에게 보일 모습을 살피는 미리보기의 페이지 한 장.
 *
 * 가까이 오면 캔버스와 같은 그림을 그려 넣는다. 그동안에는 목록에서 쓰는 간단한 그림을 보여 주고, 지금 보이는 것이 독자가 볼 것과
 * 다를 수 있을 때만 그렇다고 적는다. 색보정은 캔버스처럼 그림 위에 얹는다.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement, type RefObject } from "react";

import { visibleStudioDraftIds } from "../../export/studio-draft-export";
import { normalizePageGrade, pageGradeToCssFilter, vignetteCss, type PageGrade } from "../../project/page-grade";
import { StudioPageThumbnail } from "../../StudioPageThumbnails";

import { studioPagePictureShelf } from "./studio-page-picture-shelf";

import type { PageState } from "../../project/page-state";
import type { ThumbPageLike } from "../../studio-page-thumbs";
import type { StudioPagePictureSource } from "./StudioPagePictureStage";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 스크롤할 때 그림이 이미 있도록 한 화면 앞까지 미리 그린다. */
const LOOKAHEAD = "100% 0px";
const DEFAULT_PAGE_HEIGHT = 1080;

function scrollerOf(element: Element): Element | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/u.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}

function distanceFromMiddle(element: Element | null): number {
  if (!element) return Number.POSITIVE_INFINITY;
  const view = scrollerOf(element)?.getBoundingClientRect() ?? { top: 0, height: window.innerHeight };
  const { top, height } = element.getBoundingClientRect();
  // 화면에 걸친 페이지는 길이와 상관없이 먼저다.
  const middle = view.top + view.height / 2;
  return Math.max(0, top - middle, middle - (top + height));
}

/** 가까운지 알 수 없는 환경에서는 그리지 않는다. 모든 페이지를 한꺼번에 그리게 되기 때문이다. */
function useIsNear(box: RefObject<HTMLElement | null>): boolean {
  const [isNear, setIsNear] = useState(false);
  useEffect(() => {
    const element = box.current;
    if (!element || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver((entries) => setIsNear(entries.at(-1)?.isIntersecting ?? false), {
      root: scrollerOf(element), rootMargin: LOOKAHEAD,
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [box]);
  return isNear;
}

/** 미리보기는 공통 요소를 앞에 붙인 페이지를 받는다. 캔버스처럼 페이지 아래에 따로 깔도록 다시 나눈다. */
function pictureSource(page: ThumbPageLike, ownElementCount: number, theme: StudioPagePictureSource["theme"]): StudioPagePictureSource {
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
  const isNear = useIsNear(box);
  const [source, setSource] = useState(() => pictureSource(page, ownElementCount, theme));
  const [given, setGiven] = useState({ page, ownElementCount, theme });
  if (given.page !== page || given.ownElementCount !== ownElementCount || given.theme !== theme) {
    setGiven({ page, ownElementCount, theme });
    setSource(pictureSource(page, ownElementCount, theme));
  }
  const read = () => studioPagePictureShelf.read(source);
  const picture = useSyncExternalStore(studioPagePictureShelf.subscribe, read, read);
  useEffect(() => {
    if (!isNear) return;
    return studioPagePictureShelf.want({ source, distance: () => distanceFromMiddle(box.current) });
  }, [isNear, source]);

  const grade = normalizePageGrade(page.grade as Partial<PageGrade> | undefined);
  const note = picture.status === "failed"
    ? bt("똑같이 그리지 못해 간단한 그림으로 보여 드려요. 글과 말풍선은 원고에서 확인하세요.", "This page couldn't be drawn exactly, so it's simplified. Check text and balloons on the canvas.")
    : picture.status === "waiting"
      ? isNear && (picture.url ? bt("바뀐 내용을 그리는 중이에요", "Drawing your changes") : bt("원고와 똑같이 그리는 중이에요", "Drawing it exactly like the canvas"))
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
      {note ? (
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 z-20 max-w-[calc(100%-0.75rem)] rounded bg-scrim/70 px-1.5 py-0.5 text-xs font-semibold leading-4 text-on-scrim [word-break:keep-all]">
          {note}
        </span>
      ) : null}
    </div>
  );
}
