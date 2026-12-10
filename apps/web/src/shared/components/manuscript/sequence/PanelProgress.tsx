import { useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";

import { useSiteExperienceMode } from "@/shared/components/site-experience/use-site-experience-mode";
import { cn } from "@/shared/lib/utils";

import { plateStyle } from "../core/print-plates";
import type { Bi, PlateId } from "../core/print-types";
import { STAMP_WORDS } from "../core/print-words";
import { usePrintCopy } from "../core/use-print-copy";
import type { PanelCell, PanelCellState } from "./sequence-types";
import "../core/ms-core.css";
import "../core/print-motion.css";
import "./panel-progress.css";

export interface PanelProgressProps {
  readonly cells: readonly PanelCell[];
  readonly plate: PlateId;
  /** 칸을 누르면 그 단계로. 있으면 칸마다 단추가 된다(이동은 Tab 순서, 화살표 키 없음). */
  readonly onSelect?: (id: string, trigger: HTMLButtonElement) => void;
  /** 끝낸 수를 앞에: "2개 끝냄 · 3번째 질문". */
  readonly valueText: Bi;
  /** 이름표를 숨기고 칸만(좁은 자리). */
  readonly compact?: boolean;
  /** 목록 이름(예: "수업 단계"). */
  readonly label?: Bi;
  readonly className?: string;
}

const STATE_WORDS: Readonly<Record<PanelCellState, Bi>> = {
  done: { ko: "끝냄", en: "Done" },
  current: { ko: "지금", en: "Current" },
  todo: { ko: "남음", en: "To do" },
  blank: STAMP_WORDS.blank,
};

/** 마지막 입력이 포인터였나 — 키보드로 옮긴 칸은 움직임 0ms. */
function usePointerModality(): RefObject<boolean> {
  const pointer = useRef(false);
  useEffect(() => {
    const onPointer = () => { pointer.current = true; };
    const onKey = () => { pointer.current = false; };
    window.addEventListener("pointerdown", onPointer, { capture: true, passive: true });
    window.addEventListener("keydown", onKey, { capture: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", onPointer, { capture: true });
      window.removeEventListener("keydown", onKey, { capture: true });
    };
  }, []);
  return pointer;
}

/**
 * 칸이 차오르는 진행. 끝냄 = 먹 채움 + ✓ · 지금 = 판 망점 + 굵은 먹(크기·자리 그대로) · 남음 = 먹 점선 · 빈칸 = 점선 + 도장.
 * 지금 칸이 바뀌면 그 칸만 180ms 차오른다(포인터로 옮겼을 때만, 키보드·모션 감소·직접 고른 차분히는 0).
 */
export function PanelProgress({ cells, plate, onSelect, valueText, compact = false, label, className }: PanelProgressProps) {
  const { text } = usePrintCopy();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/gu, "");
  const settings = useSiteExperienceMode();
  const pointer = usePointerModality();
  const currentId = cells.find((cell) => cell.state === "current")?.id ?? null;
  const [filling, setFilling] = useState<string | null>(null);
  const [lastCurrent, setLastCurrent] = useState(currentId);
  const calmChosen = settings.mode === "calm" && settings.modeChosen !== false;

  // 지금 칸이 바뀐 렌더에서 바로 그 칸만 표시(파생 상태 — effect 로 복제하지 않는다).
  if (lastCurrent !== currentId) {
    setLastCurrent(currentId);
    setFilling(lastCurrent !== null && currentId !== null && pointer.current && !calmChosen ? currentId : null);
  }

  return (
    <div className={cn("pp", className)} data-compact={compact ? "true" : undefined} style={{ ...plateStyle(plate), "--pp-count": cells.length } as CSSProperties}>
      <ol className="pp-list" aria-label={label ? text(label) : undefined}>
        {cells.map((cell, index) => {
          const current = cell.state === "current";
          const stateId = `${uid}-${cell.id}`;
          const inner = (
            <>
              <span
                className={cn("pp-box", filling === cell.id && "pm-host")}
                data-pm-state={filling === cell.id ? "playing" : undefined}
                aria-hidden="true"
              >
                <span className={cn("pp-fill", filling === cell.id && "pm-cell")} onAnimationEnd={() => setFilling(null)} />
                <span className="pp-num">{index + 1}</span>
                {cell.state === "done" ? (
                  <svg className="pp-check" viewBox="0 0 16 16" focusable="false"><path d="M3.5 8.4l2.8 2.8 6-6.6" /></svg>
                ) : null}
                {cell.state === "blank" ? <span className="pp-stamp">{text(STATE_WORDS.blank)}</span> : null}
              </span>
              <span className="pp-label"><span>{text(cell.label)}</span></span>
            </>
          );
          return (
            <li key={cell.id} className="pp-cell" data-state={cell.state} aria-current={!onSelect && current ? "step" : undefined}>
              {onSelect ? (
                <button
                  type="button"
                  className="pp-hit"
                  aria-current={current ? "step" : undefined}
                  aria-describedby={stateId}
                  onClick={(event) => onSelect(cell.id, event.currentTarget)}
                >
                  {inner}
                </button>
              ) : <div className="pp-hit" aria-describedby={stateId}>{inner}</div>}
              <span id={stateId} className="pp-sr" hidden>{text(STATE_WORDS[cell.state])}</span>
            </li>
          );
        })}
      </ol>
      <p className="pp-value">{text(valueText)}</p>
    </div>
  );
}
