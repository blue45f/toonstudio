import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { useState } from "react";

import { LAYOUT_UI_TYPE } from "@/shared/components/layout/layout-tokens";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { moduleOnboardingGuide } from "./module-guides";
import {
  clampModuleOnboardingIndex,
  rememberModuleOnboardingState,
  shouldShowModuleOnboarding,
  visibleModuleOnboardingSteps,
  type ModuleOnboardingGuide,
} from "./module-onboarding-model";

/**
 * 모듈 첫 진입 안내 — 짧은 단계, 건너뛰기, 다시 보지 않기.
 * 한 번에 한 단계만 보여 주고 진행 점으로 위치를 알린다.
 * 끝까지 보거나 다시 보지 않기를 누르면 기억하고, 건너뛰기는 이번만 닫는다.
 */
export function ModuleOnboarding({
  guide,
  className,
  onClose,
}: {
  readonly guide: ModuleOnboardingGuide;
  readonly className?: string;
  readonly onClose?: (state: "skipped" | "done" | "dismissed") => void;
}) {
  const bt = useBilingual("ModuleOnboarding");
  const steps = visibleModuleOnboardingSteps(guide);
  const [visible, setVisible] = useState(() => shouldShowModuleOnboarding(guide));
  const [index, setIndex] = useState(0);
  if (!visible || steps.length === 0) return null;

  const current = clampModuleOnboardingIndex(index, steps.length);
  const step = steps[current] ?? steps[0];
  if (!step) return null;
  const isLast = current === steps.length - 1;

  const close = (state: "skipped" | "done" | "dismissed") => {
    rememberModuleOnboardingState(guide, state);
    setVisible(false);
    onClose?.(state);
  };

  return (
    <section
      data-slot="module-onboarding"
      data-module-id={guide.moduleId}
      aria-label={bt(guide.title.ko, guide.title.en)}
      className={cn("rounded-2xl border border-line bg-panel p-4 text-left sm:p-5", className)}
    >
      <div className="flex items-center gap-2">
        <h3 className={cn("min-w-0 flex-1 text-base", LAYOUT_UI_TYPE.title)}>
          {bt(guide.title.ko, guide.title.en)}
        </h3>
        <span className={LAYOUT_UI_TYPE.meta} aria-hidden="true">
          {current + 1}/{steps.length}
        </span>
        <button
          type="button"
          onClick={() => close("skipped")}
          className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 gap-1" })}
        >
          <X size={14} aria-hidden="true" />
          {bt("건너뛰기", "Skip")}
        </button>
      </div>

      <div
        role="progressbar"
        aria-label={bt(guide.title.ko, guide.title.en)}
        aria-valuemin={1}
        aria-valuemax={steps.length}
        aria-valuenow={current + 1}
        className="mt-2 flex gap-1.5"
      >
        {steps.map((item, itemIndex) => (
          <span
            key={item.id}
            aria-hidden="true"
            className={cn(
              "h-1.5 flex-1 rounded-full transition-colors duration-200 motion-reduce:transition-none",
              itemIndex <= current ? "bg-accent" : "bg-raised",
            )}
          />
        ))}
      </div>

      <div className="mt-4 flex items-start gap-3">
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-sm font-bold text-on-accent tabular-nums"
        >
          {current + 1}
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-fg [word-break:keep-all]">{bt(step.title.ko, step.title.en)}</p>
          <p className={cn("mt-1", LAYOUT_UI_TYPE.body)}>{bt(step.body.ko, step.body.en)}</p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => close("dismissed")}
          className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11" })}
        >
          {bt("다시 보지 않기", "Don't show again")}
        </button>
        <span className="flex-1" />
        {current > 0 ? (
          <button
            type="button"
            onClick={() => setIndex(current - 1)}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1" })}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            {bt("이전", "Back")}
          </button>
        ) : null}
        {isLast ? (
          <button
            type="button"
            onClick={() => close("done")}
            className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 gap-1" })}
          >
            <Check size={14} aria-hidden="true" />
            {bt("시작하기", "Get started")}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setIndex(current + 1)}
            className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 gap-1" })}
          >
            {bt("다음", "Next")}
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}

/** 카탈로그에서 모듈 안내를 찾아 붙이는 얇은 래퍼. 없는 모듈이면 아무것도 그리지 않는다. */
export function ModuleOnboardingFor({
  moduleId,
  className,
}: {
  readonly moduleId: string;
  readonly className?: string;
}) {
  const guide = moduleOnboardingGuide(moduleId);
  if (!guide) return null;
  return <ModuleOnboarding guide={guide} className={className} />;
}

export default ModuleOnboarding;
