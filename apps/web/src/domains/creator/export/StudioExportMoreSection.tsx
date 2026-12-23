import { ChevronDown, SlidersHorizontal } from "lucide-react";
import type { ReactNode } from "react";

import { useLatchedDisclosure } from "./use-latched-disclosure";

import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioExportMoreSection", ko, en);

/**
 * 형식·크기 뒤의 모든 설정을 담는 접기 하나. 기본값과 다른 설정이 있으면 접힌 줄에 개수를 알린다.
 * 고쳐야 할 오류나 주소로 고른 페이지가 있으면 부르는 쪽이 펼치고, 그 문제가 풀려도 작업하던 칸이 사라지지 않게 열어 둔다.
 */
export function StudioExportMoreSection({ changedCount, defaultOpen = false, children }: {
  readonly changedCount: number;
  readonly defaultOpen?: boolean;
  readonly children: ReactNode;
}) {
  const { open, onToggle } = useLatchedDisclosure(defaultOpen);
  return (
    <details data-studio-export-more="true" open={open || undefined} onToggle={(event) => onToggle(event.currentTarget.open)} className="group/more mt-3 min-w-0 border-t border-line">
      <summary
        aria-label={changedCount > 0 ? bi(`자세히 · 바꾼 설정 ${changedCount}개`, `More options · ${changedCount} changed`) : bi("자세히", "More options")}
        className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-1 text-sm font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden"
      >
        <SlidersHorizontal size={16} aria-hidden className="shrink-0 text-fg-2" />
        <span>{bi("자세히", "More options")}</span>
        {changedCount > 0 ? (
          <span data-studio-export-changed-count={changedCount} className="grid h-5 min-w-5 place-items-center rounded-md border border-line-strong px-1 text-xs tabular-nums">{changedCount}</span>
        ) : null}
        <ChevronDown size={16} aria-hidden className="ms-auto shrink-0 text-fg-2 transition-transform duration-[var(--motion-fast)] ease-[var(--ease-out)] group-open/more:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="min-w-0 pb-2">{children}</div>
    </details>
  );
}
