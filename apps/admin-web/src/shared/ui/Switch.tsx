import { cn } from "../lib/utils";

import type { ButtonHTMLAttributes, ReactElement } from "react";


type SwitchProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-checked" | "onChange" | "role"> & {
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
};

export function SwitchIndicator({ checked, className }: { readonly checked: boolean; readonly className?: string }): ReactElement {
  return (
    <span
      aria-hidden="true"
      data-ui-switch-track="true"
      data-state={checked ? "on" : "off"}
      className={cn(
        "relative block h-6 w-11 shrink-0 rounded-full border transition-colors duration-150 motion-reduce:transition-none",
        checked ? "border-accent bg-accent" : "border-line-strong bg-raised",
        className,
      )}
    >
      <span
        data-ui-switch-thumb="true"
        className={cn(
          "absolute left-0.5 top-0.5 size-5 rounded-full shadow-sm transition-[transform,background-color] duration-150 motion-reduce:transition-none",
          checked ? "translate-x-5 bg-on-accent" : "translate-x-0 bg-fg-2",
        )}
      />
    </span>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  disabled = false,
  className,
  type = "button",
  ...props
}: SwitchProps): ReactElement {
  return (
    <button
      {...props}
      type={type}
      role="switch"
      aria-checked={checked}
      data-ui-switch="true"
      data-state={checked ? "on" : "off"}
      disabled={disabled}
      className={cn(
        "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full p-0 align-middle",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        "disabled:cursor-not-allowed disabled:opacity-45",
        className,
      )}
      onClick={(event) => {
        props.onClick?.(event);
        if (!event.defaultPrevented && !disabled) onCheckedChange(!checked);
      }}
    >
      <SwitchIndicator checked={checked} />
    </button>
  );
}
