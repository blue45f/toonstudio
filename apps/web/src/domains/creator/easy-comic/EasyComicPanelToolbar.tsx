import {
  ArrowLeft, ArrowRight, CopyPlus, LayoutGrid, Plus, Redo2, Rows3, Square, Trash2, Undo2, Volume2,
} from "lucide-react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-fg hover:bg-raised disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export interface EasyComicPanelToolbarProps {
  readonly editing: boolean;
  readonly panelCount: number;
  readonly maxPanels: number;
  readonly safeSelectedIndex: number;
  readonly rehearsing: boolean;
  readonly rehearsalPulse: number;
  readonly previewMode: "grid" | "vertical";
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onToggleCutRehearsal: () => void;
  readonly onAddPanel: () => void;
  readonly onDuplicatePanel: () => void;
  readonly onSplitVerticalPanel: () => void;
  readonly onMovePanel: (direction: -1 | 1) => void;
  readonly onRemovePanel: () => void;
  readonly onSelectPreviewMode: (mode: "grid" | "vertical") => void;
}

/** 컷 위의 한 줄. 고칠 때만 컷 단추가 나오고, 되돌리기와 듣기 멈춤은 쓸 수 있을 때 늘 보인다. */
export function EasyComicPanelToolbar({
  editing, panelCount, maxPanels, safeSelectedIndex, rehearsing, rehearsalPulse, previewMode, canUndo, canRedo,
  onUndo, onRedo, onToggleCutRehearsal, onAddPanel, onDuplicatePanel, onSplitVerticalPanel, onMovePanel, onRemovePanel, onSelectPreviewMode,
}: EasyComicPanelToolbarProps) {
  const bt = useBilingual("EasyComicPanelToolbar");
  if (!editing && !rehearsing && !canUndo && !canRedo) return null;
  const full = panelCount >= maxPanels;
  return (
    <div role="group" className="flex flex-wrap items-center gap-2" aria-label={bt("컷 순서 및 보기 조절", "Panel order and view")}>
      {editing ? (
        <span className="mr-auto inline-flex items-center gap-1" role="img" aria-label={bt(`${panelCount} / ${maxPanels}컷`, `${panelCount} of ${maxPanels} panels`)}>
          {Array.from({ length: maxPanels }, (_, index) => (
            <span key={index} className={`h-3 w-2 rounded-sm ${index === safeSelectedIndex ? "bg-accent" : index < panelCount ? "bg-fg-2" : "bg-line"}`} />
          ))}
        </span>
      ) : null}
      {rehearsing ? (
        <button type="button" data-testid="easy-comic-rehearsal-btn" aria-pressed onClick={onToggleCutRehearsal} className={BUTTON}>
          <Square size={14} aria-hidden="true" />{bt("리허설 정지", "Stop")}
          <AudioSpectrumMeter mode="speech" size="compact" bars={4} active pulseKey={rehearsalPulse} />
        </button>
      ) : null}
      {canUndo || canRedo ? (
        <>
          <button type="button" className={BUTTON} disabled={!canUndo} onClick={onUndo} aria-label={bt("실행 취소", "Undo")}><Undo2 size={18} aria-hidden="true" /></button>
          <button type="button" className={BUTTON} disabled={!canRedo} onClick={onRedo} aria-label={bt("다시 실행", "Redo")}><Redo2 size={18} aria-hidden="true" /></button>
        </>
      ) : null}
      {editing ? (
        <>
          <button type="button" onClick={onAddPanel} disabled={full} className={BUTTON}><Plus size={18} aria-hidden="true" />{bt("컷 추가", "Add panel")}</button>
          <MoreMenu label={bt("컷 더보기", "More for panels")} items={[
            { label: bt("앞으로 옮기기", "Move earlier"), icon: ArrowLeft, onSelect: () => onMovePanel(-1), disabled: safeSelectedIndex === 0 },
            { label: bt("뒤로 옮기기", "Move later"), icon: ArrowRight, onSelect: () => onMovePanel(1), disabled: safeSelectedIndex >= panelCount - 1 },
            { label: bt("복제", "Duplicate"), icon: CopyPlus, onSelect: onDuplicatePanel, disabled: full },
            { label: bt("세로로 나누기", "Split vertically"), icon: Rows3, onSelect: onSplitVerticalPanel, disabled: full },
            ...(rehearsing ? [] : [{ label: bt("대사 듣기", "Hear the lines"), icon: Volume2, onSelect: onToggleCutRehearsal }]),
            { label: bt("격자로 보기", "Grid view"), icon: LayoutGrid, active: previewMode === "grid", onSelect: () => onSelectPreviewMode("grid") },
            { label: bt("세로로 보기", "Scroll view"), icon: Rows3, active: previewMode === "vertical", onSelect: () => onSelectPreviewMode("vertical") },
            { label: bt("선택한 컷 삭제", "Delete this panel"), icon: Trash2, danger: true, onSelect: onRemovePanel, disabled: panelCount <= 1 },
          ]} />
        </>
      ) : null}
    </div>
  );
}
