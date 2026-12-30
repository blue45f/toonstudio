import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { storyRhythmLine, type StoryRhythm } from "../story-rhythm";
import type { RhythmChoice } from "./reference-rhythm";
import { referenceButton, referenceField } from "./reference-styles";

interface Props {
  readonly choices: readonly (readonly RhythmChoice[])[];
  readonly start: number;
  readonly ko: boolean;
  readonly marks: readonly (StoryRhythm | undefined)[];
  readonly onChange: (marks: readonly (StoryRhythm | undefined)[]) => void;
}

export function StudioReferenceRhythm({ choices, start, ko, marks, onChange }: Props) {
  const t = useBilingual("StudioEpisodeSequence");
  const available = choices.filter(items => items.length).length;
  if (!available) return null;
  const count = marks.filter(Boolean).length;
  const scenes = ["", t("첫 장면", "Opening"), t("가운데 장면", "Middle"), t("마지막 장면", "Closing")];
  const kinds = {
    pause: t("여백", "Pause"), vertical: t("긴 컷", "Tall panel"),
    exchange: t("대사 뒤 반응", "Reaction"), silent: t("말 없는 동작", "Silent action"),
  };
  function evidence(item: RhythmChoice) {
    const { first, last, pixels, baseline, kind } = item;
    if (kind === "pause") return t(`${first}컷 앞 여백 ${pixels}px · 다른 여백 중앙값 ${baseline}px`,
      `${pixels}px before panel ${first} · median of other gaps ${baseline}px`);
    if (kind === "vertical") return t(`${first}컷 높이 ${pixels}px · 다른 컷 중앙값 ${baseline}px`,
      `Panel ${first} height ${pixels}px · median of other heights ${baseline}px`);
    return kind === "exchange"
      ? t(`${first}~${last}컷에 대사가 이어져요.`, `Dialogue continues across panels ${first}–${last}.`)
      : t(`${first}~${last}컷에 대사 표기가 없어요.`, `No dialogue marked in panels ${first}–${last}.`);
  }
  return <details className="min-w-0 border-y border-line py-1">
    <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">
      {t(`원고 호흡을 연출 지문으로 · ${count}편 선택`, `Staging from panel rhythm · ${count} selected`)}
    </summary>
    <p className="text-sm leading-6 text-fg-2">{t(
      "원고의 앞·가운데·뒤에서 찾은 흐름을 새 대본의 세 장면에 맞춰요. 고른 화에만 지문 한 줄을 더해요. 불러온 기획과 1~2컷짜리 대본은 건너뛰어요.",
      "Match the source’s opening, middle or ending to a new scene. Add one line only to selected drafts. Skip existing plans and drafts under three panels.")}</p>
    <div className="flex flex-wrap gap-2 py-2">
      <button type="button" className={referenceButton} onClick={() => onChange(choices.map(items => items[0]?.mark))}>
        {t(`${available}편에 추천 지문 선택`, `Select suggested lines for ${available} episodes`)}
      </button>
      <button type="button" className={referenceButton} disabled={!count} onClick={() => onChange([])}>
        {t("지문 선택 해제", "Clear staging")}
      </button>
    </div>
    <ol className="max-h-80 min-w-0 divide-y divide-line overflow-y-auto" aria-label={t("회차별 연출 지문", "Staging by episode")}>
      {choices.map((items, i) => {
        const selected = marks[i];
        const item = items.find(choice => choice.kind === selected?.kind) ?? items[0];
        if (!item) return null;
        const n = start + i;
        return <li key={n} className="min-w-0 space-y-1 py-3 leading-6">
          <label className="block font-semibold">
            {t(`${n}화 연출 지문`, `Episode ${n} staging`)}
            <select className={referenceField} value={selected?.kind ?? ""} onChange={event => {
              const mark = items.find(option => option.kind === event.target.value)?.mark;
              onChange(choices.map((_, index) => index === i ? mark : marks[index]));
            }}>
              <option value="">{t("넣지 않기", "No added line")}</option>
              {items.map(option => <option key={option.kind} value={option.kind}>
                {scenes[option.scene]} · {kinds[option.kind]}
              </option>)}
            </select>
          </label>
          <p className="text-sm text-fg-2">{t(`원고 ${item.source + 1} · `, `Source ${item.source + 1} · `)}{evidence(item)}</p>
          <p>{selected ? t("넣을 지문", "Selected") : t("추천", "Suggestion")} · {scenes[item.scene]}</p>
          <p className="border-s-2 border-line-strong ps-3">{storyRhythmLine(item.mark, ko)}</p>
        </li>;
      })}
    </ol>
  </details>;
}
