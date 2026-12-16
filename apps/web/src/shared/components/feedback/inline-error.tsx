import { RotateCcw, TriangleAlert } from "lucide-react";

import { LAYOUT_UI_TYPE } from "@/shared/components/layout/layout-tokens";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

/**
 * 표면 안에 붙는 오류 한 줄 — 토스트로 흘려보내지 않고 실패한 자리에서 읽힌다.
 * 문구는 fg로 본문 대비를 지키고, 오류 신호는 아이콘과 경계 색이 맡는다.
 * 입력칸 오류로 쓸 때는 id를 넘겨 입력의 aria-describedby와 잇고 live를 끈다.
 * 재시도가 있으면 같은 줄에서 바로 다시 시도할 수 있다(터치 44px).
 */
export function InlineError({
  id,
  message,
  retryLabel,
  onRetry,
  live = true,
  className,
}: {
  readonly id?: string;
  readonly message: string;
  readonly retryLabel?: string;
  readonly onRetry?: () => void;
  readonly live?: boolean;
  readonly className?: string;
}) {
  return (
    <p
      id={id}
      data-slot="inline-error"
      role={live ? "alert" : undefined}
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-bad/40 bg-bad/10 px-3 py-2",
        LAYOUT_UI_TYPE.body,
        "text-fg",
        className,
      )}
    >
      <TriangleAlert size={16} aria-hidden="true" className="shrink-0 text-bad" />
      <span className="min-w-0 flex-1">{message}</span>
      {onRetry && retryLabel ? (
        <button
          type="button"
          onClick={onRetry}
          className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
        >
          <RotateCcw size={14} aria-hidden="true" />
          {retryLabel}
        </button>
      ) : null}
    </p>
  );
}

export default InlineError;
