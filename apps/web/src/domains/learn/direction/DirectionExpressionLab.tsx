import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { DirectionArt } from "./DirectionArt";
import "./direction-expression-lab.css";

type Mode = "emotion" | "lettering" | "expression" | "color";
type Copy = readonly [string, string];

const OPTIONS: Record<Mode, readonly Copy[]> = {
  emotion: [["불길", "Flames"], ["어둠", "Darkness"], ["소용돌이", "Spiral"], ["비", "Rain"], ["붉은 긴장", "Red tension"]],
  lettering: [["큰 소리", "Loud"], ["속도", "Speed"], ["충돌", "Impact"], ["반복", "Repetition"], ["작은 소리", "Quiet"], ["자연", "Nature"]],
  expression: [["기쁨", "Joy"], ["슬픔", "Sadness"], ["분노", "Anger"], ["놀람", "Surprise"], ["담담함", "Calm"]],
  color: [["밝은 조명", "High key"], ["중간 조명", "Mid key"], ["어두운 조명", "Low key"]],
};

const TITLES: Record<Mode, Copy> = {
  emotion: ["배경만 바꿔 감정 비교하기", "Compare mood through backgrounds"],
  lettering: ["같은 장면, 다른 소리", "One scene, different sounds"],
  expression: ["눈썹·눈·입을 함께 읽기", "Read brows, eyes and mouth together"],
  color: ["색을 걷어 내고 밝기 보기", "Look at values beneath the color"],
};

const NOTES: Record<Mode, readonly Copy[]> = {
  emotion: [
    ["뾰족한 형태와 따뜻한 색이 인물의 주변을 채워요. 분노나 열의처럼 서로 다른 감정에도 쓸 수 있어요.", "Sharp shapes and warm colors surround the character. They can suggest anger or enthusiasm depending on the story."],
    ["주변 정보를 줄이면 얼굴과 작은 움직임이 먼저 보여요. 앞뒤 장면과 함께 감정을 읽어 보세요.", "Removing background detail draws attention to the face and small movements. Read the emotion in context."],
    ["방향이 바뀌는 곡선은 안정된 수평선과 다른 느낌을 줘요. 인물의 시선이 흐려지지 않게 비교해요.", "Turning curves feel different from a stable horizon. Check that the face remains readable."],
    ["반복되는 세로 선이 장면의 리듬을 만들어요. 실제 날씨인지 심리 배경인지 구분할 단서를 남겨요.", "Repeated vertical lines set a rhythm. Give the reader a cue about real weather versus an emotional background."],
    ["한 가지 강한 색으로 전환하면 장면이 끊겨 보일 수 있어요. 중요한 순간과 지속 시간을 함께 정해요.", "Switching to a strong single color can interrupt a scene. Choose the moment and how long it lasts."],
  ],
  lettering: [
    ["크기·굵기·주변 여백을 함께 바꾸면 소리의 존재감이 달라져요.", "Size, weight and surrounding space change how present a sound feels."],
    ["기울기와 이동 방향을 맞추고 인물의 행동을 가리지 않는지 확인해요.", "Align slant with movement and keep the action visible."],
    ["충돌 지점에 글자의 무게를 모으되 독자가 무슨 일이 생겼는지 읽을 수 있어야 해요.", "Concentrate weight near the impact while keeping the event understandable."],
    ["반복 글자의 간격과 크기가 리듬을 만들어요. 같은 간격과 점점 좁아지는 간격을 비교해요.", "Spacing and size set the rhythm of repeated sounds. Compare regular and narrowing gaps."],
    ["작은 소리도 실제 읽는 화면에서 식별돼야 해요. 작게만 만들기보다 주변을 비워 보세요.", "Quiet sounds still need to be legible. Try clearing space around them rather than only shrinking them."],
    ["환경음은 인물보다 뒤에서 장면을 감싸도록 배치해 보세요.", "Try letting ambient sound surround the scene behind the main action."],
  ],
  expression: [
    ["같은 미소도 눈과 고개 방향에 따라 다르게 읽혀요. 입꼬리 하나로 감정을 단정하지 않아요.", "The same smile reads differently with changes to eyes and pose. A mouth alone does not determine emotion."],
    ["눈썹과 입의 방향을 함께 비교해 보세요. 눈물 없이도 감정 변화를 표현할 수 있어요.", "Compare the direction of brows and mouth. A change can be expressed without tears."],
    ["표정의 강도를 올려도 같은 인물로 보이는지 얼굴의 기준 비율을 확인해요.", "As intensity increases, check the face proportions so the character stays recognizable."],
    ["눈과 입의 변화가 동시에 일어나는지, 한 박자씩 나타나는지 컷으로 나눠 보세요.", "Try separate panels for changes in the eyes and mouth instead of changing everything at once."],
    ["중립에 가까운 얼굴은 앞뒤 컷의 영향을 크게 받아요. 대사·행동·관계를 함께 읽어요.", "A restrained face depends on the surrounding panels. Read dialogue, action and relationships together."],
  ],
  color: [
    ["밝은 면이 넓어도 인물과 배경의 경계가 읽히는지 명도로 확인해요.", "With broad bright areas, check that the character and background remain distinct in grayscale."],
    ["중간 밝기를 기준으로 강조할 부분의 밝고 어두움을 나눠 보세요.", "Use middle values as a reference and separate the lighter and darker focal areas."],
    ["어두운 화면에서도 눈과 손 등 필요한 정보가 사라지지 않도록 확인해요.", "In a dark frame, preserve important details such as eyes and hands."],
  ],
};

