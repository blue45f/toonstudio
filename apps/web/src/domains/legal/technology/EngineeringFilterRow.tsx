import { cx } from "@/shared/lib/cx";

export interface EngineeringFilterOption<Id extends string> {
  readonly id: Id;
  readonly label: string;
  readonly count?: number;
  /** 도움말. 고르는 기준을 더 알려야 할 때. */
  readonly hint?: string;
}

/** 거르기 한 줄. 좁은 화면에서는 옆으로 밀어 본다. 숫자는 이름 곁에 작게 붙는다. */
export function EngineeringFilterRow<Id extends string>({ label, options, value, onSelect, className }: {
  readonly label: string;
  readonly options: readonly EngineeringFilterOption<Id>[];
  readonly value: Id;
  readonly onSelect: (id: Id) => void;
  readonly className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cx("flex gap-1 overflow-x-auto overscroll-x-contain border-b border-line print:hidden [scrollbar-width:none]", className)}>
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={active}
            title={option.hint}
            onClick={() => onSelect(option.id)}
            className={cx(
              "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
              active ? "border-accent text-fg" : "border-transparent text-fg-3 hover:text-fg",
            )}
          >
            {option.label}
            {option.count === undefined ? null : <span className="text-xs tabular-nums text-fg-3">{option.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
