/**
 * Character Shaper — the workshop shell (summary bar · slot rail · shelf · viewport + HUD ·
 * inspector · output dock) rendered as a modal over the studio, on top of the existing poser host.
 *
 * Keyboard (inside the dialog only): `Esc` closes drawer → expanded mobile sheet → 표면 드로잉 →
 * dialog; `⌘Z / ⇧⌘Z` go to the Shaper history (the runtime keeps them while paint mode owns undo);
 * `T` toggles the turntable; `B` toggles 표면 드로잉; digits jump slots while focus is in the rail.
 * Tab trapping, first focus and focus return are the poser runtime's (`h.dialogRef` /
 * `h.closeButtonRef`), exactly as in `StudioVrmPoserDialog`.
 */
import { Maximize2, Minimize2, PanelRightClose, PanelRightOpen, Upload, UserRound, X } from "lucide-react";
import { memo, useEffect, useId, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useModalBackgroundInert } from "@/shared/lib/use-modal-background-inert";

import { STUDIO_FOCUS_RING, StudioEmptyState } from "../../studio-panel-ui";
import { CharacterPresetShelfSkeleton } from "./CharacterPresetShelfSkeleton";
import { StudioVrmPoserViewport } from "../../vrm/StudioVrmPoserViewport";
import { StudioVrmWebglRecoveryBanner } from "../../vrm/StudioVrmWebglRecoveryBanner";
import { useStudio3dVisualViewport } from "../../scene-3d/viewport-ui/useStudio3dVisualViewport";
import "./studio-character-sculpt-workspace.css";
import "../../scene-3d/viewport-ui/studio-3d-illustrated-chrome.css";
import "../../scene-3d/viewport-ui/studio-3d-reference-workspace.css";
import { useCharacterShaperBodyFlag } from "./character-sculpt-dom-flags";
import { characterEditCategory } from "./character-sculpt-reference-model";
import { CharacterCreationDrawer } from "./CharacterCreationDrawer";
import { CharacterShaperLibrary } from "./CharacterSculptLibrary";
import { CharacterShaperCategoryRail, CharacterShaperSubslotTabs } from "./CharacterSculptCategoryRail";
import { CharacterShaperPerformanceStrip } from "./CharacterSculptPerformanceStrip";

import {
  CHARACTER_SHAPER_DESKTOP_QUERY,
  CHARACTER_SHAPER_TABLET_QUERY,
  CHARACTER_SHAPER_TOUCH_PORTRAIT_QUERY,
  CHARACTER_SHAPER_TOUCH_LANDSCAPE_QUERY,
  createCharacterShaperUiState,
  isCharacterShaperTypingTarget,
  pushCharacterShaperKeyLayer,
  reduceCharacterShaperUiState,
} from "./character-sculpt-ui-model";
import { commitCharacterPresetSelection } from "./character-preset-commit";
import { resolveCharacterShaperGazeForPosePreset } from "./character-sculpt-camera-runtime";
import { useCharacterShaperOutputSettings, useCharacterShaperSessionSettings } from "./character-sculpt-session-settings";
import { CharacterShaperAxisGizmo } from "./CharacterSculptAxisGizmo";
import { CharacterShaperCompositionGuide } from "./CharacterSculptCompositionGuide";
import { CharacterBackplateControls } from "./CharacterBackplateControls";
import { CharacterBackplateLayer } from "./CharacterBackplateLayer";
import { backplateCameraHost, backplateHostView, useCharacterBackplate } from "./useCharacterBackplate";
import { characterHairView } from "./character-hair-sheets";
import { CharacterHairPreviewColors, CharacterHairPreviewView } from "./character-hair-thumbnail-source";
import { CharacterDetailViewButton } from "./CharacterDetailView";
import { useCharacterDetailView } from "./useCharacterDetailView";
import { CharacterShaperCameraControls } from "./CharacterSculptCameraControls";
import { useCharacterFrontLight } from "./useCharacterFrontLight";
import { CharacterShaperGestureGuide } from "./CharacterSculptGestureGuide";
import { useCharacterShaperGestureGuide } from "./useCharacterSculptGestureGuide";
import { CharacterCastSheet } from "./CharacterCastSheet";
import { useCharacterCastEditor } from "./use-character-cast-editor";
import { CharacterInspectorTabs } from "./CharacterInspectorTabs";
import { CharacterShaperInspector } from "./CharacterSculptInspector";
import { CharacterShaperMobileSheet } from "./CharacterSculptMobileSheet";
import { CharacterShaperOutputDock } from "./CharacterSculptOutputDock";
import { CharacterShaperPaintHud } from "./CharacterSculptPaintHud";
import { CharacterShaperReferenceDrawer } from "./CharacterSculptReferenceDrawer";
import { CharacterShaperSheetTabs } from "./CharacterSculptSheetTabs";
import { CharacterShaperShelf } from "./CharacterSculptShelf";
import { CharacterShaperSlotRail } from "./CharacterSculptSlotRail";
import { CharacterShaperSummaryBar } from "./CharacterSculptSummaryBar";
import { CharacterShaperViewportHud } from "./CharacterSculptViewportHud";

import type { CharacterPresetModifiers, CharacterSlotEntry, CharacterSlotKind } from "./character-sculpt-contract";
import type { CharacterShaperDrawerMode, StudioCharacterShaperDialogProps } from "./character-sculpt-ui-contract";
import type { CharacterShaperLayout } from "./character-sculpt-ui-model";
import type { LoadStatus } from "../../vrm/StudioVrmPoserTypes";
import type { ChangeEvent, ReactNode, RefObject } from "react";

