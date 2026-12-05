import { useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { evaluateTwoShot180DegreeContinuity, type StageAxisSideSign, type TwoShot180DegreeContinuityInput } from "./studio-stage-continuity";

type StageDialogueAxisGuardProps = Omit<TwoShot180DegreeContinuityInput, "referenceSideSign"> & {
  readonly busy: boolean;
};

export function StageDialogueAxisGuard({ busy, ...input }: StageDialogueAxisGuardProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const [referenceSideSign, setReferenceSideSign] = useState<StageAxisSideSign | null>(null);
  const report = evaluateTwoShot180DegreeContinuity({ ...input, referenceSideSign });
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line px-2 py-1 text-xs">
      <span role="status" className={report.crossedAxis ? "font-semibold text-accent" : "text-fg-2"}>
        {bt("적용된 카메라 기준:", "Applied camera:")} {bt(report.statusKo, report.statusEn)}
      </span>
      <button
        type="button"
        className="min-h-11 rounded-md border border-line bg-card px-2 disabled:opacity-45"
        aria-pressed={referenceSideSign !== null}
        disabled={busy || (referenceSideSign === null && report.currentSideSign === 0)}
        onClick={() => setReferenceSideSign(referenceSideSign === null ? report.currentSideSign : null)}
      >
        {bt("180도 시선축 비교 기준", "180° axis reference")}
      </button>
    </div>
  );
}
