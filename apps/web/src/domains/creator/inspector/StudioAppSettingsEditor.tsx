import { StudioToolbarConfigurator } from "../StudioToolbarConfigurator";
/**
 * Application Settings modal — tabs:
 * General · Shortcuts · Mouse · Touch · Toolbar · Grids · Other
 * Warm-ink design tokens only; no external brand styling.
 */
import {
  RotateCcw,
  Settings2,
  X,
} from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { createPortal } from "react-dom";

import {
  STUDIO_APP_SETTINGS_TABS,
  STUDIO_PIXEL_GRID_SIZE_OPTIONS,
  studioAppSettingsTabLabel,
  type StudioAppSettings,
  type StudioAppSettingsTab,
  type StudioShortcutActionId,
} from "../studio-app-settings";
import { studioTouchGestureHint } from "../studio-cuttoon-editor/studio-palm-rejection";
import { StudioErgonomicsSettingsSection } from "../ergonomics/StudioErgonomicsSettingsSection";
import { StudioShortcutSettingsTabContent } from "../shortcuts/StudioShortcutContextAndConflictSection";
import { readRecordedChord } from "../shortcuts/studio-shortcut-recorder";
import { runStudioDestructiveAction } from "../workspace/destructive-action-preview";
import { studioResetApplicationSettingsRequest } from "../workspace/destructive-command-catalog";
import { StudioToggleChip } from "../studio-panel-ui";
import {
  MAX_STUDIO_TOOL_HINT_TOUCH_HOLD_MS,
  MIN_STUDIO_TOOL_HINT_TOUCH_HOLD_MS,
  STUDIO_TOOL_HINT_MODES,
  studioToolHintModeLabel,
} from "../studio-tool-hint-preferences";
import {
  STUDIO_UI_DENSITY_MODES,
  studioUiDensityDescription,
  studioUiDensityLabel,
  type StudioUiDensityMode,
} from "../studio-ui-density";
import { StudioPressureCurveGraph } from "../workspace/StudioPressureCurveGraph";
import { activateStudioModalSheet } from "../workspace/useStudioModalSheet";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n, useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type StudioAppSettingsPanelProps = {
  open: boolean;
  settings: StudioAppSettings;
  initialTab?: StudioAppSettingsTab;
  persistenceState?: "loading" | "saved" | "session-only";
  onClose: () => void;
  onChange: (next: StudioAppSettings) => void;
  onResetAll: () => void;
  onRetryPersistence?: () => void;
};

const SETTINGS_CHIP_CLASS =
  "min-h-9 max-lg:min-h-11 pointer-coarse:min-h-11 px-2.5 [word-break:keep-all]";

function SectionLabel({ children }: { children: string }): ReactElement {
  return <p className="text-xs font-semibold text-fg-3 [word-break:keep-all]">{children}</p>;
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}): ReactElement {
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
      <div className="min-w-0 [word-break:keep-all]">
        <p className="text-xs font-medium text-fg">{label}</p>
        {hint ? <p className="text-xs leading-snug text-fg-3">{hint}</p> : null}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

function SelectChipGroup<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}): ReactElement {
  return (
    <span className="flex flex-wrap gap-1.5">
      {options.map((opt) => (
        <StudioToggleChip
          key={opt.id}
          active={value === opt.id}
          onClick={() => onChange(opt.id)}
          className={SETTINGS_CHIP_CLASS}
        >
          {opt.label}
        </StudioToggleChip>
      ))}
    </span>
  );
}

