import type { ReactNode } from "react";

import { cx } from "@/shared/lib/cx";

export interface EngineeringSegment<Id extends string> {
  readonly id: Id;
  readonly label: ReactNode;
  readonly count: number;
  /** 띠 조각의 배경 토큰 클래스. */
  readonly tone: string;
}

/** 전체가 어떻게 나뉘는지 보여 주는 띠 하나. 띠 아래 이름을 누르면 그것만 남고, 다시 누르면 전체로 돌아간다. */
export function EngineeringSegmentBar<Id extends string>({ label, segments, value, onSelect, rest, testIdPrefix, className }: {
  readonly label: string;
  readonly segments: readonly EngineeringSegment<Id>[];
  readonly value: Id | "all";
  readonly onSelect: (next: Id | "all") => void;
  /** 고를 수 없는 나머지. 띠와 숫자만 보인다. */
  readonly rest?: { readonly label: string; readonly count: number };
  readonly testIdPrefix?: string;
  readonly className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cx("grid gap-2 print:hidden", className)}>
      <div aria-hidden="true" className="flex h-8 gap-0.5 overflow-hidden rounded-full">
        {segments.map((segment) => (
          <span
            key={segment.id}
            data-segment={segment.id}
            className={cx("min-w-0 transition-opacity motion-reduce:transition-none", segment.tone, value !== "all" && value !== segment.id && "opacity-25")}
            style={{ flexGrow: segment.count, flexBasis: 0 }}
          />
        ))}
        {rest && rest.count > 0 ? <span className="min-w-0 bg-line-strong" style={{ flexGrow: rest.count, flexBasis: 0 }} /> : null}
      </div>
      <div className="flex flex-wrap gap-x-3">
        {segments.map((segment) => {
          const active = value === segment.id;
          return (
            <button
              key={segment.id}
              type="button"
              data-testid={testIdPrefix ? `${testIdPrefix}${segment.id}` : undefined}
              aria-pressed={active}
              onClick={() => onSelect(active ? "all" : segment.id)}
              className={cx(
                "inline-flex min-h-11 items-center gap-1.5 rounded-xl text-sm font-bold tabular-nums transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                value !== "all" && !active ? "text-fg-3 opacity-60" : "text-fg",
              )}
            >
              {typeof segment.label === "string" ? (
                <>
                  <span aria-hidden="true" className={cx("size-3 rounded-full", segment.tone, active && "ring-2 ring-fg ring-offset-2 ring-offset-canvas")} />
                  {segment.label}
                </>
              ) : segment.label}
              <span className="text-fg-3">{segment.count}</span>
            </button>
          );
        })}
        {rest && rest.count > 0 ? (
          <span className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold tabular-nums text-fg-3">
            <span aria-hidden="true" className="size-3 rounded-full bg-line-strong" />
            {rest.label} {rest.count}
          </span>
        ) : null}
      </div>
    </div>
  );
}
