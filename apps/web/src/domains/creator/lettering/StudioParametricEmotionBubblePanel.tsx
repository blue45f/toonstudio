/** 감정 말풍선을 만드는 패널. 모양과 감정을 고르고 다듬으면, 미리보기에 보이는 그대로 캔버스에 넣는다. */
import { GalleryHorizontalEnd, Plus, SlidersHorizontal, Spline } from "lucide-react";
import { lazy, Suspense, useEffect, useState, type ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  PARAMETRIC_BUBBLE_EMOTION_PRESETS,
  PARAMETRIC_BUBBLE_PRESET_TABLE,
  PARAMETRIC_BUBBLE_SHAPE_META,
  PARAMETRIC_BUBBLE_SLIDER_SPECS,
  type ParametricBubbleBaseShape,
  type ParametricBubbleEmotionPreset,
} from "./studio-parametric-emotion-bubble";
import { PARAMETRIC_BALLOON_SLIDERS, planParametricBalloon, type ParametricBalloonChoice, type ParametricBalloonSlider } from "./studio-parametric-balloon";
import { StudioShapedBalloonPreview } from "./StudioShapedBalloonPreview";

import type { StudioShapedBalloon } from "./studio-shaped-balloon";

const LazyStudioBubbleEmotionGallery = lazy(() => import("./StudioBubbleEmotionGallery").then((mod) => ({ default: mod.StudioBubbleEmotionGallery })));

export interface StudioParametricEmotionBubblePanelProps {
  /** 보이는 말풍선을 열린 원고에 넣는다. 원고가 열려 있지 않으면 주지 않는다. */
  readonly onInsertBalloon?: ((balloon: StudioShapedBalloon) => void) | undefined;
}

/** 혼잣말은 말하는 사람을 가리키지 않아 꼬리 없이 시작한다. */
const startsWithTail = (shape: ParametricBubbleBaseShape): boolean => shape !== "self-talk";

function choiceOf(mood: ParametricBubbleEmotionPreset): ParametricBalloonChoice {
  const { recommendedShape: shape, geometryParams: params } = PARAMETRIC_BUBBLE_PRESET_TABLE[mood];
  return { shape, mood, params, hasTail: startsWithTail(shape) };
}

/** 고른 값으로 그린 말풍선. 값을 바꾸면 새로 그릴 때까지 앞의 그림을 두고, 그동안에는 넣지 못하게 한다. */
function usePlannedBalloon(choice: ParametricBalloonChoice, text: string) {
  const [planned, setPlanned] = useState<{ readonly choice: ParametricBalloonChoice; readonly text: string; readonly balloon: StudioShapedBalloon | null } | null>(null);
  useEffect(() => {
    let isCurrent = true;
    const settle = (balloon: StudioShapedBalloon | null) => { if (isCurrent) setPlanned({ choice, text, balloon }); };
    planParametricBalloon(choice, text).then(settle, () => settle(null));
    return () => { isCurrent = false; };
  }, [choice, text]);
  const isSettled = planned?.choice === choice && planned.text === text;
  return { balloon: planned?.balloon ?? null, isReady: isSettled && planned.balloon !== null, isBroken: isSettled && planned.balloon === null };
}

const chip = (selected: boolean) => cn(
  "min-h-11 rounded-lg border px-2 text-xs font-medium transition-colors [word-break:keep-all]",
  selected ? "border-accent bg-accent-soft text-accent" : "border-line/60 bg-panel text-fg-2 hover:bg-raised",
);

/** 비율로 다듬는 값은 백분율로 적는다. 소수로는 얼마나 움직였는지 와닿지 않는다. */
const shownValue = (value: number, unit: string): string => (unit === "" ? `${Math.round(value * 100)}` : unit === "px" ? `${value}px` : `${value}`);

