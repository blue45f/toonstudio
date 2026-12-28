import { ChevronDown, Lightbulb } from "lucide-react";
import { useState } from "react";

import { HOW_TO_STEPS } from "./character-sculpt-landing-copy";

import { useBilingual, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

/**
 * 첫 캐릭터를 만드는 다섯 단계. 바깥 <details>와 중첩되지 않도록
 * 단일 열림 아코디언을 aria-expanded 버튼으로 제어하며 첫 단계를 기본으로 열어 둔다.
 */
export function CharacterShaperLandingHowTo() {
  const bt = useBilingual("CharacterShaperLandingPage");
  const localize = useBilingualLocalizer("CharacterShaperLandingPage");
  const steps = localize(HOW_TO_STEPS.ko, HOW_TO_STEPS.en);
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <ol
      aria-label={bt("다섯 단계 사용법", "Five-step guide")}
      data-character-shaper-howto="true"
      className="grid gap-2.5 md:grid-cols-2"
    >
      {steps.map((step, index) => {
        const isOpen = openIndex === index;
        const bodyId = `character-howto-step-${index + 1}`;
        return (
          <li
            key={step.title}
            className={`rounded-2xl border transition-colors duration-150 motion-reduce:transition-none ${
              isOpen ? "border-line-strong bg-card/70" : "border-line bg-card/40"
            }`}
          >
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={bodyId}
              onClick={() => setOpenIndex((current) => (current === index ? null : index))}
              className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span
                aria-hidden="true"
                className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-sm font-bold tabular-nums text-on-accent"
              >
                {index + 1}
              </span>
              <span className="min-w-0 flex-1 text-base font-bold text-fg [word-break:keep-all]">{step.title}</span>
              <ChevronDown
                size={18}
                aria-hidden="true"
                className={`shrink-0 text-fg-3 transition-transform duration-150 motion-reduce:transition-none ${isOpen ? "rotate-180" : ""}`}
              />
            </button>
            <div id={bodyId} hidden={!isOpen} className="border-t border-line/70 px-3.5 pb-3.5 pt-3">
              <p className="text-sm leading-relaxed text-fg-2 [word-break:keep-all]">{step.body}</p>
              <p className="mt-3 flex gap-2 rounded-xl bg-accent-soft px-3 py-2 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
                <Lightbulb size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
                <span>
                  <span className="font-semibold text-accent">{bt("팁", "Tip")}</span> {step.tip}
                </span>
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
