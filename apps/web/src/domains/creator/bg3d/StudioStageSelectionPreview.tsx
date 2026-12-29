import { X, ZoomIn } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { useStageSelectionPreview } from "./useStageSelectionPreview";

type PreviewControls = Pick<ReturnType<typeof useStageSelectionPreview>, "available" | "active" | "toggle" | "unavailable">;

/** 작은 화면에서는 스크롤 손잡이에, 넓은 화면에서는 장면 위에 같은 조작을 둔다. */
export function StudioStageSelectionPreview({ preview, inHandle = false }: {
  preview: PreviewControls;
  inHandle?: boolean;
}) {
  const bt = useBilingual("StudioBg3dEditorViewport");
  if (!preview.available) return null;
  const button = (
    <button type="button" data-testid="stage-selection-preview" aria-pressed={preview.active}
      aria-label={bt("선택 확대", "Inspect selection")} onClick={preview.toggle}
      title={preview.active ? bt("확대 닫기 (Esc)", "Close preview (Esc)")
        : bt("원고 구도는 그대로 두고 선택한 부분만 크게 보기", "Enlarge the selection without changing the shot")}
      className="inline-flex min-h-11 min-w-11 shrink-0 touch-manipulation items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg shadow-sm hover:border-accent focus-visible:outline-2 focus-visible:outline-accent aria-pressed:border-accent aria-pressed:bg-accent-soft">
      {preview.active ? <X size={16} aria-hidden /> : <ZoomIn size={16} aria-hidden />}
      {preview.active ? bt("확대 닫기", "Close preview") : bt("선택 확대", "Inspect selection")}
    </button>
  );
  if (inHandle) return button;
  return (
    <>
      <div className="absolute top-2 left-1/2 z-20 hidden -translate-x-1/2 lg:flex">{button}</div>
      {preview.unavailable && (
        <div role="status" className="pointer-events-none absolute inset-x-5 top-2 z-20 mx-auto w-fit max-w-[80%] rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium text-fg shadow-sm [word-break:keep-all] lg:top-14">
          {bt("선택한 대상이 화면에 작게 보이도록 구도를 조절해 주세요.", "Frame a smaller, visible selection first.")}
        </div>
      )}
    </>
  );
}
