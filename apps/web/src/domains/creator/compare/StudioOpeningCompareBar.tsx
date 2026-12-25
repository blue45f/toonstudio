import { ArrowLeftRight, X } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { setStudioOpeningCompare, type StudioOpeningCompare } from "./studio-opening-compare";

import type { StudioOpeningStatus } from "./use-studio-opening-view";

const BUTTON = "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none disabled:cursor-not-allowed disabled:text-fg-3";

/** 번갈아 보이는 두 글 가운데 긴 쪽만큼 폭을 잡는다. 글이 바뀌어도 막대와 단추가 움직이지 않는다. */
function SteadyText({ children, other }: { readonly children: string; readonly other: string }) {
  return <span data-other={other} className="inline-grid text-left after:invisible after:h-0 after:overflow-hidden after:content-[attr(data-other)]">{children}</span>;
}

/**
 * 열었을 때와 지금을 번갈아 보는 막대. 단추 하나를 되풀이해 누르면 같은 자리에서 모습만 바뀐다.
 * 캔버스 위쪽은 확대 막대, 입력 안내, 고른 그림의 작업이 오가는 자리라 연습 막대처럼 아래에 둔다.
 * 휴대폰 배치에서는 아래에 도구 막대와 설정 창이 떠서 `studio-chrome-layout.css`가 위로 올린다.
 */
export function StudioOpeningCompareBar({ compare, status }: { readonly compare: StudioOpeningCompare; readonly status: StudioOpeningStatus }) {
  const bt = useBilingual("studio.openingCompare");
  const toggle = useRef<HTMLButtonElement>(null);
  const opening = compare === "opening" && status !== "added";
  useEffect(() => toggle.current?.focus({ preventScroll: true }), []);
  const close = () => {
    setStudioOpeningCompare("off");
    document.getElementById("studio-canvas-workspace")?.focus({ preventScroll: true });
  };
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    close();
  };
  const openingText = bt("원고를 열었을 때의 모습이에요. 보기만 할 수 있어요.", "This is how it looked when you opened it. View only.");
  const nowText = bt("지금 모습이에요.", "This is how it looks now.");
  const showNow = bt("지금 모습 보기", "Show now");
  const showOpening = bt("열었을 때 모습 보기", "Show when opened");
  return (
    <div
      role="group"
      aria-label={bt("열었을 때와 비교", "Compare with when opened")}
      data-studio-opening-compare="true"
      data-studio-shortcut-boundary="true"
      className="pointer-events-auto absolute inset-x-2 bottom-[calc(var(--studio-canvas-bottom-inset,7rem)+0.5rem)] z-[41] mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-1 rounded-xl border border-line-strong bg-panel p-1 shadow-md"
    >
      <p role="status" className="px-2 text-xs text-fg-2 [word-break:keep-all]">
        {status === "added"
          ? bt("이 페이지는 원고를 연 뒤에 만들었어요.", "This page was added after you opened the work.")
          : status === "same"
            ? bt("이 페이지는 열었을 때와 같아요.", "This page has not changed since you opened it.")
            : <SteadyText other={opening ? nowText : openingText}>{opening ? openingText : nowText}</SteadyText>}
      </p>
      <button
        ref={toggle}
        type="button"
        aria-disabled={status === "changed" ? undefined : true}
        onKeyDown={closeOnEscape}
        onClick={() => { if (status === "changed") setStudioOpeningCompare(opening ? "now" : "opening"); }}
        className={`${BUTTON} ${status === "changed" ? "" : "cursor-not-allowed text-fg-3"}`}
      >
        <ArrowLeftRight size={15} aria-hidden />
        <SteadyText other={opening ? showOpening : showNow}>{opening ? showNow : showOpening}</SteadyText>
      </button>
      <button type="button" onClick={close} onKeyDown={closeOnEscape} className={BUTTON}>
        <X size={15} aria-hidden />
        <span>{bt("비교 끝내기", "End comparison")}</span>
      </button>
    </div>
  );
}
