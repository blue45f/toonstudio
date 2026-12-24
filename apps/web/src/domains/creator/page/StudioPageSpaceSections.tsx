/**
 * 페이지의 크기나 여백을 바꾸면서 내용을 함께 옮기는 두 자리. 설정 패널 «페이지» 탭의 맨 아래에 놓는다.
 */
import { Crop } from "lucide-react";
import { useState } from "react";

import { StudioCanvasDimensionsForm } from "../canvas/StudioCanvasDimensionsForm";
import { useStudioInspectorFocusDetails } from "../inspector/inspector-focus-effect";
import { StudioShiftDrawingSection, type StudioShiftDrawingSectionProps } from "./StudioShiftDrawingSection";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function StudioPageCropSection({
  elements, groups, canvasWidth, canvasHeight, selectedIds, pageId, comments, hidden = false, disabled = false, onApplyMove,
}: StudioShiftDrawingSectionProps) {
  const bt = useBilingual("studio.pageCrop");
  const [open, setOpen] = useState(false);
  const ref = useStudioInspectorFocusDetails("canvas.page-crop");
  return (
    <details
      ref={ref}
      data-studio-page-crop="true"
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="mt-2 rounded-xl border border-line bg-panel/90 p-2.5 text-xs text-fg [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md px-2 font-semibold text-fg transition-colors duration-150 hover:bg-raised/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none">
        <span className="inline-flex items-center gap-1.5">
          <Crop size={15} aria-hidden />
          <span>{bt("페이지 자르기·늘리기", "Crop or extend the page")}</span>
        </span>
        <span className="rounded border border-line bg-card px-2 py-0.5 text-xs tabular-nums text-fg-2">{canvasWidth}×{canvasHeight}px</span>
      </summary>
      {open && !hidden ? (
        <div className="mt-2.5">
          <StudioCanvasDimensionsForm
            size={{ width: canvasWidth, height: canvasHeight }}
            elements={elements}
            groups={groups}
            selectedIds={selectedIds}
            pageId={pageId}
            comments={comments}
            disabled={disabled}
            onApply={(_, plan) => onApplyMove(plan) !== null}
          />
        </div>
      ) : null}
    </details>
  );
}

export function StudioPageSpaceSections(props: StudioShiftDrawingSectionProps) {
  return (
    <>
      <StudioPageCropSection {...props} />
      <StudioShiftDrawingSection {...props} />
    </>
  );
}
