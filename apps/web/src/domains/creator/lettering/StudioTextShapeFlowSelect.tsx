import { useId } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { El, TextEl } from "../studio-element-model";
import { readDialogueRubySpans } from "./studio-dialogue-ruby-layout";
import { isFlatTextPath, normalizeTextPath } from "./studio-text-path";

export function StudioTextShapeFlowSelect({
  text,
  flowShapes,
  patchEl,
}: {
  readonly text: TextEl | null;
  readonly flowShapes: readonly { id: string; label: string }[];
  readonly patchEl: (id: string, patch: Partial<El>) => void;
}) {
  const bt = useBilingual("StudioTextShapeFlowSelect");
  const hintId = useId();
  if (!text) return null;
  const unavailable = text.vertical === true || Boolean(readDialogueRubySpans(text.rubySpans))
    || Boolean(text.textPath && !isFlatTextPath(normalizeTextPath(text.textPath)));
  return (
    <label className="mt-2 flex min-h-11 flex-wrap items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]">
      <span>{bt("도형 안에 글자 흘리기", "Flow text inside a shape")}</span>
      <select
        aria-label={bt("도형 안에 글자 흘리기", "Flow text inside a shape")}
        aria-describedby={unavailable ? hintId : undefined}
        data-testid="text-flow-in-shape"
        disabled={unavailable}
        value={text.flowShapeId ?? ""}
        className="h-11 max-w-[9rem] rounded-md border border-line bg-bg px-2 text-fg"
        onChange={(event) => {
          const next = event.target.value;
          patchEl(text.id, { flowShapeId: next || undefined } as Partial<El>);
        }}
      >
        <option value="">{bt("없음", "None")}</option>
        {text.flowShapeId && !flowShapes.some((shape) => shape.id === text.flowShapeId) ? (
          <option value={text.flowShapeId}>{bt("없는 도형", "Missing shape")}</option>
        ) : null}
        {flowShapes.map((shape) => (
          <option key={shape.id} value={shape.id}>{shape.label}</option>
        ))}
      </select>
      {unavailable ? (
        <span id={hintId} className="basis-full text-fg-3">
          {bt("가로 글자에서 루비와 곡선 경로를 끄면 도형을 선택할 수 있어요.", "Use horizontal text without ruby or a curved path to pick a shape.")}
        </span>
      ) : null}
    </label>
  );
}
