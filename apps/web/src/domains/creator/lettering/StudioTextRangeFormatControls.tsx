import { useState } from "react";

import type { StudioDialogueRangeFormat, TextEl } from "../studio-element-model";

export function StudioTextRangeFormatControls({
  text,
  onChange,
}: {
  readonly text: TextEl;
  readonly onChange: (ranges: readonly StudioDialogueRangeFormat[] | undefined) => void;
}) {
  const chars = Array.from(text.text);
  const [index, setIndex] = useState(0);
  const blocked = text.vertical === true || text.wrapInBox === true || text.flowInsideCircle === true || text.flowInsideTriangle === true || Boolean(text.flowShapeId) || text.text.includes("\n") || chars.length === 0;
  const safeIndex = Math.min(index, Math.max(0, chars.length - 1));
  const enlarge = () => {
    if (blocked) return;
    let start = 0;
    for (let glyphIndex = 0; glyphIndex < safeIndex; glyphIndex += 1) start += chars[glyphIndex]?.length ?? 0;
    const end = start + (chars[safeIndex]?.length ?? 1);
    onChange([
      ...(text.rangeFormats ?? []).filter((range) => range.end <= start || range.start >= end),
      { start, end, fontSize: Math.round(text.fontSize * 1.5) },
    ]);
  };
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      <select
        aria-label="키울 글자"
        disabled={blocked}
        value={String(safeIndex)}
        className="min-h-11 rounded border border-line bg-card px-2 text-xs text-fg disabled:opacity-50"
        onChange={(event) => setIndex(Number(event.currentTarget.value))}
      >
        {chars.map((char, glyphIndex) => (
          <option key={`${glyphIndex}-${char}`} value={glyphIndex}>{glyphIndex + 1}. {char}</option>
        ))}
      </select>
      <button type="button" className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg disabled:opacity-50" disabled={blocked} onClick={enlarge}>
        이 글자 키우기
      </button>
      <button
        type="button"
        className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg disabled:opacity-50"
        disabled={!text.rangeFormats?.length}
        onClick={() => onChange(undefined)}
      >
        구간 서식 지우기
      </button>
    </div>
  );
}
