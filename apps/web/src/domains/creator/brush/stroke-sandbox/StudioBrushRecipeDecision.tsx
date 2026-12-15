import { ArrowRight, Download, ShieldCheck } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";

export function StudioBrushRecipeDecision({ name, issue, onKeep, onReplace, onDownload }: {
  readonly name: string;
  readonly issue: "changed" | "storage" | null;
  readonly onKeep: () => void;
  readonly onReplace: () => void;
  readonly onDownload: (() => void) | null;
}) {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { heading.current?.focus(); }, []);
  return (
    <section data-studio-brush-recipe-decision aria-labelledby="brush-recipe-decision-title" className="rounded-2xl border border-warning/45 bg-card p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warning/10 text-warning">
          <ShieldCheck size={19} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 id="brush-recipe-decision-title" ref={heading} tabIndex={-1} className="font-bold text-fg">
            {ko ? "이 작업에 남겨 둔 브러시 설정이 있어요" : "This workspace has a brush draft"}
          </h3>
          <p className="mt-1 text-sm leading-6 text-fg-2">
            {ko ? `현재 설정을 이어서 쓰거나 ‘${name}’ 레시피로 바꿀 수 있어요.` : `Keep working on the current settings or switch to “${name}”.`}
          </p>
        </div>
      </div>
      {issue ? (
        <p role="alert" className="mt-3 rounded-xl border border-warning/35 bg-warning/10 p-3 text-sm text-fg">
          {issue === "changed"
            ? (ko ? "확인하는 동안 저장된 설정이 바뀌었어요. 현재 설정을 열거나 다시 선택해 주세요." : "The saved settings changed while you were reviewing. Open them or choose again.")
            : (ko ? "새 레시피를 저장하지 못했어요. 현재 설정을 보관하거나 다시 시도해 주세요." : "The new recipe could not be saved. Keep the current settings or try again.")}
        </p>
      ) : null}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button type="button" onClick={onKeep} className={buttonClass({ className: "min-h-11" })}>
          {ko ? "현재 설정 이어 쓰기" : "Keep current settings"}
        </button>
        <button type="button" onClick={onReplace} className={buttonClass({ variant: "outline", className: "min-h-11" })}>
          {ko ? "선택한 레시피로 바꾸기" : "Switch to the selected recipe"}<ArrowRight size={15} aria-hidden="true" />
        </button>
        {onDownload ? (
          <button type="button" onClick={onDownload} className={buttonClass({ variant: "ghost", className: "min-h-11" })}>
            <Download size={15} aria-hidden="true" />{ko ? "검토 중인 설정 JSON 받기" : "Download the reviewed settings as JSON"}
          </button>
        ) : null}
      </div>
    </section>
  );
}
