import { Check, Headphones, Link2, SlidersHorizontal, Sparkles } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { MusicOstStep, MusicOstStepId } from "./music-ost-flow";

const STEP_COPY: Readonly<Record<MusicOstStepId, { readonly icon: LucideIcon; readonly ko: string; readonly en: string }>> = {
  brief: { icon: SlidersHorizontal, ko: "정하기", en: "Choose" },
  create: { icon: Sparkles, ko: "만들기", en: "Create" },
  listen: { icon: Headphones, ko: "듣기", en: "Listen" },
  connect: { icon: Link2, ko: "연결", en: "Link" },
};

/** OST 만들기 4단계 길. 점을 누르면 그 단계만 보인다. 끝난 단계는 초록 표시로 바뀐다. */
export function MusicOstFlow({ steps, active, onSelect }: {
  readonly steps: readonly MusicOstStep[];
  readonly active: MusicOstStepId;
  readonly onSelect: (id: MusicOstStepId) => void;
}) {
  const bt = useBilingual("MusicOstFlow");
  return (
    <nav aria-label={bt("OST 만들기 순서", "Soundtrack steps")}>
      <ol className="m-0 grid list-none grid-cols-4 p-0">
        {steps.map((step, index) => {
          const copy = STEP_COPY[step.id];
          const Icon = copy.icon;
          const shown = step.id === active;
          return (
            <li key={step.id} aria-current={step.state === "current" ? "step" : undefined} className="relative">
              {index > 0 ? (
                <span aria-hidden="true" className={cn("absolute right-[calc(50%+1.5rem)] left-[calc(-50%+1.5rem)] top-[1.375rem] h-0.5", steps[index - 1]?.state === "done" ? "bg-good" : "bg-line-strong")} />
              ) : null}
              <button
                type="button"
                aria-pressed={shown}
                onClick={() => onSelect(step.id)}
                className="fx-press grid w-full cursor-pointer justify-items-center gap-1 rounded-lg border-0 bg-transparent p-0 pb-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-11 place-items-center rounded-full border-2",
                    step.state === "done" ? "border-good text-good" : shown ? "border-fg text-fg" : "border-line-strong text-fg-3",
                    shown ? "bg-raised" : "bg-card",
                  )}
                >
                  {step.state === "done" ? <Check size={18} /> : <Icon size={18} />}
                </span>
                <span className={cn("text-sm", shown ? "font-bold text-fg" : "font-medium text-fg-2")}>
                  {bt(copy.ko, copy.en)}
                  <span className="sr-only">
                    {step.state === "done" ? bt(" · 완료", " · done") : step.state === "current" ? bt(" · 지금 할 일", " · current") : bt(" · 다음", " · next")}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
