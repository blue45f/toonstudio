import { cn } from "@/shared/lib/utils";

/** 밑줄 탭 줄·항목의 정본 모양. 페이지 이동 링크(DiscoverHubNavTabs 등)도 같은 모양을 쓴다. */
export const UNDERLINE_TAB_LIST_CLASS =
  "relative flex min-w-0 items-stretch gap-1 overflow-x-auto overscroll-x-contain shadow-[inset_0_-1px_0_var(--color-line)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

/** 정적인 페이지 표시와 같은 화면 안에서 움직이는 탭 밑줄이 같은 크기와 색을 쓴다. */
export const UNDERLINE_INK_CLASS = "pointer-events-none absolute inset-x-2 bottom-0 h-0.5 rounded-xs bg-accent";

export function underlineTabTriggerClass(active: boolean): string {
  return cn(
    "relative inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-sm transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all]",
    "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
    active ? "font-semibold text-fg" : "font-medium text-fg-2 hover:text-fg",
  );
}