function OptionTabs({ label, options, selected, onSelect }: { label: string; options: readonly string[]; selected: number; onSelect: (value: number) => void }) {
  const id = useId();
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = event.key === "ArrowRight" ? (index + 1) % options.length
      : event.key === "ArrowLeft" ? (index + options.length - 1) % options.length
        : event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    onSelect(next);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
  };
  return <div className="direction-expression-options" role="tablist" aria-label={label}>{options.map((option, index) => <button key={option} id={`${id}-${index}`} type="button" role="tab" aria-selected={selected === index} tabIndex={selected === index ? 0 : -1} onClick={() => onSelect(index)} onKeyDown={(event) => onKey(event, index)}>{option}</button>)}</div>;
}

function EmotionalBackdrop({ selected, intensity }: { selected: number; intensity: number }) {
  const colors = ["var(--direction-art-fire)", "var(--direction-art-darkness)", "var(--direction-art-spiral)", "var(--direction-art-rain)", "var(--direction-art-tension)"];
  const rays = Array.from({ length: 18 }, (_, index) => index);
  return <svg viewBox="0 0 360 280" aria-hidden="true" className="direction-emotion-backdrop">
    <rect width="360" height="280" fill={colors[selected]} />
    <g opacity={0.25 + intensity / 150}>
      {selected === 0 && rays.map((i) => <path key={i} d={`M ${i * 22 - 14} 280 Q ${i * 22 - 8} 180 ${i * 22 + 9} ${50 + (i % 3) * 35} Q ${i * 22 + 5} 185 ${i * 22 + 29} 280Z`} fill={i % 2 ? "var(--direction-art-flame-light)" : "var(--direction-art-flame-mid)"} />)}
      {selected === 1 && rays.map((i) => <path key={i} d={`M${i * 22} 0v${40 + (i % 5) * 20}`} stroke="var(--direction-art-deep-shadow)" strokeWidth="13" />)}
      {selected === 2 && rays.map((i) => <ellipse key={i} cx="180" cy="140" rx={15 + i * 14} ry={8 + i * 11} transform={`rotate(${i * 19} 180 140)`} fill="none" stroke={i % 2 ? "var(--direction-art-spiral-light)" : "var(--direction-art-spiral-dark)"} strokeWidth="4" />)}
      {selected === 3 && rays.map((i) => <path key={i} d={`M${i * 22} 0l-20 280`} stroke="var(--direction-art-rain-light)" strokeWidth={i % 3 + 1} />)}
      {selected === 4 && rays.map((i) => <path key={i} d={`M0 ${i * 17}h${48 + (i % 4) * 15} M360 ${i * 17}h-${48 + (i % 4) * 15}`} stroke="var(--direction-art-tension-dark)" strokeWidth="5" />)}
    </g>
  </svg>;
}

