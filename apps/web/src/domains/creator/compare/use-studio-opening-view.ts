import { useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { normalizePageGrade, pageGradeToCssFilter } from "../project/page-grade";
import { normalizeAnimationTimelineDoc } from "../timeline/anim-tracks";
import { composeThumbPage } from "../workspace/master-page";
import { getStudioOpenedDocument, markStudioOpeningShown, setStudioOpeningCompare, useStudioOpeningCompare, type StudioOpeningCompare } from "./studio-opening-compare";

import type { StudioCanvasViewportProps } from "../canvas/StudioCanvasViewportTypes";
import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { DocumentMaster } from "../workspace/master-page";

/** `same`: 열었을 때와 같은 페이지, `added`: 원고를 연 뒤에 만든 페이지. */
export type StudioOpeningStatus = "changed" | "same" | "added";

export interface StudioOpeningView {
  readonly compare: StudioOpeningCompare;
  readonly status: StudioOpeningStatus;
  /** 캔버스가 지금 원고 대신 그릴 것. 지금 원고를 그릴 때는 null. */
  readonly canvas: Partial<StudioCanvasViewportProps> | null;
}

/** 페이지 하나를 보기만 하는 캔버스 재료로 바꾼다. 고른 것과 고치는 중이던 미리보기는 지금 원고의 것이라 뺀다. */
export function studioOpeningCanvas(page: PageState): Partial<StudioCanvasViewportProps> {
  const grade = normalizePageGrade(page.grade);
  return {
    activePage: page,
    bg: page.bg,
    bgGrad: page.bgGrad,
    canvasH: page.canvasH,
    elements: page.elements,
    elementById: new Map(page.elements.map((element) => [element.id, element])),
    groups: page.groups ?? [],
    animTimeline: normalizeAnimationTimelineDoc(page.animTimeline),
    pageGrade: grade,
    pageGradeCss: pageGradeToCssFilter(grade),
    masterRenderEls: [],
    studioWorkAssetRenderProjection: { elements: page.elements, placeholders: [] },
    studioWorkAssetRenderPlaceholders: [],
    studioLiveGesturePreviewAuthoritativeElementIds: page.elements.map(({ id }) => id),
    selected: null,
    selectedId: null,
    marqueeIds: [],
    activeGroupId: null,
    sharedGutters: [],
    studioCanvasCommentPins: [],
    advancedFillPreview: null,
    studioFilterPageComposite: null,
    studioFilterPreview: null,
    studioBlendPreview: null,
    canvasInteractionBlocked: true,
  };
}

/** 화면을 옮기는 스페이스와 혼자 눌린 보조 키는 고치는 키가 아니다. 비교 막대에서는 막대를 쓰는 키도 그렇다. */
const VIEW_KEYS = new Set([" ", "Shift", "Control", "Alt", "Meta"]);
const BAR_KEYS = new Set([...VIEW_KEYS, "Enter", "Tab", "Escape"]);
const BAR = "[data-studio-opening-compare]";
const isInside = (target: EventTarget | null, selector: string) => target instanceof Element && target.closest(selector) !== null;

/**
 * 원고를 열었을 때의 모습과 지금을 번갈아 본다. 원고는 그대로 두고 캔버스가 그리는 페이지만 바꾼다.
 * 고치거나 비교 막대와 캔버스 밖을 누르면 지금 모습으로 돌아온다. 보이지 않는 원고를 고치지 않게 하기 위해서다.
 */
export function useStudioOpeningView({ pages, activePage, master, suspended, project }: {
  readonly pages: readonly PageState[];
  readonly activePage: PageState;
  readonly master: DocumentMaster<El>;
  /** 내보내기와 저장처럼 캔버스를 찍는 동안에는 지금 원고를 그린다. */
  readonly suspended: boolean;
  /** 공동 작업 소재의 주소를 그릴 수 있는 주소로 바꾼다. */
  readonly project: (page: PageState) => PageState;
}): StudioOpeningView {
  const compare = useStudioOpeningCompare();
  const opened = compare === "off" ? null : getStudioOpenedDocument();
  const before = opened?.pages.find(({ id }) => id === activePage.id) ?? null;
  // 공통 요소 편집은 페이지의 되돌리기 기록을 바꾸지 않는다. 실제로 합성되는 공통 요소도 비교한다.
  const sameMaster = activePage.hideMaster || master.elements === opened?.master.elements
    || (master.elements.length === 0 && opened?.master.elements.length === 0);
  const status: StudioOpeningStatus = before === null ? "added" : before === activePage && sameMaster ? "same" : "changed";
  const showing = compare === "opening" && !suspended;
  const canvas = useMemo(
    // 그때의 공통 요소를 미리 합쳐 두고, 지금의 공통 요소는 겹치지 않게 숨긴다.
    () => showing && opened && before ? studioOpeningCanvas(project({ ...composeThumbPage(opened.master, before), hideMaster: true })) : null,
    [showing, opened, before, project],
  );
  const hasCanvas = canvas !== null;
  useLayoutEffect(() => {
    markStudioOpeningShown(hasCanvas);
    return () => markStudioOpeningShown(false);
  }, [hasCanvas]);

  const seenDocument = useRef({ pages, master });
  useEffect(() => {
    const edited = seenDocument.current.pages !== pages || seenDocument.current.master !== master;
    seenDocument.current = { pages, master };
    if (edited && compare === "opening") setStudioOpeningCompare("now");
  }, [pages, master, compare]);

  useEffect(() => {
    if (compare !== "opening") return;
    const onPointerDown = (event: PointerEvent) => {
      if (!isInside(event.target, `${BAR}, #studio-canvas-workspace`)) setStudioOpeningCompare("now");
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(isInside(event.target, BAR) ? BAR_KEYS : VIEW_KEYS).has(event.key)) setStudioOpeningCompare("now");
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [compare]);

  return { compare, status, canvas };
}
