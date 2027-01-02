/** 감정 말풍선을 만드는 패널. 모양과 감정을 고르고 다듬으면, 미리보기에 보이는 그대로 캔버스에 넣는다. */
import { Check, GalleryHorizontalEnd, Plus, Spline } from "lucide-react";
import { Suspense, useEffect, useId, useState, type ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { studioBubbleBody, studioBubblePartBox } from "./studio-bubble-body";
import {
  PARAMETRIC_BUBBLE_EMOTION_PRESETS,
  PARAMETRIC_BUBBLE_PRESET_TABLE,
  PARAMETRIC_BUBBLE_SHAPE_META,
  PARAMETRIC_BUBBLE_SLIDER_SPECS,
  type ParametricBubbleBaseShape,
  type ParametricBubbleEmotionPreset,
} from "./studio-parametric-emotion-bubble";
import { PARAMETRIC_BALLOON_SLIDERS, planParametricBalloon, type ParametricBalloonChoice, type ParametricBalloonSlider } from "./studio-parametric-balloon";
import { StudioBubbleVariantGlyph } from "./StudioBubbleVariantGlyph";
import { StudioShapedBalloonPreview } from "./StudioShapedBalloonPreview";

import type { StudioShapedBalloon } from "./studio-shaped-balloon";

import { StudioBubbleStyleSection } from "./StudioBubbleStyleSection";
import "./studio-emotion-balloon.css";

const LazyStudioBubbleEmotionGallery = lazyRetry(
  () => import("./StudioBubbleEmotionGallery").then((mod) => ({ default: mod.StudioBubbleEmotionGallery })),
  "StudioBubbleEmotionGallery",
);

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
function usePlannedBalloon(choice: ParametricBalloonChoice, text: string, enabled: boolean) {
  const [planned, setPlanned] = useState<{ readonly choice: ParametricBalloonChoice; readonly text: string; readonly balloon: StudioShapedBalloon | null } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let isCurrent = true;
    const settle = (balloon: StudioShapedBalloon | null) => { if (isCurrent) setPlanned({ choice, text, balloon }); };
    planParametricBalloon(choice, text).then(settle, () => settle(null));
    return () => { isCurrent = false; };
  }, [choice, text, enabled]);
  const isSettled = planned?.choice === choice && planned.text === text;
  return { balloon: planned?.balloon ?? null, isReady: isSettled && planned.balloon !== null, isBroken: isSettled && planned.balloon === null };
}

/** 첫 펼침 전에는 가벼운 기본 그림만 표시하고 이후에는 꼬리까지 완성된 윤곽을 축소한다. */
function BalloonIcon({ balloon }: { readonly balloon: StudioShapedBalloon | null }) {
  const [body] = balloon ? studioBubbleBody({ id: "emotion-icon", ...balloon }, "classic") : [];
  if (body?.shape !== "polygon") return <StudioBubbleVariantGlyph variant="shout" />;
  const { x, y, width, height } = studioBubblePartBox(body);
  return (
    <svg aria-hidden="true" viewBox={`${x - 8} ${y - 8} ${width + 16} ${height + 16}`}>
      <polygon points={body.points.join(" ")} stroke="currentColor" strokeWidth={Math.max(body.strokeWidth, 8)} strokeLinejoin="round" />
    </svg>
  );
}

/** 모바일 닫기 줄을 뺀 실제 도구 창이 충분히 높을 때만 그림을 따라오게 한다. */
function followBalloonPreview(preview: HTMLDivElement | null) {
  const popover = preview?.closest('[data-studio-tool-popover="bubble-menu"]');
  if (!preview || !popover || typeof ResizeObserver === "undefined") return;
  let parent = preview.parentElement;
  while (parent && parent !== popover && getComputedStyle(parent).overflowY === "visible") parent = parent.parentElement;
  if (!parent || !["auto", "scroll"].includes(getComputedStyle(parent).overflowY)) return;
  const scrollArea = parent;
  const header = scrollArea.querySelector<HTMLElement>(":scope > .sticky");
  const observer = new ResizeObserver(() => {
    const inset = header?.offsetHeight ?? 0;
    const available = scrollArea.clientHeight - inset;
    preview.style.top = available >= Math.max(360, preview.offsetHeight * 3) ? `${inset}px` : "auto";
  });
  observer.observe(scrollArea);
  observer.observe(preview);
  if (header) observer.observe(header);
  return () => observer.disconnect();
}

