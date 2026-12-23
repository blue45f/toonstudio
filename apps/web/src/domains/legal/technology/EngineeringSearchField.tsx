import { Search } from "lucide-react";

import { QueryInput } from "@/shared/components/QueryInput";
import { cx } from "@/shared/lib/cx";

/** 찾기 한 줄. 이름은 자리표시 글과 화면 읽기 이름이 함께 맡는다. */
export function EngineeringSearchField({ id, label, value, onChange, maxLength, testId, className }: {
  readonly id?: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly maxLength?: number;
  readonly testId?: string;
  readonly className?: string;
}) {
  return (
    <label className={cx("relative flex items-center print:hidden", className)}>
      <Search size={18} className="pointer-events-none absolute left-3.5 text-fg-3" aria-hidden="true" />
      <QueryInput
        id={id}
        type="search"
        data-testid={testId}
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        aria-label={label}
        className="min-h-11 w-full rounded-2xl border border-line bg-card pl-11 pr-4 text-base text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/40 sm:text-sm"
      />
    </label>
  );
}
