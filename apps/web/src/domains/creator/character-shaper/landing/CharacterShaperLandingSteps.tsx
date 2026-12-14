import { ArrowRight, ImagePlus, LayoutGrid, PersonStanding } from "lucide-react";

import { QUICK_STEP_ORDER, QUICK_STEPS } from "./character-shaper-landing-copy";

import type { QuickStepId } from "./character-shaper-landing-copy";
import type { LucideIcon } from "lucide-react";

import { Container } from "@/shared/components/section";
import { useBilingual, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

const STEP_ICONS: Readonly<Record<QuickStepId, LucideIcon>> = {
  pick: LayoutGrid,
  pose: PersonStanding,
  place: ImagePlus,
};

const STEP_DOMAINS: Readonly<Record<QuickStepId, "character" | "3d" | "draw">> = {
  pick: "character",
  pose: "3d",
  place: "draw",
};

/**
 * 한눈에 보는 세 단계. 처음 온 사람이 "무엇을 하는 도구인지"를 아래로 스크롤하기 전에 알 수 있게,
 * 휴대폰에서도 세 칸을 나란히 둔다(가로 스크롤 없음).
 */
export function CharacterShaperLandingSteps() {
  const bt = useBilingual("CharacterShaperLandingPage");
  const localize = useBilingualLocalizer("CharacterShaperLandingPage");
  const copy = localize(QUICK_STEPS.ko, QUICK_STEPS.en);

  return (
    <Container size="wide" className="studio-character-guide__section pb-2 pt-6 sm:pt-8">
      <ol
        aria-label={bt("세 단계로 끝나는 작업 흐름", "A three-step workflow")}
        data-character-shaper-quick-steps="true"
        className="grid grid-cols-3 gap-2 sm:gap-4"
      >
        {QUICK_STEP_ORDER.map((id, index) => {
          const Icon = STEP_ICONS[id];
          const step = copy[id];
          const domain = STEP_DOMAINS[id];
          return (
            <li
              key={id}
              data-spectrum-domain={domain}
              className="atelier-chromatic-card relative flex min-w-0 flex-col items-center gap-1.5 px-2 py-3 text-center sm:flex-row sm:items-center sm:gap-3 sm:px-4 sm:py-4 sm:text-left"
            >
              <span
                className="relative grid size-11 shrink-0 place-items-center rounded-xl"
                style={{
                  backgroundColor: "var(--spectrum-domain-pigment-soft)",
                  color: "var(--spectrum-domain-pigment)",
                }}
              >
                <Icon size={20} aria-hidden />
                <span
                  aria-hidden
                  className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full font-display text-xs font-bold tabular-nums"
                  style={{
                    backgroundColor: "var(--spectrum-domain-pigment)",
                    color: "var(--spectrum-domain-pigment-on)",
                  }}
                >
                  {index + 1}
                </span>
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-fg [word-break:keep-all] sm:text-base">{step.title}</p>
                <p className="mt-0.5 text-sm leading-snug text-fg-2 [word-break:keep-all]">{step.body}</p>
              </div>
              {index < QUICK_STEP_ORDER.length - 1 ? (
                <span
                  aria-hidden="true"
                  className="hidden shrink-0 items-center gap-1 sm:inline-flex"
                  style={{ color: "var(--spectrum-domain-pigment)" }}
                >
                  <span className="h-0.5 w-4 rounded-full opacity-55" style={{ backgroundColor: "var(--spectrum-domain-pigment)" }} />
                  <ArrowRight size={14} />
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </Container>
  );
}