/** 비율로 다듬는 값은 백분율로 적는다. 소수로는 얼마나 움직였는지 와닿지 않는다. */
const shownValue = (value: number, unit: string): string => (unit === "" ? `${Math.round(value * 100)}%` : unit === "px" ? `${value}px` : `${value}`);

function ShapeSlider({ slider, choice, onChange }: { readonly slider: ParametricBalloonSlider; readonly choice: ParametricBalloonChoice; readonly onChange: (value: number) => void }) {
  const bt = useBilingual("studio.emotionBalloon");
  const id = useId();
  const spec = PARAMETRIC_BUBBLE_SLIDER_SPECS.find(({ key }) => key === slider.key);
  if (!spec) throw new Error(`Missing balloon slider spec: ${slider.key}`);
  const value = choice.params[slider.key];
  const shown = shownValue(value, spec.unit);
  return (
    <div className="emotion-balloon-range">
      <label htmlFor={id}>{bt(...slider.name)}</label>
      <input id={id} type="range" min={spec.min} max={spec.max} step={spec.step} value={value} aria-valuetext={shown}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)} />
      <span aria-hidden="true">{shown}</span>
    </div>
  );
}

function ShapeControls({ choice, change }: {
  readonly choice: ParametricBalloonChoice;
  readonly change: (next: ParametricBalloonChoice) => void;
}) {
  const bt = useBilingual("studio.emotionBalloon");
  return (
    <>
      <div role="group" aria-label={bt("감정", "Mood")}>
        <p className="mb-1 font-semibold">{bt("감정", "Mood")}</p>
        <div className="emotion-balloon-moods">
          {PARAMETRIC_BUBBLE_EMOTION_PRESETS.filter((mood) => mood !== "custom").map((mood) => (
            <button key={mood} type="button" aria-pressed={choice.mood === mood} onClick={() => change(choiceOf(mood))}>
              {bt(PARAMETRIC_BUBBLE_PRESET_TABLE[mood].labelKo, PARAMETRIC_BUBBLE_PRESET_TABLE[mood].labelEn)}
            </button>
          ))}
        </div>
      </div>
      <div role="group" aria-label={bt("기본 모양", "Base shape")}>
        <p className="mb-1 font-semibold">{bt("기본 모양", "Base shape")}</p>
        <div className="grid grid-cols-3 gap-1">
          {PARAMETRIC_BUBBLE_SHAPE_META.map(({ id, labelKo, labelEn, studioVariant }) => (
            <button key={id} type="button" aria-pressed={choice.shape === id}
              onClick={() => change({ ...choice, shape: id, hasTail: startsWithTail(id) })}>
              {id === "squircle"
                ? <svg aria-hidden="true" className="mx-auto h-5 w-8 text-cool" viewBox="0 0 32 20">
                    <rect x="2" y="2" width="28" height="16" rx="6" fill="none" stroke="currentColor" strokeWidth="2" />
                  </svg>
                : <StudioBubbleVariantGlyph variant={studioVariant} className="mx-auto h-5 w-8 text-cool" />}
              {bt(labelKo, labelEn)}
            </button>
          ))}
        </div>
      </div>
      <div role="group" aria-label={bt("다듬기", "Fine-tune")}>
        <div className="flex items-center justify-between gap-1">
          <p className="font-semibold">{bt("다듬기", "Fine-tune")}</p>
          <button type="button" aria-pressed={choice.hasTail} className="flex items-center justify-center gap-1 px-3"
            onClick={() => change({ ...choice, hasTail: !choice.hasTail })}>
            {choice.hasTail && <Check size={14} aria-hidden />}
            {bt("꼬리", "Tail")}
          </button>
        </div>
        {PARAMETRIC_BALLOON_SLIDERS[choice.shape].map((slider) => (
          <ShapeSlider key={slider.key} slider={slider} choice={choice}
            onChange={(value) => change({ ...choice, mood: "custom", params: { ...choice.params, [slider.key]: value } })} />
        ))}
      </div>
    </>
  );
}

