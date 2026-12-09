import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { SequenceBeat, SequenceCopy } from "./direction-sequence-data";
import { SequenceScene } from "./direction-sequence-scenes";
import { nearestSequenceBeat, sequenceReducedMotion } from "./direction-sequence-geometry";

export function SequenceChoices<T extends string>({ label, choices, value, onChange }: {
  label: string;
  choices: readonly { id: T; label: SequenceCopy }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const t = useBilingual("learn.direction.sequence.choices");
  return (
    <div className="direction-seq-choices" role="group" aria-label={label}>
      {choices.map((choice, index) => (
        <button key={choice.id} type="button" aria-pressed={value === choice.id} onClick={() => onChange(choice.id)} onKeyDown={(event) => {
          const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (index + 1) % choices.length
            : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index + choices.length - 1) % choices.length
              : event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1 : -1;
          const selection = choices[next];
          if (!selection) return;
          event.preventDefault();
          onChange(selection.id);
          const button = event.currentTarget.parentElement?.querySelectorAll("button")[next];
          button?.focus();
        }}>{t(choice.label.ko, choice.label.en)}</button>
      ))}
    </div>
  );
}

export function SequenceRange({ label, value, min = 0, max = 100, step = 1, unit = "%", onChange }: {
  label: string; value: number; min?: number; max?: number; step?: number; unit?: string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className="direction-seq-range">
      <label htmlFor={id}>{label}<output htmlFor={id} aria-hidden="true">{value}{unit}</output></label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </div>
  );
}

export function SequencePhone({ beats, label, gap = 22, gapRatio, order = false, active = true, notes = true }: {
  beats: readonly SequenceBeat[];
  label: string;
  gap?: number;
  gapRatio?: number;
  order?: boolean;
  active?: boolean;
  notes?: boolean;
}) {
  const t = useBilingual("learn.direction.sequence.phone");
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ index: 0, progress: 0 });
  const id = useId();
  const measure = () => {
    const element = viewport.current;
    if (!element) return;
    const origin = element.getBoundingClientRect().top;
    const boxes = Array.from(element.querySelectorAll<HTMLElement>("[data-sequence-beat]"), (figure) => ({
      top: figure.getBoundingClientRect().top - origin + element.scrollTop,
      height: figure.getBoundingClientRect().height,
    }));
    const maxScroll = element.scrollHeight - element.clientHeight;
    const progress = maxScroll > 0 ? Math.round(Math.min(1, Math.max(0, element.scrollTop / maxScroll)) * 100) : 0;
    const index = element.clientHeight > 0 ? nearestSequenceBeat(element.scrollTop + element.clientHeight / 2, boxes) : 0;
    setPosition((previous) => previous.index === index && previous.progress === progress ? previous : { index, progress });
  };
  const measurement = useRef(measure);
  measurement.current = measure;

  useEffect(() => {
    if (!active) return;
    const update = () => measurement.current();
    update();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    if (viewport.current) observer?.observe(viewport.current);
    if (content.current) observer?.observe(content.current);
    window.addEventListener("resize", update);
    return () => { observer?.disconnect(); window.removeEventListener("resize", update); };
  }, [active]);

  const jump = (index: number) => {
    const element = viewport.current;
    const figure = element?.querySelectorAll<HTMLElement>("[data-sequence-beat]")[index];
    if (!element || !figure) return;
    const desired = figure.getBoundingClientRect().top - element.getBoundingClientRect().top
      + element.scrollTop + figure.getBoundingClientRect().height / 2 - element.clientHeight / 2;
    const top = Math.max(0, Math.min(Math.max(0, element.scrollHeight - element.clientHeight), desired));
    if (typeof element.scrollTo === "function") element.scrollTo({ top, behavior: sequenceReducedMotion() ? "auto" : "smooth" });
    else element.scrollTop = top;
    setPosition((previous) => ({ ...previous, index }));
  };

  const scrollWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!active || event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    const element = event.currentTarget;
    const page = Math.max(40, element.clientHeight * 0.85);
    const maximum = Math.max(0, element.scrollHeight - element.clientHeight);
    const next = event.key === "Home" ? 0 : event.key === "End" ? maximum
      : event.key === "ArrowDown" ? element.scrollTop + 40 : event.key === "ArrowUp" ? element.scrollTop - 40
        : event.key === "PageDown" || (event.key === " " && !event.shiftKey) ? element.scrollTop + page
          : event.key === "PageUp" || (event.key === " " && event.shiftKey) ? element.scrollTop - page : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    const top = Math.max(0, Math.min(maximum, next));
    if (typeof element.scrollTo === "function") element.scrollTo({ top, behavior: sequenceReducedMotion() ? "auto" : "smooth" });
    else { element.scrollTop = top; measure(); }
  };

  return (
    <div className={`direction-seq-reader${notes ? "" : " direction-seq-reader--compact"}`}>
      <div className="direction-seq-device">
        <div className="direction-seq-device__notch" aria-hidden="true" />
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions -- 이름 있는 스크롤 영역의 키보드 이동을 보장한다. Mac Chromium에서 네이티브 End 이동이 누락되어 단위·실브라우저 회귀로 검증한다. */}
        <div ref={viewport} id={id} className="direction-seq-viewport" role="region" aria-label={label} tabIndex={0} onKeyDown={scrollWithKeyboard} onScroll={active ? measure : undefined}>
          <div ref={content} className="direction-seq-strip" style={{ gap: gapRatio === undefined ? `${gap}px` : 0 }}>
            {beats.map((beat, index) => (
              <figure key={beat.id} data-sequence-beat={beat.id} data-current={index === position.index} style={gapRatio !== undefined && index > 0 ? { marginBlockStart: `${gapRatio * 100}%` } : undefined}>
                <SequenceScene story={beat.story} step={beat.step} detail={beat.detail} label={beat.customTitle ?? t(beat.title.ko, beat.title.en)} />
                {order && <span className="direction-seq-order" aria-hidden="true">{index + 1} ↓</span>}
                <figcaption>{beat.customTitle ?? t(beat.title.ko, beat.title.en)}</figcaption>
              </figure>
            ))}
          </div>
        </div>
        <progress max="100" value={position.progress} aria-label={t("스크롤 진행률", "Scroll progress")} />
        <p className="direction-seq-device__hint">{t("화면 안을 스크롤하세요", "Scroll inside the screen")} <span>{position.progress}%</span></p>
      </div>
      {notes && <ol className="direction-seq-beats" aria-label={t("장면과 연출 의도", "Scenes and directing choices")}>
        {beats.map((beat, index) => <li key={beat.id}>
          <button type="button" aria-controls={id} aria-current={position.index === index ? "step" : undefined} onClick={() => jump(index)}>
            <span className="direction-seq-beat-number" aria-hidden="true">{index + 1}</span>
            <span><strong>{beat.customTitle ?? t(beat.title.ko, beat.title.en)}</strong><small>{t(beat.note.ko, beat.note.en)}</small></span>
          </button>
        </li>)}
      </ol>}
    </div>
  );
}
