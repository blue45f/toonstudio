/**
 * 작업대 머리 줄. 보이는 제목 없이 연결 상태 글로 시작한다(제목은 바로 위 보기 전환 줄이 이미 말한다).
 * "실시간"은 스트림이 붙어 있고 서버 값이 새로울 때(live)만 나온다.
 * [⋯] 메뉴: 예시 · 광장 명소 넷(바닥의 명소와 같은 일 — 키보드·낭독기 길) · 수업 보드. 열면 첫 항목에 초점, 위·아래 화살표로 옮긴다.
 */

import { MoreHorizontal } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import { PlazaLandmarkMenuItems } from "./avatar/PlazaLandmarkMenuItems";
import { usePlazaCopy } from "./plaza-copy";
import type { PlazaLiveness } from "./plaza-types";

export interface PlazaStatusLineProps {
  readonly liveness: PlazaLiveness;
  /** 서버 값만 센 수(예시 제외). */
  readonly peopleCount: number;
  readonly postsCount: number;
  readonly asOfMs: number | null;
  readonly onReload: () => void;
  /** 빈 무대 가운데에 같은 단추가 있으면 false. */
  readonly showExampleButton: boolean;
  readonly onExampleOn: () => void;
  readonly onOpenClass: () => void;
}

const SLOW_LOAD_MS = 5000;
const LOADING_DELAY_MS = 300;

function LivenessMark({ liveness }: { readonly liveness: PlazaLiveness }) {
  const common = { width: 10, height: 10, viewBox: "0 0 10 10", "aria-hidden": true, className: "shrink-0 text-fg-2" } as const;
  if (liveness === "live") return <svg {...common} data-plaza-mark="live"><circle cx="5" cy="5" r="4" fill="var(--color-good)" /></svg>;
  if (liveness === "polling") return <svg {...common} data-plaza-mark="polling"><circle cx="5" cy="5" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;
  if (liveness === "stale") {
    return (
      <svg {...common} data-plaza-mark="stale">
        <circle cx="5" cy="5" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M5 1.5 A3.5 3.5 0 0 1 5 8.5 Z" fill="currentColor" />
      </svg>
    );
  }
  if (liveness === "offline" || liveness === "down") {
    return <svg {...common} data-plaza-mark={liveness}><path d="M2 2 L8 8 M8 2 L2 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>;
  }
  return null;
}

/** 화면 폭에 따라 숨는 항목(예시는 넓은 화면에서 머리 줄에 있다)은 건너뛴다. */
function visibleMenuItems(menu: HTMLElement | null): HTMLElement[] {
  return [...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])].filter((item) => getComputedStyle(item).display !== "none");
}

function useLoadingPhase(liveness: PlazaLiveness): "hidden" | "loading" | "slow" {
  const [phase, setPhase] = useState<"hidden" | "loading" | "slow">("hidden");
  useEffect(() => {
    if (liveness !== "loading") return undefined;
    const show = window.setTimeout(() => setPhase("loading"), LOADING_DELAY_MS);
    const slow = window.setTimeout(() => setPhase("slow"), SLOW_LOAD_MS);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(slow);
      setPhase("hidden");
    };
  }, [liveness]);
  return phase;
}

