import { useState } from "react";

import {
  MODEL_TRAINING_STAGE_LABELS,
  MODEL_TRAINING_TARGET_LABELS,
  buildModelTrainingDeletionPolicy,
  buildModelTrainingExecutionPlan,
  type ModelTrainingTarget,
} from "./model-training-execution-plan";

/** 화풍·캐릭터 모델 학습 실행 준비 상태. 승인과 정책 확정 전에는 실행하지 않는다. */
export function StudioModelTrainingPlanSection({
  referenceCount,
}: {
  readonly referenceCount: number;
}) {
  const [target, setTarget] = useState<ModelTrainingTarget>("style");
  const deletionPolicy = buildModelTrainingDeletionPolicy({});
  const plan = buildModelTrainingExecutionPlan({
    target,
    referenceCount,
    rightsConfirmed: false,
    deletionPolicy,
  });
  return (
    <div className="space-y-2 rounded-xl border border-line bg-card/40 p-3">
      <h3 className="text-sm font-semibold">모델 학습 실행 준비</h3>
      <div role="group" aria-label="학습 대상" className="flex flex-wrap gap-1.5">
        {(Object.keys(MODEL_TRAINING_TARGET_LABELS) as ModelTrainingTarget[]).map((entry) => (
          <button
            key={entry}
            type="button"
            aria-pressed={target === entry}
            onClick={() => setTarget(entry)}
            className={`min-h-11 rounded-lg border px-3 py-2 text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              target === entry
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2"
            }`}
          >
            {MODEL_TRAINING_TARGET_LABELS[entry]}
          </button>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-fg-2 break-keep">
        현재 단계: {MODEL_TRAINING_STAGE_LABELS[plan.stage]} · {plan.summaryKo}
      </p>
      <p className="text-xs leading-relaxed text-fg-3 break-keep">
        {deletionPolicy.summaryKo} 삭제 요청 시 모델과 학습 데이터를 지우는 기준을
        확정한 뒤에 실행을 열어요.
      </p>
    </div>
  );
}
