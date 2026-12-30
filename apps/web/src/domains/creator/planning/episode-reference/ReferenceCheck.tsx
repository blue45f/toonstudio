import { Check } from "lucide-react";

export function ReferenceCheck({ checked, onChange, label }: {
  readonly checked: boolean;
  readonly onChange: (value: boolean) => void;
  readonly label: string;
}) {
  return <label className="relative flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 leading-6 focus-within:outline-2 focus-within:outline-accent">
    <input type="checkbox" className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      checked={checked} onChange={event => onChange(event.target.checked)} />
    <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded border border-line-strong">
      {checked && <Check className="size-4" />}
    </span>
    {label}
  </label>;
}