export function PlazaStatusLine(props: PlazaStatusLineProps) {
  const { liveness, peopleCount: n, postsCount: m, asOfMs } = props;
  const { pc, lang } = usePlazaCopy();
  const loadingPhase = useLoadingPhase(liveness);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const menuRootRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);

  const menuRef = useRef<HTMLDivElement>(null);
  const items = () => visibleMenuItems(menuRef.current);
  const closeMenu = (returnFocus: boolean) => {
    setMenuOpen(false);
    if (returnFocus) menuTriggerRef.current?.focus({ preventScroll: true });
  };
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    const list = items();
    if (list.length === 0) return;
    const index = list.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === "ArrowDown") next = (index + 1) % list.length;
    else if (event.key === "ArrowUp") next = (index + list.length - 1) % list.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = list.length - 1;
    if (next < 0) return;
    event.preventDefault();
    list[next].focus();
  };

  useEffect(() => {
    if (!menuOpen) return undefined;
    visibleMenuItems(menuRef.current)[0]?.focus({ preventScroll: true });
    const onDown = (event: PointerEvent) => {
      if (menuRootRef.current && !menuRootRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [menuOpen]);

  const t = asOfMs === null ? "" : new Intl.DateTimeFormat(lang.startsWith("ko") ? "ko-KR" : "en-US", { hour: "numeric", minute: "2-digit" }).format(asOfMs);

  let text: string;
  if (liveness === "loading") text = loadingPhase === "slow" ? pc("live.slowLoad") : loadingPhase === "loading" ? pc("live.loading") : "";
  else if (liveness === "live") text = pc("live.live", { n, m });
  else if (liveness === "polling") text = pc("live.polling", { t, n, m });
  else if (liveness === "stale") text = pc("live.stale", { t });
  else if (liveness === "offline") text = pc("live.offline");
  else text = pc("live.down");

  const textButtonBase = "min-h-11 min-w-11 items-center rounded-lg px-2.5 text-sm text-fg-2 transition-colors duration-150 hover:bg-card hover:text-fg motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
  const textButton = `inline-flex ${textButtonBase}`;

  return (
    <div className="flex min-h-11 items-center justify-between gap-2" data-plaza-status-line data-liveness={liveness}>
      <div className="flex min-w-0 items-center gap-2 text-sm tabular-nums text-fg-2 [word-break:keep-all]" role={liveness === "offline" ? "alert" : undefined}>
        <LivenessMark liveness={liveness} />
        <span className="min-w-0 truncate" data-plaza-status-text>{text}</span>
        {liveness === "stale" ? <button type="button" className={textButton} onClick={props.onReload}>{pc("act.reload")}</button> : null}
        {liveness === "down" ? <button type="button" className={textButton} onClick={props.onReload}>{pc("act.retry")}</button> : null}
      </div>
      <div className="relative flex shrink-0 items-center gap-1" ref={menuRootRef}>
        {props.showExampleButton ? (
          <button type="button" className={`${textButtonBase} hidden md:inline-flex`} onClick={props.onExampleOn}>{pc("ex.on")}</button>
        ) : null}
        <button
          ref={menuTriggerRef}
          type="button"
          className={`${textButton} justify-center`}
          aria-label={pc("more.menu")}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? menuId : undefined}
          onClick={() => setMenuOpen((open) => !open)}
          onKeyDown={(event) => { if (event.key === "Escape") setMenuOpen(false); }}
        >
          <MoreHorizontal className="size-4" strokeWidth={1.5} aria-hidden="true" />
        </button>
        {menuOpen ? (
          <div
            id={menuId}
            ref={menuRef}
            role="menu"
            tabIndex={-1}
            className="absolute right-0 top-full z-20 mt-1 flex min-w-52 flex-col rounded-xl border border-line bg-raised p-1 shadow-[var(--elevation-2)]"
            onKeyDown={onMenuKey}
          >
            {props.showExampleButton ? (
              <button type="button" role="menuitem" className="min-h-11 rounded-lg px-3 text-left text-sm text-fg hover:bg-card focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] md:hidden" onClick={() => { setMenuOpen(false); props.onExampleOn(); }}>
                {pc("ex.on")}
              </button>
            ) : null}
            <PlazaLandmarkMenuItems onDone={() => closeMenu(true)} />
            <div role="separator" className="mx-2 my-1 border-t border-line" />
            <button type="button" role="menuitem" className="min-h-11 rounded-lg px-3 text-left text-sm text-fg hover:bg-card focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]" onClick={() => {
              // 사라질 메뉴 항목 대신 남는 단추를 모달의 초점 복귀 지점으로 삼는다.
              menuTriggerRef.current?.focus({ preventScroll: true });
              setMenuOpen(false);
              props.onOpenClass();
            }}>
              {pc("more.class")}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