export function StudioParametricEmotionBubblePanel({ onInsertBalloon }: StudioParametricEmotionBubblePanelProps): ReactElement {
  const bt = useBilingual("studio.emotionBalloon");
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"shape" | "gallery">("shape");
  // 접은 동안 미리보기는 쉬되 사용자가 입력한 값은 두 화면이 함께 기억한다.
  const [choice, setChoice] = useState(() => choiceOf("action"));
  const [line, setLine] = useState("");
  const [strength, setStrength] = useState(80);
  const shaping = tab === "shape";
  const { balloon, isReady, isBroken } = usePlannedBalloon(choice, line.trim() || bt("대사를 입력", "Type your line"), open && shaping);
  const mood = PARAMETRIC_BUBBLE_PRESET_TABLE[choice.mood];
  const shape = PARAMETRIC_BUBBLE_SHAPE_META.find(({ id }) => id === choice.shape);
  const galleryName = bt("감정 갤러리", "Mood gallery");
  const lineLabel = bt("내 대사로 미리보기", "Preview with your line");
  return (
    <StudioBubbleStyleSection kind="emotion" onOpenChange={setOpen} icon={<BalloonIcon balloon={balloon} />}
      title={bt("감정 말풍선 만들기", "Make an emotion balloon")}
      hint={shaping
        ? [shape && bt(shape.labelKo, shape.labelEn), bt(mood.labelKo, mood.labelEn)].filter(Boolean).join(" · ")
        : `${galleryName} · ${strength}%`}>
      {open && (
        <div className="emotion-balloon-editor">
          <div role="group" aria-label={bt("말풍선 만들기 방법", "Balloon creation mode")} className="grid grid-cols-2 gap-1">
            <button type="button" onClick={() => setTab("shape")} aria-pressed={shaping}>
              <Spline size={15} className="mr-1 inline-block" aria-hidden />
              {bt("모양 다듬기", "Shape it")}
            </button>
            <button type="button" onClick={() => setTab("gallery")} aria-pressed={!shaping} data-studio-emotion-gallery-tab="true">
              <GalleryHorizontalEnd size={15} className="mr-1 inline-block" aria-hidden />
              {galleryName}
            </button>
          </div>

          {shaping ? <>
            <div ref={followBalloonPreview} className="emotion-balloon-preview" aria-busy={!isReady && !isBroken}>
              {isBroken ? <p role="alert">{bt("테두리가 끊어졌어요. 모양이나 값을 바꿔 주세요.", "The outline is open. Try a different shape or value.")}</p>
                : balloon ? <StudioShapedBalloonPreview balloon={balloon} label={bt("넣을 말풍선", "Balloon to add")} />
                  : <span role="status">{bt("말풍선을 그리는 중…", "Drawing the balloon…")}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <textarea aria-label={lineLabel} value={line} maxLength={120} rows={1}
                placeholder={bt("대사를 입력", "Type your line")} onChange={(event) => setLine(event.currentTarget.value)}
                className="min-w-0 flex-[1_1_7rem] resize-y rounded-lg border border-line bg-panel px-2 py-2.5 text-base text-fg" />
              <button type="button" disabled={!onInsertBalloon || !isReady} onClick={() => { if (isReady && balloon) onInsertBalloon?.(balloon); }}
                className="inline-flex flex-auto items-center justify-center gap-1 rounded-lg bg-accent px-2 font-semibold text-on-accent disabled:cursor-not-allowed disabled:opacity-60">
                <Plus size={15} aria-hidden />
                {bt("캔버스에 넣기", "Add to page")}
              </button>
            </div>
            {!onInsertBalloon && <p className="text-fg-2">{bt("원고를 열면 넣을 수 있어요.", "Open a page to add it.")}</p>}
            <ShapeControls choice={choice} change={setChoice} />
          </> : (
            <Suspense fallback={<p role="status">{bt("감정 갤러리를 불러오는 중…", "Loading the mood gallery…")}</p>}>
              <LazyStudioBubbleEmotionGallery onInsertBalloon={onInsertBalloon} controls={{ line, setLine, strength, setStrength }} />
            </Suspense>
          )}
        </div>
      )}
    </StudioBubbleStyleSection>
  );
}
