import { useContext, useEffect, useId, useMemo, useState, useSyncExternalStore, type RefObject } from "react";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { StudioDocumentLayoutContext } from "../../studio-router/studio-document-layout-context";
import { StudioDocumentRuntimeContext } from "../../studio-router/studio-document-runtime-context";

import { studioPagePictureShelf, type StudioPagePicture } from "./studio-page-picture-shelf";

import type { StudioPagePictureSource } from "./StudioPagePictureStage";

/** 스크롤할 때 그림이 이미 있도록 한 화면 앞까지 미리 그린다. */
const LOOKAHEAD = "100% 0px";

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

/**
 * `box`가 화면에 가까이 오면 페이지를 캔버스와 똑같이 그려 달라고 하고, 지금 보여 줄 그림을 준다.
 *
 * `box`는 처음부터 끝까지 같은 요소여야 한다. `isPaused`인 동안에는 새로 그리지 않는다.
 */
export function useStudioPagePicture(box: RefObject<HTMLElement | null>, source: StudioPagePictureSource, isPaused = false): {
  readonly picture: StudioPagePicture;
  /** 지금 그리고 있거나 곧 그린다. */
  readonly isDrawing: boolean;
} {
  const isWanted = useIsNear(box) && !isPaused;
  const layout = useContext(StudioDocumentLayoutContext);
  const runtime = useContext(StudioDocumentRuntimeContext);
  const userId = useSession().data?.user.id ?? null;
  const localId = useId();
  const authority = layout
    ? JSON.stringify(["document", userId, layout.documentKey, runtime?.instanceId ?? null])
    : JSON.stringify(["instance", userId, localId]);
  const scopedSource = useMemo(() => ({ ...source, authority }), [source, authority]);
  const read = () => studioPagePictureShelf.read(scopedSource);
  const picture = useSyncExternalStore(studioPagePictureShelf.subscribe, read, read);
  useEffect(() => {
    if (!isWanted) return;
    return studioPagePictureShelf.want({ source: scopedSource, distance: () => distanceFromMiddle(box.current) });
  }, [box, isWanted, scopedSource]);
  return { picture, isDrawing: isWanted && picture.status === "waiting" };
}
