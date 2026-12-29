import { AlertTriangle, Flag, Undo2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { Link } from "react-router-dom";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { ManuscriptPageArt } from "./ManuscriptPageArt";
import {
  WALL_STAGES, applyPlacement, columnOf, dayKey, isLate, loadPlacement, movePlacement, savePlacement, weekDays,
  type WallPage, type WallPlacement, type WallRelease, type WallStage,
} from "./manuscript-wall-model";
import "./manuscript-wall.css";

const WEEKDAYS = { ko: ["월", "화", "수", "목", "금", "토", "일"], en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] } as const;
const STAGE_NAMES: Readonly<Record<WallStage, readonly [string, string]>> = {
  blank: ["시작", "To do"], pencil: ["선", "Lines"], color: ["색", "Color"], stamp: ["완료", "Done"],
};
/** 마우스는 이만큼 움직여야 끌기, 손가락은 이만큼 눌러야 끌기. */
const DRAG_DISTANCE = 6;
const HOLD_MS = 280;

interface DragState { readonly id: string; readonly dx: number; readonly dy: number; readonly over: string | null }

export interface ProductionManuscriptWallProps {
  readonly pages: readonly WallPage[];
  readonly releases?: readonly WallRelease[];
  readonly today: Date;
  /** 예시 벽이면 벽 모서리에 "예시" 도장을 찍는다. */
  readonly example?: boolean;
  /** 옮긴 자리를 기억할 주인. 없으면 이 화면에서만 옮긴다. */
  readonly owner?: string | null;
  readonly className?: string;
}

/** 손끝 아래의 날짜 칸. 칸은 클릭을 받지 않으므로 위치로 찾는다. */
function dayUnder(root: HTMLElement | null, x: number, y: number): string | null {
  if (!root) return null;
  const wall = root.getBoundingClientRect();
  if (y < wall.top || y > wall.bottom) return null;
  // 폰은 두 줄(월~목 / 금~일)이라 가로·세로 모두 본다. 칸 사이 틈에 놓으면 가장 가까운 칸.
  let nearest: { day: string; distance: number } | null = null;
  for (const column of root.querySelectorAll<HTMLElement>("[data-wall-day]")) {
    const box = column.getBoundingClientRect();
    const day = column.dataset.wallDay;
    if (!day) continue;
    const dx = x < box.left ? box.left - x : x > box.right ? x - box.right : 0;
    const dy = y < box.top ? box.top - y : y > box.bottom ? y - box.bottom : 0;
    const distance = Math.hypot(dx, dy);
    if (distance === 0) return day;
    if (!nearest || distance < nearest.distance) nearest = { day, distance };
  }
  return nearest && nearest.distance < 48 ? nearest.day : null;
}

