/**
 * 컷 영상 패널 — 장면 카드를 클립 타임라인으로 이어 붙이는 골격.
 *
 * - 분할·순서 바꾸기·프레임 추출 지점은 모델(studio-cut-video)이
 *   실제로 계산한다.
 * - 컷을 영상으로 바꾸는 변환은 서버 처리가 필요해 견적과 승인만
 *   여기서 받고 실행은 호출자 몫이다. 진행률을 지어내지 않는다.
 */
import { useMemo, useState } from "react";

import {
  buildCutVideoConversionPlan,
  buildCutVideoTimeline,
  createCutClip,
  cutClipStartTimes,
  moveCutClip,
  planCutFrameExtraction,
  splitCutClip,
  type CutVideoConversionPlan,
  type CutVideoTimeline,
} from "./studio-cut-video";
import type { StructureSceneCard } from "./studio-structure-scene-cards";
import { StudioCutVideoFormatSection } from "./StudioCutVideoFormatSection";

export interface StudioCutVideoPanelProps {
  readonly sceneCards?: readonly StructureSceneCard[];
  /** 영상 변환 초당 크레딧. 없으면 견적 총액을 보여주지 않는다. */
  readonly unitCreditPerSecond?: number | null;
  readonly onTimelineChange?: (timeline: CutVideoTimeline) => void;
  /** 승인된 변환 계획을 호출자에게 넘긴다. 실행·과금은 호출자 몫. */
  readonly onApproveConversion?: (plan: CutVideoConversionPlan) => void;
}

const buttonClass =
  "min-h-11 rounded-lg border border-line bg-panel px-3 text-sm text-fg disabled:opacity-45";
const DEFAULT_CLIP_SEC = 3;

export function StudioCutVideoPanel(props: StudioCutVideoPanelProps) {
  const [edited, setEdited] = useState<CutVideoTimeline | null>(null);
  const [approved, setApproved] = useState(false);
  const [frameNote, setFrameNote] = useState<string | null>(null);
  const base = useMemo(
    () => buildCutVideoTimeline(
      (props.sceneCards ?? []).map((card, index) => createCutClip({
        id: `clip-${card.id}`,
        cutId: card.id,
        labelKo: card.title?.trim() || `장면 ${index + 1}`,
        durationSec: DEFAULT_CLIP_SEC,
      })),
    ),
    [props.sceneCards],
  );
  const timeline = edited ?? base;
  const starts = cutClipStartTimes(timeline);
  const plan = buildCutVideoConversionPlan(timeline, props.unitCreditPerSecond ?? null);

  const update = (next: CutVideoTimeline) => {
    setEdited(next);
    setApproved(false);
    props.onTimelineChange?.(next);
  };

  return (
    <section aria-label="컷 영상" className="space-y-3">
      <h3 className="text-sm font-semibold">컷 영상 타임라인</h3>
      {timeline.clips.length === 0 ? (
        <p className="text-xs text-fg-2">
          장면 카드를 만들면 컷 클립으로 이어 붙일 수 있어요.
        </p>
      ) : (
        <>
          <div
            className="flex h-14 w-full overflow-hidden rounded-lg border border-line"
            role="img"
            aria-label={`클립 ${timeline.clips.length}개, 전체 ${timeline.totalDurationSec}초`}
          >
            {timeline.clips.map((clip, index) => (
              <div
                key={clip.id}
                className="flex min-w-11 items-center justify-center border-r border-line bg-panel px-1 text-center text-xs last:border-r-0"
                style={{ flexGrow: clip.durationSec }}
              >
                {index + 1}
              </div>
            ))}
          </div>
          <ol className="space-y-2">
            {timeline.clips.map((clip, index) => (
              <li
                key={clip.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2 text-sm"
              >
                <span className="min-w-0 flex-1">
                  {clip.labelKo}
                  <span className="block text-xs tabular-nums text-fg-2">
                    {starts[index]}초부터 {clip.durationSec}초 ·{" "}
                    {clip.source === "still-cut" ? "정지 컷" : "영상"}
                  </span>
                </span>
                <button
                  type="button"
                  className={buttonClass}
                  disabled={index === 0}
                  onClick={() => update(moveCutClip(timeline, clip.id, index - 1))}
                >
                  앞으로
                </button>
                <button
                  type="button"
                  className={buttonClass}
                  onClick={() => update(splitCutClip(
                    timeline, clip.id, clip.durationSec / 2,
                    (item) => `${item.id}-${timeline.clips.length}`,
                  ))}
                >
                  가운데서 분할
                </button>
                <button
                  type="button"
                  className={buttonClass}
                  onClick={() => {
                    const frame = planCutFrameExtraction(
                      timeline, (starts[index] ?? 0) + clip.durationSec / 2,
                    );
                    setFrameNote(
                      `${clip.labelKo} ${frame.sourceSec}초 지점 · ${frame.summaryKo}`,
                    );
                  }}
                >
                  프레임 지점
                </button>
              </li>
            ))}
          </ol>
          {frameNote ? <p className="text-xs text-fg-2" role="status">{frameNote}</p> : null}
          <div className="space-y-2 rounded-lg border border-line p-3">
            <p className="text-xs text-fg-2">{plan.summaryKo}</p>
            <p className="text-xs text-fg-2" role="status">
              {plan.estimatedCredits === null
                ? "단가가 정해지지 않아 견적 총액은 아직 보여주지 않아요."
                : `견적 ${plan.estimatedCredits}크레딧 · 실패하면 자동 환불돼요.`}
            </p>
            {props.onApproveConversion ? (
              approved ? (
                <p className="text-xs text-fg-2" role="status">
                  승인했어요. 서버 변환은 호출자가 이어서 진행해요.
                </p>
              ) : (
                <button
                  type="button"
                  className={buttonClass}
                  disabled={plan.clipCount === 0}
                  onClick={() => {
                    setApproved(true);
                    props.onApproveConversion?.(plan);
                  }}
                >
                  견적 확인하고 승인
                </button>
              )
            ) : null}
          </div>
        </>
      )}
      <StudioCutVideoFormatSection timeline={timeline} unitCreditPerSecond={props.unitCreditPerSecond ?? null} />
    </section>
  );
}
