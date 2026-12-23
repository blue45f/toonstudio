import { SlidersHorizontal } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { EngineeringSearchField } from "./EngineeringSearchField";

import { cx } from "@/shared/lib/cx";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringFindBar", ko, en);

/** 찾기 한 줄과 거르기 단추 하나. 거르기를 누르면 아래에 조건이 열리고, 조건이 걸린 채 들어오면 처음부터 열려 있다. */
export function EngineeringFindBar({ id, label, value, onChange, maxLength, filtered, leading, children, className }: {
  readonly id?: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly maxLength?: number;
  /** 지금 걸린 조건이 있는지. */
  readonly filtered: boolean;
  /** 찾기 칸 앞에 놓는 단추 하나. */
  readonly leading?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  useBilingualI18nRevision();
  const panelId = useId();
  const [open, setOpen] = useState(filtered);
  return (
    <div className={cx("grid gap-2 print:hidden", className)}>
      <div className="flex items-center gap-2">
        {leading}
        <EngineeringSearchField id={id} className="min-w-0 flex-1" label={label} value={value} onChange={onChange} maxLength={maxLength} />
        <button
          type="button"
          aria-label={bi("거르기", "Filter")}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((previous) => !previous)}
          className={cx(
            "relative grid size-11 shrink-0 place-items-center rounded-2xl border bg-card transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
            open || filtered ? "border-accent text-accent" : "border-line text-fg-2 hover:text-fg",
          )}
        >
          <SlidersHorizontal size={18} aria-hidden="true" />
          {filtered ? <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-2 rounded-full bg-accent" /> : null}
        </button>
      </div>
      <div id={panelId} hidden={!open}>{children}</div>
    </div>
  );
}
