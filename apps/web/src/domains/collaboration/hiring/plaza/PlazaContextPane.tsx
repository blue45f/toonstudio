/**
 * 맥락 칸: 탭 셋(모집 · 사람 · 대화) + 예시 띠 + 결과 알림 줄 + 지금 탭의 내용.
 * 데스크톱은 칸 안 스크롤(overscroll 가둠), 폰·태블릿은 페이지 스크롤에 탭 줄만 머리 아래 붙는다.
 */

import type { KeyboardEvent, ReactNode } from "react";
import { useId } from "react";

import { usePlazaCopy } from "./plaza-copy";
import type { PaneTab } from "./plaza-types";

export interface PlazaContextPaneProps {
  readonly paneTab: PaneTab;
  readonly onTabChange: (tab: PaneTab) => void;
  /** 서버 값을 알 때만 숫자를 붙인다. null이면 숫자 없음. */
  readonly counts: { readonly people: number; readonly posts: number } | null;
  readonly exampleMode: boolean;
  readonly onExampleOff: () => void;
  /** 자리에 넣은 뒤 결과 줄 같은 칸 위 알림. */
  readonly notice?: ReactNode;
  readonly children: ReactNode;
}

const TABS: readonly PaneTab[] = ["posts", "people", "talk"];

export function PlazaContextPane(props: PlazaContextPaneProps) {
  const { paneTab, onTabChange, counts } = props;
  const { pc } = usePlazaCopy();
  const baseId = useId();

  const label = (tab: PaneTab): string => {
    if (tab === "posts") return counts ? pc("tab.postsCount", { m: counts.posts }) : pc("tab.posts");
    if (tab === "people") return counts ? pc("tab.peopleCount", { n: counts.people }) : pc("tab.people");
    return pc("tab.talk");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = TABS.indexOf(paneTab);
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") next = (index + TABS.length - 1) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    if (next < 0) return;
    event.preventDefault();
    onTabChange(TABS[next]);
    const target = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-plaza-tab="${TABS[next]}"]`);
    target?.focus();
  };

  return (
    <div className="flex min-w-0 flex-col border-line lg:min-h-0 lg:rounded-xl lg:border lg:bg-panel" data-plaza-context-pane>
      <div
        role="tablist"
        aria-label={pc("panel.name")}
        data-plaza-tabs
        className="sticky top-[var(--site-header-height,60px)] z-10 flex scroll-mt-[var(--site-header-height,60px)] border-b border-line bg-canvas lg:static lg:bg-transparent"
      >
        {TABS.map((tab) => {
          const selected = tab === paneTab;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${tab}`}
              tabIndex={selected ? 0 : -1}
              data-plaza-tab={tab}
              onClick={() => onTabChange(tab)}
              onKeyDown={onKeyDown}
              className={`relative min-h-12 flex-1 px-3 text-sm tabular-nums transition-colors duration-150 motion-reduce:transition-none lg:min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] ${
                selected ? "font-medium text-fg after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-fg" : "text-fg-2 hover:text-fg"
              }`}
            >
              {label(tab)}
            </button>
          );
        })}
      </div>
      {props.exampleMode ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-line-strong px-3 py-2 text-sm text-fg-2 [word-break:keep-all]" data-plaza-example-band>
          <span>{pc("ex.band")}</span>
          <button
            type="button"
            onClick={props.onExampleOff}
            className="min-h-11 min-w-11 rounded-lg px-2.5 text-sm text-fg underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
          >
            {pc("ex.off")}
          </button>
        </div>
      ) : null}
      {props.notice ? <div className="border-b border-line px-3 py-2">{props.notice}</div> : null}
      <div
        role="tabpanel"
        id={`${baseId}-panel-${paneTab}`}
        aria-labelledby={`${baseId}-tab-${paneTab}`}
        data-plaza-tabpanel={paneTab}
        className="flex min-w-0 flex-col lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain"
      >
        {props.children}
      </div>
    </div>
  );
}
