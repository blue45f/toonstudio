import { useState } from "react";

import { copyTrackKeyframes } from "../animation/studio-anim-track-copy";

import type { StudioAnimTimelineRow } from "../timeline/anim-timeline-helpers";
import type { AnimationTimelineDoc } from "../timeline/anim-tracks";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioTimelineTrackCopyBar({
  doc,
  focusedTrackId,
  rows,
  onDocChange,
}: {
  doc: AnimationTimelineDoc;
  focusedTrackId: string;
  rows: readonly StudioAnimTimelineRow[];
  onDocChange: (doc: AnimationTimelineDoc) => void;
}) {
  const [targetId, setTargetId] = useState("");
  const bt = useBilingual("StudioTimelineTrackCopyBar");
  const targets = rows.filter((row) => row.id !== focusedTrackId && row.eligible && !row.locked);
  if (!targets.length) return null;
  const target = targets.find((row) => row.id === targetId);

  return (
    <details
      data-testid="timeline-track-copy"
      className="rounded-xl border border-line bg-card/45"
    >
      <summary className="min-h-11 cursor-pointer content-center px-2.5 py-2 text-xs font-semibold text-fg">
        {bt("다른 트랙으로 키프레임 복사", "Copy keyframes to another track")}
      </summary>
      <p className="px-2.5 text-xs leading-relaxed text-fg-2">
        {bt("같은 위치에 있는 키프레임은 복사한 내용으로 바뀌어요.", "Copied keyframes replace existing ones at the same position.")}
      </p>
      <div className="flex gap-1 p-2">
        <select
          aria-label={bt("복사할 대상 트랙", "Destination track")}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2 text-xs text-fg"
          value={target?.id ?? ""}
          onChange={(event) => setTargetId(event.target.value)}
        >
          <option value="">{bt("대상 레이어", "Destination layer")}</option>
          {targets.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="min-h-11 min-w-11 shrink-0 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg disabled:cursor-not-allowed disabled:border-dashed disabled:bg-raised disabled:text-(--color-disabled-fg)"
          disabled={!target}
          onClick={() => {
            if (!target) return;
            let n = 0;
            onDocChange(
              copyTrackKeyframes(doc, focusedTrackId, target.id, () => `track-copy-${Date.now().toString(36)}-${n++}`),
            );
          }}
        >
          {bt("복사", "Copy")}
        </button>
      </div>
    </details>
  );
}
