import { motion, useReducedMotion } from "motion/react";
import { useId, useRef } from "react";

import { cn } from "@/shared/lib/utils";

import { UNDERLINE_INK_CLASS, UNDERLINE_TAB_LIST_CLASS, underlineTabTriggerClass } from "./segmented-underline-style";
import { useUnderlineTrack } from "./segmented-underline-track";
import "./segmented-underline.css";

export interface SegItem<T extends string> {
  value: T;
  label: React.ReactNode;
  hint?: string;
  /** 밑줄 탭 이름 옆에 붙는 개수(선택). */
  count?: React.ReactNode;
}

// WAI-ARIA 탭 키보드 패턴 — ←/→(·↑/↓)·Home·End로 탭 이동(자동 선택 + 포커스 이동).
function handleTabKeys<T extends string>(
  e: React.KeyboardEvent<HTMLButtonElement>,
  items: readonly SegItem<T>[],
  value: T,
  onChange: (v: T) => void
) {
  if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(e.key)) return;
  e.preventDefault();
  const list = e.currentTarget.closest('[role="radiogroup"], [role="tablist"]');
  const available = Array.from(list?.querySelectorAll<HTMLButtonElement>('[role="radio"], [role="tab"]') ?? []).flatMap((node, index) => {
    const item = items[index];
    return item && node.closest('[role="radiogroup"], [role="tablist"]') === list && !node.disabled && node.getAttribute("aria-disabled") !== "true"
      ? [{ node, value: item.value }] : [];
  });
  if (!available.length) return;
  // 부모의 URL·선택 반영이 늦어도 이미 이동한 실제 초점에서 다음 키를 이어간다.
  const focused = available.findIndex((entry) => entry.node === e.currentTarget);
  const idx = focused >= 0 ? focused : available.findIndex((entry) => entry.value === value);
  let next: number;
  if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (idx + 1) % available.length;
  else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (idx <= 0 ? available.length : idx) - 1;
  else if (e.key === "Home") next = 0;
  else next = available.length - 1;
  onChange(available[next].value);
  available[next].node.focus();
}

// 세그먼티드 컨트롤 — 알약형. active 뒤로 슬라이딩 인디케이터.
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  size = "md",
  className,
  ariaLabel,
}: {
  items: SegItem<T>[];
  value: T;
  onChange: (v: T) => void;
  size?: "sm" | "md";
  className?: string;
  ariaLabel?: string;
}) {
  const groupId = useId();
  const reduceMotion = useReducedMotion();
  return (
    <div
      data-slot="tabs-list"
      data-variant="segmented"
      data-own-control-size=""
      className={cn(
        // 좁은 화면에서 알약 탭이 많아도 가로 스크롤(스크롤바 숨김)로 흘러 페이지 가로 넘침을 막는다.
        "relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-line bg-panel p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className
      )}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {items.map((it) => {
        const active = it.value === value;
        return (
          <button
            data-slot="tabs-trigger"
            type="button"
            key={it.value}
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            aria-label={typeof it.label === "string" ? undefined : it.hint}
            onClick={() => onChange(it.value)}
            onKeyDown={(e) => handleTabKeys(e, items, value, onChange)}
            title={it.hint}
            className={cn(
              "relative z-10 inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-full font-medium transition-colors duration-150",
              size === "sm" ? "px-3 py-1.5 text-[0.8rem]" : "px-3.5 py-2 text-sm",
              active ? "text-on-accent" : "text-fg-2 hover:text-fg"
            )}
          >
            {active &&
              (reduceMotion ? (
                <span
                  aria-hidden="true"
                  data-slot="tabs-indicator"
                  className="absolute inset-0 -z-10 rounded-full bg-accent"
                />
              ) : (
                <motion.span
                  data-slot="tabs-indicator"
                  layoutId={`seg-${groupId}`}
                  className="absolute inset-0 -z-10 rounded-full bg-accent"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              ))}
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

const UNDERLINE_INK_TRANSITION = { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const };

/** 현재 탭 아래 2px 강조선. 같은 줄 안에서 옮겨 갈 때만 미끄러지고, 모션 감소에서는 그 자리에 그린다. */
export function UnderlineTabIndicator({ layoutId }: { layoutId?: string }) {
  const reduceMotion = useReducedMotion();
  return reduceMotion || !layoutId ? (
    <span aria-hidden="true" data-slot="tabs-indicator" className={UNDERLINE_INK_CLASS} />
  ) : (
    <motion.span
      aria-hidden="true"
      data-slot="tabs-indicator"
      layoutId={layoutId}
      className={UNDERLINE_INK_CLASS}
      transition={UNDERLINE_INK_TRANSITION}
    />
  );
}

/** 탭 이름 옆 개수. 현재 탭이면 강조색, 아니면 조용한 글자색. */
function UnderlineTabCount({ active, children }: { active: boolean; children: React.ReactNode }) {
  return (
    <span className={cn("text-xs font-medium tabular-nums", active ? "text-accent" : "text-fg-2")}>{children}</span>
  );
}

// 밑줄 탭 정본 — 커뮤니티·배우기·서재가 모두 이것을 쓴다(굵기·여백·개수 표기·잘림 흐림 통일).
// mode="tabs"는 tablist/tab, mode="group"은 여러 구역을 함께 여는 토글 묶음(group + aria-pressed).
export function UnderlineTabs<T extends string>({
  items,
  value,
  onChange,
  className,
  ariaLabel,
  mode = "tabs",
  layoutId,
  getTabId,
  getPanelId,
}: {
  items: readonly SegItem<T>[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
  ariaLabel?: string;
  mode?: "tabs" | "group";
  layoutId?: string;
  getTabId?: (value: T) => string;
  getPanelId?: (value: T) => string;
}) {
  const groupId = useId();
  const trackRef = useRef<HTMLDivElement>(null);
  const isTabs = mode === "tabs";
  useUnderlineTrack(trackRef, isTabs ? '[aria-selected="true"]' : '[aria-pressed="true"]', value);
  return (
    <div
      ref={trackRef}
      data-slot="tabs-list"
      data-variant="underline"
      data-own-control-size=""
      data-underline-track=""
      className={cn(UNDERLINE_TAB_LIST_CLASS, className)}
      role={isTabs ? "tablist" : "group"}
      aria-label={ariaLabel}
    >
      {items.map((it) => {
        const active = it.value === value;
        return (
          <button
            data-slot="tabs-trigger"
            type="button"
            key={it.value}
            id={getTabId?.(it.value)}
            role={isTabs ? "tab" : undefined}
            aria-selected={isTabs ? active : undefined}
            aria-pressed={isTabs ? undefined : active}
            aria-controls={isTabs ? getPanelId?.(it.value) : undefined}
            tabIndex={isTabs ? (active ? 0 : -1) : undefined}
            onClick={() => onChange(it.value)}
            onKeyDown={isTabs ? (e) => handleTabKeys(e, items, value, onChange) : undefined}
            title={it.hint}
            className={underlineTabTriggerClass(active)}
          >
            {it.label}
            {it.count != null ? <UnderlineTabCount active={active}>{it.count}</UnderlineTabCount> : null}
            {active ? <UnderlineTabIndicator layoutId={layoutId ?? `tab-${groupId}`} /> : null}
          </button>
        );
      })}
    </div>
  );
}
