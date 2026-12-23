import { BENCHMARK_SUPPORT_META, type BenchmarkLocale, type BenchmarkSupportLevel, type BenchmarkToolCoverageSummary } from "./benchmark-types";
import { SUPPORT_LEVELS, SUPPORT_TONE_CLASS } from "./benchmark-support-tone";

import { cn } from "@/shared/lib/utils";

/** 지원·부분·외부·미지원을 한 줄로 쌓은 막대. */
export function BenchmarkSupportBar({ summary, locale, className }: {
  readonly summary: BenchmarkToolCoverageSummary;
  readonly locale: BenchmarkLocale;
  readonly className?: string;
}) {
  const counted = SUPPORT_LEVELS.filter((level) => summary[level] > 0);
  return (
    <span
      role="img"
      aria-label={counted.map((level) => `${BENCHMARK_SUPPORT_META[level].shortLabel[locale]} ${summary[level]}`).join(", ")}
      className={cn("flex h-3 w-full gap-0.5 overflow-hidden rounded-full", className)}
    >
      {counted.map((level) => <span key={level} className={SUPPORT_TONE_CLASS[level]} style={{ flexGrow: summary[level], flexBasis: 0 }} />)}
    </span>
  );
}

/** 항목 하나에서 도구들이 어디까지 되는지 보여 주는 칸들. */
export function BenchmarkSupportCells({ cells, locale }: {
  readonly cells: readonly { readonly id: string; readonly name: string; readonly level: BenchmarkSupportLevel }[];
  readonly locale: BenchmarkLocale;
}) {
  return (
    <span
      role="img"
      aria-label={cells.map((cell) => `${cell.name} ${BENCHMARK_SUPPORT_META[cell.level].shortLabel[locale]}`).join(", ")}
      className="flex gap-1"
    >
      {cells.map((cell) => <span key={cell.id} className={cn("h-4 w-2.5 rounded-sm", SUPPORT_TONE_CLASS[cell.level])} />)}
    </span>
  );
}

export function BenchmarkSupportLegend({ locale }: { readonly locale: BenchmarkLocale }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-2">
      {SUPPORT_LEVELS.map((level) => (
        <li key={level} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={cn("size-3 rounded-sm", SUPPORT_TONE_CLASS[level])} />
          {BENCHMARK_SUPPORT_META[level].shortLabel[locale]}
        </li>
      ))}
    </ul>
  );
}
