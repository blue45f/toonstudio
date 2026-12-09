import { ChevronDown } from "lucide-react";
import { Suspense, useId, useState, type ReactNode } from "react";

import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import { LoadingState } from "@/shared/components/LoadingState";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { StudioStageHandoffBar } from "./StudioStageHandoffBar";

const MotionPreview = lazyRetry(
  () => import("./StudioInteractiveMotionStage").then((module) => ({ default: module.StudioInteractiveMotionStage })),
  "CreateStartMotionPreview",
);

const ContiPreview = lazyRetry(
  () => Promise.all([
    import("../ai-quick-blueprint/ProContiRhythmVisualizer"),
    import("../ai-quick-blueprint/ai-quick-blueprint-engine"),
    import("../ai-quick-blueprint/ai-quick-blueprint-diagnostics"),
  ]).then(([visualizer, engine, diagnostics]) => ({
    default: function ContiRhythmPreview({ locale }: { readonly locale: "ko" | "en" }) {
      const sample = engine.buildAiQuickBlueprint({
        idea: locale === "ko" ? "비 오는 옥상에서 만난 내일의 예고장" : "A courier finds tomorrow's message on a rainy rooftop",
        formatId: "webtoon-6",
        toneId: "mystery",
        locale,
      });
      return <visualizer.ProContiRhythmVisualizer cuts={sample.cuts} audit={diagnostics.analyzeBlueprintScrollConti(sample)} locale={locale} compact />;
    },
  })),
  "CreateStartContiPreview",
);

/** 설명과 시연은 요청했을 때만 불러와 첫 원고 생성과 대역폭을 다투지 않는다. */
export function CreateStartLearningTools({ locale, children, active = true }: {
  readonly locale: "ko" | "en";
  readonly children: ReactNode;
  readonly active?: boolean;
}) {
  const bt = useBilingual("CreateStartLearningTools");
  const headingId = useId();
  const [workflowActivated, setWorkflowActivated] = useState(false);
  const [motionOpen, setMotionOpen] = useState(false);
  const [motionActivated, setMotionActivated] = useState(false);
  const [contiActivated, setContiActivated] = useState(false);

  return <section className="create-start-learning" aria-labelledby={headingId}>
    <div className="create-start-learning-heading">
      <h2 id={headingId}>{bt("만드는 방법", "How it works")}</h2>
    </div>
    <details data-testid="create-workflow-disclosure" className="create-start-learning-row" onToggle={(event) => {
      if (event.target === event.currentTarget && event.currentTarget.open) setWorkflowActivated(true);
    }}>
      <summary>
        <WorkflowIllustration kind="plan" decorative />
        <span><strong>{bt("제작 순서", "Production steps")}</strong></span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      {workflowActivated ? <div className="create-start-learning-body">
        {children}
        <details className="create-start-production-jumps" data-testid="create-production-stages-disclosure">
          <summary>{bt("작업 단계로 이동", "Jump to a production stage")}<ChevronDown size={18} aria-hidden="true" /></summary>
          <StudioStageHandoffBar currentStageId="plan-conti" compact className="mt-2" />
        </details>
      </div> : null}
    </details>
    <details data-testid="create-motion-disclosure" className="create-start-learning-row" open={motionOpen} onToggle={(event) => {
      if (event.target !== event.currentTarget) return;
      setMotionOpen(event.currentTarget.open);
      if (event.currentTarget.open) setMotionActivated(true);
    }}>
      <summary>
        <WorkflowIllustration kind="publish" decorative />
        <span><strong>{bt("움직이는 예시", "Workflow in motion")}</strong></span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      {motionActivated ? <div className="create-start-learning-body">
        <Suspense fallback={<LoadingState label={bt("작업 예시를 불러오는 중이에요", "Loading the workflow preview")} />}>
          <MotionPreview locale={locale} active={active && motionOpen} />
        </Suspense>
      </div> : null}
    </details>
    <details data-testid="create-conti-rhythm-disclosure" className="create-start-learning-row" onToggle={(event) => {
      if (event.target === event.currentTarget && event.currentTarget.open) setContiActivated(true);
    }}>
      <summary>
        <WorkflowIllustration kind="review" decorative />
        <span><strong>{bt("콘티 미리보기", "Storyboard preview")}</strong></span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      {contiActivated ? <div className="create-start-learning-body">
        <Suspense fallback={<LoadingState label={bt("콘티 시각화를 불러오는 중이에요", "Loading the storyboard preview")} />}>
          <ContiPreview locale={locale} />
        </Suspense>
      </div> : null}
    </details>
  </section>;
}
