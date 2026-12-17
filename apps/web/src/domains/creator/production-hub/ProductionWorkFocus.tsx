import { formatProductionDday, productionDaysUntil } from "./production-format";
import { getCurrentUiLocale } from "@/shared/lib/i18n-bilingual-copy";
import type { ProductionLocalize } from "./production-labels";
import "./production-work-focus.css";

export function ProductionViewFilters<Key extends string>({
  keys, groups, labels, value, onChange, label,
}: {
  readonly keys: readonly Key[];
  readonly groups: Readonly<Record<Key, readonly unknown[]>>;
  readonly labels: Readonly<Record<Key, string>>;
  readonly value: Key;
  readonly onChange: (next: Key) => void;
  readonly label: string;
}) {
  return (
    <div className="production-view-filters" role="group" aria-label={label}>
      {keys.map((key) => (
        <button type="button" key={key} aria-pressed={value === key} onClick={() => onChange(key)}>
          {labels[key]} <span>{groups[key].length}</span>
        </button>
      ))}
    </div>
  );
}

const options: Intl.DateTimeFormatOptions = { timeZone: "Asia/Seoul", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" };

export function ProductionDueTime({
  value, now, bt,
}: {
  readonly value: string | null | undefined;
  readonly now: number;
  readonly bt: ProductionLocalize;
}) {
  const days = productionDaysUntil(value, now);
  if (!value || days === null) return <span className="production-due">{formatProductionDday(null, bt)}</span>;
  const date = new Date(value);
  const overdue = date.getTime() < now;
  return (
    <time className="production-due" dateTime={value} data-overdue={overdue}>
      <strong>{overdue && days === 0 ? bt("기한 지남", "Overdue") : formatProductionDday(days, bt)}</strong>
      <span>{new Intl.DateTimeFormat(getCurrentUiLocale(), options).format(date)}</span>
    </time>
  );
}
