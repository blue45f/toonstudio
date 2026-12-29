import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";
import { StudioDeviceStorageMessage } from "../storage-feedback/StudioDeviceStorageMessage";
import "../scene-3d/viewport-ui/studio-3d-reference-workspace.css";
import "./studio-vrm-viewport-layout.css";
/**
 * Studio VRM poser view slice extracted from `StudioVrmPoser.tsx` (behavior unchanged).
 * The caller passes one host object; this component destructures the original local names.
 */
import {
  ImagePlus,
  Loader2,
  X,
} from "lucide-react";
import {
  createPortal as createDomPortal,
} from "react-dom";

import {
  PANEL_TABS,
} from "./studio-vrm-poser-catalogs";
import { resolveInstalledVrmDisplayName } from "./studio-vrm-display-name";
import { useStudioVrmPoserFrameText } from "./studio-vrm-poser-frame-i18n";
import {
  cx,
} from "./studio-vrm-poser-helpers";
import {
  StudioVrmBroadcastPreviewOverlay,
} from "./StudioVrmBroadcastPreview";
import { StudioVrmPoserPanelBodyA } from "./StudioVrmPoserPanelBodyA";
import { StudioVrmPoserPanelBodyB } from "./StudioVrmPoserPanelBodyB";
import { StudioVrmPoserPanelBodyC } from "./StudioVrmPoserPanelBodyC";
import { StudioVrmPoserPanelBodyD } from "./StudioVrmPoserPanelBodyD";
import {
  CONTROL_BUTTON,
  ICON_BUTTON,
} from "./StudioVrmPoserTypes";
import { StudioVrmCutPaintApplyButton } from "./StudioVrmCutPaintApplyButton";
import { StudioVrmPoserViewport } from "./StudioVrmPoserViewport";
import { StudioVrmWebglRecoveryBanner } from "./StudioVrmWebglRecoveryBanner";
import {
  studioVrmProportionsRequireRuntime,
} from "./StudioVrmViewportUtils";

import { useI18n, useT } from "@/shared/lib/i18n";

import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";
import type {
  VRM,
} from "@pixiv/three-vrm";

