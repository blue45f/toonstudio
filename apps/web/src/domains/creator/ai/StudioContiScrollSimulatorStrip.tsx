/**
 * 콘티를 휴대폰 화면처럼 이어 보여 주는 세로 스크롤 미리보기. 대본은 고치지 않는다.
 *
 * 왼쪽은 콘티가 정한 컷 높이와 여백을 같은 비율로 줄여 그린다. 오른쪽 곡선은 보조 센터의 텐션 맵과 같은 계산이다.
 * 대본의 낱말로 어림한 값일 뿐이라 독자 반응을 예측하는 것처럼 적지 않는다.
 */
import { ChevronRight, Smartphone } from "lucide-react";
import { useId, useMemo, useRef, useState, type ReactElement } from "react";

import { CUT_CAMERA_ANGLE_LABELS, CUT_SHOT_SCALE_LABELS } from "../assistant/webtoon-cut-vocabulary";
import {
  analyzeTensionMap,
  TENSION_MAP_CONFIG,
  tensionCutsFromStoryboardPlan,
} from "../assistant/webtoon-tension-map";
import { summarizeTensionMap } from "../assistant/webtoon-tension-text";
import { WebtoonTensionCurve } from "../assistant/WebtoonTensionCurve";
import { TensionMethodNotes, TensionSegmentList } from "../assistant/WebtoonTensionReadout";
import { analyzeWebtoonDialogueReadability } from "../lettering/studio-dialogue-suggest";
import { STUDIO_EASE, STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET } from "../studio-panel-ui";

import {
  readCutLines,
  readCutSpeakers,
  type StoryboardCutLine,
  type StoryboardCutPlan,
  type StoryboardDirectingResult,
} from "./studio-ai-storyboard-director";

import type { StudioStoryboardPlan } from "../planning/storyboard-planner";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const PAGE_WIDTH_PX = 800;

function PreviewLine({ line: { kind, text, speaker } }: { readonly line: StoryboardCutLine }) {
  const bt = useBilingual("ContiScrollPreview");
  const { charCount, recommendedBubbleCount } = analyzeWebtoonDialogueReadability(text);
  const isNarration = kind === "narration";
  const isTooLong = !isNarration && recommendedBubbleCount > 1;
  return (
    <div
      className={cn(
        "border px-2 py-1",
        isNarration ? "border-line bg-raised" : "rounded-xl",
        !isNarration && (isTooLong ? "border-warn/50 bg-warn/10" : "border-line bg-panel"),
      )}
    >
      {speaker ? <p className="text-fg-3">{speaker}</p> : null}
      <p className="font-medium text-fg">{isNarration ? `(${text})` : `“${text}”`}</p>
      {isTooLong ? (
        <p className="tabular-nums text-fg-3">
          {formatI18nTemplate(
            bt("{chars}자 · 권장 말풍선 {bubbles}개", "{chars} characters · {bubbles} bubbles suggested"),
            { chars: charCount, bubbles: recommendedBubbleCount },
          )}
        </p>
      ) : null}
    </div>
  );
}

interface PreviewCutProps {
  readonly cut: StoryboardCutPlan;
  readonly heightPx: number;
  readonly gapPx: number;
  /** 곡선에서 고른 컷. */
  readonly isPicked: boolean;
  /** 고른 인물이 나오는 컷. */
  readonly hasPickedSpeaker: boolean;
}

function PreviewCut({ cut, heightPx, gapPx, isPicked, hasPickedSpeaker }: PreviewCutProps) {
  const bt = useBilingual("ContiScrollPreview");
  const lines = readCutLines(cut);
  const scene = cut.stageDirection ?? (lines.length === 0 ? cut.summary : undefined);
  const shot = CUT_SHOT_SCALE_LABELS[cut.shotScale];
  const angle = CUT_CAMERA_ANGLE_LABELS[cut.cameraAngle];
  return (
    <li aria-current={isPicked || undefined}>
      <div
        data-cut-frame
        style={{ aspectRatio: `${PAGE_WIDTH_PX} / ${heightPx}` }}
        className={cn("flex flex-col gap-1.5 bg-card p-2", hasPickedSpeaker ? "border-2 border-accent" : "border-y border-line")}
      >
        <p className="text-fg-2">
          <span className={cn("mr-1.5 rounded px-1 font-bold tabular-nums", isPicked ? "bg-accent text-on-accent" : "text-accent")}>
            #{cut.cutNumber}
          </span>
          {`${bt(shot.ko, shot.en)} · ${bt(angle.ko, angle.en)}`}
        </p>
        {scene ? <p className="line-clamp-3 text-fg">{scene}</p> : null}
        {lines.map((line, index) => <PreviewLine key={index} line={line} />)}
      </div>
      <p
        data-cut-gap
        style={{ aspectRatio: `${PAGE_WIDTH_PX} / ${gapPx}` }}
        className="flex items-center justify-center tabular-nums text-fg-3"
      >
        {formatI18nTemplate(bt("여백 {gap}px", "{gap}px gap"), { gap: gapPx })}
      </p>
    </li>
  );
}

export interface StudioContiScrollSimulatorStripProps {
  readonly storyboardResult: StoryboardDirectingResult;
  /** 콘티에서 바꾼 작화 계획. 컷 높이와 여백을 여기서 읽어 화면의 예상 캔버스 높이와 맞춘다. */
  readonly plan: StudioStoryboardPlan;
}