import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { ModalStatusSlot } from "@/shared/components/modal-status-slot";

type MobileSheetTab = "shelf" | "inspector" | "view";

const COMMIT_NOTICE_MS = 4000;
const CharacterViewport = memo(StudioVrmPoserViewport);
const DIALOG_ROOT_CLASS = cn(
  "fixed inset-0 z-[80] isolate overflow-hidden overscroll-none bg-scrim/85 text-fg",
  "pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_button]:min-w-11",
  "pointer-coarse:[&_input:not([type=range]):not([type=checkbox]):not([type=color])]:min-h-11 pointer-coarse:[&_input[type=range]]:h-11 pointer-coarse:[&_select]:min-h-11 pointer-coarse:[&_summary]:min-h-11",
);

/** The shared viewport explicitly yields navigation chrome to this shell. */
const VIEWPORT_WRAPPER_CLASS = "relative grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] bg-card";

export function StudioCharacterShaperDialog({ h, binding, assets, onOpenAdvanced, onInsertLtLayers, outputTarget = "canvas", projectFile }: StudioCharacterShaperDialogProps) {
  const t = useT();
  const bt = useBilingual("CharacterCreationDrawer");
  useCharacterShaperBodyFlag();
  useStudio3dVisualViewport(h.dialogRef as RefObject<HTMLElement | null>);
  useModalBackgroundInert(h.dialogRef as RefObject<HTMLElement | null>, true, { lockScroll: false });
  const isDesktop = useMediaQuery(CHARACTER_SHAPER_DESKTOP_QUERY);
  const isTablet = useMediaQuery(CHARACTER_SHAPER_TABLET_QUERY);
  const touchLandscape = useMediaQuery(CHARACTER_SHAPER_TOUCH_LANDSCAPE_QUERY);
  const touchLayout = useMediaQuery(`${CHARACTER_SHAPER_TOUCH_LANDSCAPE_QUERY}, ${CHARACTER_SHAPER_TOUCH_PORTRAIT_QUERY}`);
  const layout: CharacterShaperLayout = touchLayout ? "mobile" : isDesktop ? "desktop" : isTablet ? "tablet" : "mobile";
  const [ui, dispatch] = useReducer(reduceCharacterShaperUiState, undefined, () => createCharacterShaperUiState({ mobileSheet: layout === "mobile" ? "collapsed" : "half", inspectorOpen: layout !== "desktop" }));
  const { framing: outputFraming, setFraming: setOutputFraming } = useCharacterShaperOutputSettings();
  const backplate = useCharacterBackplate(backplateHostView(h));
  const sessionSettings = useCharacterShaperSessionSettings();
  const frontLight = useCharacterFrontLight(h);
  const setGazeMode = sessionSettings?.setGazeMode;
  const setGazeOffset = sessionSettings?.setGazeOffset;
  const lastAppliedGazePoseIdRef = useRef<string | null>(null);
  const previousSheetRef = useRef<"half" | "full">("half");
  const [mobileTab, setMobileTab] = useState<MobileSheetTab>("shelf");
  const [stageActionRoot, setStageActionRoot] = useState<HTMLDivElement | null>(null);
  const [compactLibraryOpen, setCompactLibraryOpen] = useState(false);
  const [compactExtrasOpen, setCompactExtrasOpen] = useState(false);
  const [compactToolsOpen, setCompactToolsOpen] = useState(false);
  const activeMobileTab = mobileTab === "view" && !touchLandscape ? "shelf" : mobileTab;
  const mobileTabs: readonly { readonly id: MobileSheetTab; readonly label: string }[] = [
    { id: "shelf", label: "프리셋" },
    { id: "inspector", label: "정밀 조절" },
    ...(touchLandscape ? [{ id: "view" as const, label: t("studio.character.workspace.view", "보기") }] : []),
  ];
  const [commitNotice, setCommitNotice] = useState<{ ok: boolean; text: string } | null>(null);
  // 터치 배치의 첫 사용 조작 안내. 데스크톱은 툴팁과 뷰포트 힌트가 같은 역할을 한다.
  // 짧은 가로 화면은 뷰포트가 낮아 자동으로 띄우지 않고, 보기 탭의 안내 버튼으로 연다.
  const gestureGuide = useCharacterShaperGestureGuide(layout === "mobile" && !touchLandscape);
  const fallbackTitleId = useId();
  const fallbackDescriptionId = useId();
  const inspectorId = useId();
  const inspectorTriggerRef = useRef<HTMLButtonElement>(null);
  const presetScrollRef = useRef<HTMLDivElement>(null);
  const sheetTabsId = useId();
  const compactLibraryId = useId();
  const drawerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const drawerReturnFocusRef = useRef<HTMLElement | null>(null);
  const restoreDrawerFocusRef = useRef(false);
  const paintReturnFocusRef = useRef<HTMLElement | null>(null);
  const restorePaintFocusRef = useRef(false);
  const previousPanelRef = useRef<{ readonly tab: typeof h.activePanelTab; readonly section: typeof h.activeCharacterSection } | null>(null);
  const keyHandlerRef = useRef<(event: KeyboardEvent) => boolean>(() => false);
  const titleId: string = typeof h.dialogTitleId === "string" ? h.dialogTitleId : fallbackTitleId;
  const descriptionId: string = typeof h.dialogDescriptionId === "string" ? h.dialogDescriptionId : fallbackDescriptionId;
  const status: LoadStatus = h.status ?? "empty";
  const hostPaintSelected: boolean | null =
    typeof h.texturePaintModeSelected === "boolean" ? h.texturePaintModeSelected : null;
  // 런타임에서 채색 여부를 알려 주지 않는 경우에만 패널 상태를 따른다.
  const paintActive = hostPaintSelected ?? ui.paintActive;
  const libraryVisible = layout === "mobile" && compactLibraryOpen && activeMobileTab === "shelf" && ui.mobileSheet !== "collapsed";
  const guideVisible = layout === "mobile" && gestureGuide.open && !paintActive && ui.drawer === null && (!libraryVisible || gestureGuide.requested);
  const modelReady = status === "ready";
  const errorMessageRaw: string = typeof h.error === "string" ? h.error : "";
  const errorMessage: string = /DedicatedWorker|ownership lock|sqlite unavailable/iu.test(errorMessageRaw)
    ? "다른 창에서 로컬 저장소를 사용 중이라 이번 세션에서 임시로 열려요. 아래 샘플 캐릭터로 바로 시작할 수 있어요."
    : errorMessageRaw;
  const busyReason = binding.busyReason;
  const detail = useCharacterDetailView(h, binding, ui.activeSlot, paintActive || backplate.panelOpen || ui.advanced,
    text => setCommitNotice({ ok: false, text }));
  const suspendCut = detail.inspectingStageCharacter && backplate.source?.kind === "cut";

  // 런타임에서 채색 모드를 바꿀 때도 Esc와 단축키가 화면에 보이는 도구를 따르게 한다.
  useEffect(() => {
    if (hostPaintSelected !== null && hostPaintSelected !== ui.paintActive) {
      dispatch({ type: "set-paint", active: hostPaintSelected });
    }
  }, [ui.paintActive, hostPaintSelected]);

  useEffect(() => {
    if (commitNotice === null) return;
    const timer = window.setTimeout(() => setCommitNotice(null), COMMIT_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [commitNotice]);

  const enterPaint = () => {
    paintReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousPanelRef.current = {
      tab: typeof h.activePanelTab === "string" ? h.activePanelTab : "pose",
      section: typeof h.activeCharacterSection === "string" ? h.activeCharacterSection : "forge",
    };
    h.handlePanelTabChange("character");
    h.handleCharacterSectionChange("surface");
    setCompactToolsOpen(false);
    dispatch({ type: "set-paint", active: true });
  };

  const exitPaint = () => {
    restorePaintFocusRef.current = true;
    h.cancelActiveTexturePaintStroke?.();
    const previous = previousPanelRef.current;
    previousPanelRef.current = null;
    const restoreTab = previous && !(previous.tab === "character" && previous.section === "surface") ? previous.tab : "pose";
    h.handlePanelTabChange(restoreTab);
    if (restoreTab === "character" && previous && previous.section !== "surface") {
      h.handleCharacterSectionChange(previous.section);
    }
    dispatch({ type: "set-paint", active: false });
  };

  const togglePaint = () => {
    binding.cancelPreview?.();
    if (paintActive) exitPaint();
    else enterPaint();
  };

  useEffect(() => {
    if (paintActive) {
      const dialog = h.dialogRef.current;
      if (dialog instanceof HTMLElement) {
        dialog.querySelector<HTMLElement>('[data-character-shaper-paint-panel] button:not(:disabled)')?.focus({ preventScroll: true });
      }
      return;
    }
    if (!restorePaintFocusRef.current) return;
    restorePaintFocusRef.current = false;
    const target = paintReturnFocusRef.current;
    paintReturnFocusRef.current = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }, [paintActive, h.dialogRef]);

  const openDrawer = (mode: Exclude<CharacterShaperDrawerMode, null>) => {
    binding.cancelPreview?.();
    if (ui.drawer === null) {
      drawerReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    dispatch({ type: "open-drawer", mode });
  };

  const closeDrawer = () => {
    restoreDrawerFocusRef.current = true;
    dispatch({ type: "close-drawer" });
  };

  useEffect(() => {
    if (ui.drawer !== null) {
      drawerRef.current?.focus({ preventScroll: true });
      return;
    }
    if (!restoreDrawerFocusRef.current) return;
    restoreDrawerFocusRef.current = false;
    const target = drawerReturnFocusRef.current;
    drawerReturnFocusRef.current = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }, [ui.drawer]);
  const requestClose = () => {
    if (h.isCapturing) return;
    binding.cancelPreview?.();
    h.cancelActiveTexturePaintStroke?.();
    h.cancelPendingPoseShare?.();
    h.onClose();
  };
  const inspecting = layout === "mobile" ? activeMobileTab === "inspector" : ui.inspectorOpen;
  const selectPart = (slot: CharacterSlotKind) => {
    binding.cancelPreview?.();
    detail.openForSlot(slot, inspecting && slot !== ui.activeSlot);
    dispatch({ type: "select-slot", slot });
  };
  const selectSlot = (slot: CharacterSlotKind) => {
    if (slot !== ui.activeSlot && presetScrollRef.current) presetScrollRef.current.scrollTop = 0;
    selectPart(slot);
    if (layout === "mobile") {
      setCompactLibraryOpen(false);
      setMobileTab("shelf");
      if (ui.mobileSheet === "collapsed") dispatch({ type: "set-mobile-sheet", sheet: "half" });
    }
  };

  // 호스트에는 hover 후보가 먼저 표시된다. 확정 포즈가 없는 경우에도 후보의 시선을 가져오지 않는다.
  const activePoseId = binding.snapshot.activePoseId;

  useEffect(() => {
    if (!activePoseId || activePoseId === lastAppliedGazePoseIdRef.current) return;
    lastAppliedGazePoseIdRef.current = activePoseId;
    const resolvedGaze = resolveCharacterShaperGazeForPosePreset(activePoseId);
    if (resolvedGaze && setGazeMode && setGazeOffset) {
      setGazeMode(resolvedGaze.gazeMode);
      setGazeOffset(resolvedGaze.gazeOffset);
    }
  }, [activePoseId, setGazeMode, setGazeOffset]);

  const commitEntry = (entry: CharacterSlotEntry, modifiers?: CharacterPresetModifiers) => {
    const result = commitCharacterPresetSelection(binding, entry, modifiers, sessionSettings, activePoseId, lastAppliedGazePoseIdRef);
    if (!result.ok) {
      setCommitNotice({ ok: false, text: result.reason ?? t("studio.r3c04Status.shaper.dialog.commitUnavailable", "지금은 적용할 수 없어요.") });
      return;
    }
    const detail = modifiers?.mirrorPose && entry.apply.kind === "pose" ? bt(" · 좌우 반전", " · Mirrored")
      : modifiers?.preserveColor ? bt(" · 색상 유지", " · Color kept") : "";
    const label = entry.labelEn ? bt(entry.label, entry.labelEn) : entry.label;
    const hand = entry.apply.kind === "hand-pose" ? result.plan.steps.find(step => step.kind === "hand-pose")?.side : null;
    if (hand === undefined) return setCommitNotice({ ok: true, text: bt("손 모양이 그대로예요.", "The hand pose is unchanged.") });
    const appliedTo = !hand ? "" : hand === "both" ? bt("양손 · ", "Both hands · ")
      : hand === "left" ? bt("왼손 · ", "Left hand · ") : bt("오른손 · ", "Right hand · ");
    setCommitNotice({ ok: true, text: `${appliedTo}${label} ${bt("적용됨", "applied")}${detail}` });
  };

  const setQuery = (query: string) => dispatch({ type: "set-query", query });
  const setTag = (tag: string | null) => dispatch({ type: "set-tag", tag });
  const setHovered = (entryId: string | null) => dispatch({ type: "hover-entry", entryId });

  const toggleAdvanced = () => {
    binding.cancelPreview?.();
    const next = !ui.advanced;
    dispatch({ type: "set-advanced", advanced: next });
    if (next) onOpenAdvanced?.();
  };
  const changeMobileSheet = (sheet: "collapsed" | "half" | "full") => {
    if (sheet === "collapsed") {
      binding.cancelPreview?.();
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest("[data-character-shaper-sheet]")) {
        const dialog = h.dialogRef.current;
        if (dialog instanceof HTMLElement) {
          dialog.querySelector<HTMLElement>("[data-character-viewport-focus]")?.focus({ preventScroll: true });
        }
      }
    }
    dispatch({ type: "set-mobile-sheet", sheet });
  };

  const selectMobileTab = (tab: MobileSheetTab) => {
    if (tab === "inspector" && !inspecting) detail.openIrisInspector();
    setMobileTab(tab);
    if (ui.mobileSheet === "collapsed") dispatch({ type: "set-mobile-sheet", sheet: "half" });
  };

  const handleKeyDown = (event: KeyboardEvent): boolean => {
    // While 고급 편집 shows the legacy builder, its own runtime owns every shortcut.
    if (ui.advanced) return false;
    const target = event.target;
    const typing = isCharacterShaperTypingTarget(target);
    const key = event.key;

    if (key === "Escape") {
      if (event.defaultPrevented) return false;
      const searchInput = target instanceof HTMLInputElement && target.dataset.characterShaperSearch === "true" ? target : null;
      if (searchInput && searchInput.value.length > 0) {
        // The shelf clears its draft on this same event; only keep the runtime from closing.
        event.preventDefault();
        return true;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (backplate.closePanel()) return true;
      if (binding.previewEntryId && binding.cancelPreview) {
        binding.cancelPreview();
        return true;
      }
      if (guideVisible) {
        gestureGuide.dismiss();
        return true;
      }
      if (ui.drawer === null && paintActive) {
        exitPaint();
        return true;
      }
      if (!ui.drawer && detail.presetId) { detail.restore(); return true; }
      const next = reduceCharacterShaperUiState(ui, { type: "escape", layout });
      if (next !== ui) {
        if (ui.drawer !== null) closeDrawer();
        else if (next.mobileSheet !== ui.mobileSheet) changeMobileSheet(next.mobileSheet);
        else if (ui.paintActive && !next.paintActive) exitPaint();
        return true;
      }
      requestClose();
      return true;
    }

    const modifier = event.metaKey || event.ctrlKey;
    if (modifier && !event.altKey && (key === "z" || key === "Z" || key === "y" || key === "Y")) {
      if (typing) return false;
      // Paint mode: the runtime routes ⌘Z to the texture-paint stroke history.
      if (paintActive) return false;
      event.preventDefault();
      event.stopImmediatePropagation();
      const redo = key === "y" || key === "Y" || event.shiftKey;
      if (redo) binding.redo();
      else binding.undo();
      return true;
    }

    if (typing || modifier || event.altKey) return false;

    if (key === "t" || key === "T") {
      if (paintActive || !modelReady) return false;
      event.preventDefault();
      h.setTurntable?.((value: boolean) => !value);
      return true;
    }

    if (key === "b" || key === "B") {
      const inViewport = target instanceof Element && target.closest("[data-character-shaper-viewport]") !== null;
      // Inside the paint viewport, B selects the brush tool (the canvas owns that key).
      if (paintActive && inViewport) return false;
      if (!paintActive && !modelReady) return false;
      event.preventDefault();
      togglePaint();
      return true;
    }

    return false;
  };

  useEffect(() => {
    keyHandlerRef.current = handleKeyDown;
  });

  useEffect(() => pushCharacterShaperKeyLayer((event) => keyHandlerRef.current(event), window), []);

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    binding.cancelPreview?.();
    void h.handleFileChange?.(event);
  };

  const toggleMobileLibrary = () => {
    binding.cancelPreview?.();
    setCompactLibraryOpen(!libraryVisible);
    setMobileTab("shelf");
    changeMobileSheet(libraryVisible ? "collapsed" : "full");
  };
  const showCreatedCharacter = () => {
    if (layout === "mobile") {
      setCompactLibraryOpen(false);
      changeMobileSheet("collapsed");
      drawerReturnFocusRef.current = h.dialogRef.current?.querySelector<HTMLElement>("[data-character-viewport-focus]") ?? null;
    }
    closeDrawer();
  };

  const summaryBar = (
    <CharacterShaperSummaryBar
      libraryToggle={layout === "mobile" && assets && !paintActive && ui.drawer === null ? {
        expanded: libraryVisible, panelId: compactLibraryId, onToggle: toggleMobileLibrary,
      } : undefined}
      onStageActionRoot={setStageActionRoot}
      h={h}
      binding={binding}
      handDetail={detail.handDetail}
      advanced={ui.advanced}
      onToggleAdvanced={toggleAdvanced}
      onClose={requestClose}
      titleId={titleId}
      descriptionId={descriptionId}
    />
  );

  const emptyState = (
    <div className="flex h-full min-h-0 flex-col justify-center p-3">
      <StudioEmptyState
        icon={<UserRound size={20} aria-hidden />}
        title={status === "error" ? t("studio.r3c04Status.shaper.dialog.modelLoadFailed", "모델을 불러오지 못했어요") : t("studio.r3c04Status.shaper.dialog.loadPrompt", "VRM 캐릭터를 불러오세요")}
        description={
          status === "error"
            ? errorMessage || t("studio.r3c04Status.shaper.dialog.loadHint", "파일 형식이나 경로를 확인한 뒤 다시 시도해 주세요.")
            : "샘플 캐릭터로 바로 시작하거나 내 .vrm 파일을 올릴 수 있어요."
        }
        action={
          <>
            <button
              type="button"
              onClick={() => h.handleSampleLoad?.()}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent/60 bg-accent px-3 text-[0.78rem] font-semibold text-on-accent hover:bg-accent-2",
                STUDIO_FOCUS_RING,
              )}
            >
              <UserRound size={14} aria-hidden />
              샘플 캐릭터 불러오기
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-[0.78rem] font-semibold text-fg-2 hover:bg-raised hover:text-fg",
                STUDIO_FOCUS_RING,
              )}
            >
              <Upload size={14} aria-hidden />
              VRM 업로드
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".vrm"
              multiple
              tabIndex={-1}
              aria-label="VRM 파일 선택"
              className="sr-only"
              onChange={onFileChange}
            />
          </>
        }
      />
    </div>
  );

  const phoneShelf = layout === "mobile" && !touchLandscape && !isTablet && modelReady && activeMobileTab === "shelf";
  const setInspectorOpen = (open: boolean) => {
    if (open && !inspecting) detail.openIrisInspector();
    if (ui.inspectorOpen !== open) { binding.cancelPreview?.(); setHovered(null); dispatch({ type: "set-inspector", open }); }
  };
  const castEditor = useCharacterCastEditor(h, binding);
  const presetShelf = status === "loading" ? <CharacterPresetShelfSkeleton /> : status === "empty" || status === "error" ? emptyState : (
    <CharacterShaperShelf
      binding={binding}
      compact={layout !== "tablet"} phone={phoneShelf}
      columns={layout === "desktop" || phoneShelf ? 3 : 2}
      slot={ui.activeSlot}
      query={ui.query}
      tag={ui.tag}
      onQueryChange={setQuery}
      onTagChange={setTag}
      onHoverEntry={setHovered}
      onCommitEntry={commitEntry}
    />
  );

  // 음영과 선 등 직접 조절한 값은 실행 취소 목록의 마지막 작업과 다를 수 있다.
  const recent = inspecting ? null : binding.history.recentLabels[0];
  const visibleFeedback = commitNotice?.text ?? (recent ? bt("최근 변경", "Last change") + " · " + recent : null);
  const commitNoticeNode = visibleFeedback !== null ? (
    <p role="status" title={visibleFeedback} data-testid="character-shaper-change-feedback" data-character-change-notice={commitNotice ? "now" : "recent"}
      className={cn(
        "min-w-0 truncate rounded-xl border px-3 py-1.5 text-center text-xs font-semibold",
        layout === "desktop" ? "mx-3 mb-2 mt-1 shrink-0" : layout === "mobile" && inspecting && "mx-2 mb-1 shrink-0",
        commitNotice?.ok === false
          ? "border-warn/45 bg-panel text-warn"
          : "border-accent/40 bg-panel text-accent",
      )}
    >
      {visibleFeedback}
    </p>
  ) : null;

  const shelfContent = layout !== "desktop" && assets ? (
    <div data-character-compact-shelf="" className="flex h-full min-h-0 flex-col">
      {libraryVisible ? commitNoticeNode : <div data-character-library-bar="" className="flex min-w-0 shrink-0 items-center gap-1 border-b border-line pr-2">
        <button type="button" className={cn("min-h-11 shrink-0 px-3 text-start text-sm text-fg", STUDIO_FOCUS_RING)}
          title={t("studio.character.library.title", "캐릭터 라이브러리")}
          aria-expanded={compactLibraryOpen} aria-controls={compactLibraryId} onClick={layout === "mobile" ? toggleMobileLibrary : () => setCompactLibraryOpen(value => !value)}>
          {phoneShelf && <UserRound size={18} aria-hidden />}<span>{t("studio.character.library.title", "캐릭터 라이브러리")}</span>
        </button>
        {commitNoticeNode}
      </div>}
      <div id={compactLibraryId} data-character-library-scroll="" className="min-h-0 flex-1 overflow-y-auto" hidden={!compactLibraryOpen}>
        {compactLibraryOpen && <CharacterShaperLibrary h={h} binding={binding} assets={assets}
          onBack={libraryVisible ? () => setCompactLibraryOpen(false) : undefined}
          onCreate={() => openDrawer("generate")} />}
      </div>
      {!compactLibraryOpen && <div data-character-preset-content="" className="min-h-0 flex-1">{presetShelf}</div>}
    </div>
  ) : layout === "desktop" ? presetShelf : (<>
    {commitNoticeNode}<div data-character-preset-content="" className="min-h-0 flex-1">{presetShelf}</div>
  </>);

  const inspector = (
    <CharacterShaperInspector h={h} binding={binding} slot={ui.activeSlot} hoveredEntryId={ui.hoveredEntryId}
      onApplied={text => setCommitNotice({ ok: true, text })} onOpenCast={castEditor?.open}
      onClose={layout === "mobile" ? () => changeMobileSheet("collapsed") : undefined} />
  );

  const drawer = ui.drawer !== null ? (
    <div
      ref={drawerRef}
      tabIndex={-1}
      role="region"
      aria-label={ui.drawer === "generate" ? bt("캐릭터 만들기", "Create character") : "참고 도구"}
      data-character-shaper-drawer={ui.drawer}
      className={cn(
        "absolute inset-y-0 left-0 z-30 flex min-h-0 flex-col overflow-hidden border-r border-line bg-panel shadow-[12px_0_40px_oklch(0.05_0.01_70/0.45)] outline-none",
        layout === "mobile" ? "right-0" : "w-[min(30rem,80vw)]",
      )}
    >
      {ui.drawer === "generate" ? <CharacterCreationDrawer h={h} binding={binding} onClose={closeDrawer} onCreated={showCreatedCharacter} /> : <CharacterShaperReferenceDrawer
        h={h}
        binding={binding}
        mode={ui.drawer}
        onModeChange={(mode) => dispatch({ type: "open-drawer", mode })}
        onClose={closeDrawer}
      />}
    </div>
  ) : null;

  const renderViewport = (className?: string) => {
    const gestureGuideMode = guideVisible ? (gestureGuide.requested ? "full" : "brief") : undefined;
    const viewport = (
    <div data-character-shaper-viewport="true" data-gesture-guide-mode={gestureGuideMode} className={cn(VIEWPORT_WRAPPER_CLASS, "flex-1")}>
      <div data-character-shaper-stage="true" className="relative grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)]">
        <CharacterBackplateLayer backplate={backplate} framing={outputFraming} suspended={suspendCut} />
        <CharacterViewport h={h} presentation="shaper" framingPoseId={activePoseId ?? undefined}
          stillPreview={!paintActive && !ui.drawer && !busyReason && (!binding.previewEntryId || detail.groomPreview || (detail.handDetail && binding.compareActive))} />
        <CharacterShaperCompositionGuide framing={outputFraming} />
        <CharacterBackplateControls backplate={backplate} h={backplateCameraHost(h)} framing={outputFraming} hidden={paintActive} suspendGuides={suspendCut} />
      </div>
      {!paintActive && !touchLandscape ? (
        <CharacterShaperViewportHud h={h} detailId={detail.presetId} binding={binding} onHandNotice={setCommitNotice} onInsertLtLayers={onInsertLtLayers} compact={layout === "mobile"}
          compactToolsOpen={compactToolsOpen} onCompactToolsOpenChange={setCompactToolsOpen} onShowGuide={layout === "mobile" ? gestureGuide.show : undefined} />
      ) : null}
      {guideVisible ? <CharacterShaperGestureGuide brief={!gestureGuide.requested} onDismiss={gestureGuide.dismiss} /> : null}
      {!paintActive && layout !== "mobile" ? <CharacterShaperAxisGizmo h={h} /> : null}
      {touchLandscape && !paintActive && (activeMobileTab !== "view" || ui.mobileSheet === "collapsed") ? <CharacterDetailViewButton view={detail} floating /> : null}
      {layout === "mobile" && !paintActive ? (
        <button type="button" data-character-viewport-focus="true"
          aria-pressed={ui.mobileSheet === "collapsed"}
          aria-label={ui.mobileSheet === "collapsed"
            ? t("studio.character.workspace.showTools", "편집 도구 펼치기")
            : t("studio.character.workspace.focusModel", "모델 크게 보기")}
          onClick={() => {
            if (ui.mobileSheet === "collapsed") changeMobileSheet(previousSheetRef.current);
            else { previousSheetRef.current = ui.mobileSheet; changeMobileSheet("collapsed"); }
          }}
          className={cn("absolute right-1.5 top-1.5 z-30 inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-panel/95 px-2 text-xs font-semibold text-fg shadow-sm", STUDIO_FOCUS_RING)}>
          {ui.mobileSheet === "collapsed" ? <Minimize2 size={16} aria-hidden /> : <Maximize2 size={16} aria-hidden />}
          {ui.mobileSheet === "collapsed" ? t("studio.character.workspace.tools", "도구") : t("studio.character.workspace.expand", "크게")}
        </button>
      ) : null}
      {paintActive ? (
        <div data-character-shaper-paint-panel="true" className="min-h-0 min-w-0 border-t border-line bg-panel">
          <CharacterShaperPaintHud h={h} onExit={exitPaint} compact={layout === "mobile"} />
        </div>
      ) : null}
      {layout !== "mobile" && !paintActive ? (
        <button
          type="button"
          ref={inspectorTriggerRef}
          aria-expanded={ui.inspectorOpen}
          aria-controls={layout === "desktop" ? inspectorId + "-panel" : inspectorId}
          title={ui.inspectorOpen ? "정밀 조절 패널 닫기" : "정밀 조절 패널 열기"}
          onClick={() => setInspectorOpen(!ui.inspectorOpen)}
          className={cn(
            "absolute bottom-14 right-16 z-20 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line/70 bg-panel/85 px-3 text-xs font-semibold text-fg-2 shadow-sm xl:bottom-2",
            "transition-colors hover:bg-accent-soft hover:text-accent motion-reduce:transition-none",
            STUDIO_FOCUS_RING,
            ui.inspectorOpen && "border-accent/50 text-accent",
          )}
        >
          {ui.inspectorOpen ? <PanelRightClose size={15} aria-hidden /> : <PanelRightOpen size={15} aria-hidden />}
          정밀 조절
        </button>
      ) : null}
    </div>
    );
    return (
      <div data-character-shaper-model-workspace="true" data-compact-extras-open={!touchLandscape && !paintActive && compactExtrasOpen ? "true" : undefined} className={cn("flex min-h-0 min-w-0 flex-col bg-card", className)}>
        {!touchLandscape && !paintActive ? <CharacterShaperCameraControls h={h} detail={detail} slot={ui.activeSlot} frontLight={frontLight} compact onCompactExtrasOpenChange={setCompactExtrasOpen} /> : null}
        {viewport}
      </div>
    );
  };

  const dock = (
    <CharacterShaperOutputDock
      stageActionRoot={stageActionRoot}
      framing={outputFraming} onFramingChange={setOutputFraming}
      h={h} binding={binding}
      drawer={ui.drawer}
      onOpenDrawer={openDrawer}
      paintActive={paintActive}
      onTogglePaint={togglePaint}
      compact={layout === "mobile"}
      collapsedSettings
      outputTarget={outputTarget}
      projectFile={projectFile}
    />
  );

  let middle: ReactNode;
  if (layout === "mobile") {
    middle = (
      <div className="relative flex min-h-0 min-w-0 flex-col">
        <div
          inert={ui.drawer !== null ? true : undefined}
          data-character-shaper-mobile-body="true"
          data-library-open={libraryVisible || undefined}
          data-tools-open={ui.mobileSheet !== "collapsed" && !paintActive ? "true" : undefined}
          className="flex min-h-0 flex-1 flex-col"
        >
          {renderViewport("min-h-0 flex-1")}
          <div data-character-shaper-mobile-tools="true" hidden={paintActive} className={paintActive ? "hidden" : "relative z-30 flex shrink-0 flex-col bg-panel"}>
          <CharacterShaperCategoryRail activeSlot={ui.activeSlot} onSelectSlot={selectSlot} binding={binding} mobile />
          <CharacterShaperMobileSheet
            state={ui.mobileSheet}
            onStateChange={changeMobileSheet}
            title="프리셋과 정밀 조절"
            header={<CharacterShaperSheetTabs tabs={mobileTabs} active={activeMobileTab} idBase={sheetTabsId} onSelect={selectMobileTab} />}
          >
            <div id={`${sheetTabsId}-panel`} data-character-sheet-panel="true" data-character-phone-presets={phoneShelf && !libraryVisible ? "true" : undefined}
              data-has-subslot-tabs={phoneShelf && characterEditCategory(ui.activeSlot).slots.length >= 2 ? "true" : undefined}
              data-has-commit-notice={phoneShelf && commitNotice !== null ? "true" : undefined} role="tabpanel"
              aria-labelledby={`${sheetTabsId}-${activeMobileTab}`} className="relative min-h-0 flex-1 overflow-hidden">
              {activeMobileTab !== "view" && !libraryVisible ? <CharacterShaperSubslotTabs castEditor={activeMobileTab === "shelf" && !compactLibraryOpen ? castEditor : undefined} phone={phoneShelf && !compactLibraryOpen}
                activeSlot={ui.activeSlot} binding={binding}
                onSelectSlot={phoneShelf ? selectSlot : selectPart}
              /> : null}
              {activeMobileTab === "shelf" ? shelfContent : activeMobileTab === "view" ? (
                <div data-character-shaper-view-tools="true" className="relative min-h-0">
                  <CharacterShaperCameraControls h={h} detail={detail} slot={ui.activeSlot} frontLight={frontLight} compact />
                  <CharacterShaperViewportHud h={h} detailId={detail.presetId} binding={binding} onHandNotice={setCommitNotice} onInsertLtLayers={onInsertLtLayers} compact onShowGuide={gestureGuide.show} />
                </div>
              ) : <>
                <div key={ui.activeSlot} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{inspector}</div>
                {commitNoticeNode}
              </>}
            </div>
          </CharacterShaperMobileSheet>
          </div>
        </div>
        {drawer}
      </div>
    );
  } else if (layout === "desktop") {
    middle = (
      <div data-character-shaper-main="true" data-character-reference-layout="three-column"
        data-inspector-column={ui.inspectorOpen ? "true" : undefined}
        className="relative grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)]">
        <div className="h-full min-h-0 min-w-0 overflow-hidden" inert={ui.drawer !== null ? true : undefined}>
          <CharacterShaperLibrary h={h} binding={binding} assets={assets} onCreate={() => openDrawer("generate")} />
        </div>
        <div data-character-reference-stage-column="true" className="flex min-h-0 min-w-0 flex-col"
          inert={ui.drawer !== null ? true : undefined}>
          {renderViewport("min-h-0 flex-1")}
          {!paintActive ? <CharacterShaperPerformanceStrip binding={binding} onCommitEntry={commitEntry} /> : null}
        </div>
        <div data-character-reference-controls="true" data-precision-open={ui.inspectorOpen}
          className="relative flex min-h-0 min-w-0 flex-col overflow-hidden" inert={ui.drawer !== null ? true : undefined}>
          <CharacterShaperCategoryRail activeSlot={ui.activeSlot} onSelectSlot={selectSlot} binding={binding} />
          <CharacterShaperSubslotTabs castEditor={ui.inspectorOpen ? undefined : castEditor} binding={binding} activeSlot={ui.activeSlot} onSelectSlot={selectSlot} />
          <CharacterInspectorTabs id={inspectorId} presetScrollRef={presetScrollRef} inspectorOpen={ui.inspectorOpen}
            select={setInspectorOpen} shelf={shelfContent} inspector={inspector} slot={ui.activeSlot} />
          {commitNoticeNode}
        </div>
        {drawer}
      </div>
    );
  } else {
    const showInspectorColumn = ui.inspectorOpen && !paintActive;
    middle = (
      <div
        data-character-shaper-main="true"
        data-character-tablet-workspace="true"
        data-inspector-column={showInspectorColumn ? "true" : undefined}
        className={cn(
          "grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)]",
          "grid-cols-[72px_280px_minmax(0,1fr)]",
        )}
      >
        <CharacterShaperSlotRail
          binding={binding}
          activeSlot={ui.activeSlot}
          onSelectSlot={selectSlot}
          orientation="vertical"
        />
        <div className="relative min-h-0 min-w-0 border-r border-line">
          <div inert={ui.drawer !== null ? true : undefined} className="flex h-full min-h-0 flex-col">
            {shelfContent}
          </div>
          {drawer}
        </div>
        {renderViewport()}
        {showInspectorColumn ? (
          <aside
            id={inspectorId}
            aria-label="정밀 조절"
            data-character-shaper-inspector="column"
            className="flex min-h-0 min-w-0 flex-col border-l border-line bg-panel"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3 py-2">
              <p className="text-sm font-bold text-fg">정밀 조절</p>
              <button
                type="button"
                aria-label="정밀 조절 닫기"
                onClick={() => {
                  dispatch({ type: "set-inspector", open: false });
                  inspectorTriggerRef.current?.focus({ preventScroll: true });
                }}
                className={cn(
                  "grid size-11 place-items-center rounded-xl text-fg-2 hover:bg-raised hover:text-fg",
                  STUDIO_FOCUS_RING,
                )}
              >
                <X size={16} aria-hidden />
              </button>
            </div>
            <div key={ui.activeSlot} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{inspector}</div>
          </aside>
        ) : null}
      </div>
    );
  }

  return createPortal(
    <div ref={h.dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}
      aria-busy={busyReason !== null || undefined} tabIndex={-1} data-studio-vrm-dialog="true"
      data-character-shaper="true" data-studio-3d-reference="tooncraft" data-character-shaper-layout={layout}
      data-character-shaper-landscape={touchLandscape ? "true" : undefined} data-character-shaper-paint={paintActive ? "true" : undefined}
      data-character-phone-presets-active={phoneShelf ? "true" : undefined}
      data-mobile-sheet-collapsed={layout === "mobile" && ui.mobileSheet === "collapsed" ? "true" : undefined}
      data-mobile-hud-floating={layout === "mobile" && !touchLandscape && (ui.mobileSheet === "collapsed" || (!paintActive && !compactToolsOpen)) ? "true" : undefined}
      className={DIALOG_ROOT_CLASS}>
      <div data-character-shaper-surface="true" className="relative mx-auto grid h-full max-h-full min-h-0 w-full max-w-[1600px] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-2xl border border-line bg-panel shadow-[0_24px_80px_oklch(0.05_0.01_70/0.55)]">
        <div data-character-shaper-header="true" className="min-w-0">
          {summaryBar}
          <StudioVrmWebglRecoveryBanner h={h} />
          <ModalStatusSlot className="flex min-w-0 justify-end px-2 pb-1.5 empty:hidden [&_button]:size-11" />
        </div>
        <CharacterHairPreviewColors.Provider value={binding.profile.originalHairColors ?? null}>
          <CharacterHairPreviewView.Provider value={characterHairView(detail.presetId ?? h.activeCameraId)}>{middle}</CharacterHairPreviewView.Provider>
        </CharacterHairPreviewColors.Provider>
        {dock}
        {castEditor?.active && h.castSetup && (
          <CharacterCastSheet setup={h.castSetup} trigger={castEditor.trigger} binding={binding}
            locked={castEditor.blocked} onDismiss={castEditor.close} />
        )}
      </div>
    </div>,
    document.body,
  );
}