export function StudioVrmPoserDialog({ h }: { h: StudioVrmPoserHost }) {
  const {
    onClose,
    dialogTitleId,
    dialogDescriptionId,
    dialogRef,
    closeButtonRef,
    status,
    error,
    vrm,
    activePanelTab,
    recentPreferencesRuntime,
    recentPreferencesSnapshot,
    broadcastPreviewReceipt,
    broadcastPreviewActive,
    broadcastExitButtonRef,
    isCapturing,
    isThumbnailCapturing,
    avatarForgeState,
    proportionRigStatus,
    proportionRigReceipt,
    transparentBackground,
    isSharingPose,
    idleAnimation,
    webcamActive,
    panelScrollRef,
    persistentIkReconciling,
    cancelPendingPoseShare,
    handlePanelTabChange,
    handleTabKeyDown,
    cancelActiveTexturePaintStroke,
    texturePaintModeSelected,
    texturePaintStrokeActive,
    finishBroadcastPreview,
    displayModelName,
    handleInsert,
    notice,
    dismissNotice,
  } = h;
  const t = useT();
  const frame = useStudioVrmPoserFrameText();
  const lang = useI18n((state) => state.lang);
  // 저장과 짝맞춤에는 모델의 원래 이름을 쓰고, 창에는 라이브러리 카드와 같은 이름을 보인다.
  const shownModelName = resolveInstalledVrmDisplayName(h.libraryEntries, h.installedModelId, displayModelName, lang);
  return createDomPortal(
    <div
      ref={dialogRef}
      aria-modal="true"
      aria-labelledby={dialogTitleId}
      aria-describedby={dialogDescriptionId}
      className="fixed inset-0 z-[80] isolate overflow-hidden overscroll-none bg-scrim/85 p-2 text-fg pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_button]:min-w-11 pointer-coarse:[&_input:not([type=range]):not([type=checkbox]):not([type=color])]:min-h-11 pointer-coarse:[&_input[type=range]]:h-11 pointer-coarse:[&_select]:min-h-11 pointer-coarse:[&_summary]:min-h-11 sm:p-4"
      data-studio-vrm-dialog="true"
      data-studio-3d-reference="tooncraft"
      data-studio-vrm-recent-persistence={recentPreferencesSnapshot.state}
      data-studio-vrm-recent-authority={
        recentPreferencesSnapshot.state === "memory-only" ? "memory-only" : "sqlite-opfs"
      }
      role="dialog"
      tabIndex={-1}
      style={{
        // 노치/홈인디케이터 안전영역을 모달 바깥 패딩에 반영해 하단(웹캠/푸터)이 잘리지 않게 한다.
        paddingTop: "max(0.5rem, env(safe-area-inset-top))",
        paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))",
      }}
    >
      <div
        className={cx(
          "relative mx-auto flex h-full min-h-0 max-h-full flex-col overflow-hidden bg-panel",
          broadcastPreviewActive
            ? "max-w-none rounded-none border-0 shadow-none"
            : "max-w-[1480px] rounded-2xl border border-line shadow-2xl",
        )}
      >
        <header
          hidden={broadcastPreviewActive}
          className={cx(
            "studio-vrm-editor-heading flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-3 sm:px-5",
            broadcastPreviewActive && "!hidden",
          )}
        >
          <div className="flex min-w-[11rem] flex-1 items-center gap-2.5">
            <StudioToolArtwork tool="character" className="[--studio-tool-art-size:32px] sm:[--studio-tool-art-size:38px]" />
            <div className="min-w-0">
              <p className="eyebrow text-fg-2">{frame.text("eyebrow")}</p>
              <h2 id={dialogTitleId} className="mt-1 truncate text-lg font-bold tracking-tight text-fg sm:text-xl">{frame.text(h.cutPaintSession ? "paintTitle" : "title")}</h2>
              <p id={dialogDescriptionId} data-studio-vrm-summary className="mt-1 line-clamp-2 text-xs text-fg-3 sm:line-clamp-1">
                {h.cutPaintSession ? h.cutPaintSession.entry.name : shownModelName
                  ? frame.text(transparentBackground ? "addsTransparent" : "addsWithBackground", { model: shownModelName })
                  : frame.text("noModel")}
              </p>
            </div>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <div data-studio-vrm-return-slot="true" className="contents" />
            <button
              ref={closeButtonRef}
              type="button"
              aria-label={frame.text("close")}
              aria-keyshortcuts="Escape"
              data-app-tooltip-exclude={!isCapturing && !texturePaintStrokeActive}
              title={
                isCapturing
                  ? frame.text("closeWhileCapturing")
                  : texturePaintStrokeActive
                    ? frame.text("closeWhilePainting")
                  : frame.text("closeHint")
              }
              className={ICON_BUTTON}
              disabled={isCapturing}
              onClick={() => {
                cancelActiveTexturePaintStroke();
                cancelPendingPoseShare();
                onClose();
              }}
            >
              <X size={17} aria-hidden />
            </button>
          </div>
        </header>
        <StudioVrmWebglRecoveryBanner h={h} />

        {!broadcastPreviewActive && notice ? (
          <div
            role={notice.variant === "error" ? "alert" : "status"}
            data-studio-vrm-poser-notice={notice.variant}
            className={cx(
              "flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2 text-xs leading-relaxed sm:px-5",
              notice.variant === "error" && "border-danger/30 bg-danger/10 text-danger",
              notice.variant === "success" && "border-accent/30 bg-accent-soft text-accent",
              notice.variant === "info" && "border-line bg-raised text-fg-2",
            )}
          >
            <div><StudioDeviceStorageMessage message={notice.message} /></div>
            <button
              type="button"
              className="shrink-0 rounded px-2 py-1 font-semibold opacity-80 hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              onClick={dismissNotice}
              aria-label={t("studio.vrmPoser.notice.dismiss", "닫기")}
            >
              <X size={13} aria-hidden />
            </button>
          </div>
        ) : null}

        {!h.cutPaintSession && !broadcastPreviewActive && recentPreferencesSnapshot.state === "memory-only" ? (
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-b border-warn/30 bg-warn/10 px-4 py-2 text-xs leading-relaxed text-warn sm:px-5"
            role="status"
            aria-live="polite"
            data-studio-vrm-recent-persistence-warning="memory-only"
          >
            <div className="min-w-0"><StudioDeviceStorageMessage message={recentPreferencesSnapshot.message ?? ""} /></div>
            <button
              type="button"
              className="shrink-0 rounded border border-warn/40 bg-card px-2.5 py-1 font-semibold hover:bg-raised"
              onClick={() => void recentPreferencesRuntime.retry()}
            >
              {frame.text("retrySaving")}
            </button>
          </div>
        ) : null}

        {/* 모바일: 뷰포트(상단)+컨트롤(하단) 두 행을 명시적으로 나눠 컨트롤 패널이 자체 스크롤되게 한다
            (행을 안 잡으면 패널이 모달 밖으로 흘러 하단의 웹캠/푸터가 잘림). 데스크톱(lg): 2단 컬럼. */}
        <div
          className={cx(
            "grid min-h-0 flex-1 grid-cols-1 lg:grid-rows-1",
            !broadcastPreviewActive && "studio-vrm-editor-layout",
            broadcastPreviewActive
              ? "grid-rows-1 lg:grid-cols-1"
              : texturePaintModeSelected
                ? "grid-rows-[minmax(0,2fr)_minmax(0,3fr)] sm:grid-rows-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_460px]"
                : "grid-rows-[minmax(0,36dvh)_minmax(0,1fr)] sm:grid-rows-[minmax(0,40dvh)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_460px]",
          )}
        >
          <StudioVrmPoserViewport h={h} />
          <aside
            aria-hidden={broadcastPreviewActive || undefined}
            hidden={broadcastPreviewActive}
            inert={broadcastPreviewActive ? true : undefined}
            className={cx(
              "flex min-h-0 flex-col border-t border-line bg-panel lg:border-l lg:border-t-0",
              broadcastPreviewActive && "!hidden",
            )}
          >
            {!h.cutPaintSession && <div role="tablist" aria-label={frame.text("tabs")} className="grid shrink-0 grid-cols-5 gap-1 border-b border-line bg-panel/95 px-2 py-2 sm:px-3">
              {PANEL_TABS.map((tab) => {
                const TabIcon = tab.icon;
                const isActive = activePanelTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    id={`vrm-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-controls="vrm-panel-body"
                    tabIndex={isActive ? 0 : -1}
                    title={frame.tab(tab.id, "hint")}
                    onKeyDown={handleTabKeyDown}
                    className={cx(
                      "group flex min-h-11 flex-col items-center gap-1 rounded-xl border px-1 py-1.5 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                      isActive
                        ? "border-accent/55 bg-accent-soft text-accent shadow-[inset_0_-2px_0_0_var(--color-accent,oklch(0.72_0.16_45))]"
                        : "border-transparent text-fg-3 hover:bg-raised hover:text-fg"
                    )}
                    onClick={() => handlePanelTabChange(tab.id)}
                  >
                    <TabIcon size={17} aria-hidden className={isActive ? "" : "opacity-80 group-hover:opacity-100"} />
                    {frame.tab(tab.id, "name")}
                  </button>
                );
              })}
            </div>}
            {/* relative: 안쪽의 화면에 안 보이는 입력(sr-only, 절대 배치)이 바깥 창을 넘치게 하면, 초점이 갈 때 창 전체가 밀려 제목 줄이 사라진다. */}
            <div ref={panelScrollRef} id="vrm-panel-body" role={h.cutPaintSession ? "region" : "tabpanel"} aria-label={h.cutPaintSession ? frame.text("paintRegion") : undefined} aria-labelledby={h.cutPaintSession ? undefined : `vrm-tab-${activePanelTab}`} className="relative min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-gutter:stable] sm:px-5">
              <StudioVrmPoserPanelBodyA h={h} />
              {!h.cutPaintSession && <><StudioVrmPoserPanelBodyB h={h} />
              <StudioVrmPoserPanelBodyC h={h} />
              <StudioVrmPoserPanelBodyD h={h} /></>}
            </div>
            {status === "ready" && error && !broadcastPreviewActive ? (
              <p role="alert" className="shrink-0 border-t border-danger/30 bg-panel px-4 py-2 text-xs text-danger sm:px-5">
                <StudioDeviceStorageMessage message={error} />
              </p>
            ) : null}
            <footer className="sticky bottom-0 z-20 flex shrink-0 items-center justify-between gap-2 border-t border-line bg-panel/95 px-4 py-3 sm:px-5">
              <button
                type="button"
                className={cx(CONTROL_BUTTON, "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-45")}
                disabled={isCapturing}
                onClick={() => {
                  cancelActiveTexturePaintStroke();
                  cancelPendingPoseShare();
                  onClose();
                }}
              >
                {frame.text("close")}
              </button>
              {h.cutPaintSession && h.onApplyCutPaint ? <StudioVrmCutPaintApplyButton
                session={h.cutPaintSession} runtime={h.texturePaintRuntime} pngSession={h.pngSessionRef?.current ?? undefined}
                disabled={!vrm || status !== "ready" || texturePaintStrokeActive || h.texturePaintPersistenceStatus !== "ready"} onApply={h.onApplyCutPaint}
              /> : <button
                type="button"
                className={cx(CONTROL_BUTTON, "min-w-36 border-accent/60 bg-accent text-on-accent hover:bg-accent/90")}
                aria-busy={isCapturing || Boolean(h.insertPreparationMessage)}
                disabled={
                  !vrm
                  || status === "loading"
                  || Boolean(h.insertPreparationMessage)
                  || isCapturing
                  || isSharingPose
                  || isThumbnailCapturing
                  || webcamActive
                  || idleAnimation
                  || persistentIkReconciling
                  || texturePaintStrokeActive
                  || proportionRigStatus === "applying"
                  || proportionRigStatus === "reload-required"
                  || (
                    studioVrmProportionsRequireRuntime(avatarForgeState)
                    && (proportionRigStatus !== "ready" || !proportionRigReceipt)
                  )
                }
                onClick={handleInsert}
              >
                {isCapturing || h.insertPreparationMessage ? <Loader2 className="animate-spin motion-reduce:animate-none" size={14} aria-hidden /> : <ImagePlus size={14} aria-hidden />}
                {h.insertPreparationMessage ?? frame.text("insert")}
              </button>}
              <span role="status" className="sr-only">{h.insertPreparationMessage}</span>
            </footer>
          </aside>
        </div>
        {broadcastPreviewReceipt ? (
          <StudioVrmBroadcastPreviewOverlay
            receipt={broadcastPreviewReceipt}
            exitButtonRef={broadcastExitButtonRef}
            onExit={() => finishBroadcastPreview({ restoreFocus: true })}
          />
        ) : null}
      </div>
    </div>,
    document.body
  );
}