/** 한 주짜리 원고 벽. 회차 원고가 마감일 칸에 걸리고, 끌어서 다른 날로 옮긴다. */
export function ProductionManuscriptWall({ pages, releases = [], today, example = false, owner = null, className }: ProductionManuscriptWallProps) {
  const bt = useBilingual("ProductionManuscriptWall");
  const locale = bt("ko", "en") === "ko" ? "ko" : "en";
  const days = weekDays(today);
  const todayKey = dayKey(today);
  const [placement, setPlacement] = useState<WallPlacement>(() => (owner ? loadPlacement(owner) : {}));
  const [history, setHistory] = useState<readonly { pageId: string; placement: WallPlacement }[]>([]);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [settled, setSettled] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const root = useRef<HTMLElement>(null);
  const focusPage = useRef<string | null>(null);
  const placed = applyPlacement(pages, placement);

  // 날짜가 달라지면 링크도 다른 목록에 다시 생긴다. 키보드로 옮긴 원고에만 초점을 잇는다.
  useLayoutEffect(() => {
    const id = focusPage.current;
    if (id === null || !root.current) return;
    focusPage.current = null;
    const links = root.current.querySelectorAll<HTMLAnchorElement>("[data-wall-page]");
    Array.from(links).find((link) => link.dataset.wallPage === id)?.focus();
  }, [placement]);

  const weekdayName = (day: string) => WEEKDAYS[locale][columnOf(day, days)] ?? day;

  const move = (page: WallPage, day: string, byKeyboard = false) => {
    if (page.day === day) return;
    if (byKeyboard) focusPage.current = page.id;
    const next = movePlacement(placement, page.id, day);
    setHistory((previous) => [...previous.slice(-9), { pageId: page.id, placement }]);
    setPlacement(next);
    if (owner) savePlacement(owner, next);
    setSettled(page.id);
    setSaid(formatI18nTemplate(bt("{v0}, {v1}요일로 옮겼어요", "Moved {v0} to {v1}"), { v0: page.label, v1: String(weekdayName(day)) }));
  };

  const undo = () => {
    const previous = history[history.length - 1];
    if (!previous) return;
    if (history.length === 1) focusPage.current = previous.pageId;
    setHistory(history.slice(0, -1));
    setPlacement(previous.placement);
    if (owner) savePlacement(owner, previous.placement);
    setSettled(previous.pageId);
    setSaid(bt("되돌렸어요", "Undone"));
  };

  return (
    <section ref={root} className={["manuscript-wall", className].filter(Boolean).join(" ")} aria-label={bt("이번 주 원고 벽", "This week's manuscript wall")}
      data-example={example || undefined} data-dragging={drag ? "true" : undefined}>
      {example ? (
        <PageExtra><p className="manuscript-wall__example">
          <b>{bt("예시 일정이에요.", "This is a sample schedule.")}</b>{" "}
          {bt("원고를 끌어 요일을 옮겨 보세요. 새로고침하면 처음으로 돌아가요.", "Drag a page to another day. It resets when you reload.")}
        </p></PageExtra>
      ) : null}
      <div className="manuscript-wall__scroller">
        <ScenePanel scene="harbor" ratio="fill" priority decorative className="manuscript-wall__scene" />
        <svg className="manuscript-wall__line" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 2 Q 25 9 50 5 T 100 2" />
        </svg>
        <ol className="manuscript-wall__days">
          {days.map((day, index) => {
            const hung = placed.filter((page) => columnOf(page.day, days) === index);
            const flags = releases.filter((release) => release.day === day);
            const isToday = day === todayKey;
            return (
              <li key={day} data-wall-day={day} data-today={isToday ? "true" : undefined}
                data-over={drag?.over === day ? "true" : undefined} className="manuscript-wall__day">
                <span className="manuscript-wall__date">
                  <span className="sr-only">{formatI18nTemplate(bt("{v0}요일 {v1}일{v2}", "{v0} {v1}{v2}"), { v0: bt(WEEKDAYS.ko[index], WEEKDAYS.en[index]), v1: String(Number(day.slice(8))), v2: String(isToday ? bt(" 오늘", " today") : "") })}</span>
                  <span aria-hidden="true">{WEEKDAYS[locale][index]}</span>
                  <b aria-hidden="true">{Number(day.slice(8))}</b>
                </span>
                {flags.map((release) => (
                  <Link key={release.id} to={release.href} className="manuscript-wall__flag"
                    aria-label={formatI18nTemplate(bt("{v0} 공개일", "{v0} release"), { v0: release.projectTitle })} title={release.projectTitle}>
                    <Flag size={16} aria-hidden="true" />
                  </Link>
                ))}
                {hung.map((page) => (
                  <WallPageCard key={page.id} page={page} late={isLate(page, todayKey)} drag={drag?.id === page.id ? drag : null}
                    settled={settled === page.id} stageName={bt(...STAGE_NAMES[page.stage])}
                    onDrag={setDrag} onDrop={(day) => move(page, day)} findDay={(x, y) => dayUnder(root.current, x, y)}
                    onStep={(step) => {
                      const target = days[columnOf(page.day, days) + step];
                      if (target) move(page, target, true);
                    }} />
                ))}
              </li>
            );
          })}
        </ol>
      </div>
      <div className="manuscript-wall__foot">
        <ul className="manuscript-wall__legend" aria-label={bt("진행 단계", "Progress")}>
          {WALL_STAGES.map((stage) => (
            <li key={stage}><ManuscriptPageArt stage={stage} className="manuscript-wall__legend-art" /><span>{bt(...STAGE_NAMES[stage])}</span></li>
          ))}
        </ul>
        {history.length > 0 ? (
          <button type="button" className="manuscript-wall__undo" onClick={undo}>
            <Undo2 size={18} aria-hidden="true" />{bt("되돌리기", "Undo")}
          </button>
        ) : null}
      </div>
      <p className="sr-only" role="status" aria-live="polite">{said}</p>
    </section>
  );
}

