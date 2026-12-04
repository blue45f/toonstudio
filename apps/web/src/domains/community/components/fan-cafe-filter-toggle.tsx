import { cn } from "@/shared/lib/utils";

interface FanCafeFilterToggleProps {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly label: string;
  readonly className: string;
}

/** 44px 이상 터치 영역을 보장하는 팬카페 필터 체크박스 토글. */
export function FanCafeFilterToggle({
  checked,
  onChange,
  label,
  className,
}: FanCafeFilterToggleProps) {
  return (
    <label className={className}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={cn(
          "grid size-4 shrink-0 place-items-center rounded border text-[10px] font-bold leading-none transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent",
          checked ? "border-accent bg-accent text-on-accent" : "border-line-strong bg-card text-transparent",
        )}
      >
        ✓
      </span>
      <span>{label}</span>
    </label>
  );
}
