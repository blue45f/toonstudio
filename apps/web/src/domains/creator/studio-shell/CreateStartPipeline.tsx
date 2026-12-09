import { ArrowRight } from "lucide-react";
import { useId } from "react";

import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { STORY_TO_WEBTOON_PIPELINE_MODES } from "@/shared/navigation/webtoon-platform-router-ux-model";

const STEP_VISUALS: Readonly<Record<string, {
  readonly kind: WorkflowVisual;
  readonly ko: string;
  readonly en: string;
  readonly actionEn: string;
}>> = {
  "worldbuilding-synopsis": { kind: "story-preview", ko: "이야기 기획", en: "Story", actionEn: "Open planning worksheet" },
  "novel-to-script": { kind: "assets", ko: "원고 설정", en: "Set up", actionEn: "Open new work settings" },
  "storyboard-3d-blocking": { kind: "comic-preview", ko: "컷·그림 배치", en: "Panels & art", actionEn: "Open webtoon editor" },
  "ink-render-publish": { kind: "publish", ko: "게시 준비", en: "Prepare to publish", actionEn: "Open episode publishing settings" },
};

/** 순서를 보여 주는 바로가기다. 그림은 예시이며 현재 원고의 진행률이나 게시 완료를 뜻하지 않는다. */
export function CreateStartPipeline({ className = "" }: { readonly className?: string }) {
  const bt = useBilingual("CreateStartPipeline");
  const headingId = useId();
  const publishNoteId = useId();

  return <section aria-labelledby={headingId} data-testid="create-rea-story-pipeline"
    className={`create-start-pipeline ${className}`}>
    <div className="create-start-pipeline-heading">
      <h2 id={headingId}>{bt("만드는 순서", "From idea to episode")}</h2>
      <Link href="/studio/ai-lab" className="create-start-pipeline-helper ink-arrow min-h-11">
        {bt("AI 창작 도우미", "AI creative helper")}<ArrowRight size={15} aria-hidden="true" />
      </Link>
    </div>
    <ol className="create-start-pipeline-steps" aria-label={bt("제작 순서", "Production steps")}>
      {STORY_TO_WEBTOON_PIPELINE_MODES.map((mode, index) => {
        const visual = STEP_VISUALS[mode.id];
        return <li key={mode.id}>
          <Link href={mode.targetHref} className="create-start-pipeline-step ink-arrow min-h-11"
            aria-describedby={mode.id === "ink-render-publish" ? publishNoteId : undefined}>
            <WorkflowIllustration kind={visual?.kind ?? "plan"} decorative />
            <span className="create-start-pipeline-label">
              <span className="create-start-pipeline-number" aria-hidden="true">{index + 1}</span>
              <strong>{bt(visual?.ko ?? mode.label, visual?.en ?? mode.label)}</strong>
              <ArrowRight size={16} aria-hidden="true" />
            </span>
            <span className="sr-only">{bt(mode.ctaLabel, visual?.actionEn ?? mode.ctaLabel)}</span>
          </Link>
        </li>;
      })}
    </ol>
    <p id={publishNoteId} className="create-start-pipeline-note">
      {bt(
        "파일 준비만으로 외부에 게시되지 않아요. 업로드·예약은 해당 채널에서 해요.",
        "Preparing files does not publish them externally. Upload and schedule in the destination channel.",
      )}
    </p>
  </section>;
}
