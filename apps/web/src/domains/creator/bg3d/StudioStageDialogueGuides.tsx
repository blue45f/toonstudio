import { ArrowLeftRight, ChevronDown, MessagesSquare, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StageFramingSlot } from "./studio-stage-framing-slot";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const control = cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line bg-card px-1 text-xs font-semibold text-fg hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft disabled:opacity-50 [word-break:keep-all]", STUDIO_FOCUS_RING);
const numbers = ["①", "②"] as const;
const start = [0, 2] as const;
const eyeLevel = 42;

interface Props {
  readonly frame: StageFramingSlot;
  readonly enabled: boolean;
  readonly onChange: (enabled: boolean) => void;
}

/** 칸 번호만 기억한다. 창 크기나 삽입 비율이 달라지면 새 프레임에서 위치를 계산한다. */
function DialogueOverlay({ frame, places, line }: {
  readonly frame: StageFramingSlot;
  readonly places: readonly number[];
  readonly line: number | null;
}) {
  const { width, height } = frame;
  const rx = Math.min(width * 0.131, 76);
  const ry = Math.min(height * 0.099, rx * 0.72, (height - 30) / 8);
  const top = Math.max(height * 0.26, ry + 26);
  const size = Math.min(24, ry * 1.48);
  return createPortal(
    <svg data-testid="stage-dialogue-guide-overlay" aria-hidden="true" focusable="false"
      viewBox={`0 0 ${width} ${height}`} className="pointer-events-none absolute inset-0 z-[2] block size-full select-none">
      {line !== null && (
        <g data-testid="stage-dialogue-eye-line" transform={`translate(0 ${height * line / 100})`}>
          <path d={`M0 0H${width}`} stroke="var(--color-scrim)" strokeWidth="3" />
          <path d={`M0 0H${width}`} stroke="var(--color-on-scrim)" strokeWidth="1.5" strokeDasharray="6 3" />
        </g>
      )}
      {places.map((cell, index) => {
        const x = width * (0.18 + (cell % 3) * 0.32);
        // 윗줄에는 삽입 비율 표시가 가리지 않도록 여백을 둔다.
        const y = top + Math.floor(cell / 3) * (height * 0.82 - top) / 2;
        return (
          <g key={index} data-dialogue-cell={cell} transform={`translate(${x} ${y})`}>
            <ellipse rx={rx} ry={ry} fill="var(--color-on-scrim)" fillOpacity=".62" stroke="var(--color-on-scrim)" strokeWidth="4" />
            <ellipse rx={rx} ry={ry} fill="none" stroke="var(--color-scrim)" strokeWidth="1.6" />
            <circle r={size * 0.59} fill="var(--color-on-scrim)" />
            <text textAnchor="middle" dominantBaseline="central" fontSize={size} fontWeight="700" fill="var(--color-scrim)">
              {numbers[index]}
            </text>
          </g>
        );
      })}
    </svg>, frame.element,
  );
}

function focusCell(event: ReactKeyboardEvent<HTMLButtonElement>, cell: number) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const key = event.key;
  const next = key === "Home" ? 0 : key === "End" ? 8
    : key === "ArrowLeft" ? cell - 1 : key === "ArrowRight" ? cell + 1
    : key === "ArrowUp" ? cell - 3 : key === "ArrowDown" ? cell + 3 : null;
  if (next === null) return;
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
}