export function StudioContiScrollSimulatorStrip({
  storyboardResult: { cuts },
  plan,
}: StudioContiScrollSimulatorStripProps): ReactElement | null {
  const bt = useBilingual("ContiScrollPreview");
  const summaryId = useId();
  const phoneRef = useRef<HTMLDivElement>(null);
  const [lastPicked, setLastPicked] = useState<number | null>(null);
  const [pickedSpeaker, setPickedSpeaker] = useState<string | null>(null);

  const tension = useMemo(() => analyzeTensionMap(tensionCutsFromStoryboardPlan(cuts)), [cuts]);
  const cutsBySpeaker = useMemo(() => {
    const found = new Map<string, number[]>();
    for (const cut of cuts) {
      for (const name of new Set(readCutSpeakers(cut))) found.set(name, [...(found.get(name) ?? []), cut.cutNumber]);
    }
    return found;
  }, [cuts]);

  if (cuts.length === 0) return null;

  // 대본을 줄여 고른 컷이 없어졌으면 고르지 않은 것으로 본다.
  const pickedIndex = lastPicked !== null && lastPicked < cuts.length ? lastPicked : null;
  const speakerCuts = (pickedSpeaker !== null && cutsBySpeaker.get(pickedSpeaker)) || [];
  const showCut = (index: number) => {
    setLastPicked(index);
    const phone = phoneRef.current;
    const row = phone?.querySelectorAll("li")[index];
    if (phone && row) phone.scrollTop = row.offsetTop;
  };

  return (
    <details open data-testid="conti-scroll-preview" className="group/preview rounded-xl border border-line bg-card/60 px-3 text-xs leading-5 [overflow-wrap:anywhere] [word-break:keep-all]">
      <summary className={cn("flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded py-2 font-bold text-fg [&::-webkit-details-marker]:hidden", STUDIO_FOCUS_RING)}>
        <ChevronRight size={14} className="shrink-0 group-open/preview:rotate-90" aria-hidden />
        <Smartphone size={14} className="shrink-0 text-accent" aria-hidden />
        <span className="min-w-0">{bt("세로 스크롤 미리보기", "Vertical scroll preview")}</span>
      </summary>

      <div className="grid gap-4 pb-3 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-2">
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 세로로 넘치는 미리보기를 키보드만으로 읽을 수 있어야 해서 이름 있는 스크롤 영역에 포커스가 필요하다(WCAG 2.1.1). */}
          <div ref={phoneRef} role="region" tabIndex={0} aria-label={bt("휴대폰 한 화면 미리보기", "One phone screen")}
            className={cn("relative mx-auto aspect-[375/667] w-full max-w-64 overflow-y-auto overscroll-contain rounded-xl border border-line-strong bg-canvas", STUDIO_FOCUS_RING)}>
            <ol className="list-none p-0">
              {cuts.map((cut, index) => {
                const shot = plan.shots[index];
                return shot ? (
                  <PreviewCut key={cut.cutNumber} cut={cut} heightPx={shot.estimatedHeightPx} gapPx={shot.scrollGapAfterPx}
                    isPicked={index === pickedIndex} hasPickedSpeaker={speakerCuts.includes(cut.cutNumber)} />
                ) : null;
              })}
            </ol>
          </div>
          <p className="text-fg-3">
            {bt(
              "틀 하나가 휴대폰 한 화면이에요. 컷 높이와 여백은 800px 폭 원고로 어림해 같은 비율로 줄였어요. 여백은 WEBTOON CANVAS 안내서를 따라 최소 200px, 장면이 바뀌면 600px로 잡았어요.",
              "The frame is one phone screen. Panel heights and gaps are estimates for an 800px-wide page, all drawn at the same scale. Following the WEBTOON CANVAS handbook, gaps are at least 200px, or 600px where the scene changes.",
            )}
          </p>
          {cutsBySpeaker.size > 0 ? (
            <div role="group" aria-label={bt("인물이 나오는 컷 찾기", "Find a character's cuts")} className="flex flex-wrap gap-1.5">
              {[...cutsBySpeaker].map(([name, { length }]) => (
                <button key={name} type="button" aria-pressed={name === pickedSpeaker}
                  onClick={() => setPickedSpeaker(name === pickedSpeaker ? null : name)}
                  className={cn("rounded-lg border px-2.5 font-semibold", STUDIO_EASE, STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET,
                    name === pickedSpeaker ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised")}>
                  {formatI18nTemplate(bt("{name} {count}컷", "{name} ({count})"), { name, count: length })}
                </button>
              ))}
            </div>
          ) : null}
          <p role="status" className="text-fg-2">
            {speakerCuts.length > 0
              ? formatI18nTemplate(bt("{name}: 컷 {list}", "{name}: cuts {list}"), { name: pickedSpeaker ?? "", list: speakerCuts.join(", ") })
              : ""}
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <p id={summaryId} className="font-semibold text-fg-2">{summarizeTensionMap(tension)}</p>
          <WebtoonTensionCurve cuts={tension.cuts} segments={tension.segments} selectedIndex={pickedIndex ?? tension.peakIndex ?? 0}
            onSelect={showCut} describedBy={summaryId} />
          <p className="text-fg-3">
            {bt(
              "대본의 낱말로 고른 감정과 샷 크기, 대사 수로 어림했어요. 독자 반응을 예측하는 값이 아니에요.",
              "Estimated from the emotion and shot size read from your script's words and the number of lines. It does not predict how readers will react.",
            )}
          </p>
          {tension.truncated ? (
            <p className="text-warn">
              {formatI18nTemplate(
                bt("컷이 {max}개를 넘어 앞의 {max}컷만 계산했어요.", "There are more than {max} cuts, so only the first {max} were scored."),
                { max: TENSION_MAP_CONFIG.limits.maxCuts },
              )}
            </p>
          ) : null}
          <TensionSegmentList cuts={tension.cuts} segments={tension.segments} onSelect={showCut} />
          <TensionMethodNotes />
        </div>
      </div>
    </details>
  );
}
