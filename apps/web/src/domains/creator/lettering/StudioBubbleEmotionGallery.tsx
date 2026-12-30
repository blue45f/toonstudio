/** 여섯 가지 감정의 말풍선을 내 대사로 보고, 마음에 드는 것을 보이는 그대로 캔버스에 넣는다. */
import { PenLine, Plus } from "lucide-react";
import { useEffect, useId, useState, type ReactElement } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { planEmotionBalloon } from "./studio-emotion-gallery-balloon";
import { StudioShapedBalloonPreview } from "./StudioShapedBalloonPreview";

import type { SpeechEmotionKind } from "../ai/studio-ai-emotion-bubble-matcher";
import type { StudioShapedBalloon } from "./studio-shaped-balloon";

import "./studio-emotion-balloon.css";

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
  const settled = planned?.text === text && planned.strength === strength;
  const description = useId();
  return (
    <li aria-busy={!settled} className="min-w-0" title={bt(...card.look)}>
      <div className="emotion-balloon-preview">
        {balloon ? <StudioShapedBalloonPreview balloon={balloon} label={formatI18nTemplate(bt("{name} 말풍선 미리보기", "{name} balloon preview"), { name })} />
          : settled && <span role="status">{bt("강도를 바꿔 보세요.", "Try another strength.")}</span>}
      </div>
      <p id={description} className="sr-only">{bt(...card.look)}</p>
      {onInsertBalloon ? (
        <button type="button" disabled={!settled || !balloon} onClick={() => { if (settled && balloon) onInsertBalloon(balloon); }}
          aria-label={formatI18nTemplate(bt("{name} 말풍선 넣기", "Add the {name} balloon"), { name })}
          aria-describedby={description}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-panel px-1 font-semibold text-fg hover:bg-raised disabled:opacity-60">
          <Plus size={15} className="shrink-0 text-accent" aria-hidden />
          <span>{name}</span>
        </button>
      ) : <p className="py-1 text-center font-semibold">{name}</p>}
    </li>
  );
}

export function StudioBubbleEmotionGallery({ onInsertBalloon, controls }: {
  /** 보이는 말풍선을 열린 원고에 넣는다. 원고가 열려 있지 않으면 주지 않는다. */
  readonly onInsertBalloon?: ((balloon: StudioShapedBalloon) => void) | undefined;
  readonly controls?: {
    readonly line: string;
    readonly setLine: (value: string) => void;
    readonly strength: number;
    readonly setStrength: (value: number) => void;
  };
}): ReactElement {
  const bt = useBilingual("studio.emotionBalloon");
  const [localLine, setLocalLine] = useState("");
  const [localStrength, setLocalStrength] = useState(80);
  const { line, setLine, strength, setStrength } = controls ?? {
    line: localLine, setLine: setLocalLine, strength: localStrength, setStrength: setLocalStrength,
  };
  const dialogue = line.trim();
  const draftId = useId();
  const strengthId = useId();
  return (
    <section aria-label={bt("감정 말풍선 갤러리", "Mood balloon gallery")} className="emotion-balloon-gallery">
      <div>
        <label htmlFor={draftId} className="mb-1 flex items-center gap-1.5 font-semibold">
          <PenLine size={14} className="text-accent" aria-hidden />
          {bt("내 대사로 미리보기", "Preview with your line")}
        </label>
        <textarea id={draftId} value={line} onChange={(event) => setLine(event.currentTarget.value)} rows={1} maxLength={120}
          placeholder={bt("예: 절대 안 돼!!!", "e.g. No way!!!")}
          className="w-full resize-y rounded-lg border border-line bg-panel px-2 py-2.5 text-base text-fg" />
        {!dialogue && <p className="text-fg-2">{bt("아직 대사가 없어요. 예시로 보여 드려요.", "Showing sample lines until you type.")}</p>}
        <div className="emotion-balloon-range">
          <label htmlFor={strengthId}>{bt("감정 강도", "Mood strength")}</label>
          <input id={strengthId} type="range" min={0} max={100} value={strength} aria-valuetext={`${strength}%`}
            onChange={(event) => setStrength(event.currentTarget.valueAsNumber)} />
          <span aria-hidden="true">{strength}%</span>
        </div>
      </div>
      <ul className="grid grid-cols-2 gap-2">
        {EMOTION_CARDS.map((card) => (
          <EmotionBalloonCard key={card.emotion} card={card} text={dialogue || bt(...card.sample)} strength={strength / 100} onInsertBalloon={onInsertBalloon} />
        ))}
      </ul>
    </section>
  );
}
