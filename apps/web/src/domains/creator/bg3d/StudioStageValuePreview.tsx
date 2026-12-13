import { Contrast } from "lucide-react";
import { useId, useLayoutEffect, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 합성 단계에서 편집용 캔버스의 표시만 바꾼다. 촬영과 썸네일은 필터가 없는 원본 버퍼를 읽는다. */
export function StudioStageValuePreview({ canvas }: { readonly canvas: HTMLCanvasElement }) {
  const bt = useBilingual("StudioStageValuePreview");
  const label = useId(), hint = useId();
  const [selection, select] = useState<HTMLCanvasElement | null>(null);
  const active = selection === canvas;
  if (selection && !active) select(null);

  useLayoutEffect(() => {
    if (!active) return;
    const owner = canvas.ownerDocument;
    const clear = () => select(null);
    const hide = () => { if (owner.hidden) clear(); };
    const original = canvas.classList.contains("grayscale");
    if (!original) canvas.classList.add("grayscale");
    owner.addEventListener("visibilitychange", hide);
    canvas.addEventListener("webglcontextlost", clear);
    return () => {
      if (!original) canvas.classList.remove("grayscale");
      owner.removeEventListener("visibilitychange", hide);
      canvas.removeEventListener("webglcontextlost", clear);
    };
  }, [canvas, active]);

  return (
    <button type="button" aria-pressed={active} aria-labelledby={label} aria-describedby={hint}
      data-testid="stage-value-toggle"
      className={cn("scene-assistant__preview-toggle mt-2 min-h-11 min-w-11 w-full [word-break:keep-all]", STUDIO_FOCUS_RING)}
      onClick={() => select(active || !canvas.isConnected || canvas.ownerDocument.hidden ? null : canvas)}>
      <Contrast size={20} aria-hidden className="text-fg" />
      <span>
        <strong id={label}>{bt("흑백으로 확인", "Check in grayscale")}</strong>
        <span id={hint} className="mt-0.5 text-xs leading-snug text-fg">
          {active ? bt("다시 누르면 원래 색으로 돌아와요.", "Press again to restore color.")
            : bt("인물과 배경의 밝기 차이를 봐요.", "Check the contrast between the cast and background.")}
          {" "}{bt("원고와 비교 컷은 그대로예요.", "Artwork and reference shots stay unchanged.")}
        </span>
      </span>
      <span className="scene-assistant__switch" aria-hidden><span /></span>
    </button>
  );
}
