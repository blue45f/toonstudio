import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { BubbleEl, TextEl } from "../studio-element-model";

/** 글자와 대사를 맞출 쪽을 고른다. 정하지 않은 글은 실제로 그려지는 쪽(말풍선은 가운데, 글자는 왼쪽)을 눌린 것으로 보인다. */
export function StudioTextAlignButtons({ el, onChange }: { readonly el: TextEl | BubbleEl; readonly onChange: (patch: Pick<TextEl, "align">) => void }) {
  const bt = useBilingual("studio.textAlign");
  const drawn = el.align ?? (el.type === "bubble" ? "center" : "left");
  const sides = [
    { side: "left", label: bt("왼쪽", "Left") }, { side: "center", label: bt("가운데", "Center") }, { side: "right", label: bt("오른쪽", "Right") },
  ] as const;
  return (
    <div className="flex items-center justify-between gap-2 text-sm text-fg-2">
      {bt("글자 정렬", "Align text")}
      <div className="flex gap-1">
        {sides.map(({ side, label }) => (
          <button
            key={side}
            type="button"
            onClick={() => onChange({ align: side })}
            aria-pressed={drawn === side}
            data-inspector-priority="advanced"
            data-inspector-control-id={`paragraph.align.${side}`}
            className={cn(
              "rounded-md border px-2.5 py-0.5 text-xs",
              drawn === side ? "border-accent/60 bg-accent-soft/50 text-fg" : "border-line text-fg-2 hover:bg-raised",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
