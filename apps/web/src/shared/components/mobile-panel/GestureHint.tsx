import { ChevronsUpDown, X } from "lucide-react";
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { hasSeenMobilePanelHint, markMobilePanelHintSeen } from "./mobile-panel-model";

/**
 * 제스처 발견 힌트 — 처음 여는 사람에게만 한 줄로 알리고, 닫으면 기억한다.
 * 문구는 짧게: 무엇을 밀면 무엇이 되는지 한 동작만 적는다.
 * 부모가 제스처 성공 시 markMobilePanelHintSeen(panelId)를 불러도 된다.
 */
export function GestureHint({
  panelId,
  label,
  className,
}: {
  readonly panelId: string;
  /** 기본 문구 대신 쓸 한 줄. 생략하면 표준 문구를 쓴다. */
  readonly label?: string;
  readonly className?: string;
}) {
  const bt = useBilingual("GestureHint");
  const [seen, setSeen] = useState(() => hasSeenMobilePanelHint(panelId));
  if (seen) return null;

  const dismiss = () => {
    markMobilePanelHintSeen(panelId);
    setSeen(true);
  };

  return (
    <div
      data-slot="gesture-hint"
      className={cn(
        "flex items-center gap-1 rounded-full border border-line bg-raised py-0 pr-1 pl-3 text-xs font-medium text-fg-2",
        className,
      )}
    >
      <ChevronsUpDown size={14} aria-hidden="true" className="shrink-0 text-accent" />
      <span className="min-w-0 [word-break:keep-all]">
        {label ?? bt("손잡이를 위아래로 밀어 크기 조절, 아래로 밀어 닫기", "Drag the handle to resize, swipe down to close")}
      </span>
      <button
        type="button"
        onClick={dismiss}
        aria-label={bt("힌트 닫기", "Dismiss hint")}
        className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full text-fg-2 hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export default GestureHint;
