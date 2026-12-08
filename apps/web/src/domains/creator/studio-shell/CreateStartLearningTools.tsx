import { BookOpen, ChevronDown, Clapperboard, ScanLine } from "lucide-react";
import { Suspense, useId, useState, type ReactNode } from "react";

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
export function CreateStartLearningTools({ locale, children }: {
  readonly locale: "ko" | "en";
  readonly children: ReactNode;
}) {
  const bt = useBilingual("CreateStartLearningTools");
  const headingId = useId();
  const [workflowActivated, setWorkflowActivated] = useState(false);
  const [motionOpen, setMotionOpen] = useState(false);
  const [contiActivated, setContiActivated] = useState(false);

  return <section className="create-start-learning" aria-labelledby={headingId}>
    <div className="create-start-learning-heading">
      <h2 id={headingId}>{bt("처음이라면, 가볍게 둘러보세요", "A little guidance, when you need it")}</h2>
      <p>{bt("제작 순서와 예시를 필요한 만큼 펼쳐 보세요.", "Explore the workflow and examples at your own pace.")}</p>
    </div>
    <details data-testid="create-workflow-disclosure" className="create-start-learning-row" onToggle={(event) => {
      if (event.target === event.currentTarget && event.currentTarget.open) setWorkflowActivated(true);
    }}>
      <summary>
        <BookOpen size={20} aria-hidden="true" />
        <span><strong>{bt("장르 프리셋과 제작 순서 보기", "Genre presets and production steps")}</strong><small>{bt("이야기 기획부터 검수와 발행 준비까지", "From planning your story to review and publishing preparation")}</small></span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      {workflowActivated ? <div className="create-start-learning-body">
        {children}
        <StudioStageHandoffBar currentStageId="plan-conti" compact className="mt-4" />
      </div> : null}
    </details>
    <details data-testid="create-motion-disclosure" className="create-start-learning-row" open={motionOpen} onToggle={(event) => {
      if (event.target === event.currentTarget) setMotionOpen(event.currentTarget.open);
    }}>
      <summary>
        <Clapperboard size={20} aria-hidden="true" />
        <span><strong>{bt("작업 흐름을 움직이는 예시로 보기", "See the workflow in motion")}</strong><small>{bt("기획·작화·완성 화면을 먼저 살펴봐요", "Preview planning, drawing, and finishing")}</small></span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      {motionOpen ? <div className="create-start-learning-body">
        <Suspense fallback={<LoadingState label={bt("작업 예시를 불러오는 중이에요", "Loading the workflow preview")} />}>
          <MotionPreview locale={locale} />
        </Suspense>
      </div> : null}
    </details>
    <details data-testid="create-conti-rhythm-disclosure" className="create-start-learning-row" onToggle={(event) => {
      if (event.target === event.currentTarget && event.currentTarget.open) setContiActivated(true);
    }}>
      <summary>
        <ScanLine size={20} aria-hidden="true" />
        <span><strong>{bt("콘티 구도 실루엣 · 감정 곡선 · 스크롤 호흡 미리보기", "Preview panel framing, emotion curve & scroll breathing")}</strong><small>{bt("컷의 구도와 대사 간격을 살펴봐요", "Explore panel framing and dialogue spacing")}</small></span>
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
