
import { studioPageCanvasWidth } from "./studio-page-canvas-size";
import {
  planStudioZoomToSelection,
  selectStudioFigmaDesignTargets,
  unionStudioSelectionBounds,
} from "../workspace/autolayout-selection-ux";
import { uid } from "../workspace/studio-id";
import { addVanishingPoint, defaultVanishingPointPosition } from "../studio-perspective-guide";
import {
  captureStudioView,
  fitStudioViewToViewport,
  fitStudioViewToWidth,
  planStudioViewRestore,
  planStudioViewRotationTransition,
  rotateStudioViewLeft,
  rotateStudioViewRight,
  type StudioViewRotation,
  type StudioViewSnapshot,
} from "../studio-view-controls";

import type { StudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import type { Tool } from "../workspace/editor-tool-model";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type { CvdMode } from "../color/StudioColorBlindPreview";
import type { StudioZoomGestureState } from "./studio-zoom-gesture-engine";
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from "react";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

/** 맞춤 줌 트윈(포인터로 시작했을 때만). 키보드·모션 감소·차분히는 즉시 정착한다. */
export const STUDIO_FIT_TWEEN_MS = 180;
let lastPointerAt = Number.NEGATIVE_INFINITY;
let lastKeyAt = Number.NEGATIVE_INFINITY;
let modalityTracked = false;

function trackInputModality(): void {
  if (modalityTracked || typeof window === "undefined") return;
  modalityTracked = true;
  window.addEventListener("pointerdown", () => { lastPointerAt = performance.now(); }, { capture: true, passive: true });
  window.addEventListener("keydown", () => { lastKeyAt = performance.now(); }, { capture: true, passive: true });
}

function viewMotionAllowed(host: Element): boolean {
  if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  if (host.closest('[data-studio-reduce-motion="true"]')) return false;
  return !document.querySelector('[data-site-experience="calm"]');
}

/** FLIP: 정착 후 새 크기가 잡히는 프레임(ResizeObserver, 칠하기 전)에 transform만 되감는다. 렌더 0, 휠·포인터면 즉시 끝. */
export function beginStudioFitTween(host: HTMLElement | null | undefined, wrap: HTMLElement | null): void {
  trackInputModality();
  const now = performance.now();
  if (!host || !wrap || typeof host.animate !== "function" || typeof ResizeObserver !== "function") return;
  if (!(lastPointerAt > lastKeyAt && now - lastPointerAt < 1500) || !viewMotionAllowed(host)) return;
  const before = host.getBoundingClientRect();
  if (!(before.width > 0)) return;
  const play = (after: DOMRect) => {
    const k = before.width / after.width, dx = before.left - after.left, dy = before.top - after.top;
    const easing = getComputedStyle(document.documentElement).getPropertyValue("--ease-out-expo").trim() || "cubic-bezier(0.16, 1, 0.3, 1)";
    const animation = host.animate([
      { transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${k})` },
      { transformOrigin: "0 0", transform: "none" },
    ], { duration: STUDIO_FIT_TWEEN_MS, easing });
    const stop = () => animation.cancel();
    const release = () => {
      wrap.removeEventListener("pointerdown", stop, true);
      wrap.removeEventListener("wheel", stop, true);
    };
    wrap.addEventListener("pointerdown", stop, { capture: true, once: true });
    wrap.addEventListener("wheel", stop, { capture: true, once: true, passive: true });
    animation.finished.then(release, release);
  };
  const observer = new ResizeObserver(() => {
    const after = host.getBoundingClientRect();
    if (!(after.width > 0) || Math.abs(before.width / after.width - 1) < 0.01) return;
    observer.disconnect();
    globalThis.clearTimeout(giveUp);
    play(after);
  });
  const giveUp = globalThis.setTimeout(() => observer.disconnect(), 600);
  observer.observe(host);
}

/**
 * 맞춤 계열(너비 맞춤·원고 전체 보기 ⌘0·화면 리셋·캔버스만 보기 진입)의 배율 상한.
 * 맞춤은 원고를 화면에 담는 동작이라 확대하지 않는다: 화면이 원고보다 넓으면 100%로 두고, 좁으면 줄인다.
 * 사용자가 직접 확대하는 경로(휠·핀치·+·선택 영역으로 확대)는 이 상한을 쓰지 않는다.
 */
export const STUDIO_FIT_MAXIMUM_SCALE = 1;

export interface StudioPageFitInput {
  /** `width`: 폭만 맞춘다(세로로 긴 웹툰 원고). `viewport`: 가로·세로 모두 화면 안에 담는다. */
  readonly kind: "width" | "viewport";
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly documentWidth: number;
  readonly documentHeight: number;
  readonly rotation?: number;
}

/** 맞춤 계열이 모두 지나는 배율 계산. 상한은 {@link STUDIO_FIT_MAXIMUM_SCALE}. */
export function resolveStudioPageFitScale(input: StudioPageFitInput): number {
  return input.kind === "width"
    ? fitStudioViewToWidth(input.viewportWidth, input.documentWidth, STUDIO_FIT_MAXIMUM_SCALE)
    : fitStudioViewToViewport(
        input.viewportWidth,
        input.viewportHeight,
        input.documentWidth,
        input.documentHeight,
        STUDIO_FIT_MAXIMUM_SCALE,
        input.rotation ?? 0,
      );
}

export interface UseStudioPageViewControlsOptions {
  readonly viewTransformSuppressed: boolean;
  readonly viewTransformSuppressedRef: MutableRefObject<boolean>;
  readonly zoomLockedRef: RefObject<boolean>;
  readonly wrapRef: RefObject<HTMLDivElement | null>;
  readonly isFullscreen: boolean;
  readonly maximized: boolean;
  readonly mobileImmersive: boolean;
  readonly canvasOnlyMode: boolean;
  readonly activePage: PageState;
  readonly scale: number;
  readonly setScale: (scale: number) => void;
  readonly zoom: number;
  readonly setZoom: (zoom: number) => void;
  readonly effScale: number;
  readonly canvasH: number;
  readonly canvasFlipH: boolean;
  readonly setCanvasFlipH: Dispatch<SetStateAction<boolean>>;
  readonly canvasRotation: StudioViewRotation;
  readonly setCanvasRotation: (rotation: StudioViewRotation) => void;
  readonly pendingCanvasRotationScrollRef: MutableRefObject<{ scrollLeft: number; scrollTop: number } | null>;
  readonly captureSuppressedViewRef: MutableRefObject<StudioViewSnapshot | null>;
  readonly savedStudioView: StudioViewSnapshot | null;
  readonly setSavedStudioView: (snapshot: StudioViewSnapshot | null) => void;
  readonly colorPreviewBeforeGrayscaleRef: MutableRefObject<CvdMode>;
  readonly setColorBlindPreview: Dispatch<SetStateAction<CvdMode>>;
  readonly announceDrawingShortcut: (text: string) => void;
  readonly currentStudioDrawingAssistDocument: () => {
    document: StudioDrawingAssistDocument;
    page: PageState;
  } | null;
  readonly commitStudioDrawingAssistDocument: (
    updater: (doc: StudioDrawingAssistDocument) => StudioDrawingAssistDocument,
  ) => boolean;
  readonly setTool: (tool: Tool) => void;
  readonly elements: El[];
  readonly marqueeIds: string[];
  readonly selected: El | null;
  readonly studioViewDocumentWidth: number;
  readonly zoomGestureRef?: RefObject<StudioZoomGestureState | null>;
  readonly zoomHostRef?: RefObject<HTMLDivElement | null>;
  readonly zoomSettleAnchorRef?: MutableRefObject<unknown>;
}

export function useStudioPageViewControls({
  viewTransformSuppressed,
  viewTransformSuppressedRef,
  zoomLockedRef,
  wrapRef,
  isFullscreen,
  maximized,
  mobileImmersive,
  canvasOnlyMode,
  activePage,
  scale,
  setScale,
  zoom,
  setZoom,
  effScale,
  canvasH,
  canvasFlipH,
  setCanvasFlipH,
  canvasRotation,
  setCanvasRotation,
  pendingCanvasRotationScrollRef,
  captureSuppressedViewRef,
  savedStudioView,
  setSavedStudioView,
  colorPreviewBeforeGrayscaleRef,
  setColorBlindPreview,
  announceDrawingShortcut,
  currentStudioDrawingAssistDocument,
  commitStudioDrawingAssistDocument,
  setTool,
  elements,
  marqueeIds,
  selected,
  studioViewDocumentWidth,
  zoomGestureRef,
  zoomHostRef,
  zoomSettleAnchorRef,
}: UseStudioPageViewControlsOptions) {
  const canvasW = studioPageCanvasWidth(activePage);
  trackInputModality();
  function fitCanvasToWidth() {
    if (viewTransformSuppressed || zoomLockedRef.current) return;
    const wrap = wrapRef.current;
    beginStudioFitTween(zoomHostRef?.current, wrap);
    if (wrap) {
      setScale(resolveStudioPageFitScale({
        kind: "width",
        viewportWidth: wrap.clientWidth,
        viewportHeight: wrap.clientHeight,
        documentWidth: studioViewDocumentWidth,
        documentHeight: canvasH,
      }));
    }
    setZoom(1);
  }

  function fitCanvasToViewport() {
    if (viewTransformSuppressed || zoomLockedRef.current) return;
    const wrap = wrapRef.current;
    beginStudioFitTween(zoomHostRef?.current, wrap);
    if (wrap) {
      setScale(resolveStudioPageFitScale({
        kind: "viewport",
        viewportWidth: wrap.clientWidth,
        viewportHeight: wrap.clientHeight,
        documentWidth: canvasW,
        documentHeight: canvasH,
        rotation: canvasRotation,
      }));
      wrap.scrollLeft = 0;
      wrap.scrollTop = 0;
    }
    setZoom(1);
    announceDrawingShortcut("캔버스 전체를 화면에 맞췄어요");
  }
  function preserveStudioViewBeforeCapture() {
    if (viewTransformSuppressed || captureSuppressedViewRef.current) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    captureSuppressedViewRef.current = captureStudioView({
      pageId: activePage.id,
      scale,
      zoom,
      scrollLeft: wrap.scrollLeft,
      scrollTop: wrap.scrollTop,
      viewportWidth: wrap.clientWidth,
      viewportHeight: wrap.clientHeight,
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      canvasFlipH,
      canvasRotation,
    });
    viewTransformSuppressedRef.current = true;
  }

  function resetView() {
    if (viewTransformSuppressed || zoomLockedRef.current) return;
    const wrap = wrapRef.current;
    if (wrap) {
      setScale(resolveStudioPageFitScale({
        kind: "width",
        viewportWidth: wrap.clientWidth,
        viewportHeight: wrap.clientHeight,
        documentWidth: canvasW,
        documentHeight: canvasH,
      }));
      wrap.scrollLeft = 0;
      wrap.scrollTop = 0;
    }
    setZoom(1);
    setCanvasFlipH(false);
    pendingCanvasRotationScrollRef.current = null;
    setCanvasRotation(0);
  }

  function setActualPixelView() {
    if (viewTransformSuppressed || zoomLockedRef.current) return;
    beginStudioFitTween(zoomHostRef?.current, wrapRef.current);
    setScale(1);
    setZoom(1);
  }

  function toggleHorizontalCanvasView() {
    if (viewTransformSuppressed) return;
    setCanvasFlipH((current) => {
      const next = !current;
      announceDrawingShortcut(next
        ? translateBilingualPair("studio.shortcutNotice", "캔버스 좌우 반전", "View flipped")
        : translateBilingualPair("studio.shortcutNotice", "캔버스 반전 해제", "View flip off"));
      return next;
    });
  }

  function setCanvasViewRotationPreservingCenter(next: StudioViewRotation) {
    if (viewTransformSuppressed) return;
    if (next === canvasRotation) {
      pendingCanvasRotationScrollRef.current = null;
      return;
    }
    const wrap = wrapRef.current;
    pendingCanvasRotationScrollRef.current = wrap
      ? planStudioViewRotationTransition({
          documentWidth: canvasW,
          documentHeight: canvasH,
          canvasFlipH,
          canvasRotation,
          nextCanvasRotation: next,
          scale: effScale,
          scrollLeft: wrap.scrollLeft,
          scrollTop: wrap.scrollTop,
          viewportWidth: wrap.clientWidth,
          viewportHeight: wrap.clientHeight,
        })
      : null;
    setCanvasRotation(next);
  }

  function rotateCanvasView(direction: "left" | "right") {
    const next = direction === "left"
      ? rotateStudioViewLeft(canvasRotation)
      : rotateStudioViewRight(canvasRotation);
    setCanvasViewRotationPreservingCenter(next);
    announceDrawingShortcut(`캔버스 ${direction === "left" ? "왼쪽" : "오른쪽"} 회전 · ${next}°`);
  }

  function resetCanvasViewRotation() {
    setCanvasViewRotationPreservingCenter(0);
    announceDrawingShortcut("보기 회전 초기화");
  }

  function toggleGrayscaleView() {
    setColorBlindPreview((current) => {
      const next = current === "grayscale"
        ? colorPreviewBeforeGrayscaleRef.current
        : "grayscale";
      announceDrawingShortcut(next === "grayscale" ? "흑백 보기" : "흑백 보기 해제");
      return next;
    });
  }

  function saveCurrentStudioView() {
    if (viewTransformSuppressed) return;
    const wrap = wrapRef.current;
    if (!wrap) {
      announceDrawingShortcut("현재 보기를 저장할 수 없어요");
      return;
    }
    setSavedStudioView(captureStudioView({
      pageId: activePage.id,
      scale,
      zoom,
      scrollLeft: wrap.scrollLeft,
      scrollTop: wrap.scrollTop,
      viewportWidth: wrap.clientWidth,
      viewportHeight: wrap.clientHeight,
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      canvasFlipH,
      canvasRotation,
    }));
    announceDrawingShortcut("현재 보기 저장");
  }

  function restoreSavedStudioView() {
    if (viewTransformSuppressed || zoomLockedRef.current) return;
    const wrap = wrapRef.current;
    if (!savedStudioView || !wrap) {
      announceDrawingShortcut("저장된 보기가 없어요");
      return;
    }
    const initialPlan = planStudioViewRestore({
      snapshot: savedStudioView,
      pageId: activePage.id,
      viewportWidth: wrap.clientWidth,
      viewportHeight: wrap.clientHeight,
      canvasWidth: canvasW,
      canvasHeight: canvasH,
    });
    if (!initialPlan) {
      announceDrawingShortcut("이 페이지에 저장된 보기가 없어요");
      return;
    }

    setScale(initialPlan.scale);
    setZoom(initialPlan.zoom);
    setCanvasFlipH(initialPlan.canvasFlipH);
    setCanvasRotation(initialPlan.canvasRotation);
    const restoreScroll = () => {
      const currentWrap = wrapRef.current;
      if (!currentWrap) return;
      const plan = planStudioViewRestore({
        snapshot: savedStudioView,
        pageId: activePage.id,
        viewportWidth: currentWrap.clientWidth,
        viewportHeight: currentWrap.clientHeight,
        canvasWidth: canvasW,
        canvasHeight: canvasH,
      });
      if (!plan) return;
      currentWrap.scrollLeft = plan.scrollLeft;
      currentWrap.scrollTop = plan.scrollTop;
    };
    if (typeof globalThis.requestAnimationFrame === "function") {
      globalThis.requestAnimationFrame(restoreScroll);
    } else {
      restoreScroll();
    }
    announceDrawingShortcut("보기 복원");
  }

  function togglePerspectiveGuideView() {
    const current = currentStudioDrawingAssistDocument();
    if (!current) return;
    const active = !current.document.perspective.active;
    const committed = commitStudioDrawingAssistDocument((document) => {
      let points = document.perspective.points;
      if (active && points.length === 0) {
        const position = defaultVanishingPointPosition(points, studioPageCanvasWidth(current.page), current.page.canvasH);
        points = addVanishingPoint(points, { id: uid(), x: position.x, y: position.y });
      }
      return {
        ...document,
        perspective: { ...document.perspective, active, points },
        isometric: active ? { ...document.isometric, active: false } : document.isometric,
      };
    });
    if (!committed) return;
    if (active) setTool("draw");
    announceDrawingShortcut(active ? "원근 도우미 표시" : "원근 도우미 숨김");
  }

  function zoomToSelection() {
    if (viewTransformSuppressed || zoomLockedRef.current) return;
    const selectedEls = selectStudioFigmaDesignTargets(elements, marqueeIds, selected);
    if (selectedEls.length === 0) {
      announceDrawingShortcut("확대할 요소를 먼저 선택하세요");
      return;
    }
    const bounds = unionStudioSelectionBounds(selectedEls);
    const wrap = wrapRef.current;
    if (!bounds || !wrap) return;
    const maximumScale = isFullscreen || maximized || mobileImmersive || canvasOnlyMode ? 4 : 2.5;
    const plan = planStudioZoomToSelection({
      bounds,
      viewportWidth: wrap.clientWidth,
      viewportHeight: wrap.clientHeight,
      documentWidth: canvasW,
      documentHeight: canvasH,
      canvasFlipH,
      canvasRotation,
      maxScale: maximumScale,
      minScale: 0.15,
    });
    if (!plan) return;
    const pendingZoomGesture = zoomGestureRef?.current;
    if (pendingZoomGesture) {
      zoomGestureRef.current = null;
      if (pendingZoomGesture.raf) globalThis.cancelAnimationFrame(pendingZoomGesture.raf);
      if (pendingZoomGesture.settleTimer) globalThis.clearTimeout(pendingZoomGesture.settleTimer);
      if (zoomSettleAnchorRef) zoomSettleAnchorRef.current = null;
      const zoomHost = zoomHostRef?.current;
      if (zoomHost) {
        zoomHost.style.transform = "";
        zoomHost.style.willChange = "";
      }
    }
    setScale(plan.scale);
    setZoom(1);
    requestAnimationFrame(() => {
      const host = wrapRef.current;
      if (!host) return;
      host.scrollLeft = plan.scrollLeft;
      host.scrollTop = plan.scrollTop;
    });
    announceDrawingShortcut("선택 영역으로 확대 · ⇧F");
  }

  return {
    fitCanvasToViewport,
    fitCanvasToWidth,
    preserveStudioViewBeforeCapture,
    resetView,
    setActualPixelView,
    toggleHorizontalCanvasView,
    setCanvasViewRotationPreservingCenter,
    rotateCanvasView,
    resetCanvasViewRotation,
    toggleGrayscaleView,
    saveCurrentStudioView,
    restoreSavedStudioView,
    togglePerspectiveGuideView,
    zoomToSelection,
  };
}
