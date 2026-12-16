import { useId, type ButtonHTMLAttributes, type ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

export interface StudioActionButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "disabled"> {
  readonly active?: boolean;
  readonly pressed?: boolean;
  readonly disabled?: boolean;
  readonly unavailableReason?: string;
  readonly children: ReactNode;
}

/**
 * 44x44px 최소 터치·펜 히트 영역과 사유 설명형 비활성(aria-disabled)을 보장하는 스튜디오 액션 버튼.
 */
export function StudioActionButton({
  active = false,
  pressed,
  disabled = false,
  unavailableReason,
  className,
  onClick,
  children,
  type = "button",
  ...rest
}: StudioActionButtonProps) {
  const reasonId = useId();
  const isDisabled = disabled || Boolean(unavailableReason);
  const isActive = pressed ?? active;

  return (
    <>
      <button
        type={type}
        aria-pressed={pressed}
        aria-disabled={isDisabled || undefined}
        aria-describedby={unavailableReason ? reasonId : undefined}
        data-active={isActive ? "true" : undefined}
        title={unavailableReason ?? rest.title}
        className={cn("studio-action-btn", className)}
        onClick={(event) => {
          if (isDisabled) {
            event.preventDefault();
            return;
          }
          onClick?.(event);
        }}
        {...rest}
      >
        {children}
      </button>
      {unavailableReason ? (
        <span id={reasonId} className="sr-only">
          {unavailableReason}
        </span>
      ) : null}
    </>
  );
}
