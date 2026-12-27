import { Focus } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  STUDIO_MENUBAR_STATUS_SLOT_REFS,
  type StudioMenubarStatusSlotId,
} from "./studio-menubar-status-slot";
import { useStudioCanvasFocusMode } from "./studio-canvas-focus-mode";

const DEFAULT_SLOT_IDS: readonly StudioMenubarStatusSlotId[] = ["sync", "save", "endurance"];

/** 상태 칩이 메뉴바의 정상 흐름에 참여하도록 등록하는 자리. 전체 도구 모드에서는 집중 캔버스 복귀 단추도 함께 제공한다. */
export function StudioMenubarStatusSlots({
  ids = DEFAULT_SLOT_IDS,
}: {
  readonly ids?: readonly StudioMenubarStatusSlotId[];
}) {
  const bt = useBilingual("studio.canvasFocus");
  const { mode, setMode } = useStudioCanvasFocusMode();
  const focusLabel = bt("집중 캔버스", "Focus canvas");

  return (
    <>
      {ids.map((id) => (
        <div
          key={id}
          ref={STUDIO_MENUBAR_STATUS_SLOT_REFS[id]}
          data-studio-menubar-status-slot={id}
          className="flex shrink-0 items-center empty:hidden"
        />
      ))}
      {mode === "full-tools" ? (
        <button
          type="button"
          data-studio-canvas-focus-toggle="enter-focus"
          aria-label={focusLabel}
          onClick={() => {
            setMode("focus");
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("toonstudio:sync-ui-density", { detail: { mode: "focus" } }));
            }
          }}
          className={cn(
            "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg",
            "border border-line bg-card px-2.5 text-xs font-semibold text-fg whitespace-nowrap [word-break:keep-all]",
            "transition-colors duration-150 motion-reduce:transition-none",
            "hover:border-line-strong hover:bg-raised",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          )}
        >
          <Focus size={15} aria-hidden="true" />
          <span className="hidden xl:inline">{focusLabel}</span>
        </button>
      ) : null}
    </>
  );
}
