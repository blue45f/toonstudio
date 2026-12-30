import { useId, useMemo, useState } from "react";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { MAX_STORY_PANELS } from "../story-panel-count";
import type { StoryDirection } from "../story-continuation";
import { referenceTargets, type ReferenceEpisode, type ReferenceMethod, type ReferenceSelection } from "./episode-reference";
import { asStoryMotif, motifKey, motifsForDirection, referenceMotifs, type ReferenceMotif } from "./reference-motifs";
import { MotifEvidence, StudioReferenceMotifs } from "./StudioReferenceMotifs";
import { ReferenceCheck } from "./ReferenceCheck";
import { referenceButton, referenceField } from "./reference-styles";
import { referenceTurn } from "./reference-turn";
import { StudioReferenceEvidence } from "./StudioReferenceEvidence";
import { StudioScriptComparison } from "./StudioScriptComparison";
import { readReferenceRhythm, rhythmChoices } from "./reference-rhythm";
import { StudioReferenceRhythm } from "./StudioReferenceRhythm";

export interface ReferenceDestination {
  readonly start: number;
  readonly count: number;
  readonly reserved: ReadonlySet<number>;
  readonly defaultPanels?: number;
  readonly problem: string;
  readonly settingsProblem: string;
  readonly written: readonly number[];
  readonly direction: StoryDirection;
  readonly ko: boolean;
  readonly onPreview: (selection: ReferenceSelection) => void;
  readonly onSuggest?: (idea: string) => void;
}

