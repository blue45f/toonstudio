import type { LucideIcon } from "lucide-react";

import { EngineeringPicker } from "./EngineeringPicker";
import { ENGINEERING_TONE_BAND, engineeringToneDot, type EngineeringTone } from "./engineering-status-icons";

import { cx } from "@/shared/lib/cx";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringSegmentBar", ko, en);

export interface EngineeringSegment<Id extends string> {
  readonly id: Id;
  readonly label: string;
  readonly count: number;
  readonly tone: EngineeringTone;
  readonly icon?: LucideIcon;
}

/** 전체가 어떻게 나뉘는지 보여 주는 띠와, 그중 하나만 남기는 단추 하나. 고른 것을 다시 고르면 전체로 돌아간다. */
export function EngineeringSegmentBar<Id extends string>({ label, segments, value, onSelect, rest, className }: {
  readonly label: string;
  readonly segments: readonly EngineeringSegment<Id>[];
  readonly value: Id | "all";
  readonly onSelect: (next: Id | "all") => void;
  /** 고를 수 없는 나머지. 띠와 숫자만 보인다. */
  readonly rest?: { readonly label: string; readonly count: number };
  readonly className?: string;
}) {
  useBilingualI18nRevision();
  const restCount = rest?.count ?? 0;
  const total = segments.reduce((sum, segment) => sum + segment.count, restCount);
  return (
    <div className={cx("flex items-center gap-3 print:hidden", className)}>
      <EngineeringPicker<string>
        label={label}
        value={value}
        onSelect={(id) => {
          const next = segments.find((segment) => segment.id === id)?.id;
          onSelect(next === undefined || next === value ? "all" : next);
        }}
        options={[
          { id: "all", label: bi("전체", "All"), count: total },
          ...segments.map((segment) => ({
            id: segment.id,
            label: segment.label,
            count: segment.count,
            icon: segment.icon ?? engineeringToneDot(segment.tone),
            disabled: segment.count === 0 && value !== segment.id,
          })),
          ...(rest && restCount > 0 ? [{ id: "rest", label: rest.label, count: restCount, icon: engineeringToneDot("faint"), disabled: true }] : []),
        ]}
      />
      <div aria-hidden="true" className="flex h-8 min-w-0 flex-1 gap-0.5 overflow-hidden rounded-full">
        {segments.map((segment) => (
          <span
            key={segment.id}
            data-segment={segment.id}
            className={cx(
              "@container grid min-w-0 items-center transition-opacity motion-reduce:transition-none",
              ENGINEERING_TONE_BAND[segment.tone],
              value !== "all" && value !== segment.id && "opacity-25",
            )}
            style={{ flexGrow: segment.count, flexBasis: 0 }}
          >
            {/* 흐려진 조각의 글자는 읽히지 않으므로 고른 조각에만 이름을 남긴다. */}
            {value === "all" || value === segment.id ? <span className="hidden truncate px-2 text-center text-xs font-bold @min-[4.75rem]:block">{segment.label}</span> : null}
          </span>
        ))}
        {restCount > 0 ? <span className="min-w-0 bg-line-strong" style={{ flexGrow: restCount, flexBasis: 0 }} /> : null}
      </div>
    </div>
  );
}
