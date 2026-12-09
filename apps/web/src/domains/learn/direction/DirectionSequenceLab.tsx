import { useEffect, useId, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { SEQUENCE_STORIES, type SequenceBeat, type SequenceCopy, type SequenceStory } from "./direction-sequence-data";
import { SequenceScene } from "./direction-sequence-scenes";
import { sequenceReducedMotion } from "./direction-sequence-geometry";
import { SEQUENCE_TRANSITIONS, type SequenceTransitionId } from "./direction-sequence-transitions";
import { SequenceChoices, SequencePhone, SequenceRange } from "./direction-sequence-viewer";

import "./direction-sequence.css";

export type DirectionSequenceMode = "reading" | "panels" | "transitions" | "time" | "scroll" | "story";

const STORY_CHOICES: readonly { id: SequenceStory; label: SequenceCopy }[] = [
  { id: "station", label: SEQUENCE_STORIES.station.name },
  { id: "letter", label: SEQUENCE_STORIES.letter.name },
  { id: "garden", label: SEQUENCE_STORIES.garden.name },
];

function PaperSequence({ beats, label, order = false }: { beats: readonly SequenceBeat[]; label: string; order?: boolean }) {
  const t = useBilingual("learn.direction.sequence.paper");
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(beats.length / 2));
  const current = Math.min(page, pages - 1);
  return (
    <section className="direction-seq-paper" aria-label={label}>
      <div className="direction-seq-paper__page">
        {beats.slice(current * 2, current * 2 + 2).map((beat, index) => <figure key={beat.id}>
          <SequenceScene story={beat.story} step={beat.step} detail={beat.detail} label={t(beat.title.ko, beat.title.en)} />
          {order && <span className="direction-seq-order" aria-hidden="true">{current * 2 + index + 1} →</span>}
          <figcaption>{t(beat.title.ko, beat.title.en)}</figcaption>
        </figure>)}
      </div>
      <div className="direction-seq-pager">
        <button type="button" disabled={current === 0} aria-label={t("이전 출판 페이지", "Previous print page")} onClick={() => setPage(current - 1)}>←</button>
        <output aria-live="polite" aria-label={t("출판 페이지", "Print page")}>{current + 1} / {pages}</output>
        <button type="button" disabled={current >= pages - 1} aria-label={t("다음 출판 페이지", "Next print page")} onClick={() => setPage(current + 1)}>→</button>
      </div>
    </section>
  );
}

