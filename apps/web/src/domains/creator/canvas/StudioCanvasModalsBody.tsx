import { Suspense, memo } from "react";

import {
  setDialogueReviewStatus,
  updateDialogueTranslationText,
} from "../lettering/studio-dialogue-review";
import {
  dialogueLocalesForPages,
  dialogueTranslationCoverage,
} from "../lettering/studio-dialogue-translate";
import { useStudioDialogueOcrImport } from "../lettering/useStudioDialogueOcrImport";
import { moveKeyframe, removeKeyframe, removeTrack, resolveTimelineComposite, type AnimationTimelineDoc } from "../timeline/anim-tracks";
import { defaultStudioAppSettings, type StudioAppSettings, type StudioAppSettingsTab } from "../studio-app-settings";
import { elementLabel } from "../workspace/element-label";
import { MAX_ANIM_FRAMES, type OnionSkinSettings } from "../timeline/frame-animation";
import { computeHistoryBrushAvailability } from "../workspace/history-brush";
import { isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import { createEmptyDocumentMaster, togglePageHideMaster, type DocumentMaster } from "../workspace/master-page";
import type { PageState } from "../project/page-state";
import {
  StudioAnimTimelinePanel,
  StudioAppSettingsPanel,
  StudioDialogueBatchPanel,
  StudioDialogueTranslatePanel,
  StudioFeatureTutorialHub,
  StudioFrameAnimationPanel,
  StudioHistoryPanel,
  StudioMasterPagePanel,
  StudioShortcutsHelp,
  StudioTextEditFallbackModal,
} from "../studio-page-lazy-ui";

import { StudioFrameDrawingRoleBar } from "./StudioFrameDrawingRoleBar";
import { StudioFrameSoundtrackBar } from "./StudioFrameSoundtrackBar";
import { StudioTimelineTrackCopyBar } from "./StudioTimelineTrackCopyBar";
import { localizeText } from "./studio-canvas-viewport-primitives";
import { AiAssetNotice } from "./StudioCanvasAiAssetNotice";
import type {
  StudioCanvasViewportHandlers,
  StudioCanvasViewportProps,
} from "./StudioCanvasViewportTypes";

import type { El, ImageEl } from "../studio-element-model";

import { useT } from "@/shared/lib/i18n";

export interface StudioCanvasModalsOverlayProps {
  tutorialHubOpen: boolean;
  setTutorialHubOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  tutorialInitialId: string | null;
  handleTutorialTry: StudioCanvasViewportHandlers["handleTutorialTry"];
  openFeatureTutorial: (tutorialId?: string | null) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  appSettingsOpen: boolean;
  setAppSettingsOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  appSettings: StudioAppSettings;
  appSettingsInitialTab: StudioAppSettingsTab;
  setAppSettingsInitialTab: import("react").Dispatch<import("react").SetStateAction<StudioAppSettingsTab>>;
  appSettingsPersistenceState: "loading" | "saved" | "session-only";
  commitAppSettings: (next: StudioAppSettings) => void;
  retryAppSettingsPersistence: () => void;
  historyPanelOpen: boolean;
  setHistoryPanelOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  pagesHistory: StudioCanvasViewportProps["pagesHistory"];
  pagesHi: number;
  jumpToHistoryIndex: (index: number) => void;
  masterEditMode: boolean;
  selected: El | null;
  designateHistoryBrushSource: (index: number) => void;
  historyBrushSourceIndex: number | null;
  activePage: StudioCanvasViewportProps["activePage"];
  frameAnimOpen: boolean;
  setFrameAnimOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  frameAnimEl: ImageEl | null;
  setFrameAnimTargetId: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  title: string;
  patchEl: StudioCanvasViewportHandlers["patchEl"];
  patchElCoalesced: StudioCanvasViewportHandlers["patchElCoalesced"];
  captureAnimFrame: StudioCanvasViewportHandlers["captureAnimFrame"];
  onionSkin: OnionSkinSettings;
  setOnionSkin: import("react").Dispatch<import("react").SetStateAction<OnionSkinSettings>>;
  timelineOpen: boolean;
  setTimelineOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  animTimeline: AnimationTimelineDoc;
  elements: El[];
  groups: LayerGroup[];
  timelinePlayhead: number;
  timelinePlaying: boolean;
  timelineFocusedTrackId: string | null;
  setTimelinePlayhead: import("react").Dispatch<import("react").SetStateAction<number>>;
  setTimelinePlaying: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setTimelineFocusedTrackId: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  updateActivePage: StudioCanvasViewportHandlers["updateActivePage"];
  commitCoalesced: StudioCanvasViewportHandlers["commitCoalesced"];
  captureTimelineKeyframe: StudioCanvasViewportHandlers["captureTimelineKeyframe"];
  dialogueBatchOpen: boolean;
  setDialogueBatchOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  pages: StudioCanvasViewportProps["pages"];
  selectedId: string | null;
  marqueeIds: string[];
  mobileKeyboardInset: number;
  selectDialogueElement: StudioCanvasViewportHandlers["selectDialogueElement"];
  patchDialogueText: StudioCanvasViewportHandlers["patchDialogueText"];
  applyDialogueReplacePlan: StudioCanvasViewportHandlers["applyDialogueReplacePlan"];
  splitDialogueText: (pageId: string, elementId: string, text: string, offset: number) => void;
  mergeDialogueTextWithNext: (pageId: string, elementId: string, text: string) => void;
  transferDialogueText: (
    sourcePageId: string,
    elementId: string,
    targetPageId: string,
    mode: "move" | "copy",
    text: string
  ) => void;
  convertDialogueTextToBubble: (pageId: string, elementId: string) => void;
  convertDialogueTextsToBubbles: (requests: readonly { pageId: string; elementId: string }[]) => void;
  applyDialogueMultiFormat: (
    elementIds: readonly string[],
    patch: {
      fontSize?: number;
      fontStyle?: "normal" | "bold" | "italic" | "bold italic";
      textColor?: string;
      align?: "left" | "center" | "right";
    }
  ) => void;
  applyDialogueRuby: (
    pageId: string,
    elId: string,
    text: string,
    start: number,
    end: number,
    ruby: string
  ) => void;
  clearDialogueRuby: (
    pageId: string,
    elId: string,
    text: string,
    start: number,
    end: number
  ) => void;
  importDialogueInterchange: StudioCanvasViewportHandlers["importDialogueInterchange"];
  dialogueTranslateOpen: StudioCanvasViewportProps["dialogueTranslateOpen"];
  setDialogueTranslateOpen: StudioCanvasViewportProps["setDialogueTranslateOpen"];
  /** 말풍선 테마 — 현지화 QA 의 넘침 판정이 렌더와 같은 행간·자간 기본값을 쓰게 한다. */
  webtoonTheme: StudioCanvasViewportProps["webtoonTheme"];
  textAiConfigured: boolean;
  activeServerAiProviderLabel: string;
  activeDialogueLocale: string;
  translateTargetLocale: string;
  setTranslateTargetLocale: import("react").Dispatch<import("react").SetStateAction<string>>;
  translateGlossary: string;
  setTranslateGlossary: import("react").Dispatch<import("react").SetStateAction<string>>;
  translateBusy: boolean;
  translateProgress: { done: number; total: number; } | null;
  translateError: string | null;
  translateDraft: Map<string, string> | null;
  setTranslateDraft: import("react").Dispatch<import("react").SetStateAction<Map<string, string> | null>>;
  executeGenerateTranslations: StudioCanvasViewportHandlers["executeGenerateTranslations"];
  patchTranslateDraft: (id: string, text: string) => void;
  applyTranslationDraft: () => void;
  switchToDialogueLocale: StudioCanvasViewportHandlers["switchToDialogueLocale"];
  workId: string | null;
  authorizedWorkAssetScopeId: string | null;
  masterPanelOpen: boolean;
  setMasterPanelOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  master: DocumentMaster<El>;
  collaborationDocumentLocked: boolean;
  collaborationLockMessage: () => string;
  setError: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setMasterEditMode: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setSelectedId: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setMarqueeIds: import("react").Dispatch<import("react").SetStateAction<string[]>>;
  commitPages: StudioCanvasViewportHandlers["commitPages"];
  setMaster: StudioCanvasViewportHandlers["setMaster"];
  setSharedDocumentNotice: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  aiNoticeOpen: boolean;
  cancelAiNotice: () => void;
  acknowledgeAiNotice: () => void;
  pageSequenceOpen: boolean;
  setPageSequenceOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  canvasOnlyMode: boolean;
  mobileImmersive: boolean;
  setCurrentPageId: (value: import("react").SetStateAction<string>) => boolean;
  addPage: () => void;
  reorderPage: (fromIndex: number, toIndex: number) => void;
  editingFallbackToModal: boolean;
  editing: import("../lettering/studio-pending-text-insert").StudioLetteringEditTarget | null;
  elementById: Map<string, El>;
  commitEditText: (finalValue: string) => void;
  cancelEditText: () => void;
  tool: StudioCanvasViewportProps["tool"];
}

export const StudioCanvasModalsBody = memo(function StudioCanvasModalsBody({
  tutorialHubOpen,
  setTutorialHubOpen,
  tutorialInitialId,
  handleTutorialTry,
  shortcutsOpen,
  setShortcutsOpen,
  appSettingsOpen,
  setAppSettingsOpen,
  appSettings,
  appSettingsInitialTab,
  setAppSettingsInitialTab,
  appSettingsPersistenceState,
  commitAppSettings,
  retryAppSettingsPersistence,
  historyPanelOpen,
  setHistoryPanelOpen,
  pagesHistory,
  pagesHi,
  jumpToHistoryIndex,
  masterEditMode,
  selected,
  designateHistoryBrushSource,
  historyBrushSourceIndex,
  activePage,
  frameAnimOpen,
  setFrameAnimOpen,
  frameAnimEl,
  setFrameAnimTargetId,
  title,
  patchEl,
  patchElCoalesced,
  captureAnimFrame,
  onionSkin,
  setOnionSkin,
  timelineOpen,
  setTimelineOpen,
  animTimeline,
  elements,
  groups,
  timelinePlayhead,
  timelinePlaying,
  timelineFocusedTrackId,
  setTimelinePlayhead,
  setTimelinePlaying,
  setTimelineFocusedTrackId,
  updateActivePage,
  commitCoalesced,
  captureTimelineKeyframe,
  dialogueBatchOpen,
  setDialogueBatchOpen,
  pages,
  selectedId,
  marqueeIds,
  mobileKeyboardInset,
  selectDialogueElement,
  patchDialogueText,
  applyDialogueReplacePlan,
  splitDialogueText,
  mergeDialogueTextWithNext,
  transferDialogueText,
  convertDialogueTextToBubble,
  convertDialogueTextsToBubbles,
  applyDialogueMultiFormat,
  applyDialogueRuby,
  clearDialogueRuby,
  importDialogueInterchange,
  dialogueTranslateOpen,
  setDialogueTranslateOpen,
  webtoonTheme,
  textAiConfigured,
  activeServerAiProviderLabel,
  activeDialogueLocale,
  translateTargetLocale,
  setTranslateTargetLocale,
  translateGlossary,
  setTranslateGlossary,
  translateBusy,
  translateProgress,
  translateError,
  translateDraft,
  setTranslateDraft,
  executeGenerateTranslations,
  patchTranslateDraft,
  applyTranslationDraft,
  switchToDialogueLocale,
  workId,
  authorizedWorkAssetScopeId,
  masterPanelOpen,
  setMasterPanelOpen,
  master,
  collaborationDocumentLocked,
  collaborationLockMessage,
  setError,
  setMasterEditMode,
  setSelectedId,
  setMarqueeIds,
  commitPages,
  setMaster,
  setSharedDocumentNotice,
  aiNoticeOpen,
  cancelAiNotice,
  acknowledgeAiNotice,
  editingFallbackToModal,
  editing,
  elementById,
  commitEditText,
  cancelEditText,
}: StudioCanvasModalsOverlayProps) {
  const t = useT();
  // 대사 OCR 가져오기(번역 패널 E 화면) 상태 — 이 본문은 한 번 로드되면 계속 마운트되므로 패널을 닫아도 초안이 남는다.
  const dialogueOcr = useStudioDialogueOcrImport({
    pages, activePage, selected, masterEditMode, collaborationDocumentLocked, commitPages, switchToDialogueLocale,
    executeGenerateTranslations, translateTargetLocale, translateBusy, translateProgress, translateError,
    dialogueTranslateOpen, setDialogueTranslateOpen,
  });

  return (
    <>
      {tutorialHubOpen && (
        <Suspense fallback={null}>
          <StudioFeatureTutorialHub
            open={tutorialHubOpen}
            onClose={() => setTutorialHubOpen(false)}
            initialTutorialId={tutorialInitialId}
            onTryAction={handleTutorialTry}
          />
        </Suspense>
      )}

      {shortcutsOpen ? (
        <Suspense fallback={null}>
          <StudioShortcutsHelp
            open={shortcutsOpen}
            onClose={() => setShortcutsOpen(false)}
            shortcuts={appSettings.shortcuts}
            onApplyShortcuts={(nextShortcuts) =>
              commitAppSettings({ ...appSettings, shortcuts: nextShortcuts })
            }
            onOpenShortcutSettings={() => {
              setShortcutsOpen(false);
              setAppSettingsInitialTab("shortcuts");
              setAppSettingsOpen(true);
            }}
          />
        </Suspense>
      ) : null}
      {appSettingsOpen ? (
        <Suspense fallback={null}>
          <StudioAppSettingsPanel
            open={appSettingsOpen}
            settings={appSettings}
            initialTab={appSettingsInitialTab}
            persistenceState={appSettingsPersistenceState}
            onClose={() => {
              const restoreMoreToolsFocus = appSettingsInitialTab === "toolbar";
              setAppSettingsOpen(false);
              setAppSettingsInitialTab("general");
              if (restoreMoreToolsFocus) {
                requestAnimationFrame(() => {
                  document
                    .querySelector<HTMLElement>('[aria-label="더보기 · 툴바 설정"]')
                    ?.focus();
                });
              }
            }}
            onChange={commitAppSettings}
            onRetryPersistence={retryAppSettingsPersistence}
            onResetAll={() => {
              commitAppSettings(defaultStudioAppSettings());
            }}
          />
        </Suspense>
      ) : null}
      {historyPanelOpen && (
        <Suspense fallback={null}>
          <StudioHistoryPanel
            history={pagesHistory}
            currentIndex={pagesHi}
            onJumpTo={jumpToHistoryIndex}
            onClose={() => setHistoryPanelOpen(false)}
            onDesignateBrushSource={
              !masterEditMode && selected?.type === "image" ? designateHistoryBrushSource : undefined
            }
            brushSourceIndex={historyBrushSourceIndex}
            brushSourceAvailability={
              !masterEditMode && selected?.type === "image"
                ? computeHistoryBrushAvailability(pagesHistory, activePage.id, selected.id)
                : undefined
            }
          />
        </Suspense>
      )}
      {frameAnimOpen && frameAnimEl && (
        <Suspense fallback={null}>
          <StudioFrameDrawingRoleBar
            frames={frameAnimEl.frames ?? []}
            activeFrameId={frameAnimEl.activeFrameId}
            onFramesChange={(frames) => patchEl(frameAnimEl.id, { frames })}
          />
          <StudioFrameSoundtrackBar
            frames={frameAnimEl.frames ?? []}
            fps={frameAnimEl.frameFps}
            loop={frameAnimEl.frameLoop !== false}
            soundtrack={frameAnimEl.frameSoundtrack}
            onSoundtrackChange={(soundtrack) => patchEl(frameAnimEl.id, { frameSoundtrack: soundtrack ?? undefined })}
            onActiveFrameChange={(frameId) => {
              const frame = frameAnimEl.frames?.find((item) => item.id === frameId);
              if (!frame) return;
              patchElCoalesced(frameAnimEl.id, { activeFrameId: frameId, src: frame.src }, `frame-sound-${frameAnimEl.id}`);
            }}
          />
          <StudioFrameAnimationPanel
            element={frameAnimEl}
            title={title}
            onClose={() => {
              setFrameAnimOpen(false);
              setFrameAnimTargetId(null);
            }}
            onFramesChange={(frames) => patchEl(frameAnimEl.id, { frames })}
            onSettingsChange={(patch) => patchEl(frameAnimEl.id, patch)}
            onActiveFrameChange={(frameId) => {
              const frame = frameAnimEl.frames?.find((f) => f.id === frameId);
              if (!frame) return;
              patchElCoalesced(frameAnimEl.id, { activeFrameId: frameId, src: frame.src }, `frame-nav-${frameAnimEl.id}`);
            }}
            onCaptureFrame={() => void captureAnimFrame(frameAnimEl.id)}
            captureDisabledReason={
              frameAnimEl.rotation
                ? localizeText(t, "회전이 0°인 셀만 프레임을 캡처할 수 있어요.", "studio.canvas.frameAnimationRotateOnly")
                : (frameAnimEl.frames?.length ?? 0) >= MAX_ANIM_FRAMES
                  ? localizeText(t, "프레임은 최대 60장까지 만들 수 있어요.", "studio.canvas.frameAnimationFrameLimit")
                  : null
            }
            onRemoveAnimation={() => {
              patchEl(frameAnimEl.id, { frames: undefined, frameFps: undefined, frameLoop: undefined, activeFrameId: undefined });
              setFrameAnimOpen(false);
              setFrameAnimTargetId(null);
            }}
            onionSkin={onionSkin}
            onOnionSkinChange={setOnionSkin}
          />
        </Suspense>
      )}
      {timelineOpen && (
        <Suspense fallback={null}>
          <StudioTimelineTrackCopyBar
            doc={animTimeline}
            focusedTrackId={timelineFocusedTrackId}
            rows={elements.map((el) => ({ id: el.id, label: elementLabel(el) }))}
            onDocChange={(next) => updateActivePage({ animTimeline: next })}
          />
          <StudioAnimTimelinePanel
            doc={animTimeline}
            rows={elements
              .slice()
              .reverse()
              .map((el) => ({
                id: el.id,
                label: elementLabel(el),
                autoNamed: !el.name && el.type === "image",
                eligible: el.type === "image" && !((el as ImageEl).frames && (el as ImageEl).frames!.length > 1),
                hidden: isEffectivelyHidden(el, groups),
                locked: isEffectivelyLocked(el, groups),
              }))}
            playhead={timelinePlayhead}
            playing={timelinePlaying}
            focusedTrackId={timelineFocusedTrackId}
            onionSkin={onionSkin}
            onOnionSkinChange={setOnionSkin}
            onClose={() => setTimelineOpen(false)}
            onDocChange={(next) => updateActivePage({ animTimeline: next })}
            onScrub={(frameIndex) => {
              setTimelinePlayhead(frameIndex);
              const composite = resolveTimelineComposite(
                animTimeline,
                elements.map((e) => e.id),
                frameIndex
              );
              if (composite.size === 0) return;
              commitCoalesced(
                elements.map((e) => (composite.has(e.id) ? ({ ...e, src: composite.get(e.id)!.src } as El) : e)),
                "timeline-scrub"
              );
            }}
            onTogglePlay={() => setTimelinePlaying((v) => !v)}
            onFocusTrack={setTimelineFocusedTrackId}
            onAddKeyframe={(trackId) => void captureTimelineKeyframe(trackId, timelinePlayhead)}
            onRemoveKeyframe={(trackId, frameIndex) =>
              updateActivePage({ animTimeline: removeKeyframe(animTimeline, trackId, frameIndex) })
            }
            onMoveKeyframe={(trackId, from, to) =>
              updateActivePage({ animTimeline: moveKeyframe(animTimeline, trackId, from, to) })
            }
            onRemoveTrack={(trackId) => updateActivePage({ animTimeline: removeTrack(animTimeline, trackId) })}
          />
        </Suspense>
      )}
      {dialogueBatchOpen && (
        <Suspense fallback={null}>
          <StudioDialogueBatchPanel
            pages={pages}
            currentPageId={activePage.id}
            selectedId={selectedId}
            selectedIds={marqueeIds.length > 0 ? marqueeIds : selectedId ? [selectedId] : []}
            mobileKeyboardInset={mobileKeyboardInset}
            onClose={() => setDialogueBatchOpen(false)}
            onSelectElement={selectDialogueElement}
            onPatchText={patchDialogueText}
            onApplyReplace={applyDialogueReplacePlan}
            onSplitText={splitDialogueText}
            onMergeWithNext={mergeDialogueTextWithNext}
            onTransferElement={transferDialogueText}
            onConvertTextToBubble={convertDialogueTextToBubble}
            onConvertTextsToBubbles={convertDialogueTextsToBubbles}
            onApplyFormat={applyDialogueMultiFormat}
            onApplyDialogueRuby={applyDialogueRuby}
            onClearDialogueRuby={clearDialogueRuby}
            onImportInterchange={importDialogueInterchange}
          />
        </Suspense>
      )}
      {dialogueTranslateOpen && (
        <Suspense fallback={null}>
          <StudioDialogueTranslatePanel
            pages={pages}
            configured={textAiConfigured}
            providerLabel={activeServerAiProviderLabel}
            activeLocale={activeDialogueLocale}
            availableLocales={dialogueLocalesForPages(pages)}
            coverageFor={(locale) => dialogueTranslationCoverage(pages, locale)}
            targetLocale={translateTargetLocale}
            onTargetLocaleChange={setTranslateTargetLocale}
            glossary={translateGlossary}
            onGlossaryChange={setTranslateGlossary}
            busy={translateBusy}
            progress={translateProgress}
            error={translateError}
            draft={translateDraft}
            onGenerate={(cardContexts) => void executeGenerateTranslations(cardContexts)}
            onDraftChange={patchTranslateDraft}
            onApplyDraft={applyTranslationDraft}
            onDiscardDraft={() => setTranslateDraft(null)}
            onSwitchLocale={switchToDialogueLocale}
            onClose={() => {
              dialogueOcr.cancelScan();
              setDialogueTranslateOpen(false);
            }}
            workScope={workId ?? authorizedWorkAssetScopeId ?? undefined}
            qaOpen={dialogueTranslateOpen === "qa"}
            onQaOpenChange={(open) => setDialogueTranslateOpen(open ? "qa" : "translate")}
            reviewOpen={dialogueTranslateOpen === "review"}
            onReviewOpenChange={(open) => setDialogueTranslateOpen(open ? "review" : "translate")}
            onReviewTextChange={(pageId, elId, locale, text) =>
              commitPages(
                updateDialogueTranslationText(pages, {
                  pageId,
                  elId,
                  locale,
                  text,
                  visibleLocale: activeDialogueLocale,
                }) as PageState[]
              )
            }
            onReviewStatusChange={(pageId, elId, locale, status) =>
              commitPages(
                setDialogueReviewStatus(pages, { pageId, elId, locale, status }) as PageState[]
              )
            }
            {...dialogueOcr.panelProps}
            onCommitPages={commitPages}
            webtoonTheme={webtoonTheme}
            onRevealCue={selectDialogueElement}
          />
        </Suspense>
      )}
      {masterPanelOpen && (
        <Suspense fallback={null}>
          <StudioMasterPagePanel
            editMode={masterEditMode}
            masterCount={master.elements.length}
            pages={pages}
            currentPageId={activePage.id}
            onToggleEditMode={() => {
              if (collaborationDocumentLocked) {
                setError(collaborationLockMessage());
                return;
              }
              setMasterEditMode((v) => !v);
              setSelectedId(null);
              setMarqueeIds([]);
            }}
            onToggleHideMaster={(pageId) => commitPages(togglePageHideMaster(pages, pageId))}
            onClearMaster={() => {
              if (collaborationDocumentLocked) {
                setError(collaborationLockMessage());
                return;
              }
              setMaster(createEmptyDocumentMaster<El>());
              setSharedDocumentNotice(null);
              setSelectedId(null);
              setMarqueeIds([]);
            }}
            onClose={() => {
              setMasterPanelOpen(false);
              setMasterEditMode(false);
              setSelectedId(null);
              setMarqueeIds([]);
            }}
          />
        </Suspense>
      )}

      {aiNoticeOpen && (
        <AiAssetNotice onCancel={cancelAiNotice} onAcknowledge={acknowledgeAiNotice} />
      )}

      {editingFallbackToModal ? (
        <Suspense fallback={null}>
          <StudioTextEditFallbackModal
            pendingText={editing?.pendingText}
            key={editing!.id}
            elementId={editing!.id}
            elementById={elementById}
            onCommit={commitEditText}
            onCancel={cancelEditText}
          />
        </Suspense>
      ) : null}
    </>
  );
});