function ShapeSlider({ slider, choice, onChange }: { readonly slider: ParametricBalloonSlider; readonly choice: ParametricBalloonChoice; readonly onChange: (value: number) => void }) {
  const bt = useBilingual("studio.emotionBalloon");
  const spec = PARAMETRIC_BUBBLE_SLIDER_SPECS.find(({ key }) => key === slider.key)!;
  const id = `studio-emotion-balloon-${slider.key}`;
  const value = choice.params[slider.key];
  return (
    <div className="grid grid-cols-[6rem_1fr_3rem] items-center gap-2">
      <label htmlFor={id} className="text-xs font-medium text-fg-2 [word-break:keep-all]">{bt(...slider.name)}</label>
      <input id={id} type="range" min={spec.min} max={spec.max} step={spec.step} value={value} aria-valuetext={shownValue(value, spec.unit)}
        onChange={(event) => onChange(Number(event.target.value))} className="w-full accent-accent" />
      <span className="text-right text-xs font-semibold tabular-nums text-fg-3">{shownValue(value, spec.unit)}</span>
    </div>
  );
}

function BalloonShaper({ onInsertBalloon, onMoodChange }: StudioParametricEmotionBubblePanelProps & { readonly onMoodChange: (mood: ParametricBubbleEmotionPreset) => void }) {
  const bt = useBilingual("studio.emotionBalloon");
  const [choice, setChoice] = useState(() => choiceOf("action"));
  const { balloon, isReady, isBroken } = usePlannedBalloon(choice, bt("대사를 입력", "Type your line"));
  const change = (next: ParametricBalloonChoice) => { setChoice(next); onMoodChange(next.mood); };
  return (
    <div className="space-y-2.5">
      <div className="grid h-40 place-items-center rounded-xl border border-line/60 bg-canvas p-2">
        {balloon ? <StudioShapedBalloonPreview balloon={balloon} label={bt("넣을 말풍선", "Balloon to add")} className="h-full max-h-36 w-full" /> : null}
      </div>

      <div role="group" aria-label={bt("기본 모양", "Base shape")} className="space-y-1">
        <p className="text-xs font-semibold text-fg-2">{bt("기본 모양", "Base shape")}</p>
        <div className="grid grid-cols-3 gap-1">
          {PARAMETRIC_BUBBLE_SHAPE_META.map(({ id, labelKo, labelEn }) => (
            <button key={id} type="button" aria-pressed={choice.shape === id} className={chip(choice.shape === id)}
              onClick={() => change({ ...choice, shape: id, hasTail: startsWithTail(id) })}>
              {bt(labelKo, labelEn)}
            </button>
          ))}
        </div>
      </div>

      <div role="group" aria-label={bt("감정", "Mood")} className="space-y-1">
        <p className="text-xs font-semibold text-fg-2">{bt("감정", "Mood")}</p>
        <div className="grid grid-cols-4 gap-1">
          {PARAMETRIC_BUBBLE_EMOTION_PRESETS.filter((mood) => mood !== "custom").map((mood) => (
            <button key={mood} type="button" aria-pressed={choice.mood === mood} className={chip(choice.mood === mood)} onClick={() => change(choiceOf(mood))}>
              {bt(PARAMETRIC_BUBBLE_PRESET_TABLE[mood].labelKo, PARAMETRIC_BUBBLE_PRESET_TABLE[mood].labelEn)}
            </button>
          ))}
        </div>
      </div>

      <div role="group" aria-label={bt("다듬기", "Fine-tune")} className="space-y-1.5 rounded-xl border border-line/50 bg-panel/70 p-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-fg-2">{bt("다듬기", "Fine-tune")}</p>
          <button type="button" aria-pressed={choice.hasTail} className={chip(choice.hasTail)} onClick={() => change({ ...choice, hasTail: !choice.hasTail })}>
            {bt("꼬리", "Tail")}
          </button>
        </div>
        {PARAMETRIC_BALLOON_SLIDERS[choice.shape].map((slider) => (
          <ShapeSlider key={slider.key} slider={slider} choice={choice}
            onChange={(value) => change({ ...choice, mood: "custom", params: { ...choice.params, [slider.key]: value } })} />
        ))}
      </div>

      {isBroken ? (
        <p role="alert" className="rounded-lg border border-warn/40 bg-panel px-2.5 py-1.5 text-xs text-warn">
          {bt("이 값으로는 테두리가 한 줄로 이어지지 않아요. 값을 조금 바꿔 주세요.", "These values don't make one closed outline. Try changing them a little.")}
        </p>
      ) : null}

      <button type="button" disabled={!onInsertBalloon || !isReady} onClick={() => { if (balloon) onInsertBalloon?.(balloon); }}
        className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-2 text-xs font-semibold text-on-accent transition-opacity hover:opacity-95 disabled:opacity-50">
        <Plus size={14} aria-hidden />
        {bt("캔버스에 넣기", "Add to page")}
      </button>
      <p className="text-xs leading-relaxed text-fg-3">
        {onInsertBalloon
          ? bt("보이는 모양 그대로 들어가고, 대사를 바로 쓸 수 있어요.", "It goes in just as shown, and you can type your line right away.")
          : bt("원고를 열면 넣을 수 있어요.", "Open a page to add it.")}
      </p>
    </div>
  );
}