function ReadingLab({ active }: { active: boolean }) {
  const t = useBilingual("learn.direction.sequence.reading");
  const [gaze, setGaze] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [reveal, setReveal] = useState(50);
  const arrowId = useId();
  const points = [{ x: 22, y: 49 }, { x: 52, y: 47 }, { x: 86, y: 48 }, { x: 87, y: 16 }];
  useEffect(() => {
    if (!active || !playing || gaze >= points.length) return;
    const timer = window.setTimeout(() => setGaze((value) => value + 1), sequenceReducedMotion() ? 0 : 420);
    return () => window.clearTimeout(timer);
  }, [active, gaze, playing, points.length]);
  return (
    <div className="direction-seq-stack">
      <div className="direction-seq-comparison">
        <div><h3>{t("한 페이지에 모아 보기", "A printed page")}</h3><PaperSequence beats={SEQUENCE_STORIES.station.beats} label={t("출판 만화 미리보기", "Print comic preview")} /></div>
        <div><h3>{t("스크롤하며 발견하기", "A scrolling reveal")}</h3><SequencePhone beats={SEQUENCE_STORIES.station.beats} label={t("같은 장면의 세로 원고", "The same scenes in a vertical strip")} notes={false} active={active} gap={38} /></div>
      </div>
      <section className="direction-seq-block">
        <h3>{t("시선을 어디로 이끌까요?", "Where will the eye go?")}</h3>
        <div className="direction-seq-gaze">
          <SequenceScene story="letter" step={3} label={t("편지에서 친구에게 이어지는 시선", "From the letter to the friend")} />
          <svg className="direction-seq-gaze__path" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs><marker id={arrowId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 10 5 0 10Z" fill="var(--art-on)" /></marker></defs>
            {gaze > 1 && <polyline points={points.slice(0, gaze).map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke="var(--art-on)" strokeWidth="1.2" strokeLinejoin="round" markerEnd={`url(#${arrowId})`} />}
          </svg>
          {points.map((point, index) => <button key={index} type="button" style={{ left: `${point.x}%`, top: `${point.y}%` }} className="direction-seq-gaze__marker" aria-label={`${t("시선", "Gaze point")} ${index + 1}`} aria-pressed={gaze >= index + 1} onClick={() => { setPlaying(false); setGaze(index + 1); }}>{index + 1}</button>)}
        </div>
        <div className="direction-seq-actions">
          <button type="button" onClick={() => { setGaze(sequenceReducedMotion() || !active ? 4 : 1); setPlaying(active && !sequenceReducedMotion()); }}>{t("시선 모두 보기", "Trace the whole path")}</button>
          <button type="button" onClick={() => { setPlaying(false); setGaze(0); }}>{t("시선 지우기", "Clear the path")}</button>
          <output aria-live="polite">{gaze} / 4</output>
        </div>
      </section>
      <section className="direction-seq-block">
        <h3>{t("콘티에서 완성 장면으로", "From storyboard to finished scene")}</h3>
        <div className="direction-seq-reveal">
          <SequenceScene story="garden" step={3} label={t("색과 빛을 더한 정원", "The garden with colour and light")} />
          <div className="direction-seq-reveal__sketch" style={{ clipPath: `inset(0 ${100 - reveal}% 0 0)` }}><SequenceScene story="garden" step={3} sketch label={t("같은 구도의 콘티", "The same composition as a storyboard")} /></div>
          <span className="direction-seq-reveal__line" style={{ left: `${reveal}%` }} aria-hidden="true" />
          <span className="direction-seq-reveal__label">{t("콘티", "Storyboard")}</span><span className="direction-seq-reveal__label direction-seq-reveal__label--right">{t("완성", "Finished")}</span>
        </div>
        <SequenceRange label={t("콘티가 보이는 비율", "Storyboard reveal")} value={reveal} onChange={setReveal} />
      </section>
    </div>
  );
}

type PanelShape = "wide" | "tall" | "diagonal" | "inset";
type PanelRotation = "upright" | "screen" | "art";

function PanelsLab() {
  const t = useBilingual("learn.direction.sequence.panels");
  const [size, setSize] = useState(78);
  const [shape, setShape] = useState<PanelShape>("wide");
  const [rotation, setRotation] = useState<PanelRotation>("upright");
  return (
    <div className="direction-seq-stack">
      <section className="direction-seq-block">
        <h3>{t("컷의 크기와 모양을 바꿔 보세요", "Change the size and shape of a panel")}</h3>
        <SequenceChoices label={t("컷 모양", "Panel shape")} value={shape} onChange={setShape} choices={[
          { id: "wide", label: { ko: "가로", en: "Horizontal" } }, { id: "tall", label: { ko: "세로", en: "Vertical" } },
          { id: "diagonal", label: { ko: "사선", en: "Diagonal" } }, { id: "inset", label: { ko: "컷 안의 컷", en: "Inset" } },
        ]} />
        <div className="direction-seq-panel-stage">
          <div className="direction-seq-panel" data-shape={shape} style={{ width: `${size}%` }}>
            <SequenceScene story="station" step={2} label={t("표를 잡은 인물의 컷", "A panel showing the ticket being caught")} />
            {shape === "inset" && <div className="direction-seq-panel__inset"><SequenceScene story="station" step={2} detail="object" label={t("표의 확대 컷", "An inset view of the ticket")} /></div>}
          </div>
        </div>
        <SequenceRange label={t("화면에서 컷이 차지하는 폭", "Panel width in the screen")} min={35} max={100} value={size} onChange={setSize} />
        <p className="direction-seq-note">{t("같은 그림도 컷이 커지면 더 오래 살펴볼 여지가 생깁니다. 모양에 따라 남는 정보도 달라집니다.", "A larger panel gives the reader more room to pause. The frame shape also changes which information remains visible.")}</p>
      </section>
      <section className="direction-seq-block">
        <h3>{t("화면을 돌릴까요, 그림을 돌릴까요?", "Rotate the screen or the artwork?")}</h3>
        <SequenceChoices label={t("회전 방식", "Rotation mode")} value={rotation} onChange={setRotation} choices={[
          { id: "upright", label: { ko: "세로 화면", en: "Portrait screen" } },
          { id: "screen", label: { ko: "화면을 가로로", en: "Landscape screen" } },
          { id: "art", label: { ko: "그림만 90°", en: "Artwork only, 90°" } },
        ]} />
        <div className="direction-seq-rotation" data-rotation={rotation}>
          <div className="direction-seq-rotation__art"><SequenceScene story="garden" step={3} label={t("화면과 그림의 회전 비교", "Comparing screen and artwork rotation")} /></div>
        </div>
        <p className="direction-seq-note" aria-live="polite">{rotation === "screen"
          ? t("가로 화면은 좌우 관계를 함께 담습니다. 그림의 위아래는 유지됩니다.", "A landscape screen includes more horizontal context while the artwork stays upright.")
          : rotation === "art" ? t("화면은 세로인데 그림만 기울어졌습니다. 독자가 고개를 돌려야 하는지 생각해 보세요.", "Only the artwork is rotated inside the portrait screen. Consider whether the reader must turn their head.")
            : t("세로 화면에서는 장면을 위아래로 탐색하게 됩니다.", "A portrait screen encourages the reader to explore vertically.")}</p>
      </section>
    </div>
  );
}

function TransitionsLab() {
  const t = useBilingual("learn.direction.sequence.transitions");
  const [selected, setSelected] = useState<SequenceTransitionId>("moment");
  const item = SEQUENCE_TRANSITIONS.find((transition) => transition.id === selected);
  if (!item) return null;
  return (
    <section className="direction-seq-block">
      <h3>{t("두 컷 사이에 무엇을 남길까요?", "What happens between two panels?")}</h3>
      <SequenceChoices label={t("컷 전환 유형", "Transition type")} choices={SEQUENCE_TRANSITIONS} value={selected} onChange={setSelected} />
      <div className="direction-seq-transition" data-transition={selected}>
        {item.pair.map((beat, index) => <figure key={beat.id}>
          <span className="direction-seq-kicker">{index + 1}</span>
          <SequenceScene story={beat.story} step={beat.step} detail={beat.detail} label={t(beat.title.ko, beat.title.en)} />
          <figcaption>{t(beat.title.ko, beat.title.en)}</figcaption>
        </figure>)}
      </div>
      <p className="direction-seq-explanation" aria-live="polite">{t(item.explanation.ko, item.explanation.en)}</p>
    </section>
  );
}

const GAP_PRESETS = [
  { value: 0, label: { ko: "맞닿게", en: "Touching" } }, { value: 167, label: { ko: "촘촘하게", en: "Close" } },
  { value: 300, label: { ko: "한 호흡", en: "One beat" } }, { value: 500, label: { ko: "잠깐 멈춤", en: "Pause" } },
  { value: 800, label: { ko: "긴 여운", en: "Linger" } }, { value: 1060, label: { ko: "장면 넘김", en: "Scene break" } },
  { value: 1600, label: { ko: "시간 건너뜀", en: "Time jump" } },
] as const;

function TimeLab({ active }: { active: boolean }) {
  const t = useBilingual("learn.direction.sequence.time");
  const [gutter, setGutter] = useState(300);
  const id = useId();
  const ratio = gutter / 2070;
  return (
    <section className="direction-seq-block">
      <h3>{t("빈 공간도 이야기의 시간입니다", "Empty space can carry time")}</h3>
      <div className="direction-seq-choices" role="group" aria-label={t("컷새 프리셋", "Gutter presets")}>
        {GAP_PRESETS.map((preset) => <button key={preset.value} type="button" aria-pressed={gutter === preset.value} onClick={() => setGutter(preset.value)}>{t(preset.label.ko, preset.label.en)} <small>{preset.value}</small></button>)}
      </div>
      <SequenceRange label={t("컷 사이 여백", "Space between panels")} value={gutter} max={1700} unit=" px" onChange={setGutter} />
      <p id={id} className="direction-seq-note">{t("2070px 폭 원고를 가정한 실험입니다. 미리보기에는 화면 폭 대비", "This exercise assumes a 2070px-wide manuscript. The preview uses a gutter equal to")} <strong>{Math.round(ratio * 100)}%</strong> {t("간격으로 축소해 적용합니다. 시간의 길이를 정하는 고정 규칙은 아닙니다.", "of the screen width. This is a comparison, not a fixed rule for elapsed time.")}</p>
      <div className="direction-seq-time" aria-describedby={id}>
        <SequencePhone beats={SEQUENCE_STORIES.garden.beats} label={t("컷새와 시간 미리보기", "Gutter and timing preview")} active={active} gapRatio={ratio} />
      </div>
    </section>
  );
}

function ScrollLab({ active }: { active: boolean }) {
  const t = useBilingual("learn.direction.sequence.scroll");
  const [story, setStory] = useState<SequenceStory>("station");
  const [order, setOrder] = useState(false);
  const beats = SEQUENCE_STORIES[story].beats;
  return (
    <section className="direction-seq-block">
      <h3>{t("페이지를 세로로 풀어 보세요", "Unfold a page into a vertical story")}</h3>
      <SequenceChoices label={t("비교할 이야기", "Story to compare")} choices={STORY_CHOICES} value={story} onChange={setStory} />
      <div className="direction-seq-actions"><button type="button" aria-pressed={order} onClick={() => setOrder(!order)}>{order ? t("읽는 순서 숨기기", "Hide reading order") : t("읽는 순서 보기", "Show reading order")}</button></div>
      <div className="direction-seq-scroll-comparison">
        <div><h4>{t("출판 페이지", "Print page")}</h4><PaperSequence key={story} beats={beats} label={t("출판 배치 비교", "Print layout comparison")} order={order} /></div>
        <div><h4>{t("세로 원고", "Vertical strip")}</h4><SequencePhone key={story} beats={beats} label={t("스크롤 연출 비교", "Scroll direction comparison")} order={order} active={active} gap={72} /></div>
      </div>
    </section>
  );
}

type PlanStep = "beginning" | "change" | "ending";
const PLAN_STEPS: readonly { id: PlanStep; title: SequenceCopy; placeholder: SequenceCopy; step: number }[] = [
  { id: "beginning", title: { ko: "처음: 누구와 어디", en: "Beginning: who and where" }, placeholder: { ko: "처음에 만나는 인물과 장소를 한 문장으로 적어 보세요.", en: "Introduce the person and place in one sentence." }, step: 0 },
  { id: "change", title: { ko: "변화: 무엇이 일어나나", en: "Change: what happens" }, placeholder: { ko: "인물의 예상과 다르게 어떤 일이 생기나요?", en: "What happens that the person did not expect?" }, step: 2 },
  { id: "ending", title: { ko: "끝: 무엇이 달라졌나", en: "Ending: what has changed" }, placeholder: { ko: "처음과 달라진 인물의 상태나 관계를 적어 보세요.", en: "Describe how the person or their relationships have changed." }, step: 3 },
];

function StoryLab({ active }: { active: boolean }) {
  const t = useBilingual("learn.direction.sequence.story");
  const [plan, setPlan] = useState<Record<PlanStep, string>>({ beginning: "", change: "", ending: "" });
  const [story, setStory] = useState<SequenceStory>("station");
  const id = useId();
  const beats: SequenceBeat[] = PLAN_STEPS.map((step) => ({ id: `plan-${step.id}`, story, step: step.step, title: step.title, customTitle: plan[step.id].trim() || undefined, note: step.title }));
  const count = Object.values(plan).filter((value) => value.trim()).length;
  return (
    <section className="direction-seq-block">
      <h3>{t("세 장면으로 작은 이야기를 만드세요", "Build a small story in three scenes")}</h3>
      <SequenceChoices label={t("계획에 사용할 예시 장면", "Example scenes for the plan")} choices={STORY_CHOICES} value={story} onChange={setStory} />
      <p id={id} className="direction-seq-note">{t("적은 내용은 이 실습 화면에만 머뭅니다. 그림은 예시이며 입력한 글이 아래 미리보기의 캡션으로 이어집니다.", "Your text stays in this exercise. The images are examples; your words become the captions in the preview.")}</p>
      <div className="direction-seq-plan">
        {PLAN_STEPS.map((step, index) => <label key={step.id}>
          <span><b>{index + 1}</b>{t(step.title.ko, step.title.en)}</span>
          <textarea maxLength={180} rows={3} value={plan[step.id]} aria-describedby={id} placeholder={t(step.placeholder.ko, step.placeholder.en)} onChange={(event) => setPlan((previous) => ({ ...previous, [step.id]: event.target.value }))} />
          <small>{plan[step.id].length} / 180</small>
        </label>)}
      </div>
      <div className="direction-seq-actions"><output aria-live="polite">{count} / 3 {t("장면 작성", "scenes written")}</output><button type="button" disabled={count === 0} onClick={() => setPlan({ beginning: "", change: "", ending: "" })}>{t("작성한 글 비우기", "Clear your text")}</button></div>
      <SequencePhone beats={beats} label={t("세 장면 이야기 미리보기", "Three-scene story preview")} notes={false} active={active} gap={44} />
    </section>
  );
}

export function DirectionSequenceLab({ mode, active = true }: { mode: DirectionSequenceMode; active?: boolean }) {
  return (
    <div className="direction-sequence-lab" data-mode={mode}>
      {mode === "reading" && <ReadingLab active={active} />}
      {mode === "panels" && <PanelsLab />}
      {mode === "transitions" && <TransitionsLab />}
      {mode === "time" && <TimeLab active={active} />}
      {mode === "scroll" && <ScrollLab active={active} />}
      {mode === "story" && <StoryLab active={active} />}
    </div>
  );
}
