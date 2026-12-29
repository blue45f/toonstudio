import { useState } from "react";

import { copyTrackKeyframes } from "../animation/studio-anim-track-copy";

import type { AnimationTimelineDoc } from "../timeline/anim-tracks";

export function StudioTimelineTrackCopyBar({
  doc,
  focusedTrackId,
  rows,
  onDocChange,
}: {
  doc: AnimationTimelineDoc;
  focusedTrackId: string | null;
  rows: readonly { id: string; label: string }[];
  onDocChange: (doc: AnimationTimelineDoc) => void;
}) {
  const [targetId, setTargetId] = useState("");
  const sourceReady = Boolean(focusedTrackId && (doc.tracks[focusedTrackId]?.length ?? 0) > 0);
  const targets = rows.filter((row) => row.id !== focusedTrackId);

  return (
    <section
      data-testid="timeline-track-copy"
      aria-label="트랙 사이 레이어 복사"
      className="fixed bottom-6 left-3 z-50 w-[min(18rem,calc(100%-1.5rem))] rounded-xl border border-line bg-panel/95 p-2 shadow-xl [word-break:keep-all]"
    >
      <p className="px-1 text-xs font-semibold text-fg">다른 트랙으로 복사</p>
      <div className="mt-1 flex gap-1">
        <select
          aria-label="복사할 대상 트랙"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2 text-xs text-fg"
          value={targetId}
          onChange={(event) => setTargetId(event.target.value)}
        >
          <option value="">대상 레이어</option>
          {targets.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="min-h-11 shrink-0 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg disabled:cursor-not-allowed disabled:border-dashed disabled:bg-raised disabled:text-(--color-disabled-fg)"
          disabled={!sourceReady || !targetId}
          onClick={() => {
            if (!focusedTrackId || !targetId) return;
            let n = 0;
            onDocChange(
              copyTrackKeyframes(doc, focusedTrackId, targetId, () => `track-copy-${Date.now().toString(36)}-${n++}`),
            );
          }}
        >
          복사
        </button>
      </div>
    </section>
  );
}
