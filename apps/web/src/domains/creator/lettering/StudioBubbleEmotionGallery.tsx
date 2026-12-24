/** 여섯 가지 감정의 말풍선을 내 대사로 보고, 마음에 드는 것을 보이는 그대로 캔버스에 넣는다. */
import { PenLine, Plus } from "lucide-react";
import { useEffect, useState, type ReactElement } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { planEmotionBalloon } from "./studio-emotion-gallery-balloon";
import { StudioShapedBalloonPreview } from "./StudioShapedBalloonPreview";

import type { SpeechEmotionKind } from "../ai/studio-ai-emotion-bubble-matcher";
import type { StudioShapedBalloon } from "./studio-shaped-balloon";

type Copy = readonly [ko: string, en: string];

interface EmotionCard {
  readonly emotion: SpeechEmotionKind;
  readonly name: Copy;
  /** 내 대사를 쓰기 전에 넣어 보여 줄 대사. */
  readonly sample: Copy;
  readonly look: Copy;
  readonly stroke: string;
}

const EMOTION_CARDS: readonly EmotionCard[] = [
  { emotion: "rage-shout", name: ["분노", "Rage"], sample: ["그만해!!!", "STOP IT!!!"], look: ["가시 돋친 굵은 선과 번개 꼬리, 큰 글자", "Thick spiky outline, lightning tail, big type"], stroke: "#e5484d" },
  { emotion: "shock-gasp", name: ["놀람", "Shock"], sample: ["뭐어?!", "WHAT?!"], look: ["출렁이는 선에 조금 큰 글자", "Rippling outline, slightly bigger type"], stroke: "#f76b15" },
  { emotion: "whisper-secret", name: ["속삭임", "Whisper"], sample: ["쉿, 조용히~", "Shh, quietly~"], look: ["가는 선에 작은 글자", "Thin outline, small type"], stroke: "#8e8e93" },
  { emotion: "thought-monologue", name: ["생각", "Thought"], sample: ["이건 말하면 안 돼…", "I shouldn't say this…"], look: ["몽글한 모양에 구름 방울 꼬리", "Soft blob with a puffy tail"], stroke: "#5b7fa6" },
  { emotion: "romance-blush", name: ["설렘", "Romance"], sample: ["저, 좋아해요…", "I… like you…"], look: ["살짝 기울어 부푼 둥근 선", "Round outline, gently swollen to one side"], stroke: "#e93d82" },
  { emotion: "neutral-calm", name: ["중립", "Neutral"], sample: ["오늘 날씨가 좋네요.", "Nice weather today."], look: ["어떤 대사에도 어울리는 타원", "Plain oval that fits any line"], stroke: "#3f3f46" },
];

function EmotionBalloonCard({ card, text, strength, onInsertBalloon }: {
  readonly card: EmotionCard; readonly text: string; readonly strength: number; readonly onInsertBalloon?: ((balloon: StudioShapedBalloon) => void) | undefined;
}): ReactElement {
  const bt = useBilingual("studio.emotionBalloon");
  const [planned, setPlanned] = useState<{ readonly text: string; readonly strength: number; readonly balloon: StudioShapedBalloon | null } | null>(null);
  const { emotion, stroke } = card;
  useEffect(() => {
    let isCurrent = true;
    const settle = (balloon: StudioShapedBalloon | null) => { if (isCurrent) setPlanned({ text, strength, balloon }); };
    planEmotionBalloon({ emotion, stroke, text, strength }).then(settle, () => settle(null));
    return () => { isCurrent = false; };
  }, [emotion, stroke, text, strength]);
  const name = bt(...card.name);
  const balloon = planned?.balloon ?? null;
  // 대사나 강도를 바꾼 뒤 새로 그리기 전에 누르면 앞의 모양이 들어간다.
  const isReady = balloon !== null && planned?.text === text && planned.strength === strength;
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-card/60 p-2">
      <div className="grid h-28 place-items-center">
        {balloon ? <StudioShapedBalloonPreview balloon={balloon} label={formatI18nTemplate(bt("{name} 말풍선 미리보기", "{name} balloon preview"), { name })} className="h-full max-h-28 w-full" /> : null}
      </div>
      <p className="text-xs font-semibold text-fg-2">{name}</p>
      <p className="flex-1 text-xs leading-relaxed text-fg-3">{bt(...card.look)}</p>
      {onInsertBalloon ? (
        <button type="button" disabled={!isReady} onClick={() => { if (balloon) onInsertBalloon(balloon); }}
          aria-label={formatI18nTemplate(bt("{name} 말풍선 넣기", "Add the {name} balloon"), { name })}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:opacity-50">
          <Plus size={14} aria-hidden />
          {bt("넣기", "Add")}
        </button>
      ) : null}
    </li>
  );
}

export function StudioBubbleEmotionGallery({ onInsertBalloon }: {
  /** 보이는 말풍선을 열린 원고에 넣는다. 원고가 열려 있지 않으면 주지 않는다. */
  readonly onInsertBalloon?: ((balloon: StudioShapedBalloon) => void) | undefined;
}): ReactElement {
  const bt = useBilingual("studio.emotionBalloon");
  const [draft, setDraft] = useState("");
  const [strength, setStrength] = useState(80);
  const line = draft.trim();
  return (
    <section aria-label={bt("감정 말풍선 갤러리", "Mood balloon gallery")} className="space-y-3">
      <div className="space-y-2 rounded-xl border border-line/60 bg-panel/70 p-2">
        <label htmlFor="studio-emotion-gallery-line" className="flex items-center gap-1.5 text-xs font-semibold text-fg-2">
          <PenLine size={14} className="text-accent" aria-hidden />
          {bt("내 대사로 미리보기", "Preview with your line")}
        </label>
        <textarea id="studio-emotion-gallery-line" value={draft} onChange={(event) => setDraft(event.target.value)} rows={2} maxLength={120}
          placeholder={bt("예: 절대 안 돼!!!", "e.g. No way!!!")}
          className="w-full resize-none rounded-lg border border-line bg-card px-2.5 py-2 text-xs text-fg outline-none placeholder:text-fg-3/80 focus:border-accent" />
        {line ? null : <p className="text-xs text-fg-3">{bt("아직 대사가 없어요. 지금은 본보기 대사로 보여 드려요.", "No line yet, so you're seeing sample lines.")}</p>}
        <div className="grid grid-cols-[6rem_1fr_3rem] items-center gap-2">
          <label htmlFor="studio-emotion-gallery-strength" className="text-xs font-medium text-fg-2">{bt("감정 강도", "Mood strength")}</label>
          <input id="studio-emotion-gallery-strength" type="range" min={0} max={100} value={strength} aria-valuetext={`${strength}%`}
            onChange={(event) => setStrength(Number(event.target.value))} className="w-full accent-accent" />
          <span className="text-right text-xs font-semibold tabular-nums text-fg-3">{strength}%</span>
        </div>
      </div>
      <ul className="grid grid-cols-2 gap-2">
        {EMOTION_CARDS.map((card) => (
          <EmotionBalloonCard key={card.emotion} card={card} text={line || bt(...card.sample)} strength={strength / 100} onInsertBalloon={onInsertBalloon} />
        ))}
      </ul>
    </section>
  );
}
