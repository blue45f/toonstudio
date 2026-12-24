import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { isFlatTextPath, normalizeTextPath } from "./studio-text-path";

import type { BubbleEl, TextEl } from "../studio-element-model";

/** 저절로 접히는 줄을 비슷한 길이로 나누는 스위치. 줄을 다른 규칙으로 정하는 글에서는 쓸 수 없다. */
export function StudioBalancedLinesSwitch({ el, onChange }: { readonly el: TextEl | BubbleEl; readonly onChange: (patch: { dynamicText?: boolean }) => void }) {
  const bt = useBilingual("studio.balancedLines");
  const disabled = !!el.vertical || (el.type === "text" && (!!el.flowInsideCircle || !!el.flowInsideTriangle || !!el.flowShapeId
    || (!!el.textPath && !isFlatTextPath(normalizeTextPath(el.textPath)))));
  return (
    <label
      className="flex items-center justify-between gap-2 text-sm text-fg-2 cursor-pointer"
      title={disabled
        ? bt("세로쓰기, 곡선, 도형 안에 흘린 글은 줄을 따로 정해서 쓸 수 없어요.", "Not available for vertical, curved or shape-filling text, which set their own lines.")
        : bt("마지막 줄에 한 어절만 남지 않게 줄을 비슷한 길이로 나눠요. 직접 나눈 줄은 그대로 둬요.", "Splits wrapped lines into similar lengths so the last line isn't left with a single word. Your own line breaks stay.")}
    >
      {bt("줄 길이 고르게", "Even line lengths")}
      <input
        type="checkbox" checked={!disabled && !!el.dynamicText} disabled={disabled}
        data-inspector-priority="advanced" data-inspector-control-id="paragraph.balance"
        onChange={(event) => onChange({ dynamicText: event.currentTarget.checked || undefined })}
        className="size-4 accent-accent"
      />
    </label>
  );
}
