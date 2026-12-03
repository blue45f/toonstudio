import { Pencil } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioDrawingClarity } from "./StudioDrawingClarityContext";

import "./StudioDrawingClarity.css";

export function StudioDrawingClarityEntry() {
  const clarity = useStudioDrawingClarity(), bt = useBilingual("studio.drawingClarity");
  if (!clarity?.available || clarity.active) return null;
  return (
    <button
      type="button"
      data-studio-clarity-entry="true"
      className="studio-drawing-clarity-button shrink-0"
      onClick={clarity.chooseSimple}
    >
      <Pencil size={18} aria-hidden />
      {bt("간단한 그리기", "Simple drawing")}
    </button>
  );
}

const SKELETON_CELL = "size-11 shrink-0 rounded-lg bg-raised";
/** 폰 크롬은 ↶↷가 아래 독에 있고 행2가 없다(뼈대가 사라질 때 캔버스가 밀리지 않게). */
const ON_PHONE_HIDDEN = "[[data-studio-drawing-clarity-mobile=true]_&]:hidden";

/**
 * 행1·행2 정적 뼈대: 실제 크롬과 같은 자리(행1 = 이전·제목·↶↷ / 오른쪽 묶음, 행2 = 손에 든 도구).
 * 반짝임 없음. 오른쪽 묶음은 칸 수를 고정하지 않고 덩어리 하나로 그린다. 집중 화면 구성은 행2가 없다.
 */
export function StudioDrawingClarityBarFallback({ title }: { readonly title: string }) {
  const bt = useBilingual("studio.drawingClarity");
  const resolvedTitle = title.trim() || bt("제목 없는 원고", "Untitled draft");
  return (
    <>
      <div
        id="studio-menubar"
        role="region"
        aria-label={bt("드로잉 도구와 저장", "Drawing tools and save")}
        aria-busy="true"
        data-studio-app-menubar="true"
        data-studio-drawing-clarity-header="true"
        data-studio-menubar-loading="true"
        className="studio-drawing-clarity-header"
      >
        <div className="studio-drawing-header-zone studio-drawing-header-zone--brand">
          <span aria-hidden className="h-11 w-16 shrink-0 rounded-lg bg-raised" />
          <div className="flex h-11 min-w-0 max-w-64 items-center px-3">
            <h1 title={title} className="truncate text-[13px] font-semibold text-fg">{resolvedTitle}</h1>
            <div id="studio-document-chrome-slot" data-studio-document-chrome-slot="true" />
          </div>
          <span aria-hidden className={`${SKELETON_CELL} ${ON_PHONE_HIDDEN}`} />
          <span aria-hidden className={`${SKELETON_CELL} ${ON_PHONE_HIDDEN}`} />
        </div>
        <span aria-hidden className="h-11 w-[min(51rem,56%)] shrink-0 rounded-lg bg-raised max-md:w-16" />
      </div>
      <div aria-hidden="true" data-studio-skeleton-row="true"
        className={`flex h-11 shrink-0 items-center justify-between gap-1.5 border-b border-line bg-panel px-2 [[data-studio-ui-density=focus]_&]:hidden ${ON_PHONE_HIDDEN}`}>
        <span className="h-9 w-[min(17rem,70%)] shrink-0 rounded-lg bg-raised" />
        <span className="h-9 w-24 shrink-0 rounded-lg bg-raised max-md:hidden" />
      </div>
    </>
  );
}
