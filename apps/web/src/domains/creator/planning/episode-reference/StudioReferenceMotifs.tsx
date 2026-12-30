import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StoryDirection } from "../story-continuation";
import { placeStoryThread } from "../story-subplots";
import { selectedStoryThread, type StoryMotif } from "../story-prop-thread";
import type { ReferenceEpisode } from "./episode-reference";
import { motifKey, motifsForDirection, type ReferenceMotif } from "./reference-motifs";
import { referenceField } from "./reference-styles";

interface Props {
  readonly episodes: readonly ReferenceEpisode[];
  readonly motifs: readonly ReferenceMotif[];
  readonly occupied: ReadonlySet<number>;
  readonly direction: StoryDirection;
  readonly ko: boolean;
  readonly start: number;
  readonly count: number;
  readonly selected?: ReferenceMotif;
  readonly motif?: StoryMotif;
  readonly available: readonly number[];
  readonly target?: number;
  readonly onTarget: (episode: number | undefined) => void;
  readonly onChange: (word: string) => void;
}

export function StudioReferenceMotifs({ episodes, motifs, occupied, direction, ko, start, count, selected, onChange,
  motif, available, target, onTarget }: Props) {
  const t = useBilingual("StudioEpisodeSequence");
  if (!motifs.length || !count || occupied.size >= count) return null;
  const matches = motifsForDirection(motifs, direction);
  const story = motif && selectedStoryThread(motif, direction, ko);
  const anchors = story && placeStoryThread(story, count, occupied, target === undefined ? undefined : target - start);
  const labels = {
    clue: t("단서 추적", "Follow a clue"), relationship: t("마음의 변화", "A change of heart"), reversal: t("반전", "Twist"),
  };
  const alternatives = (["clue", "relationship", "reversal"] as const).flatMap(key => {
    if (key === direction) return [];
    const words = motifsForDirection(motifs, key).filter(item => !item.personal && !item.payoff).slice(0, 3).map(item => item.word);
    return words.length ? [`${labels[key]} · ${words.join(", ")}`] : [];
  });
  return <div className="min-w-0 space-y-2 border-s-2 border-line-strong ps-3">
    {matches.length > 0 && <label className="block font-semibold">{t("빈 회차에 이어 쓸 소재", "Motif for open episodes")}
      <select value={selected ? motifKey(selected) : ""} className={referenceField} onChange={event => onChange(event.target.value)}>
        <option value="">{t("직접 고르지 않기", "No selected motif")}</option>
        {matches.map(item => {
          const { word, evidence, personal, payoff } = item;
          return <option value={motifKey(item)} key={motifKey(item)}>
            {payoff ? t(`${word} · 미회수 후보`, `${word} · Possible loose end`)
              : personal ? t(`${word} · 내 소품 · 원고 ${evidence.length}편`, `${word} · My prop · ${evidence.length} episodes`)
                : t(`${word} · 원고 ${evidence.length}편에서 발견`, `${word} · Found in ${evidence.length} episodes`)}
          </option>;
        })}
      </select>
    </label>}
    {!selected && matches.some(item => item.payoff) && <p className="text-sm leading-6">
      {t("미회수 후보를 고르면 어느 화에서 답을 보여 줄지 정할 수 있어요.",
        "Choose a possible loose end to decide when to reveal the answer.")}
    </p>}
    {selected?.payoff && <>
      <p className="text-sm leading-6">{t("대본에서 답을 찾지 못한 단어예요. 첫 단서와 최근 단서를 확인한 뒤 빈 화를 골라 주세요.",
        "No clear answer was found in this script. Review the first and latest clues and choose an open episode.")}</p>
      <MotifEvidence episodes={episodes} motif={selected} />
      <label className="block font-semibold">{t("복선을 회수할 화", "Payoff episode")}
        <select className={referenceField} value={target ?? ""}
          onChange={event => onTarget(event.target.value ? Number(event.target.value) : undefined)}>
          <option value="">{t("빈 화 선택", "Select an open episode")}</option>
          {available.map(n => <option key={n} value={n}>{t(`${n}화`, `Ep. ${n}`)}</option>)}
        </select>
      </label>
    </>}
    {selected && anchors && <>
      <p className="text-sm leading-6 [overflow-wrap:anywhere]">{t(`‘${selected.word}’ 소재로 ‘${labels[direction]}’ 전개를 제안해요. 직접 쓴 사건과 선택한 기획은 그대로 둬요.`,
        `A “${labels[direction]}” idea inspired by “${selected.word}”. Your events and selected plans stay in place.`)}</p>
      {!selected.personal && !selected.payoff && <MotifEvidence episodes={episodes} motif={selected} />}
      <ol className="space-y-2 leading-6 [overflow-wrap:anywhere]" aria-label={t("소재별 사건 미리보기", "Suggested story beats")}>
        {[...anchors].map(([index, turn]) => <li key={index}>
          <strong>{t(`${start + index}화`, `Ep. ${start + index}`)}</strong>
          {start + index === target && t(" · 회수", " · Payoff")} · {turn[1]}
        </li>)}
      </ol>
    </>}
    {!selected && alternatives.length > 0 && <p className="text-sm leading-6 text-fg-2">
      {t("위에서 전개 방향을 바꾸면 이런 소재도 쓸 수 있어요.", "Change the direction above to try these motifs.")} {alternatives.join(" / ")}
    </p>}
  </div>;
}

export function MotifEvidence({ episodes, motif }: Pick<Props, "episodes"> & { readonly motif: ReferenceMotif }) {
  const t = useBilingual("StudioEpisodeSequence");
  return <details>
    <summary className="min-h-11 cursor-pointer py-3 font-semibold leading-5">{motif.payoff
      ? t("복선을 찾은 회차와 컷", "Where this clue appeared")
      : motif.personal ? t("내 소품이 나온 회차와 컷", "Where my prop appeared")
        : t("소재가 나온 회차와 컷", "Where this motif appeared")}</summary>
    <ol className="max-h-60 space-y-1 overflow-y-auto text-sm leading-6 [overflow-wrap:anywhere]">
      {motif.evidence.map(({ source, panels, episodeNumber }) => <li key={source}>
        {episodeNumber !== undefined ? t(`${episodeNumber}화`, `Ep. ${episodeNumber}`)
          : motif.payoff ? (episodes.length === 1 ? t("현재 대본", "Current script")
            : t(`원고 ${source + 1}`, `Source ${source + 1}`)) : `${source + 1}. ${episodes[source]?.title ?? ""}`}
        <span> · {panels.length ? t(`${panels.join(", ")}컷`, `Panel numbers ${panels.join(", ")}`)
          : t("컷 번호 없음", "No panel numbers")}</span>
      </li>)}
    </ol>
  </details>;
}
