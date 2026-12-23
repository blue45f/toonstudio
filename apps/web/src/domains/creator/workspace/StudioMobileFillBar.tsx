import { PaintBucket } from "lucide-react";
import type { ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 폰에서 채우기를 켠 동안 선택 도구 줄 대신 뜬다. 지금 든 도구와 할 일, 끄는 단추를 엄지 자리에서 보인다. */
export function StudioMobileFillBar({ bottom, onTurnOff }: {
  readonly bottom: string;
  readonly onTurnOff: () => void;
}): ReactElement {
  const bt = useBilingual("StudioMobileFillBar");
  return (
    <div
      role="group"
      aria-label={bt("채우기 켜짐", "Fill is on")}
      data-studio-mobile-fill-bar="true"
      className="fixed left-[max(0.5rem,env(safe-area-inset-left))] right-[max(0.5rem,env(safe-area-inset-right))] z-[53] mx-auto flex max-w-[34rem] items-center gap-3 rounded-2xl border border-line bg-panel p-1.5 shadow-lg lg:hidden"
      style={{ bottom }}
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-on-accent">
        <PaintBucket size={20} aria-hidden />
      </span>
      <p role="status" className="min-w-0 flex-1">
        <strong className="block text-sm font-bold text-fg">{bt("채우기", "Fill")}</strong>
        <span className="block text-xs text-fg-3 [word-break:keep-all]">{bt("칠할 곳을 누르세요", "Tap the area to fill")}</span>
      </p>
      <button
        type="button"
        onClick={onTurnOff}
        className="min-h-11 min-w-16 shrink-0 rounded-xl px-3 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        {bt("끄기", "Turn off")}
      </button>
    </div>
  );
}
