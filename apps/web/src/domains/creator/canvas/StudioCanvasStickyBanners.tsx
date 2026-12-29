import { Ban, ImagePlus, Lock, MessageSquare } from "lucide-react";
import {
  Fragment,
  Suspense,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";

import { StudioLiveCollaborationQuickControlsGate } from "../live/StudioLiveCollaborationQuickControlsGate";
import { StudioOfflineOwnerPreview } from "../offline/StudioOfflineOwnerPreview";
import { creatorWorkHref } from "../publishing/showcase-links";
import { StudioLivePresenceDockConnected } from "../studio-page-lazy-ui";
import { adoptMissingPage } from "../workspace/pages";
import { StudioChromePortal } from "../studio-shell/StudioDocumentChromeSlot";
import {
  stepStudioViewZoom,
  type StudioViewRotation,
} from "../studio-view-controls";
import {
  deriveStudioViewBaseScale,
  resolveStudioViewMagnificationBounds,
  studioUserZoomForMagnification,
} from "../workspace/view-workspace";
import { StudioViewToolsHud } from "../workspace/view-tools-hud-loader";

import { studioCanvasDropRejectHint } from "./studio-canvas-drop-feedback";
import { localizeText } from "./studio-canvas-viewport-primitives";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { StudioCanvasCollaborationDisclosure } from "./StudioCanvasCollaborationDisclosure";

import "../status-i18n/studio-brush-canvas-status-i18n-core";

import type { Tool } from "../workspace/editor-tool-model";
import type { PageState } from "../project/page-state";
import type { NavigateFunction } from "react-router-dom";

/**
 * Sticky banners that ride above the scrolling canvas viewport: the asset-drop indicator and hint,
 * the live-presence dock, the optional view-tools HUD host, the comment-pin placement banner, and
 * the hydration / collaboration-unavailable placeholder.
 *
 * A plain factory rather than a component: these are positional children of the scroll viewport and
 * every value they read stays owned by the viewport, so nothing here holds state or effects.
 */
export interface StudioCanvasStickyBannersContext {
  readonly activeLayerId?: string | null;
  readonly activePage: PageState;
  readonly canvasFlipH: boolean;
  readonly canvasRotation: StudioViewRotation;
  readonly closeViewToolWithFocus: (options?: {
    preferCanvas?: boolean;
  }) => void;
  readonly collaborationDocumentUnavailable: boolean;
  readonly commentPinArmed: boolean;
  readonly commitPages: (
    nextPages: PageState[],
    options?: { bypassReviewLock?: boolean }
  ) => boolean;
  readonly dismissQuickStart: () => void;
  readonly effScale: number;
  readonly fitCanvasToViewport?: () => void;
  readonly fitCanvasToWidth: () => void;
  readonly followingStudioSessionId: string | null;
  readonly navigate: NavigateFunction;
  readonly mobileImmersive?: boolean;
  readonly pages: PageState[];
  readonly remixId: string | null;
  readonly resetView: () => void;
  readonly rotateCanvasView: (direction: "left" | "right") => void;
  readonly selectionCount?: number;
  readonly setActualPixelView: () => void;
  readonly setCurrentPageId: (value: SetStateAction<string>) => boolean;
  readonly setFollowingStudioSessionId: Dispatch<
    SetStateAction<string | null>
  >;
  readonly setSelectedId: Dispatch<SetStateAction<string | null>>;
  readonly setTeamPanelOpen: Dispatch<SetStateAction<boolean>>;
  readonly setTool: Dispatch<SetStateAction<Tool>>;
  readonly setZoom: Dispatch<SetStateAction<number>>;
  readonly inputNoticeId?: string;
  readonly sourceHydrationPending: boolean;
  readonly stopStudioCommentPlacementSession: () => void;
  readonly studioCrdtOperationSyncReady: boolean;
  readonly t: (key: string) => string;
  readonly toggleHorizontalCanvasView: () => void;
  readonly viewTool: "zoom" | "rotate" | null;
  readonly viewportRef?: RefObject<HTMLDivElement | null>;
  readonly workHydrationFailed: boolean;
  readonly workHydrationError?: string | null;
  readonly onRetrySourceHydration?: () => void;
  readonly workHydrationUnsupportedFormat: boolean;
  readonly workId: string | null;
  readonly zoom: number;
  readonly zoomToSelection?: () => void;
}

export function renderStudioCanvasStickyBanners({
  activeLayerId = null,
  activePage,
  canvasFlipH,
  canvasRotation,
  closeViewToolWithFocus,
  collaborationDocumentUnavailable,
  commentPinArmed,
  commitPages,
  dismissQuickStart,
  effScale,
  fitCanvasToWidth,
  fitCanvasToViewport = fitCanvasToWidth,
  followingStudioSessionId,
  mobileImmersive = false,
  navigate,
  pages,
  remixId,
  resetView,
  rotateCanvasView,
  selectionCount = 0,
  setActualPixelView,
  setCurrentPageId,
  setFollowingStudioSessionId,
  setSelectedId,
  setTeamPanelOpen,
  setTool,
  setZoom,
  sourceHydrationPending, inputNoticeId,
  stopStudioCommentPlacementSession,
  studioCrdtOperationSyncReady,
  t,
  toggleHorizontalCanvasView,
  viewTool,
  viewportRef,
  workHydrationFailed,
  workHydrationError,
  onRetrySourceHydration,
  workHydrationUnsupportedFormat,
  workId,
  zoom,
  zoomToSelection,
}: StudioCanvasStickyBannersContext): ReactNode {
  const openTeam = () => {
    dismissQuickStart();
    setTeamPanelOpen(true);
  };
  const toggleFollow = (sessionId: string) => {
    setFollowingStudioSessionId((current) =>
      current === sessionId ? null : sessionId
    );
  };
  const viewBaseScale = deriveStudioViewBaseScale(effScale, zoom);
  const magnificationBounds =
    resolveStudioViewMagnificationBounds(viewBaseScale);

  function renderSourceNotice(notice: ReactNode) {
    if (!sourceHydrationPending || !workId || remixId || workHydrationUnsupportedFormat) return notice;
    return (
      <StudioOfflineOwnerPreview workId={workId} noticeId={inputNoticeId} onReconnect={onRetrySourceHydration}>
        {notice}
      </StudioOfflineOwnerPreview>
    );
  }

  return (
    <Fragment>
      <div
        data-studio-asset-drop-indicator
        aria-hidden
        className="pointer-events-none absolute z-[46] size-12 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-accent bg-accent/10 opacity-0 transition-opacity group-data-[studio-asset-drop-active=true]/asset-drop:opacity-100"
        style={{
          left: "var(--studio-asset-drop-x, -9999px)",
          top: "var(--studio-asset-drop-y, -9999px)",
        }}
      >
        <span className="absolute inset-1 rounded-full border border-dashed border-accent/80" />
      </div>
      <div
        aria-hidden
        className="pointer-events-none sticky top-3 z-[47] flex h-0 justify-center px-3 opacity-0 transition-opacity group-data-[studio-asset-drop-active=true]/asset-drop:opacity-100"
      >
        <div className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-accent/60 bg-panel px-3 text-xs font-bold text-fg shadow-lg">
          <ImagePlus size={14} className="text-accent" aria-hidden />
          {localizeText(
            t,
            "놓는 위치에 정확히 배치",
            "studio.canvas.dropPlaceHint"
          )}
          <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-xs text-accent">
            {localizeText(t, "복사", "studio.canvas.copyBadge")}
          </span>
        </div>
      </div>
      {/* 놓을 수 없는 파일을 끌고 들어오면 놓기 전에 이유와 실제 지원 형식을 보인다(데이터셋 전환이라 렌더 0). */}
      <div
        aria-hidden
        data-studio-asset-drop-reject-hint
        className="pointer-events-none sticky top-3 z-[47] hidden h-0 items-start justify-center px-3 group-data-[studio-asset-drop-active=reject]/asset-drop:flex"
      >
        <p className="inline-flex max-w-[min(34rem,100%)] items-start gap-2 rounded-xl border border-warning/60 bg-panel px-3 py-2 text-xs font-semibold leading-snug text-fg shadow-lg [word-break:keep-all]">
          <Ban size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden />
          {studioCanvasDropRejectHint()}
        </p>
      </div>
      {/*
        The immersive mobile shell floats the document menubar over a canvas that starts at y=0, so
        `top-2` puts this band inside the menubar's own row and its buttons win elementFromPoint over
        내보내기 옵션 / 프로젝트 센터 / 초안 저장. Clear the floating pill (55px tall) on that shell only;
        the windowed shell already starts the canvas below the chrome.
      */}
      <div
        data-studio-floating-controls
        className='pointer-events-none sticky top-2 z-[56] h-0 [[data-studio-mobile-immersive="true"]_&]:top-16'
      >
        <div className="flex flex-col gap-2">
          <StudioCanvasCollaborationDisclosure mobileImmersive={mobileImmersive} following={followingStudioSessionId !== null} onOpenTeam={openTeam}>
          <div
            data-studio-presence-controls
            className="flex items-start justify-end gap-1.5 pr-2"
          >
            <StudioLiveCollaborationQuickControlsGate
              followingSessionId={followingStudioSessionId}
              onOpenTeam={openTeam}
              onToggleFollow={toggleFollow}
            />
            <Suspense fallback={null}>
              <StudioLivePresenceDockConnected
                syncStatusSurface="save-center"
                operationSyncReady={studioCrdtOperationSyncReady}
                followingSessionId={followingStudioSessionId}
                activePageId={activePage.id}
                activeLayerId={activeLayerId}
                zoom={zoom}
                viewportRef={viewportRef}
                applyFollowViewport={(vp) => {
                  setZoom(vp.zoom);
                  const el = viewportRef?.current;
                  if (el) {
                    el.scrollTop = vp.scrollTop;
                    el.scrollLeft = vp.panX;
                  }
                }}
                onOpenTeam={openTeam}
                onToggleFollow={toggleFollow}
                onFollowPage={(pageId) => {
                  if (pageId === activePage.id) return;
                  if (!pages.some((page) => page.id === pageId)) {
                    const nextPages = adoptMissingPage(
                      pages,
                      pageId,
                      activePage.canvasH || 1080
                    );
                    if (nextPages === pages || !commitPages(nextPages)) return;
                  }
                  if (!setCurrentPageId(pageId)) return;
                  setSelectedId(null);
                  setTool("select");
                }}
              />
            </Suspense>
          </div>
          </StudioCanvasCollaborationDisclosure>
          {viewTool ? (
            <StudioChromePortal targetId="studio-project-view-tools-slot">
              <div className="pointer-events-none flex items-start justify-center px-2">
                <Suspense fallback={null}>
                  <StudioViewToolsHud
                    className="!relative !left-auto !top-auto !max-w-full !translate-x-0"
                    mode={viewTool}
                    magnification={effScale}
                    minMagnification={magnificationBounds.min}
                    maxMagnification={magnificationBounds.max}
                    canZoomIn={stepStudioViewZoom(zoom, 1) !== zoom}
                    canZoomOut={stepStudioViewZoom(zoom, -1) !== zoom}
                    rotation={canvasRotation}
                    flipped={canvasFlipH}
                    selectionCount={selectionCount}
                    onZoomIn={() =>
                      setZoom((current) => stepStudioViewZoom(current, 1))
                    }
                    onZoomOut={() =>
                      setZoom((current) => stepStudioViewZoom(current, -1))
                    }
                    onSetMagnification={(magnification) => {
                      setZoom(
                        studioUserZoomForMagnification(
                          magnification,
                          viewBaseScale
                        )
                      );
                    }}
                    onFit={fitCanvasToWidth}
                    onFitViewport={fitCanvasToViewport}
                    onFitSelection={zoomToSelection}
                    onActual={setActualPixelView}
                    onRotateLeft={() => rotateCanvasView("left")}
                    onRotateRight={() => rotateCanvasView("right")}
                    onToggleFlip={toggleHorizontalCanvasView}
                    onReset={resetView}
                    onClose={closeViewToolWithFocus}
                  />
                </Suspense>
              </div>
            </StudioChromePortal>
          ) : null}
        </div>
      </div>
      {commentPinArmed ? (
        <div className="pointer-events-none sticky top-3 z-[45] flex h-0 items-start justify-center px-3">
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto flex max-w-[min(32rem,calc(100vw-1.5rem))] items-center gap-2 rounded-lg border border-accent/45 bg-panel px-3 py-2 text-xs text-fg shadow-[0_10px_30px_oklch(0.08_0.01_70/0.48)]"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
              <MessageSquare size={15} aria-hidden />
            </span>
            <span className="min-w-0 flex-1 leading-relaxed">
              {translateBilingualPair("studio.canvasNotice", "캔버스에서 댓글을 연결할 위치를 선택하세요.", "Click where you want to leave a comment.")}
              <span className="ml-1 text-fg-3">{translateBilingualPair("studio.canvasNotice", "Esc로 취소", "Esc to cancel")}</span>
            </span>
            <button
              type="button"
              aria-label={translateBilingualPair("studio.canvasNotice", "댓글 핀 배치 취소", "Cancel placing the comment")}
              onClick={() => {
                stopStudioCommentPlacementSession();
              }}
              className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-line bg-card px-3 text-xs font-bold text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-9"
            >
              {translateBilingualPair("studio.canvasNotice", "취소", "Cancel")}
            </button>
          </div>
        </div>
      ) : null}
      {sourceHydrationPending || collaborationDocumentUnavailable ? renderSourceNotice(
        <div id={inputNoticeId} role="status"
          data-route-pending={sourceHydrationPending && !workHydrationFailed ? "studio-source" : undefined}
          className="sticky left-0 top-0 z-20 grid min-h-[15rem] w-full place-items-center px-6 py-10 text-center lg:min-h-[20rem]">
          <span className="max-w-sm">
            <Lock size={22} className="mx-auto text-warn" aria-hidden />
            <strong className="mt-3 block text-sm font-semibold text-fg">
              {sourceHydrationPending
                ? workHydrationFailed
                  ? workHydrationUnsupportedFormat
                    ? localizeText(t, "업로드형 작품은 별도 편집기가 필요해요", "studio.brushCanvasStatus.canvas.stickyUploadEditorNeeded")
                    : remixId
                      ? localizeText(t, "리믹스 원본을 열지 못했어요", "studio.brushCanvasStatus.canvas.stickyRemixOpenFailed")
                      : localizeText(t, "원고를 열지 못했어요", "studio.brushCanvasStatus.canvas.stickyWorkOpenFailed")
                  : remixId
                    ? localizeText(t, "리믹스 원본을 안전하게 불러오는 중", "studio.brushCanvasStatus.canvas.stickyRemixLoading")
                    : localizeText(t, "원고를 안전하게 불러오는 중", "studio.brushCanvasStatus.canvas.stickyWorkLoading")
                : localizeText(t, "공동 문서를 열지 못했어요", "studio.brushCanvasStatus.canvas.stickySharedOpenFailed")}
            </strong>
            <span className="mt-1 block text-xs leading-relaxed text-fg-2">
              {sourceHydrationPending
                ? workHydrationFailed
                  ? workHydrationUnsupportedFormat
                    ? localizeText(t, "원본을 보호하기 위해 컷툰 편집을 잠갔어요. 업로드 편집 화면으로 이동해 주세요.", "studio.brushCanvasStatus.canvas.stickyLockedUploadDesc")
                    : localizeText(t, "빈 캔버스로 덮어쓰지 않도록 잠금을 유지해요. 다시 불러와 주세요.", "studio.brushCanvasStatus.canvas.stickyLockedKeptDesc")
                  : localizeText(t, "불러오기가 끝날 때까지 편집, 저장, 가져오기, 내보내기를 잠가요.", "studio.brushCanvasStatus.canvas.stickyLockedLoadingDesc")
                : localizeText(t, "이전 계정이나 다른 작품의 캔버스는 표시·내보내지 않아요.", "studio.brushCanvasStatus.canvas.stickyOtherAccountDesc")}
            </span>
            {sourceHydrationPending && workHydrationFailed && workHydrationError ? (
              <span role="alert" className="mt-2 block text-xs leading-relaxed text-warn">
                {workHydrationError}
              </span>
            ) : null}
            {sourceHydrationPending && workHydrationFailed ? (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (workHydrationUnsupportedFormat && workId) {
                      navigate(
                        `/studio?mode=upload&id=${encodeURIComponent(workId)}`
                      );
                      return;
                    }
                    if (workHydrationUnsupportedFormat && remixId) {
                      navigate(creatorWorkHref(remixId));
                      return;
                    }
                    if (onRetrySourceHydration) {
                      onRetrySourceHydration();
                    } else {
                      globalThis.location.reload();
                    }
                  }}
                  className="min-h-11 rounded-lg border border-line bg-card px-4 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {workHydrationUnsupportedFormat
                    ? workId
                      ? localizeText(t, "업로드 편집기로 이동", "studio.brushCanvasStatus.canvas.stickyGoUploadEditor")
                      : localizeText(t, "원본 작품으로 이동", "studio.brushCanvasStatus.canvas.stickyGoOriginalWork")
                    : localizeText(t, "다시 불러오기", "studio.brushCanvasStatus.canvas.stickyReload")}
                </button>
                {!workHydrationUnsupportedFormat && (
                  <button
                    type="button"
                    onClick={() => {
                      globalThis.location.href = "/studio";
                    }}
                    className="min-h-11 rounded-lg border border-accent/40 bg-accent-soft px-4 text-xs font-semibold text-accent transition-colors hover:bg-accent/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    {translateBilingualPair("studio.canvasNotice", "새 작업 공간으로 이동", "Go to a new workspace")}
                  </button>
                )}
              </div>
            ) : null}
          </span>
        </div>
      ) : null}
    </Fragment>
  );
}