export function StudioReferencePlan({ episodes, tracked, payoffs, start, count, reserved, defaultPanels, problem, settingsProblem, direction, written, ko, onPreview, onSuggest }:
  ReferenceDestination & { readonly episodes: readonly ReferenceEpisode[]; readonly tracked?: ReferenceMotif; readonly payoffs: readonly ReferenceMotif[] }) {
  const t = useBilingual("StudioEpisodeSequence");
  const manual = defaultPanels !== undefined;
  const [values, setValues] = useState(() => episodes.map(item => item.count ? String(item.count) : ""));
  const [confirmed, setConfirmed] = useState(false);
  const changeCount = (i: number, value: string) => {
    setValues(values.map((n, index) => i === index ? value : n));
    setConfirmed(false);
  };
  const [method, setMethod] = useState<ReferenceMethod>("cycle");
  const [budget, setBudget] = useState("");
  const budgetHint = useId();
  const [inserted, setInserted] = useState(false);
  const [word, setWord] = useState("");
  const [payoffEpisode, setPayoffEpisode] = useState<number>();
  const occupied = new Set([...reserved, ...written]);
  const motifs = useMemo(() => {
    const found = referenceMotifs(episodes);
    if (!tracked) return [...payoffs, ...found];
    const others = found.filter(item => item.word.toLowerCase() !== tracked.word.toLowerCase());
    return tracked.evidence.length ? [tracked, ...payoffs, ...others] : [...payoffs, ...others];
  }, [episodes, tracked, payoffs]);
  const selected = occupied.size < count && word ? motifsForDirection(motifs, direction).find(item => motifKey(item) === word) : undefined;
  if (word && !selected) setWord("");
  const available = selected?.payoff
    ? Array.from({ length: count }, (_, i) => i).filter(i => !occupied.has(i)).map(i => start + i) : [];
  const target = payoffEpisode !== undefined && available.includes(payoffEpisode) ? payoffEpisode : undefined;
  if (payoffEpisode !== undefined && target === undefined) setPayoffEpisode(undefined);
  const motif = selected && asStoryMotif(selected, target);
  const blocked = selected && !motif ? t("복선을 회수할 화를 골라 주세요.", "Choose the episode for the payoff.")
    : selected ? settingsProblem : problem;
  const needsCheck = episodes.some(item => item.check);
  const free = count - reserved.size;
  const max = free * MAX_STORY_PANELS;
  const valid = values.map(value => Number.isSafeInteger(Number(value)) && Number(value) > 0 && Number(value) <= MAX_STORY_PANELS);
  const validBudget = Number.isSafeInteger(Number(budget)) && Number(budget) >= free && Number(budget) <= max;
  const targets = referenceTargets(values.map(Number), count, reserved, method, Number(budget));
  const profiles = useMemo(() => episodes.map(readReferenceRhythm), [episodes]);
  const counts = manual ? Array.from({ length: count }, (_, i) => reserved.has(i) ? 0 : defaultPanels) : targets ?? [];
  const choices = rhythmChoices(profiles, counts);
  const signature = [start, ko, ...counts].join("/");
  const [staging, setStaging] = useState<{
    readonly signature: string; readonly profiles: typeof profiles; readonly marks: NonNullable<ReferenceSelection["rhythm"]>;
  } | null>(null);
  // 분량이나 원고가 바뀌면 전에 고른 지문을 다른 화에 옮기지 않는다.
  const current = staging?.signature === signature && staging.profiles === profiles ? staging : null;
  if (staging && !current) setStaging(null);
  const rhythm = current?.marks;
  const chooseRhythm = <StudioReferenceRhythm choices={choices} start={start} ko={ko} marks={rhythm ?? []}
    onChange={marks => setStaging(marks.some(Boolean) ? { signature, profiles, marks } : null)} />;
  const sameCount = targets?.find(n => n > 0);
  const repeat = method === "cycle" ? values.map(Number) : method === "median" && sameCount ? [sameCount] : undefined;
  const last = episodes.at(-1);
  const turn = last && referenceTurn(last);
  const idea = turn && t(turn.text[0], turn.text[1]);
  const cue = {
    ending: t("마지막 화의 끝맺음에서 떠올린 사건", "An idea inspired by the last ending"),
    speech: t("대사 뒤에 행동을 넣는 사건", "An action to follow dialogue"),
    late: t("뒤쪽에 긴 여백을 두는 사건", "An idea with a late pause"),
    early: t("초반에 긴 여백을 두는 사건", "An idea with an early pause"),
  };
  return <div className="min-w-0 space-y-3">
    <h4 className="font-bold" role="status">{t(`분석한 원고 ${episodes.length}편`, `Analyzed ${episodes.length} episodes`)}</h4>
    <ol className={`divide-y divide-line ${episodes.length > 3 ? "max-h-96 overflow-y-auto" : ""}`}>
      {episodes.map((episode, i) => <li key={i} className="min-w-0 space-y-1 py-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <p className="min-w-0 flex-1 self-center font-bold [overflow-wrap:anywhere]">{i + 1}. {episode.title}</p>
          <label className="max-w-full text-sm font-semibold">
            <span className="sr-only">{t(`${i + 1}번째 원고 `, `Source ${i + 1} `)}</span>
            {t("참고할 컷 수", "Panel count")}
            <input type="number" min={1} max={MAX_STORY_PANELS} step={1} inputMode="numeric"
              aria-invalid={!valid[i]} className={`${referenceField} max-w-28`} value={values[i] ?? ""}
              onChange={event => changeCount(i, event.target.value)} />
          </label>
        </div>
        <StudioReferenceEvidence episode={episode} />
        {episode.comparison && <StudioScriptComparison episode={episode} value={values[i] ?? ""} order={i + 1}
          onCount={value => changeCount(i, value)} />}
        {!valid[i] && <p role="alert">{t(`1~${MAX_STORY_PANELS}컷 사이로 적어 주세요.`, `Enter 1–${MAX_STORY_PANELS} panels.`)}</p>}
      </li>)}
    </ol>
    {!manual && needsCheck && <ReferenceCheck checked={confirmed} onChange={setConfirmed}
      label={episodes.some(item => item.missingPages)
        ? t("빠진 쪽 번호와 감지된 컷 수, 경계를 확인했어요.", "I reviewed the gaps in page numbering, panel counts and borders.")
        : t("추정치와 경계가 불분명한 컷을 확인했어요.", "I reviewed estimated counts and uncertain borders.")} />}
    {tracked && <>
      <p className="text-sm leading-6 [overflow-wrap:anywhere]" role="status">{tracked.evidence.length
        ? t(`원고 ${tracked.evidence.length}편에서 ‘${tracked.word}’ 소품을 찾았어요.`, `Found “${tracked.word}” in ${tracked.evidence.length} episodes.`)
        : t(`‘${tracked.word}’ 소품이 나온 대목을 찾지 못했어요. 표기와 말풍선 인식 결과를 확인해 주세요.`,
          `Couldn't locate “${tracked.word}”. Check spelling or recognized dialogue.`)}</p>
      {tracked.evidence.length > 0 && <>
        <MotifEvidence episodes={episodes} motif={tracked} />
        <p className="text-sm leading-6">{occupied.size < count
          ? t("아래에서 내 소품을 고르면 이름을 넣어 사건을 제안해요.", "Choose your prop below to use its name in new scenes.")
          : t("사건이 비어 있는 회차가 없어요.", "There are no open episodes.")}</p>
      </>}
    </>}
    <StudioReferenceMotifs episodes={episodes} motifs={motifs} occupied={occupied} direction={direction}
      ko={ko} start={start} count={count} selected={selected} onChange={key => { setWord(key); setPayoffEpisode(undefined); }}
      motif={motif} available={available} target={target} onTarget={setPayoffEpisode} />
    {!selected && turn && idea && (onSuggest || inserted) && <div className="space-y-2 border-s-2 border-line-strong ps-3">
      <h5 className="font-semibold">{cue[turn.cue]}</h5>
      <p className="leading-6">{idea}</p>
      {onSuggest
        ? <button type="button" className={referenceButton} onClick={() => {
          onSuggest(idea);
          setInserted(true);
        }}>{t(`${start}화의 빈 사건에 넣기`, `Use in the empty event for episode ${start}`)}</button>
        : <p role="status">{t("회차별 사건에서 바로 고칠 수 있어요.", "Edit it in Events by episode.")}</p>}
    </div>}
    {manual ? <><p role="status">{t("직접 정한 한 화 기본 컷 수를 유지해요. 분석한 분량을 쓰려면 기본 컷 수를 비워 주세요.",
      "Keeping your default panel count. Clear it to use the reference counts.")}</p>
      {chooseRhythm}
      {(selected || rhythm) && <button type="button" className={referenceButton} disabled={Boolean(blocked)}
        onClick={() => onPreview({ motif, rhythm })}>
        {selected ? t(`이 소재로 ${count}편 미리보기`, `Preview ${count} episodes with this motif`)
          : t(`연출 지문으로 ${count}편 미리보기`, `Preview ${count} episodes with staging`)}
      </button>}
    </>
      : !count || !free ? <p>{count
        ? t("모든 회차에 저장한 기획이 있어요. 새로 짜는 화에만 분량을 적용해요.", "All episodes use saved plans. Only new drafts can use these counts.")
        : t("미리 짤 회차 수를 먼저 정해 주세요.", "Choose the number of upcoming episodes first.")}</p>
        : <fieldset className="min-w-0 space-y-2 border-t border-line pt-2">
          <legend className="font-semibold">{t(`새로 짤 ${free}편 분량 맞추기`, `Set the pace for ${free} new drafts`)}</legend>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={referenceButton} aria-pressed={method === "cycle"}
              onClick={() => setMethod("cycle")}>{t("분량 순서대로 반복", "Repeat in order")}</button>
            {episodes.length > 1 && <button type="button" className={referenceButton} aria-pressed={method === "median"}
              onClick={() => setMethod("median")}>{t("가운데 값으로 통일", "Use the median")}</button>}
            <button type="button" className={referenceButton} aria-pressed={method === "budget"}
              onClick={() => setMethod("budget")}>{t("총 컷 수 나누기", "Divide a total")}</button>
          </div>
          {method === "budget" && <div>
            <label className="block font-semibold">{t("새 대본에 쓸 총 컷 수", "Total panels for new drafts")}
            <input type="number" className={referenceField} inputMode="numeric" min={free} max={max} step={1}
              value={budget} onChange={event => setBudget(event.target.value)} aria-invalid={!validBudget} aria-describedby={budgetHint} />
            </label>
            <span id={budgetHint} className="block pt-1 text-sm font-normal">{t(`${free}~${max}컷을 분석한 분량에 비례해 나눠요. 저장한 기획은 제외해요.`,
              `Split ${free}–${max} panels in proportion to the references. Existing plans are excluded.`)}</span>
          </div>}
          {targets && <div className="space-y-1">
            <p aria-live="polite" className="font-semibold">{t(`새 대본 합계 ${targets.reduce((a, b) => a + b, 0)}컷`,
              `New drafts · ${targets.reduce((a, b) => a + b, 0)} panels`)}</p>
            <ol className="flex max-h-36 flex-wrap gap-x-4 gap-y-1 overflow-y-auto py-1 tabular-nums" aria-label={t("회차별 분량 제안", "Proposed panel counts")}>
              {targets.map((target, i) => <li key={i}>{target
                ? t(`${start + i}화 ${target}컷`, `Ep. ${start + i} · ${target} panels`)
                : t(`${start + i}화 기획 유지`, `Ep. ${start + i} · Keep plan`)}</li>)}
            </ol>
          </div>}
          {chooseRhythm}
          {blocked && <p>{blocked}</p>}
          <button type="button" className={buttonClass({ className: "min-h-11 h-auto whitespace-normal py-2" })}
            disabled={!targets || Boolean(blocked) || (needsCheck && !confirmed)}
            onClick={() => { if (targets && !blocked && (!needsCheck || confirmed)) onPreview({ targets, repeat, motif, rhythm }); }}>
            {selected ? t(`이 소재와 분량으로 ${count}편 미리보기`, `Preview ${count} episodes with this motif and pace`)
              : t(`이 분량으로 ${count}편 미리보기`, `Preview ${count} episodes at this pace`)}
          </button>
        </fieldset>}
  </div>;
}