function SoundArt({ selected, intensity, text }: { selected: number; intensity: number; text: string }) {
  const sounds = ["쾅!", "휙", "쿵", "또각", "소곤", "솨아"];
  const sound = text.trim() || sounds[selected];
  const size = selected === 4 ? 18 + intensity / 8 : 30 + intensity / 2.3;
  const fitWidth = (fontSize: number, width: number) => Array.from(sound).length * fontSize > width ? width : undefined;
  return <svg viewBox="0 0 360 280" aria-hidden="true" className="direction-sound-art">
    {(selected === 0 || selected === 2) && <path d="m185 22 11 32 24-24 1 36 36-13-16 33 36 8-32 22 27 27-38-1 4 38-25-27-15 34-11-35-30 21 8-35-37-5 31-21-29-21 37-5-8-34 29 20Z" fill="var(--direction-art-impact)" stroke="var(--direction-art-impact-ink)" strokeWidth="2" />}
    {selected === 1 && [0, 1, 2, 3].map((i) => <path key={i} d={`M${25 + i * 15} ${50 + i * 18}h200`} stroke="var(--direction-art-speed)" strokeWidth="3" />)}
    {selected === 3 ? [0, 1, 2].map((i) => <text key={i} x={35 + i * 110} y={44 + i * 40} fill="var(--direction-art-sound-ink)" stroke="var(--direction-art-sound-outline)" strokeWidth="1" paintOrder="stroke" fontSize={22 + i * intensity / 12} fontWeight="800" textLength={fitWidth(22 + i * intensity / 12, 90)} lengthAdjust="spacingAndGlyphs">{sound}</text>) : <text x="180" y={selected === 5 ? 82 : 121} textAnchor="middle" fontSize={size} fontWeight={selected === 4 ? 500 : 900} fontStyle={selected === 1 ? "italic" : "normal"} fill={selected === 4 ? "var(--direction-art-quiet-ink)" : "var(--direction-art-sound-paper)"} stroke="var(--direction-art-sound-border)" strokeWidth={selected === 4 ? 0 : 1.6} paintOrder="stroke" textLength={fitWidth(size, selected === 1 ? 260 : 300)} lengthAdjust="spacingAndGlyphs" transform={selected === 1 ? "rotate(-16 180 120)" : undefined}>{sound}</text>}
  </svg>;
}

export function DirectionExpressionLab({ mode }: { mode: Mode; active?: boolean }) {
  const t = useBilingual("learn.direction.expression");
  const id = useId();
  const [selected, setSelected] = useState(0);
  const [intensity, setIntensity] = useState(65);
  const [reveal, setReveal] = useState(50);
  const [soundText, setSoundText] = useState("");
  const options = OPTIONS[mode];
  const selectedCopy = options[selected] ?? options[0];
  const note = NOTES[mode][selected] ?? NOTES[mode][0];
  let preview: ReactNode;
  if (mode === "color") {
    preview = <div className="direction-color-comparison">
      <DirectionArt label={t("색과 명도 비교 도식", "Color and value comparison")} light={selected} />
      <div className="direction-color-overlay" style={{ clipPath: `inset(0 ${100 - reveal}% 0 0)` }}><DirectionArt light={selected} grayscale /></div>
      <div className="direction-color-divider" style={{ left: `${reveal}%` }} />
      <span className="direction-color-label direction-color-label--left">{t("명도", "Values")}</span><span className="direction-color-label direction-color-label--right">{t("색", "Color")}</span>
    </div>;
  } else if (mode === "emotion") {
    preview = <div className="direction-emotion-art"><EmotionalBackdrop selected={selected} intensity={intensity} /><div className="direction-emotion-character"><DirectionArt mood={2} intensity={45} /></div></div>;
  } else if (mode === "lettering") {
    preview = <div className="direction-sound-scene"><DirectionArt mood={3} light={1} /><SoundArt selected={selected} intensity={intensity} text={soundText} /></div>;
  } else {
    preview = <div className="direction-expression-pair"><figure><DirectionArt mood={4} /><figcaption>{t("기준 얼굴", "Reference face")}</figcaption></figure><figure><DirectionArt mood={selected} intensity={intensity} /><figcaption>{t(...selectedCopy)}</figcaption></figure></div>;
  }
  return <section className="direction-expression-lab" aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>{t(...TITLES[mode])}</h3>
    <OptionTabs label={t(...TITLES[mode])} options={options.map((option) => t(...option))} selected={selected} onSelect={setSelected} />
    <div className="direction-expression-preview" role="tabpanel" aria-label={t(...selectedCopy)}>{preview}</div>
    <label className="direction-expression-slider" htmlFor={`${id}-amount`}>
      <span>{mode === "color" ? t("명도 비교 경계", "Value comparison boundary") : mode === "expression" ? t("표정 강도", "Expression intensity") : t("표현 강도", "Visual intensity")} <output>{mode === "color" ? reveal : intensity}%</output></span>
      <input id={`${id}-amount`} type="range" min="0" max="100" value={mode === "color" ? reveal : intensity} onChange={(event) => mode === "color" ? setReveal(event.currentTarget.valueAsNumber) : setIntensity(event.currentTarget.valueAsNumber)} />
    </label>
    {mode === "lettering" && <label className="direction-expression-input">{t("내 효과음으로 비교", "Try your own sound")}
      <input maxLength={8} value={soundText} onChange={(event) => setSoundText(event.currentTarget.value)} placeholder={t("8자 이내", "Up to 8 characters")} />
    </label>}
    <p className="direction-expression-note" role="status">{t(...note)}</p>
    <button className="direction-reset" type="button" onClick={() => { setSelected(0); setIntensity(65); setReveal(50); setSoundText(""); }}>{t("처음 상태", "Reset example")}</button>
  </section>;
}
