import { RefreshCw } from "lucide-react";

import { useRoutePlate } from "@/shared/components/manuscript/core/route-plate";
import { BrokenPanelGlyph } from "@/shared/components/manuscript/states/BrokenPanelGlyph";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

export interface LoadErrorLineProps {
  /** 무엇을 못 불러왔는지 한 줄. */
  readonly title: string;
  /** 원인이나 계속 쓸 수 있는 것. 화면에는 줄이고 화면 읽기에만 들려준다. */
  readonly detail?: string | null;
  /** 바깥에 재시도 단추가 따로 있으면 비운다. */
  readonly onRetry?: () => void;
  readonly retryDisabled?: boolean;
  readonly className?: string;
}

/** 못 불러왔을 때: 끊긴 컷 하나, 한 줄, 다시 시도 하나. */
export function LoadErrorLine({ title, detail, onRetry, retryDisabled, className }: LoadErrorLineProps) {
  const t = useT();
  const plate = useRoutePlate();
  return (
    <div role="alert" data-slot="error-state" className={cn("flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3", className)}>
      <BrokenPanelGlyph size={48} plate={plate} />
      <p className="m-0 min-w-0 flex-1 basis-40 text-base font-semibold text-fg [word-break:keep-all]">{title}</p>
      {detail ? <p className="sr-only">{detail}</p> : null}
      {onRetry ? (
        <button type="button" onClick={onRetry} disabled={retryDisabled} className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}>
          <RefreshCw size={16} aria-hidden="true" />
          {t("common.retry.short")}
        </button>
      ) : null}
    </div>
  );
}