export function StudioParametricEmotionBubblePanel({ onInsertBalloon }: StudioParametricEmotionBubblePanelProps): ReactElement {
  const bt = useBilingual("studio.emotionBalloon");
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"shape" | "gallery">("shape");
  const [mood, setMood] = useState<ParametricBubbleEmotionPreset>("action");
  const { labelKo, labelEn } = PARAMETRIC_BUBBLE_PRESET_TABLE[mood];
  const tabClass = (selected: boolean) => cn(
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors [word-break:keep-all]",
    selected ? "bg-card text-fg shadow-sm ring-1 ring-line/60" : "text-fg-3 hover:bg-raised hover:text-fg-2",
  );
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} data-studio-parametric-emotion-bubble="true"
      className="mx-2.5 mt-2.5 rounded-2xl border border-line/60 bg-card/70 p-2">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-semibold text-fg transition-colors hover:bg-raised [word-break:keep-all]">
        <span className="flex items-center gap-2">
          <SlidersHorizontal size={15} className="shrink-0 text-accent" aria-hidden />
          <span>{bt("감정 말풍선 만들기", "Make an emotion balloon")}</span>
        </span>
        <span className="rounded-md border border-line/60 bg-panel px-1.5 py-0.5 text-xs font-medium text-fg-3">{bt(labelKo, labelEn)}</span>
      </summary>

      {open ? (
        <div className="mt-2 space-y-2.5 border-t border-line/50 pt-2.5">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-panel p-1">
            <button type="button" onClick={() => setTab("shape")} aria-pressed={tab === "shape"} className={tabClass(tab === "shape")}>
              <Spline size={14} aria-hidden />
              {bt("모양 다듬기", "Shape it")}
            </button>
            <button type="button" onClick={() => setTab("gallery")} aria-pressed={tab === "gallery"} data-studio-emotion-gallery-tab="true" className={tabClass(tab === "gallery")}>
              <GalleryHorizontalEnd size={14} aria-hidden />
              {bt("감정 갤러리", "Mood gallery")}
            </button>
          </div>
          {/* 탭을 오가도 다듬던 값이 남는다. */}
          <div hidden={tab !== "shape"}><BalloonShaper onInsertBalloon={onInsertBalloon} onMoodChange={setMood} /></div>
          {tab === "gallery" ? (
            <Suspense fallback={<p className="rounded-xl border border-line/60 bg-panel px-3 py-6 text-center text-xs text-fg-3">{bt("감정 갤러리를 불러오는 중…", "Loading the mood gallery…")}</p>}>
              <LazyStudioBubbleEmotionGallery onInsertBalloon={onInsertBalloon} />
            </Suspense>
          ) : null}
        </div>
      ) : null}
    </details>
  );
}
