import { useId } from "react";
import { Link } from "react-router-dom";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function UnavailableProductionBoardTaskLink({ returnHref, onClear }: { readonly returnHref: string | null; readonly onClear: () => void }) {
  const bt = useBilingual("UnavailableProductionBoardTaskLink");
  const titleId = useId();
  return <section aria-labelledby={titleId} className="rounded-xl border border-line bg-card p-4 sm:p-5">
    <h2 id={titleId} className="font-semibold text-fg">{bt("주소에 지정된 작업을 열 수 없어요", "This task link could not be opened")}</h2>
    <p className="mt-1 text-sm leading-6 text-fg-2">{bt("작업이나 회차가 바뀌었을 수 있어요. 인계 작업함에서 다시 선택하거나 현재 공정 보드를 둘러보세요.", "The task or episode may have changed. Choose again from handoffs or continue on this board.")}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      {returnHref ? <Link to={returnHref} className={buttonClass({ className: "min-h-11 whitespace-normal" })}>{bt("인계 작업함으로 돌아가기", "Back to handoffs")}</Link> : null}
      <button type="button" onClick={onClear} className={buttonClass({ variant: "outline", className: "min-h-11 whitespace-normal" })}>{bt("작업판에서 계속 보기", "Continue on the board")}</button>
    </div>
  </section>;
}
