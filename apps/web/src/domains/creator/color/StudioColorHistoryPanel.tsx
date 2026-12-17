/**
 * StudioColorHistoryPanel.tsx
 *
 * 사용한 색 기록 팔레트. 고른 색을 중복 없이 쌓아 다시 고를 수 있게 한다.
 */

import { History, Plus, Trash2 } from "lucide-react";
import { useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";

import {
  addColorToHistory,
  clearColorHistory,
  INITIAL_COLOR_HISTORY,
} from "./studio-color-history";
import {
  readStudioColorHistoryScope,
  setStudioColorHistoryScope,
  subscribeStudioColorHistoryScope,
} from "./studio-color-history-scope";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "../studio-brush-canvas-status-i18n";

export interface StudioColorHistoryPanelProps {
  readonly activeColor: string;
  readonly onSelectColor: (hex: string) => void;
  readonly initialHistory?: readonly string[];
  readonly history?: readonly string[];
  readonly onRegisterCurrent?: () => void;
  readonly onClearHistory?: () => void;
  readonly className?: string;
}

const HISTORY_GRID_COLS = 8;

export function StudioColorHistoryPanel({
  activeColor,
  onSelectColor,
  initialHistory = INITIAL_COLOR_HISTORY,
  history: controlledHistory,
  onRegisterCurrent,
  onClearHistory,
  className,
}: StudioColorHistoryPanelProps) {
  const t = useT();
  const historyScope = useSyncExternalStore(
    subscribeStudioColorHistoryScope,
    readStudioColorHistoryScope,
    readStudioColorHistoryScope,
  );
  const [localHistory, setHistory] = useState<readonly string[]>(initialHistory);
  const history = controlledHistory ?? localHistory;
  const [hoveredHex, setHoveredHex] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [pendingClear, setPendingClear] = useState(false);
  const cellRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const safeFocusedIndex =
    history.length > 0 ? Math.min(Math.max(0, focusedIndex), history.length - 1) : 0;

  const handleRegisterCurrent = () => {
    if (controlledHistory) {
      onRegisterCurrent?.();
      return;
    }
    setHistory((prev) => addColorToHistory(prev, activeColor));
  };

  const handleClearHistory = () => {
    if (!pendingClear) {
      setPendingClear(true);
      return;
    }
    setPendingClear(false);
    if (controlledHistory) {
      onClearHistory?.();
      return;
    }
    setHistory(clearColorHistory());
  };

  const handleSwatchKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number;

    switch (event.key) {
      case "ArrowRight":
        nextIndex = index + 1;
        break;
      case "ArrowLeft":
        nextIndex = index - 1;
        break;
      case "ArrowDown":
        nextIndex = index + HISTORY_GRID_COLS;
        break;
      case "ArrowUp":
        nextIndex = index - HISTORY_GRID_COLS;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = history.length - 1;
        break;
      default:
        return;
    }

    if (nextIndex < 0 || nextIndex >= history.length || nextIndex === index) {
      return;
    }

    event.preventDefault();
    setFocusedIndex(nextIndex);
    const targetHex = history[nextIndex];
    if (targetHex) {
      setHoveredHex(targetHex);
    }
    cellRefs.current.get(nextIndex)?.focus();
  };

  return (
    <div
      data-studio-color-history-panel="true"
      className={cn(
        "flex flex-col rounded-xl border border-line bg-panel/90 p-3 select-none text-fg text-xs shadow-sm",
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-line/60">
        <div className="flex items-center gap-1.5 min-w-0">
          <History size={14} className="text-accent shrink-0" aria-hidden />
          <span className="font-semibold truncate text-fg">사용한 색 기록</span>
        </div>

        {/* Quick Action Buttons */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-pressed={historyScope === "document"}
            aria-label="색 기록을 이 작품에만 남기기"
            onClick={() => setStudioColorHistoryScope(historyScope === "document" ? "global" : "document")}
            className="min-h-11 rounded border border-line bg-card px-2 text-[11px] font-medium text-fg-2 hover:bg-raised hover:text-fg"
          >
            {historyScope === "document" ? "이 작품" : "모든 작품"}
          </button>
          <button
            type="button"
            onClick={handleRegisterCurrent}
            className="flex min-h-11 items-center gap-0.5 rounded border border-line bg-card px-2 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg"
            title="현재 선택된 색상을 히스토리에 추가"
          >
            <Plus size={11} aria-hidden />
            <span>등록</span>
          </button>
          <button
            type="button"
            onClick={handleClearHistory}
            className={pendingClear
              ? "inline-flex min-h-11 items-center gap-1 rounded border border-bad/50 bg-bad/10 px-2 text-xs font-semibold text-bad"
              : "grid size-11 place-items-center rounded text-fg-3 transition-colors hover:bg-bad/10 hover:text-bad"}
            title={pendingClear ? "한 번 더 누르면 기록을 지워요" : "색 기록 전체 지우기"}
            aria-label={pendingClear
              ? `${historyScope === "document" ? "이 작품" : "모든 작품"} 색 기록 ${history.length}색 지우기 확정`
              : `${historyScope === "document" ? "이 작품" : "모든 작품"} 색 기록 ${history.length}색 전체 지우기`}
          >
            {pendingClear ? "지우기 확정" : <Trash2 size={12} aria-hidden />}
          </button>
        </div>
      </div>

      {pendingClear ? (
        <p role="status" className="mt-2 rounded-lg border border-bad/40 bg-bad/10 px-2.5 py-2 text-xs leading-relaxed text-fg">
          {historyScope === "document" ? "이 작품" : "모든 작품"} 색 기록 {history.length}색을 지울까요? 확정 버튼을 한 번 더 눌러 주세요.
        </p>
      ) : null}

      {/* History Swatches Grid */}
      <div className="mt-2 min-h-16">
        {history.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-4 text-fg-3 text-xs gap-1">
            <span>{t("studio.brushCanvasStatus.color.historyEmpty", "기록된 색상이 없어요.")}</span>
            <span className="text-xs text-fg-3">작업한 색상이 자동으로 저장돼요.</span>
          </div>
        ) : (
          <div
            data-studio-color-history-grid="true"
            aria-label="컬러 히스토리 2D 스와치 그리드 (방향키로 이동)"
            className="grid grid-cols-8 gap-1 rounded-lg border border-line/70 bg-card p-1 pointer-coarse:grid-cols-4"
          >
            {history.map((colorHex, index) => {
              const isMatch = activeColor.toLowerCase() === colorHex.toLowerCase();
              const isFocused = index === safeFocusedIndex;
              return (
                <button
                  key={`${colorHex}-${index}`}
                  ref={(el) => {
                    if (el) {
                      cellRefs.current.set(index, el);
                    } else {
                      cellRefs.current.delete(index);
                    }
                  }}
                  type="button"
                  tabIndex={isFocused ? 0 : -1}
                  data-history-index={index}
                  onClick={() => {
                    setFocusedIndex(index);
                    onSelectColor(colorHex);
                  }}
                  onFocus={() => {
                    setFocusedIndex(index);
                    setHoveredHex(colorHex);
                  }}
                  onKeyDown={(e) => handleSwatchKeyDown(e, index)}
                  onPointerEnter={() => setHoveredHex(colorHex)}
                  onPointerLeave={() => setHoveredHex(null)}
                  aria-label={`${colorHex} 색상 선택`}
                  title={colorHex}
                  className={cn(
                    "relative aspect-square rounded transition-transform [forced-color-adjust:none] hover:scale-110 focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11",
                    isMatch ? "ring-2 ring-accent z-10 shadow-sm" : "hover:z-10",
                  )}
                  style={{ background: colorHex }}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Info Readout */}
      <div className="flex items-center justify-between mt-2 pt-1 border-t border-line/50 text-xs text-fg-2 font-mono">
        <span>{hoveredHex && hoveredHex.toLowerCase() !== activeColor.toLowerCase() ? `미리보는 색: ${hoveredHex} · 현재 색: ${activeColor}` : `현재 색: ${activeColor}`}</span>
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-fg-3">({history.length}색 기록됨)</span>
          <span
            className="size-3 rounded border border-line [forced-color-adjust:none]"
            style={{ background: hoveredHex ?? activeColor }}
          />
        </div>
      </div>
    </div>
  );
}
