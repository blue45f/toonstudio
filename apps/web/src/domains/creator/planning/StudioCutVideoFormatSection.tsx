import { useState } from "react";

import {
  CUT_VIDEO_FORMATS,
  buildCutVideoFormatPlan,
  type CutVideoFormat,
} from "./cut-video-format-plan";
import type { CutVideoTimeline } from "./studio-cut-video";

/** 컷 영상·애니매틱·숏폼 변환 계획. 실행은 승인 뒤 단계다. */
export function StudioCutVideoFormatSection({
  timeline,
  unitCreditPerSecond,
}: {
  readonly timeline: CutVideoTimeline;
  readonly unitCreditPerSecond?: number | null;
}) {
  const [format, setFormat] = useState<CutVideoFormat>("cut-video");
  const plan = buildCutVideoFormatPlan({
    format, timeline, unitCreditPerSecond: unitCreditPerSecond ?? null,
  });
  const selected = CUT_VIDEO_FORMATS.find((entry) => entry.id === format);
  return (
    <div className="space-y-2 rounded-xl border border-line bg-card/40 p-3">
      <h4 className="text-sm font-semibold">변환 형식</h4>
      <div role="group" aria-label="변환 형식" className="flex flex-wrap gap-1.5">
        {CUT_VIDEO_FORMATS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={format === entry.id}
            onClick={() => setFormat(entry.id)}
            className={`min-h-11 rounded-lg border px-3 py-2 text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              format === entry.id
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2"
            }`}
          >
            {entry.labelKo}
          </button>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-fg-2 break-keep">
        {selected?.aspectLabelKo} · {selected?.noteKo} {plan.summaryKo}
      </p>
      <ul className="space-y-1 text-xs text-fg-2">
        {plan.checklist.map((item) => (
          <li key={item.id}>{item.done ? "✓" : "○"} {item.labelKo}</li>
        ))}
      </ul>
    </div>
  );
}