function DialogueLayout({ frame }: Pick<Props, "frame">) {
  const bt = useBilingual("StudioStageDialogueGuides");
  const hint = useId();
  const [places, setPlaces] = useState<readonly [number, number]>(start);
  const [both, setBoth] = useState(true);
  const [active, setActive] = useState<0 | 1>(0);
  const [cursor, setCursor] = useState(0);
  const [line, setLine] = useState(false);
  const [height, setHeight] = useState(eyeLevel);
  const cells = [
    bt("왼쪽 위", "Top left"), bt("가운데 위", "Top center"), bt("오른쪽 위", "Top right"),
    bt("왼쪽 가운데", "Middle left"), bt("정중앙", "Center"), bt("오른쪽 가운데", "Middle right"),
    bt("왼쪽 아래", "Bottom left"), bt("가운데 아래", "Bottom center"), bt("오른쪽 아래", "Bottom right"),
  ];
  const visible = both ? places : [places[0]];
  const select = (cell: number) => {
    setCursor(cell);
    const occupied = visible.indexOf(cell);
    if (occupied === 0 || occupied === 1) setActive(occupied);
    // 하나만 보일 때 숨긴 둘째 칸으로 이동해도, 다시 둘을 켰을 때 번호가 겹치지 않는다.
    else if (cell === places[1]) setPlaces([cell, places[0]]);
    else setPlaces(active === 0 ? [cell, places[1]] : [places[0], cell]);
  };
  return (
    <div className="grid min-w-0 gap-1.5">
      <p id={hint} className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
        {both ? bt("번호를 고른 뒤 빈칸을 눌러 옮기세요.", "Choose a number, then an empty space.")
          : bt("빈칸을 눌러 말풍선 자리를 옮기세요.", "Choose an empty space to move the bubble.")}
      </p>
      <div className="flex flex-wrap gap-2">
        <div data-testid="stage-dialogue-grid" role="group" aria-label={bt("말풍선 자리", "Bubble positions")}
          aria-describedby={hint} className="grid min-w-[8.75rem] flex-[3_1_8.75rem] grid-cols-3 gap-1">
          {cells.map((name, cell) => {
            const occupant = visible.indexOf(cell);
            const selected = active === occupant;
            const label = occupant >= 0 ? numbers[occupant] + " · " + name
              : bt("{n} 이동 · ", "Move {n} · ").replace("{n}", numbers[active]) + name;
            return (
              <button key={cell} type="button" aria-label={label} aria-pressed={occupant >= 0 ? selected : undefined}
                tabIndex={cursor === cell ? 0 : -1} onFocus={() => setCursor(cell)}
                onKeyDown={event => focusCell(event, cell)} onClick={() => select(cell)}
                className={cn(control, "text-base", selected && "ring-1 ring-inset ring-accent")}>
                {occupant < 0 ? <span className="size-1.5 rounded-full bg-fg-2" aria-hidden /> : numbers[occupant]}
              </button>
            );
          })}
        </div>
        <div className="grid min-w-[5.75rem] flex-[2_1_5.75rem] grid-cols-2 gap-1">
          <button type="button" aria-label={bt("말풍선 하나", "One bubble")} className={control} aria-pressed={!both}
            onClick={() => { setBoth(false); setActive(0); setCursor(places[0]); }}>
            {bt("하나", "One")}
          </button>
          <button type="button" aria-label={bt("말풍선 둘", "Two bubbles")} className={control} aria-pressed={both}
            onClick={() => setBoth(true)}>
            {bt("둘", "Two")}
          </button>
          <button type="button" className={cn(control, "col-span-2")} disabled={!both} data-testid="stage-dialogue-swap"
            onClick={() => { setPlaces([places[1], places[0]]); setCursor(places[1 - active]); }}>
            <ArrowLeftRight size={14} className="shrink-0" aria-hidden />{bt("순서 바꾸기", "Swap order")}
          </button>
          <button type="button" className={cn(control, "col-span-2")}
            onClick={() => { setPlaces(start); setActive(0); setCursor(start[0]); setHeight(eyeLevel); }}>
            <RotateCcw size={14} className="shrink-0" aria-hidden />{bt("처음 위치", "Reset positions")}
          </button>
        </div>
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <button type="button" className={cn(control, "shrink-0 px-2")} aria-pressed={line} data-testid="stage-dialogue-eye-toggle"
          onClick={() => setLine(value => !value)}>
          {bt("시선 기준선", "Eye line")}
        </button>
        <input type="range" min={18} max={90} step={1} value={height} disabled={!line}
          aria-label={bt("시선 기준선 높이", "Eye line height")}
          aria-valuetext={bt("위에서 {n}%", "{n}% from the top").replace("{n}", String(height))}
          onChange={event => setHeight(event.currentTarget.valueAsNumber)}
          className={cn("h-11 min-w-11 flex-1 cursor-pointer accent-accent disabled:cursor-default disabled:opacity-50", STUDIO_FOCUS_RING)} />
        <span className="min-w-9 text-right text-xs tabular-nums text-fg" aria-hidden>{line ? height + "%" : bt("끔", "Off")}</span>
      </div>
      <span aria-live="polite" className="sr-only">
        {visible.map((cell, i) => numbers[i] + " " + cells[cell]).join(", ")}
      </span>
      <DialogueOverlay frame={frame} places={visible} line={line ? height : null} />
    </div>
  );
}

export function StudioStageDialogueGuides({ frame, enabled, onChange }: Props) {
  const bt = useBilingual("StudioStageDialogueGuides");
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(false);
  const expanded = enabled && !folded;
  useEffect(() => {
    const button = toggle.current;
    if (!enabled || !button) return;
    const workspace = button.closest("[data-studio-bg3d-workspace]") ?? panel.current;
    const hidden = () => { if (document.hidden) onChange(false); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.repeat) return;
      const target = event.target;
      if (!(target instanceof Element) || !workspace) return;
      const fromCanvas = target === document.body && workspace.matches('[aria-modal="true"]');
      if (!fromCanvas && !workspace.contains(target)) return;
      // 말풍선을 편집하는 중에도 다른 입력창이나 메뉴의 취소가 우선한다.
      if (!panel.current?.contains(target)
        && target.closest("input,select,textarea,[contenteditable=true],[role=menu],[role=listbox]")) return;
      event.preventDefault();
      event.stopPropagation();
      onChange(false);
      button.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", escape);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [enabled, onChange]);
  return (
    <div ref={panel} className="mt-2 grid min-w-0 grid-cols-1 gap-1.5">
      <div className="flex min-w-0 gap-1.5">
        <button type="button" ref={toggle} aria-expanded={expanded} aria-controls={id}
          data-testid="stage-dialogue-toggle" className={cn(control, "flex-1 px-2", enabled && "border-accent")}
          onClick={() => {
            if (!enabled) onChange(true);
            setFolded(expanded);
          }}>
          <MessagesSquare size={16} className="shrink-0" aria-hidden />
          {bt("말풍선 자리와 시선", "Bubbles and eye line")}
          <ChevronDown size={16} className={cn("shrink-0", expanded && "rotate-180")} aria-hidden />
        </button>
        {enabled && (
          <button type="button" aria-label={bt("대사 가이드 끄기", "Turn off dialogue guides")} data-testid="stage-dialogue-off"
            className={control} onClick={() => { onChange(false); toggle.current?.focus({ preventScroll: true }); }}>
            {bt("끄기", "Off")}
          </button>
        )}
      </div>
      <div id={id} hidden={!expanded}>
        {enabled && <DialogueLayout frame={frame} />}
      </div>
    </div>
  );
}