interface WallPageCardProps {
  readonly page: WallPage;
  readonly late: boolean;
  readonly drag: DragState | null;
  readonly settled: boolean;
  readonly stageName: string;
  readonly onDrag: (state: DragState | null) => void;
  readonly onDrop: (day: string) => void;
  readonly onStep: (step: -1 | 1) => void;
  readonly findDay: (x: number, y: number) => string | null;
}

function WallPageCard({ page, late, drag, settled, stageName, onDrag, onDrop, onStep, findDay }: WallPageCardProps) {
  const bt = useBilingual("ProductionManuscriptWall");
  const swallowClick = useRef(false);

  const begin = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    if (event.button !== 0) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const touch = event.pointerType === "touch";
    let armed = !touch;
    let dragging = false;
    const hold = touch ? window.setTimeout(() => { armed = true; onDrag({ id: page.id, dx: 0, dy: 0, over: page.day }); dragging = true; }, HOLD_MS) : 0;
    const blockScroll = (touchEvent: TouchEvent) => { if (dragging) touchEvent.preventDefault(); };
    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!armed) {
        if (Math.hypot(dx, dy) > DRAG_DISTANCE) stop();
        return;
      }
      if (!dragging && Math.hypot(dx, dy) < DRAG_DISTANCE) return;
      dragging = true;
      onDrag({ id: page.id, dx, dy, over: findDay(moveEvent.clientX, moveEvent.clientY) });
    };
    const onUp = (upEvent: PointerEvent) => {
      const over = dragging ? findDay(upEvent.clientX, upEvent.clientY) : null;
      if (dragging) swallowClick.current = true;
      stop();
      if (over) onDrop(over);
    };
    function stop() {
      window.clearTimeout(hold);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("touchmove", blockScroll);
      if (dragging) onDrag(null);
      dragging = false;
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("touchmove", blockScroll, { passive: false });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLAnchorElement>) => {
    if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    onStep(event.key === "ArrowLeft" ? -1 : 1);
  };

  const name = formatI18nTemplate(bt("{v0} {v1}, {v2}{v3}. Alt+화살표로 날짜 옮기기", "{v0} {v1}, {v2}{v3}. Alt+Arrow to move the day"), { v0: String(page.projectTitle), v1: String(page.label), v2: String(stageName), v3: String(late ? bt(", 마감 지남", ", overdue") : "") });
  return (
    <Link to={page.href} className="wall-page" data-wall-page={page.id} data-stage={page.stage} data-late={late || undefined}
      data-lifted={drag ? "true" : undefined} data-settled={settled || undefined} aria-label={name} title={page.projectTitle}
      style={drag ? { transform: `translate(${drag.dx}px, ${drag.dy}px) rotate(-3deg) scale(1.08)` } : undefined}
      onPointerDown={begin} onKeyDown={onKeyDown} onDragStart={(event) => event.preventDefault()}
      onClick={(event) => { if (swallowClick.current) { event.preventDefault(); swallowClick.current = false; } }}>
      <ManuscriptPageArt stage={page.stage} className="wall-page__art" />
      {late ? <span className="wall-page__late" aria-hidden="true"><AlertTriangle size={14} strokeWidth={2.5} /></span> : null}
      <span className="wall-page__label" aria-hidden="true">{page.label}</span>
    </Link>
  );
}
