import { StudioStageHandoffBar } from "./StudioStageHandoffBar";

/** 소개와 같은 단계 순서다. 이 탭에서 연 화면은 진행률이나 외부 게시 상태를 뜻하지 않는다. */
export function CreateStartPipeline({ className = "" }: { readonly className?: string }) {
  return (
    <section className={`create-start-pipeline ${className}`} data-testid="create-rea-story-pipeline">
      <StudioStageHandoffBar currentStageId="plan-conti" />
    </section>
  );
}
