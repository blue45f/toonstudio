import { useId, type ReactElement } from "react";

import { countVisibleStudioDrafts, setStudioDraftExportChoice, type StudioDraftExportPage } from "./studio-draft-export";
import { useStudioDraftExportChoice } from "./use-studio-draft-export";

import { cx } from "@/shared/lib/cx";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 내보내기 창의 «밑그림». 보이는 밑그림이 있거나, 앞서 고른 답이 남아 있어 바꿀 수 있을 때 나온다. */
export function StudioDraftExportOption({ pages, disabled }: { readonly pages: readonly object[]; readonly disabled: boolean }): ReactElement | null {
  const bt = useBilingual("studio.draftExport");
  const choice = useStudioDraftExportChoice();
  const helpId = useId();
  const count = countVisibleStudioDrafts(pages as readonly StudioDraftExportPage[]);
  if (count === 0 && choice === "ask") return null;
  const help = {
    ask: bt("고르지 않으면 내보내기 전에 한 번 물어봐요.", "If you don't choose, we'll ask once before exporting."),
    include: bt("캔버스에 보이는 밑그림이 함께 나가요.", "Drafts go out as they look on the canvas."),
    exclude: bt("밑그림을 모두 숨긴 것과 같은 그림이 나가요. 원고에는 그대로 있어요.", "You get the same picture as with every draft hidden. Your page keeps them."),
  }[choice];
  return (
    <fieldset className="mt-3 min-w-0" disabled={disabled} aria-describedby={helpId} data-studio-draft-export={choice}>
      <legend className="mb-1 text-xs font-semibold text-fg-2">
        {count === 0 ? bt("밑그림", "Drafts") : bt("보이는 밑그림 {count}개", "Visible drafts ({count})").replace("{count}", String(count))}
      </legend>
      <div className="grid min-w-0 grid-cols-2 gap-1.5">
        {([["exclude", bt("밑그림 빼기", "Leave out")], ["include", bt("함께 내보내기", "Include")]] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={choice === value} onClick={() => setStudioDraftExportChoice(value)}
            className={cx(
              "min-h-11 rounded-xl border px-2 text-xs font-semibold [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
              choice === value ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised",
            )}>
            {label}
          </button>
        ))}
      </div>
      <p id={helpId} className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
        {help}{" "}
        {bt(
          "백업 파일, 그리기 과정 타임랩스, 애니매틱, 검토용 그림에는 밑그림이 늘 담겨요. 레이어 보기를 모두 내보내면 보기마다 켜 둔 대로 나가고, 게시할 때는 따로 물어봐요.",
          "Backup files, the drawing time-lapse, the animatic and pictures for review always keep drafts. Exporting every layer view follows what each view shows. We ask separately when you publish.",
        )}
      </p>
    </fieldset>
  );
}