export function StudioAppSettingsPanel({
  open,
  settings,
  initialTab = "general",
  persistenceState = "saved",
  onClose,
  onChange,
  onResetAll,
  onRetryPersistence,
}: StudioAppSettingsPanelProps): ReactElement | null {
  const t = useT();
  const bt = useBilingual("studio.settings.input");
  const lang = useI18n((state) => state.lang);
  const titleId = useId();
  const [tab, setTab] = useState<StudioAppSettingsTab>(initialTab);
  const [recordingAction, setRecordingAction] = useState<StudioShortcutActionId | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dismissModal = useEffectEvent(() => {
    if (recordingAction) {
      setRecordingAction(null);
      return;
    }
    onClose();
  });

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || !recordingAction) return;
    const onKey = (e: KeyboardEvent) => {
      // 한글 조합 중 자모가 단축키로 저장되지 않게 조합 입력을 무시한다.
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingAction(null);
        return;
      }
      if (e.key === "Backspace" || e.key === "Delete") {
        onChange({
          ...settings,
          shortcuts: { ...settings.shortcuts, [recordingAction]: "" },
        });
        setRecordingAction(null);
        return;
      }
      // 쓸 수 없는 키면 기록 상태를 유지한다. 다른 키를 누르거나 Esc로 취소할 수 있다.
      const chord = readRecordedChord(e);
      if (!chord) return;
      onChange({
        ...settings,
        shortcuts: { ...settings.shortcuts, [recordingAction]: chord },
      });
      setRecordingAction(null);
    };
    globalThis.addEventListener("keydown", onKey, true);
    return () => globalThis.removeEventListener("keydown", onKey, true);
  }, [open, recordingAction, settings, onChange]);

  useLayoutEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    return activateStudioModalSheet({
      dialog,
      document: dialog.ownerDocument,
      onDismiss: dismissModal,
      root: dialog.ownerDocument.body,
    });
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  const isKo = lang.toLocaleLowerCase().startsWith("ko");
  const patch = (partial: Partial<StudioAppSettings>) => onChange({ ...settings, ...partial });

  const body = (
    <div
      className="fixed inset-0 z-[95] grid place-items-end bg-[oklch(0.08_0.01_70/0.55)] p-0 sm:place-items-center sm:p-4"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        data-studio-settings-editor={tab}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-studio-shortcut-boundary="true"
        tabIndex={-1}
        className="flex max-h-[min(92dvh,44rem)] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line bg-panel shadow-2xl sm:rounded-2xl"
      >
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="flex items-center gap-2">
            <Settings2 className="size-4 text-accent" aria-hidden />
            <div>
              <h2 id={titleId} className="text-sm font-bold text-fg">
                {t("studio.settings.title")}
              </h2>
              <p className="text-xs text-fg-3">{t("studio.settings.subtitle")}</p>
            </div>
          </div>
          <button
            type="button"
            className={cn(
              buttonClass({ size: "sm", variant: "quiet" }),
              "min-h-9 min-w-9 max-lg:min-h-11 max-lg:min-w-11 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            )}
            onClick={onClose}
            aria-label={t("studio.settings.panelCloseAria")}
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-line p-2 sm:w-36 sm:flex-col sm:overflow-y-auto sm:border-b-0 sm:border-r"
            aria-label={t("studio.settings.toolbar.tabAria")}
          >
            {STUDIO_APP_SETTINGS_TABS.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={cn(
                  "min-h-9 min-w-11 shrink-0 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors [word-break:keep-all] max-lg:min-h-11 sm:min-w-0 sm:py-1.5 pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:py-2",
                  tab === id
                    ? "bg-accent-soft text-accent ring-1 ring-accent/20"
                    : "text-fg-2 hover:bg-raised hover:text-fg"
                )}
                aria-current={tab === id ? "page" : undefined}
              >
                {studioAppSettingsTabLabel(id, t)}
              </button>
            ))}
          </nav>

          {/* 탭마다 새로 만든다. 그대로 두면 앞 탭에서 내려 둔 자리부터 보인다. */}
          <div key={tab} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
            {tab === "general" ? (
              <>
                <SectionLabel>{t("studio.settings.section.layout")}</SectionLabel>
                <Row
                  label={t("studio.settings.general.uiDensityLabel")}
                  hint={t("studio.settings.general.uiDensityHint")}
                >
                  <SelectChipGroup
                    value={settings.general.densityMode}
                    options={STUDIO_UI_DENSITY_MODES.map((m) => ({
                      id: m,
                      label: studioUiDensityLabel(m, t),
                    }))}
                    onChange={(densityMode: StudioUiDensityMode) =>
                      patch({ general: { ...settings.general, densityMode } })
                    }
                  />
                </Row>
                <p className="text-xs text-fg-3">
                  {studioUiDensityDescription(settings.general.densityMode, t)}
                </p>
                <Row
                  label={t("studio.settings.general.toolHintLabel")}
                  hint={t("studio.settings.general.toolHintHint")}
                >
                  <SelectChipGroup
                    value={settings.general.toolHintMode}
                    options={STUDIO_TOOL_HINT_MODES.map((mode) => ({
                      id: mode,
                      label: studioToolHintModeLabel(mode, t),
                    }))}
                    onChange={(toolHintMode) =>
                      patch({ general: { ...settings.general, toolHintMode } })
                    }
                  />
                </Row>
                <Row
                  label={t("studio.settings.general.brushCursorLabel")}
                  hint={t("studio.settings.general.brushCursorHint")}
                >
                  <SelectChipGroup
                    value={settings.general.brushCursorStyle}
                    options={[
                      { id: "outline", label: t("studio.settings.general.brushCursor.outline") },
                      { id: "dot", label: t("studio.settings.general.brushCursor.dot") },
                      { id: "none", label: t("studio.settings.general.brushCursor.none") },
                    ]}
                    onChange={(brushCursorStyle) =>
                      patch({ general: { ...settings.general, brushCursorStyle } })
                    }
                  />
                </Row>
                <Row
                  label={t("studio.settings.general.strokeGuideLabel")}
                  hint={t("studio.settings.general.strokeGuideHint")}
                >
                  <StudioToggleChip
                    active={settings.general.showStrokeGuide}
                    className={SETTINGS_CHIP_CLASS}
                    onClick={() =>
                      patch({
                        general: {
                          ...settings.general,
                          showStrokeGuide: !settings.general.showStrokeGuide,
                        },
                      })
                    }
                  >
                    {settings.general.showStrokeGuide
                      ? t("studio.settings.general.strokeGuide.visible")
                      : t("studio.settings.general.strokeGuide.hidden")}
                  </StudioToggleChip>
                </Row>
                <Row label={t("studio.settings.general.clearLayerConfirmLabel")}>
                  <StudioToggleChip
                    active={settings.general.confirmBeforeClearLayer}
                    className={SETTINGS_CHIP_CLASS}
                    onClick={() =>
                      patch({
                        general: {
                          ...settings.general,
                          confirmBeforeClearLayer: !settings.general.confirmBeforeClearLayer,
                        },
                      })
                    }
                  >
                    {settings.general.confirmBeforeClearLayer
                      ? t("studio.settings.general.confirmBeforeClear")
                      : t("studio.settings.general.applyImmediately")}
                  </StudioToggleChip>
                </Row>
                <div className="pt-2">
                  <StudioErgonomicsSettingsSection
                    compact
                    reduceMotion={settings.other.reduceMotion}
                  />
                </div>
              </>
            ) : null}

            {tab === "shortcuts" ? (
              <StudioShortcutSettingsTabContent
                settings={settings}
                isKo={isKo}
                recordingAction={recordingAction}
                setRecordingAction={setRecordingAction}
                onPatchShortcuts={(shortcuts) => patch({ shortcuts })}
              />
            ) : null}

            {tab === "mouse" ? (
              <>
                <SectionLabel>{t("studio.settings.section.mouse")}</SectionLabel>
                <Row
                  label={t("studio.settings.mouse.wheelLabel")}
                  hint={settings.mouse.wheel === "pan"
                    ? bt("휠로 위아래 이동(⌘/Ctrl을 누르면 확대). Shift+휠은 가로 이동이에요.", "Wheel scrolls up and down (hold ⌘/Ctrl to zoom). Shift+wheel scrolls sideways.")
                    : settings.mouse.wheel === "zoom"
                      ? bt("휠로 확대·축소해요. Shift+휠은 가로 이동이에요.", "Wheel zooms in and out. Shift+wheel scrolls sideways.")
                      : bt("휠로 브러시 크기를 바꿔요. Shift+휠은 5px씩이에요(⌘/Ctrl을 누르면 확대).", "Wheel changes the brush size; Shift+wheel changes it 5 px at a time (hold ⌘/Ctrl to zoom).")}
                >
                  <SelectChipGroup
                    value={settings.mouse.wheel}
                    options={[
                      { id: "zoom", label: t("studio.settings.mouse.wheel.zoom") },
                      { id: "pan", label: t("studio.settings.mouse.wheel.pan") },
                      { id: "brush-size", label: t("studio.settings.mouse.wheel.brushSize") },
                    ]}
                    onChange={(wheel) => patch({ mouse: { ...settings.mouse, wheel } })}
                  />
                </Row>
                <Row label={t("studio.settings.mouse.reverseLabel")}>
                  <StudioToggleChip
                    active={settings.mouse.reverseWheel}
                    className={SETTINGS_CHIP_CLASS}
                    onClick={() =>
                      patch({ mouse: { ...settings.mouse, reverseWheel: !settings.mouse.reverseWheel } })
                    }
                  >
                    {settings.mouse.reverseWheel ? t("studio.settings.state.enabled") : t("studio.settings.state.disabled")}
                  </StudioToggleChip>
                </Row>
                <Row label={t("studio.settings.mouse.middleButtonLabel")}>
                  <SelectChipGroup
                    value={settings.mouse.middleButton}
                    options={[
                      { id: "pan", label: t("studio.settings.mouse.middleButton.pan") },
                      { id: "zoom", label: t("studio.settings.mouse.middleButton.zoom") },
                      { id: "eyedropper", label: t("studio.settings.mouse.middleButton.eyedropper") },
                      { id: "none", label: t("studio.settings.state.none") },
                    ]}
                    onChange={(middleButton) => patch({ mouse: { ...settings.mouse, middleButton } })}
                  />
                </Row>
                <Row label={t("studio.settings.mouse.rightButtonLabel")}>
                  <SelectChipGroup
                    value={settings.mouse.rightButton}
                    options={[
                      { id: "context", label: t("studio.settings.mouse.rightButton.context") },
                      { id: "eyedropper", label: t("studio.settings.mouse.rightButton.eyedropper") },
                      { id: "pan", label: t("studio.settings.mouse.rightButton.pan") },
                      { id: "none", label: t("studio.settings.state.none") },
                    ]}
                    onChange={(rightButton) => patch({ mouse: { ...settings.mouse, rightButton } })}
                  />
                </Row>
              </>
            ) : null}

            {tab === "touch" ? (
              <>
                <SectionLabel>{t("studio.settings.section.touchPen")}</SectionLabel>
                <p className="text-xs leading-relaxed text-fg-3">
                  {t("studio.settings.touch.sectionHint")}
                </p>
                <Row label={bt("한 손가락으로 끌기", "One-finger drag")}>
                  <SelectChipGroup
                    value={settings.touch.oneFingerDrag}
                    options={[
                      { id: "draw", label: t("studio.settings.touch.oneFingerDrag.draw") },
                      { id: "pan", label: t("studio.settings.touch.oneFingerDrag.pan") },
                      { id: "none", label: t("studio.settings.state.none") },
                    ]}
                    onChange={(oneFingerDrag) => patch({ touch: { ...settings.touch, oneFingerDrag } })}
                  />
                </Row>
                <Row label={bt("두 손가락으로 끌기", "Two-finger drag")}>
                  <SelectChipGroup
                    value={settings.touch.twoFinger === "pan-zoom" ? "pan-zoom" : "none"}
                    options={[
                      { id: "pan-zoom", label: bt("화면 이동·확대", "Move · zoom") },
                      { id: "none", label: t("studio.settings.state.none") },
                    ]}
                    onChange={(twoFinger) => patch({ touch: { ...settings.touch, twoFinger } })}
                  />
                </Row>
                <Row label={bt("두 손가락으로 톡", "Two-finger tap")}>
                  <SelectChipGroup
                    value={settings.touch.twoFingerTap ?? "none"}
                    options={[
                      { id: "undo", label: bt("되돌리기", "Undo") },
                      { id: "none", label: t("studio.settings.state.none") },
                    ]}
                    onChange={(twoFingerTap) => patch({ touch: { ...settings.touch, twoFingerTap } })}
                  />
                </Row>
                <Row label={bt("세 손가락으로 톡", "Three-finger tap")}>
                  <SelectChipGroup
                    value={settings.touch.threeFinger}
                    options={[
                      { id: "redo", label: bt("다시 하기", "Redo") },
                      { id: "undo", label: bt("되돌리기", "Undo") },
                      { id: "toggle-ui", label: bt("캔버스만 보기", "Canvas only") },
                      { id: "none", label: t("studio.settings.state.none") },
                    ]}
                    onChange={(threeFinger) => patch({ touch: { ...settings.touch, threeFinger } })}
                  />
                </Row>
                <p data-studio-touch-gesture-summary className="text-xs leading-relaxed text-fg-3" aria-live="polite">
                  {studioTouchGestureHint(settings.touch, bt)}
                </p>
                <Row
                  label={t("studio.settings.touch.palmRejectionLabel")}
                  hint={t("studio.settings.touch.palmRejectionHint")}
                >
                  <StudioToggleChip
                    active={settings.touch.palmRejection}
                    className={SETTINGS_CHIP_CLASS}
                    onClick={() =>
                      patch({
                      touch: { ...settings.touch, palmRejection: !settings.touch.palmRejection },
                      })
                    }
                  >
                    {settings.touch.palmRejection ? t("studio.settings.state.on") : t("studio.settings.state.off")}
                  </StudioToggleChip>
                </Row>
                <Row
                  label={t("studio.settings.touch.toolTipHoldLabel")}
                  hint={t("studio.settings.touch.toolTipHoldHint")}
                >
                  <label className="flex items-center gap-2 text-xs text-fg-2">
                    <input
                      type="range"
                      min={MIN_STUDIO_TOOL_HINT_TOUCH_HOLD_MS}
                      max={MAX_STUDIO_TOOL_HINT_TOUCH_HOLD_MS}
                      step={20}
                      value={settings.touch.toolHintHoldMs}
                      onChange={(event) =>
                        patch({
                          touch: {
                            ...settings.touch,
                            toolHintHoldMs: Number(event.target.value),
                          },
                        })
                      }
                      className="min-h-9 w-28 accent-accent max-lg:min-h-11 pointer-coarse:min-h-11"
                      aria-label={t("studio.settings.touch.toolTipHoldAria")}
                    />
                    <output className="min-w-12 tabular-nums text-fg-3">
                      {settings.touch.toolHintHoldMs}ms
                    </output>
                  </label>
                </Row>
              </>
            ) : null}

            {tab === "toolbar" ? (
              <StudioToolbarConfigurator value={settings.toolbar}
                onApply={(toolbar) => { patch({ toolbar }); onClose(); }}
                onCancel={onClose} />
            ) : null}

            {tab === "grids" ? (
              <>
                <SectionLabel>{t("studio.settings.section.grids")}</SectionLabel>
                <Row
                  label={t("studio.settings.grids.canvasRulerLabel")}
                  hint={t("studio.settings.grids.canvasRulerHint")}
                >
                  <StudioToggleChip
                    active={settings.grids.showCanvasRulers}
                    className={SETTINGS_CHIP_CLASS}
                    onClick={() =>
                      patch({
                        grids: {
                          ...settings.grids,
                          showCanvasRulers: !settings.grids.showCanvasRulers,
                        },
                      })
                    }
                  >
                    {settings.grids.showCanvasRulers ? t("studio.settings.state.on") : t("studio.settings.state.off")}
                  </StudioToggleChip>
                </Row>
                <Row
                  label={t("studio.settings.grids.pixelGridLabel")}
                  hint={t("studio.settings.grids.pixelGridHint")}
                >
                  <StudioToggleChip
                    active={settings.grids.showPixelGrid}
                    className={SETTINGS_CHIP_CLASS}
                    onClick={() =>
                      patch({
                        grids: { ...settings.grids, showPixelGrid: !settings.grids.showPixelGrid },
                      })
                    }
                  >
                    {settings.grids.showPixelGrid ? t("studio.settings.state.on") : t("studio.settings.state.off")}
                  </StudioToggleChip>
                </Row>
                <Row label={t("studio.settings.grids.gridSizeLabel")}>
                  <select
                    value={settings.grids.pixelGridSize}
                    onChange={(e) =>
                      patch({
                        grids: { ...settings.grids, pixelGridSize: Number(e.target.value) },
                      })
                    }
                    className="min-h-9 rounded-md border border-line bg-card px-2 py-1 text-xs text-fg max-lg:min-h-11 pointer-coarse:min-h-11"
                  >
                    {STUDIO_PIXEL_GRID_SIZE_OPTIONS.map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}px
                      </option>
                    ))}
                  </select>
                </Row>
                <Row
                  label={t("studio.settings.grids.snapLabel")}
                  hint={t("studio.settings.grids.snapHint")}
                >
                  <StudioToggleChip
                    active={settings.grids.snapToPixelGrid}
                    className={SETTINGS_CHIP_CLASS}
                    onClick={() =>
                      patch({
                        grids: {
                          ...settings.grids,
                          snapToPixelGrid: !settings.grids.snapToPixelGrid,
                        },
                      })
                    }
                  >
                    {settings.grids.snapToPixelGrid ? t("studio.settings.state.on") : t("studio.settings.state.off")}
                  </StudioToggleChip>
                </Row>
                <Row
                  label={t("studio.settings.grids.alignGuideLabel")}
                  hint={t("studio.settings.grids.alignGuideHint")}
                >
                  <StudioToggleChip
                    active={settings.grids.showAlignmentGuides}
                    className={SETTINGS_CHIP_CLASS}
                    onClick={() =>
                      patch({
                        grids: {
                          ...settings.grids,
                          showAlignmentGuides: !settings.grids.showAlignmentGuides,
                        },
                      })
                    }
                  >
                    {settings.grids.showAlignmentGuides ? t("studio.settings.state.on") : t("studio.settings.state.off")}
                  </StudioToggleChip>
                </Row>
                <Row label={t("studio.settings.grids.isometricLabel")}>
                  <StudioToggleChip
                    active={settings.grids.showIsometricOnDraw}
                    className={SETTINGS_CHIP_CLASS}
                    onClick={() =>
                      patch({
                        grids: {
                          ...settings.grids,
                          showIsometricOnDraw: !settings.grids.showIsometricOnDraw,
                        },
                      })
                    }
                  >
                    {settings.grids.showIsometricOnDraw ? t("studio.settings.state.on") : t("studio.settings.state.off")}
                  </StudioToggleChip>
                </Row>
              </>
            ) : null}

            {tab === "other" ? (
              <>
                <SectionLabel>{t("studio.settings.section.other")}</SectionLabel>
                <div className="rounded-xl border border-line bg-card/40 p-3">
                  <StudioPressureCurveGraph
                    pressureCurve={settings.other.pressureCurve}
                    onPressureCurveChange={(pressureCurve) =>
                      patch({ other: { ...settings.other, pressureCurve } })
                    }
                  />
                  <p className="mt-2 text-xs text-fg-3">{t("studio.settings.other.pressureHint")}</p>
                </div>
                <Row
                  label={t("studio.settings.other.motionReduceLabel")}
                  hint={t("studio.settings.other.motionReduceHint")}
                >
                  <StudioToggleChip
                    active={settings.other.reduceMotion}
                    className={SETTINGS_CHIP_CLASS}
                    onClick={() =>
                      patch({
                        other: { ...settings.other, reduceMotion: !settings.other.reduceMotion },
                      })
                    }
                  >
                    {settings.other.reduceMotion ? t("studio.settings.state.on") : t("studio.settings.state.off")}
                  </StudioToggleChip>
                </Row>
                <Row
                  label={bt("도구 키를 누르는 동안만 쓰기", "Use a tool while its key is held")}
                  hint={bt("도구 단축키를 누른 채 그리다가 떼면 쓰던 도구로 돌아와요. 짧게 누르면 그 도구로 바뀌어요.", "Hold a tool shortcut while you draw and let go to return to the tool you were using. A quick press still switches tools.")}
                >
                  <StudioToggleChip
                    active={settings.other.holdToolKeys}
                    className={SETTINGS_CHIP_CLASS}
                    onClick={() => patch({ other: { ...settings.other, holdToolKeys: !settings.other.holdToolKeys } })}
                  >
                    {settings.other.holdToolKeys ? t("studio.settings.state.on") : t("studio.settings.state.off")}
                  </StudioToggleChip>
                </Row>
                <div className="rounded-xl border border-bad/30 bg-bad/5 p-3">
                  <p className="text-xs font-semibold text-fg">
                    {t("studio.settings.other.resetSectionTitle")}
                  </p>
                  <p className="mt-0.5 text-xs text-fg-3">
                    {t("studio.settings.other.resetHint")}
                  </p>
                  <button
                    type="button"
                    className={cn(
                      buttonClass({ size: "sm", variant: "quiet" }),
                      "mt-2 min-h-9 text-bad max-lg:min-h-11 pointer-coarse:min-h-11"
                    )}
                    onClick={() => {
                      void runStudioDestructiveAction({
                        request: studioResetApplicationSettingsRequest(),
                        execute: onResetAll,
                      });
                    }}
                  >
                    <RotateCcw className="size-3.5" aria-hidden />
                    {t("studio.settings.other.reset")}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>

        {tab !== "toolbar" || persistenceState !== "saved" ? (
        <footer className="flex items-center gap-2 border-t border-line px-4 py-3">
          <div className="min-w-0 flex-1" aria-live="polite">
            {persistenceState === "session-only" ? (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-snug text-warning"
              >
                <span>{t("studio.settings.other.persistenceSessionWarning")}</span>
                {onRetryPersistence ? (
                  <button
                    type="button"
                    className="min-h-9 rounded-lg px-2 font-semibold underline decoration-warning/50 underline-offset-2 hover:bg-warning/10 max-lg:min-h-11 pointer-coarse:min-h-11"
                    aria-label={t("studio.settings.other.persistenceRetry")}
                    onClick={onRetryPersistence}
                  >
                    {t("studio.settings.other.persistenceRetry")}
                  </button>
                ) : null}
              </div>
            ) : persistenceState === "loading" ? (
              <p
                className="text-xs text-fg-3"
                data-studio-app-settings-persistence="loading"
              >
                {bt("저장된 내 설정을 불러오는 중이에요.", "Loading your saved settings…")}
              </p>
            ) : (
              <p className="text-xs text-fg-3">
                {t("studio.settings.other.persistenceSaved")}
              </p>
            )}
          </div>
          <button
            type="button"
            className={cn(
              buttonClass({ size: "sm", variant: "outline" }),
              "min-h-9 max-lg:min-h-11 pointer-coarse:min-h-11"
            )}
            onClick={onClose}
          >
            {t("studio.settings.state.save")}
          </button>
        </footer>
        ) : null}
      </div>
    </div>
  );

  return createPortal(body, document.body);
}
