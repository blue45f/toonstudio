import { Suspense, useMemo, useRef, useState } from "react";
import type { SeasonPlan } from "@toonstudio/contracts/production";
import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { StudioSurfaceErrorBoundary } from "../workspace/StudioSurfaceErrorBoundary";
import type { ReferenceSelection } from "./episode-reference/episode-reference";
import { useStoryStyleAuth } from "./story-beats/use-story-style-auth";
import { readLastStoryScene, storyEnding, suggestStoryDirection, type EpisodeSequenceDraft, type StoryContinuationSource, type StoryDirection } from "./story-continuation";
import {
  draftEpisodeSequence, editSequenceEntry, extendEpisodeSequence, formatSequencePanels, replaceSequenceEvent, reviewedEpisodes, sequenceEntryIssue, sequenceEvents, sequencePanelPreview,
  type SequenceEntry,
} from "./story-episode-sequence";
import { MAX_STORY_PANELS } from "./story-panel-count";
import { MAX_STORY_CHAPTERS, MAX_STORY_SCRIPT_CHARS } from "./story-adaptation";
import { interruptedSequence, sequenceScope, useDraftRecovery, type EpisodeSequenceReview } from "./story-sequence-recovery";
import { readPlannedScripts } from "./studio-episode-continuation";
import type { EpisodePlanWithSynopsis } from "./studio-episode-synopsis";
import { StudioDraftCollection } from "./StudioDraftCollection";
import { StudioEpisodeAlternative } from "./StudioEpisodeAlternative";
import { StudioSequenceLength } from "./StudioSequenceLength";
import { StudioSequenceOutline } from "./StudioSequenceOutline";
import { StudioSequenceTargets } from "./StudioSequenceTargets";
import { StudioStoryPanelCount } from "./StudioStoryPanelCount";

const Reference = lazyRetry(() => import("./episode-reference/StudioEpisodeReference").then(m => ({ default: m.StudioEpisodeReference })), "StudioEpisodeReference");

const field = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-line-strong bg-panel px-3 py-2 text-base font-normal text-fg focus-visible:outline-2 focus-visible:outline-accent sm:text-sm";
const action = "min-h-11 h-auto whitespace-normal py-2";
const choice = buttonClass({ variant: "outline", className: `${action} min-w-11 aria-pressed:bg-accent-soft aria-pressed:border-accent aria-pressed:font-bold` });
const quiet = buttonClass({ variant: "quiet", className: action });

type PlanChoice = ReturnType<typeof readPlannedScripts>[number];
interface Props {
  readonly source: StoryContinuationSource;
  readonly sourceId: string;
  readonly projectId: string;
  readonly available: number;
  readonly throughEpisode?: number;
  readonly canAppend: boolean;
  readonly season?: {
    readonly saveCurrent: boolean;
    readonly original: EpisodePlanWithSynopsis;
    readonly season: SeasonPlan;
    readonly plans: readonly EpisodePlanWithSynopsis[];
  };
  readonly onCreate: (drafts: readonly EpisodeSequenceDraft[]) => boolean;
  readonly onCancel: () => void;
}

function reveal(element: HTMLElement | null) {
  element?.focus({ preventScroll: true });
  element?.scrollIntoView?.({ block: "nearest" });
}

function PlanPicker({ groups, selected, onSelect }: {
  groups: ReadonlyMap<number, readonly PlanChoice[]>;
  selected: ReadonlyMap<number, string>;
  onSelect: (choices: ReadonlyMap<number, string>) => void;
}) {
  const t = useBilingual("StudioEpisodeSequence");
  const status = {
    draft: t("초안", "Draft"), review: t("검토 중", "In review"), approved: t("승인", "Approved"),
    locked: t("확정", "Locked"), archived: t("보관", "Archived"), superseded: t("이전 기획", "Superseded"),
  };
  const singles = [...groups].flatMap(([number, choices]) =>
    choices.length === 1 && choices[0] ? [[number, choices[0].plan.episodeId] as const] : []);
  return <fieldset className="min-w-0 space-y-2 border-s-2 border-line-strong ps-3">
    <legend className="font-bold">{t("저장한 기획에서 가져오기", "Use saved episode plans")}</legend>
    <p className="text-xs leading-5 text-fg-2">{t("고른 기획은 원문과 목표 컷 수를 가져와요. 고르지 않은 화는 새로 짜요.",
      "Import selected scripts and targets. Other episodes get new drafts.")}</p>
    {singles.length > 0 && <button type="button" className={choice} onClick={() => onSelect(new Map([...selected, ...singles]))}>
      {t("기획이 하나인 회차 모두 선택", "Select all unambiguous plans")}
    </button>}
    <div role="group" aria-label={t("가져올 회차", "Episodes to import")}
      className={`space-y-2 p-1 ${groups.size > 5 ? "max-h-96 overflow-y-auto" : ""}`}>
      {[...groups].map(([number, choices]) => {
        const current = choices.find(choice => choice.plan.episodeId === selected.get(number));
        return <div key={number}>
          <label className="block font-semibold">{t(`${number}화 기획`, `Episode ${number} plan`)}
            <select className={field} value={current?.plan.episodeId ?? ""} onChange={event => {
              const next = new Map(selected);
              if (event.target.value) next.set(number, event.target.value);
              else next.delete(number);
              onSelect(next);
            }}>
              <option value="">{t("새로 짜기", "New draft")}</option>
              {choices.map(({ plan, script }, i) => <option key={plan.episodeId} value={plan.episodeId}>
                {i + 1}. {status[plan.status]} · {script.title}
              </option>)}
            </select>
          </label>
          {current && <details key={current.plan.episodeId} className="min-w-0">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold leading-5 text-fg-2">
              {current.script.targetCutCount
                ? t(`${number}화 대본 확인 · 목표 ${current.script.targetCutCount}컷`, `View episode ${number} · ${current.script.targetCutCount} panels`)
                : t(`${number}화 대본 확인`, `View episode ${number}`)}
            </summary>
            <p className="whitespace-pre-wrap pb-3 text-sm leading-6 text-fg">{current.script.body}</p>
          </details>}
        </div>;
      })}
    </div>
  </fieldset>;
}

export function StudioEpisodeSequence({ source, sourceId, projectId, available, throughEpisode, canAppend, season, onCancel, onCreate }: Props) {
  const t = useBilingual("StudioEpisodeSequence");
  const ko = useI18n(state => state.lang).startsWith("ko");
  const account = useStoryStyleAuth();
  const [owner] = useState(account);
  const currentOwner = () => owner.actorId === getAuthUserId() && owner.authRevision === getAuthSessionRevision();
  const [scope] = useState(() => sequenceScope(projectId, sourceId, Boolean(season)));
  const [resumed, setResumed] = useState(() => interruptedSequence(scope));
  const [inputStart, setInputStart] = useState(resumed?.inputStart ?? source.number);
  // 시즌과 내 대본의 마지막 번호가 다를 수 있다. 복구 중인 편수와 선택은 우선 보존한다.
  const [planEnd] = useState(() => resumed || season ? undefined : throughEpisode);
  const [quantity, setQuantity] = useState(() => resumed?.quantity
    ?? String(Math.min(available, planEnd === undefined ? 3 : planEnd - source.number + 1)));
  const [panels, setPanels] = useState(resumed?.panels ?? "");
  const [direction, setDirection] = useState<StoryDirection>(() => resumed?.direction ?? suggestStoryDirection(source));
  const [lead, setLead] = useState(resumed?.lead ?? "");
  const [events, setEvents] = useState(resumed?.events ?? "");
  const [finale, setFinale] = useState(resumed?.finale ?? "");
  const [selected, setSelected] = useState<ReadonlyMap<number, string>>(() => resumed?.selected ?? new Map());
  const [review, setReview] = useState<EpisodeSequenceReview | null>(resumed?.review ?? null);
  const [comparison, setComparison] = useState<SequenceEntry | null>(null);
  const [targetSource, setTargetSource] = useState<readonly SequenceEntry[] | null>(null);
  const [index, setIndex] = useState(resumed?.index ?? 0);
  const editor = useRef<HTMLHeadingElement>(null);
  const hasInput = Boolean(lead || events || finale || panels || selected.size);
  const [error, setError] = useState("");
  const [discard, setDiscard] = useState<"close" | "restart" | "tail" | null>(null);
  const shifted = hasInput && inputStart !== source.number;
  const noteInput = () => {
    if (!hasInput) setInputStart(source.number);
    setDiscard(null);
    setError("");
  };
  const clearDraft = useDraftRecovery({ scope, inputStart, quantity, panels, direction, lead, events, finale, selected, review, index },
    currentOwner() && Boolean(review?.edited || hasInput));
  const count = Number(quantity);
  const countOk = Number.isSafeInteger(count) && count >= 1 && count <= available;
  const panelsOk = !panels || (Number.isSafeInteger(Number(panels)) && Number(panels) > 0 && Number(panels) <= MAX_STORY_PANELS);
  const ending = useMemo(() => storyEnding(source, true), [source]);
  const speaker = useMemo(() => readLastStoryScene(source.body).speaker, [source.body]);
  const last = source.number + count - 1;
  const snapshot = useMemo(() => JSON.stringify([projectId, source, ko, season]), [projectId, source, ko, season]);
  const [referenceFor, setReferenceFor] = useState<string | null>(null);
  const reading = referenceFor === snapshot;
  if (referenceFor && !reading) setReferenceFor(null);
  const stale = Boolean(review && (review.snapshot !== snapshot || !countOk));
  // 다른 탭에서 후보가 바뀌어도 설정으로 돌아오면 새 목록을 읽는다.
  const pickingPlans = !season && !review;
  const candidates = useMemo(() => pickingPlans ? readPlannedScripts(projectId, source.number, ko, available) : [],
    [pickingPlans, projectId, source.number, ko, available]);
  const groups = useMemo(() => {
    const map = new Map<number, PlanChoice[]>();
    if (countOk) for (const item of candidates) {
      const n = item.plan.episodeNumber;
      if (n <= last) map.set(n, [...(map.get(n) ?? []), item]);
    }
    return map;
  }, [candidates, countOk, last]);
  const missing = countOk ? [...selected].find(([n, id]) => n <= last && !groups.get(n)?.some(item => item.plan.episodeId === id)) : undefined;
  const originals = [...groups].flatMap(([n, choices]) => choices.filter(c => selected.get(n) === c.plan.episodeId));
  const ideas = sequenceEvents(events);
  const conflict = originals.find(({ plan }) => ideas[plan.episodeNumber - source.number] || (plan.episodeNumber === last && finale.trim()));
  const settingsProblem = !available ? t("이 작품의 대본 목록이 가득 찼어요. 쓰던 내용을 복사해 두세요.", "The chapter list is full. Copy your draft before closing.")
    : !countOk ? t(`1~${available} 사이의 회차 수를 입력해 주세요.`, `Enter a whole number from 1 to ${available}.`)
    : shifted ? t(`입력할 때는 ${inputStart}화부터였어요. 지금은 ${source.number}화부터 이어져요. 새 번호에 맞춰 쓸까요?`,
      `The first episode changed from ${inputStart} to ${source.number}. Use the new numbers for your notes?`)
    : !panelsOk ? t(`한 화당 1~${MAX_STORY_PANELS}컷을 입력하거나 비워 두세요.`, `Leave blank or enter 1–${MAX_STORY_PANELS} panels.`)
    : ideas.length > count ? t(`사건이 ${ideas.length}화까지 있어요. 회차 수를 늘리거나 줄을 합쳐 주세요.`, `You have ${ideas.length} lines. Increase the count or combine lines.`)
    : missing ? t(`${missing[0]}화에 선택한 기획을 찾을 수 없어요. 선택을 해제하거나 기획을 다시 골라 주세요.`,
      `The plan for episode ${missing[0]} is unavailable. Clear the selection or choose another plan.`)
    : conflict ? t(`${conflict.plan.episodeNumber}화에 기획과 직접 쓴 내용이 겹쳐요. 하나를 골라 주세요.`,
      `Episode ${conflict.plan.episodeNumber} has a plan and a new idea. Choose one.`) : "";
  const problem = settingsProblem || (!ending && !events.trim() && !finale.trim() && originals.length === 0
    ? t("이어 쓸 내용이 없어요. 사건이나 마지막 장면을 적어 주세요.", "Enter an event or a final scene to get started.") : "");
  const rows = review?.rows.slice(0, count) ?? [];
  const hidden = (review?.rows.length ?? 0) - rows.length;
  const current = index < count ? review?.rows[index] : undefined;
  const comparing = comparison !== null && current === comparison && !stale;
  const enteringTargets = targetSource !== null && review?.rows === targetSource && !stale && count > 1;
  if (targetSource && !enteringTargets) setTargetSource(null);
  // 기준 원고나 언어를 바꿨다가 되돌려도 이전 비교를 다시 열지 않는다.
  if (comparison && !comparing) setComparison(null);
  // 한 화를 고칠 때마다 다른 화의 컷 나누기까지 다시 계산하지 않는다.
  const issueFor = useMemo(() => {
    const cache = new WeakMap<SequenceEntry, string>();
    return (row: SequenceEntry) => {
      const issue = cache.get(row) ?? sequenceEntryIssue(row, ko);
      cache.set(row, issue);
      return issue;
    };
  }, [ko]);
  // 컷 계획까지 펼쳤을 때만 준비한다. 한 화를 고치면 그 화만 다시 나눈다.
  const panelPlanFor = useMemo(() => {
    const cache = new WeakMap<SequenceEntry, string>();
    return (row: SequenceEntry) => {
      if (issueFor(row)) return null;
      const cached = cache.get(row);
      if (cached) return cached;
      const plan = sequencePanelPreview(row, ko);
      if (!plan) return null;
      const text = formatSequencePanels(plan, ko);
      cache.set(row, text);
      return text;
    };
  }, [issueFor, ko]);
  const issues = rows.map(issueFor);
  const invalid = issues.findIndex(Boolean);
  const total = rows.reduce((sum, row) => sum + Number(row.count), 0);
  const preview = useMemo(() => current ? sequencePanelPreview(current, ko) : null, [current, ko]);
  const start = rows[0]?.number ?? source.number;
  const range = t(`${start}~${start + count - 1}화`, `Episodes ${start}–${start + count - 1}`);

  const selectRow = (i: number, focusEditor = window.innerWidth < 640) => {
    if (!rows[i]) return;
    setComparison(null);
    setIndex(i);
    setDiscard(null);
    if (focusEditor) {
      editor.current?.focus({ preventScroll: true });
      editor.current?.scrollIntoView?.({ block: "start" });
    }
  };
  const generate = (reference?: ReferenceSelection) => {
    if ((reference?.motif ? settingsProblem : problem) || !currentOwner()) return;
    if (reference && !reading) return;
    const panelTargets = reference?.targets;
    if (panelTargets && (panels || panelTargets.length !== count)) return;
    if (reference?.rhythm && reference.rhythm.length !== count) return;
    const planned = new Map(originals.map(({ plan, script }) => [plan.episodeNumber, script] as const));
    const rows = draftEpisodeSequence({ source, count, lead, direction, events, finale, ko, planned, panelTargets, motif: reference?.motif,
      rhythm: reference?.rhythm,
      defaultPanels: panels ? Number(panels) : undefined });
    if (rows.length !== count) {
      setError(t("회차 번호와 입력한 사건을 확인해 주세요.", "Check the episode numbers and events."));
      return;
    }
    setIndex(0);
    const uniquePlans = new Set(originals.filter(item => groups.get(item.plan.episodeNumber)?.length === 1)
      .map(item => item.plan.episodeNumber));
    setDiscard(null);
    setReferenceFor(null);
    setReview({ rows, snapshot, originals, edited: Boolean(reference), repeat: reference?.repeat, uniquePlans });
    setError("");
  };
  const resize = (size: number) => {
    if (!review || !currentOwner() || stale || !Number.isSafeInteger(size) || size < 1 || size > available) return;
    const extended = extendEpisodeSequence(review.rows, size, { lead, direction, ko, defaultPanels: panels ? Number(panels) : undefined }, review.repeat);
    if (extended.length < size) {
      setError(t("마지막 화에 이어 쓸 대사나 지문을 적어 주세요.", "Add dialogue or action at the end to continue."));
      return;
    }
    setQuantity(String(size));
    setComparison(null);
    setIndex(Math.min(index, size - 1));
    setReview({ ...review, rows: extended, edited: true });
    setDiscard(null);
    setError("");
  };
  const updateRows = (updated: readonly SequenceEntry[]) => {
    if (!review) return;
    setReview({ ...review, rows: updated, edited: true });
    setComparison(null);
    setError("");
    setDiscard(null);
  };
  const edit = (patch: { title?: string; body?: string; count?: string }, target = index) => {
    if (!review || !rows[target]) return;
    // 표시 범위 밖의 다음 회차도 아직 손대지 않은 도입이라면 연결한다.
    updateRows(editSequenceEntry(review.rows, target, patch));
  };
  const chooseReply = (entry: SequenceEntry) => {
    if (!review || !current || current.draft.episodeId || stale || !currentOwner() || entry.number !== current.number) return;
    updateRows(review.rows.map((row, i) => i === index ? entry : row));
  };
  const save = (confirmed = false) => {
    if (!review || !canAppend || comparing || enteringTargets || stale || !currentOwner() || invalid >= 0) return;
    if (hidden > 0 && !confirmed) { setDiscard("tail"); return; }
    setDiscard(null);
    const originals = review.originals.filter(({ plan }) => plan.episodeNumber <= last);
    if (originals.length) {
      const latest = readPlannedScripts(projectId, source.number, ko, count);
      if (originals.some(({ plan }) => {
        const choices = latest.filter(item => item.plan.episodeNumber === plan.episodeNumber);
        if (review.uniquePlans.has(plan.episodeNumber) && choices.length !== 1) return true;
        const match = choices.find(item => item.plan.episodeId === plan.episodeId);
        return !match || JSON.stringify(match.plan) !== JSON.stringify(plan);
      })) {
        setError(t("가져온 기획이 바뀌었어요. 고친 대본을 복사한 뒤 기획을 다시 골라 주세요.",
          "A selected plan changed. Copy your edits and reopen the planner."));
        return;
      }
    }
    const drafts = reviewedEpisodes(rows, ko);
    if (!drafts) return;
    if (onCreate(drafts)) { clearDraft(); return; }
    setError(t("저장하지 못했어요. 다른 탭에서 바뀐 원고나 저장 공간을 확인한 뒤 다시 시도하세요. 이 초안은 남아 있어요.",
      "Could not save. Check edits in other tabs and storage space, then try again. Your drafts are still here."));
  };
  const leave = (mode: "close" | "restart", confirmed = false) => {
    setComparison(null);
    if (!confirmed && (review?.edited || (mode === "close" && hasInput))) { setDiscard(mode); return; }
    if (mode === "close") { clearDraft(); onCancel(); }
    else { setResumed(null); setReview(null); setError(""); setDiscard(null); }
  };
  if (!currentOwner()) return <div role="alert" className="mt-2 text-sm text-fg">
    {t("로그인 상태가 바뀌었어요. 원래 계정에서 다시 열어 주세요.", "The account changed. Reopen with the original account.")}
    <button type="button" className={quiet} onClick={onCancel}>{t("닫기", "Close")}</button>
  </div>;

  const planPicker = !shifted && groups.size > 0 && <PlanPicker groups={groups} selected={selected} onSelect={choices => {
    noteInput();
    setSelected(choices);
  }} />;
  const lastAvailable = source.number + available - 1;
  return <section aria-label={t("여러 화 미리 짜기", "Plan several episodes")}
    className="mt-3 min-w-0 space-y-4 rounded-xl border border-line-strong bg-card p-3 text-sm text-fg [overflow-wrap:anywhere] [word-break:keep-all] sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="scroll-mt-20 font-bold" tabIndex={-1} ref={throughEpisode !== undefined ? reveal : undefined}>
        {review ? t(`${range} 전개와 대본`, `${range} · Outline and scripts`)
        : t("앞으로 쓸 회차", "Upcoming episodes")}</h3>
      {!enteringTargets && <button type="button" className={quiet} onClick={() => leave("close")}>{t("취소", "Cancel")}</button>}
    </div>
    {resumed && <p role="status" className="text-sm text-fg-2">
      {t("이 탭에서 쓰던 내용을 불러왔어요. 새로고침하기 전에 저장해 주세요.", "Resumed edits from this tab. Save before refreshing.")}
    </p>}
    {discard && discard !== "tail" && <div role="alert" ref={reveal} tabIndex={-1} className="space-y-1 border-s-2 border-warn ps-3">
      <p>{t("저장하지 않은 내용을 버릴까요? 저장한 회차는 그대로예요.", "Discard your edits and panel targets? Saved episodes stay intact.")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={choice} onClick={() => setDiscard(null)}>{t("계속 쓰기", "Keep editing")}</button>
        <button type="button" className={quiet} onClick={() => leave(discard, true)}>{discard === "close"
          ? t("버리고 닫기", "Discard and close") : t("버리고 다시 설정", "Discard and reset")}</button>
      </div>
    </div>}
    {!review || !current ? <div className="space-y-4" onChange={noteInput}>
      <p className="text-sm leading-6 text-fg-2">
        {t(`‘${source.title}’에서 이어서 목록 끝에 추가해요. 이 기기에서만 미리 짜고, 저장할 때까지 원고는 바뀌지 않아요.`,
          `Continue from “${source.title}” at the end of the list. Drafts stay on this device. Nothing changes until you save.`)}
      </p>
      {ending && <blockquote className="max-h-28 overflow-auto border-s-2 border-accent ps-3 leading-6">{ending}</blockquote>}
      {planEnd !== undefined && !shifted && <>
        {planEnd > lastAvailable ? <p role="status">{t(
          `이 작품에는 ${lastAvailable}화까지만 추가할 수 있어요. 이후 기획은 시즌에 남아요.`,
          `This project has room through episode ${lastAvailable}. Later plans stay in the season.`)}</p>
          : !candidates.some(item => item.plan.episodeNumber === planEnd) && <p role="status">{t(
            `${planEnd}화 기획을 찾지 못했어요. ‘이야기 짜기’에서 저장한 기획을 확인해 주세요.`,
            `No available plan for episode ${planEnd}. Check the saved plans in Story.`)}</p>}
        {countOk && <p aria-live="polite" className="font-semibold">{t(
          `${range} · 기획 ${originals.length}편 선택 · 새로 쓸 대본 ${count - originals.length}편`,
          `${range} · Selected plans: ${originals.length} · New scripts: ${count - originals.length}`)}</p>}
        {planPicker}
      </>}
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <p className="font-semibold">{t("몇 화를 미리 짤까요?", "How many episodes?")}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {[3, 5].filter(n => n <= available).map(n => <button key={n} type="button" className={choice} aria-pressed={count === n}
              onClick={() => setQuantity(String(n))}>{t(`${n}화`, `${n} episodes`)}</button>)}
            <input type="number" aria-label={t("추가할 회차 수", "Episodes to add")} inputMode="numeric"
              className="min-h-11 w-20 rounded-lg border border-line-strong bg-panel px-2 text-center text-base tabular-nums text-fg focus-visible:outline-2 focus-visible:outline-accent"
              min={1} max={available} step={1} value={quantity} aria-invalid={!countOk} onChange={event => setQuantity(event.target.value)} />
          </div>
          {available > 0 && <p className="mt-1 text-xs leading-5 text-fg-2" aria-live="polite">{countOk && `${range} · `}
            {t(`최대 ${available}화까지 직접 입력`, `Enter up to ${available} episodes`)}</p>}
        </div>
        <label className="min-w-0 font-semibold">{t("한 화 기본 컷 수", "Default panels per episode")}
          <input className={field} type="number" min={1} step={1} max={MAX_STORY_PANELS} inputMode="numeric" value={panels}
            aria-invalid={!panelsOk} placeholder={t("비워 두면 대본에 맞게", "Automatic when blank")} onChange={event => setPanels(event.target.value)} />
        </label>
        <label className="min-w-0 font-semibold">{t("중심인물", "Lead character")}
          <input className={field} value={lead} maxLength={80} placeholder={speaker || t("선택 사항", "Optional")} onChange={event => setLead(event.target.value)} />
        </label>
        <label className="min-w-0 font-semibold">{t("전개 방향", "Story direction")}
          <select className={field} value={direction} onChange={event => {
            const value = event.target.value;
            if (value === "clue" || value === "relationship" || value === "reversal") setDirection(value);
          }}>
            <option value="clue">{t("단서 추적", "Follow a clue")}</option>
            <option value="relationship">{t("마음의 변화", "A change of heart")}</option>
            <option value="reversal">{t("반전", "Twist")}</option>
          </select>
        </label>
      </div>
      <div className="min-w-0 space-y-2 border-y border-line py-2">
        <button type="button" className={choice} aria-expanded={reading} onClick={() => setReferenceFor(reading ? null : snapshot)}>
          {reading ? t("분석 닫기", "Close analysis") : t("웹툰·대본 분석", "Analyze a webtoon or script")}
        </button>
        {reading && <StudioSurfaceErrorBoundary surfaceLabel={t("원고 분석", "Manuscript analysis")} resetKey={sourceId}
          onExit={() => setReferenceFor(null)}>
          <Suspense fallback={<p role="status">{t("분석 도구 여는 중…", "Opening analysis…")}</p>}>
            <Reference key={sourceId} body={source.body} title={source.title} start={source.number} count={countOk ? count : 0}
              reserved={new Set(originals.map(item => item.plan.episodeNumber - source.number))}
              defaultPanels={panels ? Number(panels) : undefined} problem={problem} settingsProblem={settingsProblem} onPreview={generate}
              direction={direction} ko={ko} written={ideas.flatMap((line, i) => line && i < count ? [i] : [])}
              onSuggest={!ideas[0] && countOk && !shifted && !originals.some(item => item.plan.episodeNumber === source.number)
                && events.length <= 11800 ? idea => {
                  if (!currentOwner() || !reading) return;
                  noteInput();
                  setEvents(idea + events.replace(/^[^\r\n]*/u, ""));
                } : undefined} />
          </Suspense>
        </StudioSurfaceErrorBoundary>}
      </div>
      <div>
        <label className="block font-semibold">{t("회차별 사건", "Events by episode")}
          <textarea className={`${field} min-h-24 leading-6`} rows={3} maxLength={12_000} value={events}
            placeholder={t("기차표 뒤에서 짧은 편지를 발견한다.\n편지를 쓴 사람을 찾아간다.\n둘이 같은 편지를 받았다는 걸 알게 된다.", "One event per line, starting with the next episode.")}
            onChange={event => setEvents(event.target.value)} />
        </label>
        <p className="mt-1 text-xs leading-5 text-fg-2">{t(`${source.number}화부터 한 줄에 한 화씩 적어요. 비워 둔 줄은 새로 제안해요.`,
          `One line per episode from episode ${source.number}. Leave lines blank for suggestions.`)}</p>
      </div>
      <label className="block font-semibold">{t("마지막 화의 끝 장면", "Final scene of the last episode")}
        <input className={field} value={finale} maxLength={1200} placeholder={t("마지막 대사나 지문이 정해졌다면 적어 주세요.", "Optional final dialogue or action")}
          onChange={event => setFinale(event.target.value)} />
      </label>
      {planEnd === undefined && planPicker}
      {problem && <p role="status" className="text-sm text-fg">{problem}</p>}
      {shifted && countOk && <button type="button" className={choice} onClick={() => {
        setInputStart(source.number);
        setSelected(new Map());
        setDiscard(null);
        setError("");
      }}>{selected.size ? t(`기획 선택을 풀고 ${source.number}화부터 시작`, `Clear plan choices and start at episode ${source.number}`)
        : t(`${source.number}화부터 시작`, `Start at episode ${source.number}`)}</button>}
      {!shifted && missing && <button type="button" className={choice} onClick={() => {
        const next = new Map(selected);
        next.delete(missing[0]);
        setSelected(next);
        setDiscard(null);
      }}>{t(`${missing[0]}화 기획 선택 해제`, `Clear plan for episode ${missing[0]}`)}</button>}
      <button type="button" className={buttonClass({ className: action })} disabled={Boolean(problem)} onClick={() => generate()}>
        {t("전개와 대본 미리보기", "Preview outline and scripts")}
      </button>
    </div> : <>
      <p tabIndex={-1} ref={reveal} className="text-sm leading-6 text-fg-2">
        {t("목차에서 컷 수를 바로 고치거나 제목을 눌러 대본을 여세요. 결말을 바꾸면 아직 손대지 않은 다음 화의 첫 줄도 이어져요.",
          "Change panel counts in the outline or select a title to edit its script. A new ending updates the opening of the next untouched draft.")}
      </p>
      {!stale && <div hidden={enteringTargets}>
        {review.repeat && <p className="pb-2 text-sm leading-6 text-fg-2">
          {t("편수를 늘리면 분석에서 고른 분량을 이어 가요. 이미 고친 컷 수는 그대로 둬요.",
            "Added episodes follow your chosen pattern. Edited panel counts stay as they are.")}
        </p>}
        <StudioSequenceLength key={`length-${count}`} count={count} maximum={available} retained={review.rows.length}
          start={start} onChange={resize} />
      </div>}
      {!stale && !comparing && count > 1 && <StudioSequenceTargets key={`targets-${count}`} rows={review.rows}
        count={count} ko={ko} open={enteringTargets}
        onOpen={open => {
          setDiscard(null);
          setError("");
          setTargetSource(open ? review.rows : null);
        }}
        onChange={updated => {
          if (!currentOwner() || stale || comparing) return;
          setTargetSource(null);
          updateRows(updated);
        }} />}
      {/* 일괄 입력을 취소해도 열어 둔 모아 보기와 편수 입력을 유지한다. */}
      <div hidden={enteringTargets} className="min-w-0 space-y-4">
        <StudioSequenceOutline rows={rows} index={index} issues={issues} ko={ko} onSelect={selectRow}
          onCount={(i, count) => edit({ count }, i)} />
        <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
          <h4 ref={editor} tabIndex={-1} className="scroll-mt-20">{t(`${current.number}화 대본 편집`, `Edit episode ${current.number}`)}</h4>
          <span className="text-xs text-fg-2">{invalid < 0 ? t(`${rows.length}편 · 총 ${total}컷`, `${rows.length} episodes · ${total} panels`)
            : t("분량을 확인해 주세요.", "Review the panel targets.")}</span>
        </div>
        {rows.length > 1 && <div className="flex flex-wrap gap-2 sm:hidden">
          <button type="button" className={choice} disabled={index === 0} onClick={() => selectRow(index - 1)}>{t("이전 화", "Previous")}</button>
          <button type="button" className={choice} disabled={index + 1 >= rows.length} onClick={() => selectRow(index + 1)}>{t("다음 화", "Next")}</button>
        </div>}
        {current.draft.episodeId && <p className="text-sm text-fg-2">{t("저장된 기획에서 가져왔어요. 원래 기획은 바뀌지 않아요.", "Imported from planning. The original plan stays intact.")}</p>}
        <label className="block font-semibold">{t("초안 제목", "Draft title")}
          <input className={field} maxLength={240} value={current.draft.title} onChange={event => edit({ title: event.target.value })} />
        </label>
        {current.eventLine && !current.draft.episodeId && <label className="block font-semibold">
          {t("이 화의 핵심 사건", "Main event")}
          <input className={field} aria-label={t("이 화의 핵심 사건", "Main event")} value={current.draft.body.slice(current.eventLine.start, current.eventLine.end)}
            onChange={event => edit({ body: replaceSequenceEvent(current, event.target.value) })} />
          <span className="mt-1 block text-xs font-normal leading-5 text-fg-2">
            {t("고치면 대본의 두 번째 장면 첫 줄도 바뀌어요.", "Changes the first line of scene two.")}
          </span>
        </label>}
        <label className="block font-semibold">{t("회차별 대본", "Episode script")}
          <textarea key={current.number} rows={10} maxLength={MAX_STORY_SCRIPT_CHARS} className={`${field} min-h-56 max-h-[54svh] resize-y font-serif leading-7`}
            value={current.draft.body} onChange={event => edit({ body: event.target.value })} />
        </label>
        {current.analysis.beats.length > 0 && <StudioStoryPanelCount label={t("이 화의 목표 컷 수", "Panel target for this episode")}
          beats={current.analysis.beats} count={current.count} preview={preview} onChange={count => edit({ count })} />}
        {!stale && !current.draft.episodeId && current.analysis.beats.length > 0 &&
          <StudioEpisodeAlternative key={`alternative-${current.number}`} row={current} rows={review.rows} index={index}
            ko={ko} lead={lead} open={comparing} onChoose={chooseReply}
            onOpen={open => { setComparison(open ? current : null); setDiscard(null); }} />}
        {stale && hidden > 0 && <p role="status" className="text-sm text-fg">
          {t(`원고가 바뀌어 저장할 수 없어요. 잠시 빼 둔 ${hidden}편도 함께 복사할 수 있어요.`,
            `The source changed. Copy all drafts, including the ${hidden} set aside.`)}
        </p>}
        <StudioDraftCollection drafts={(stale ? review.rows : rows).map(row => ({
          label: row.count ? t(`${row.number}화 · ${row.count}컷`, `Episode ${row.number} · ${row.count} panels`)
            : t(`${row.number}화`, `Episode ${row.number}`),
          draft: row.draft, panelPlan: () => panelPlanFor(row),
        }))} />
        {invalid >= 0 && <div role="alert" className="text-fg">
          {t(`${rows[invalid]?.number}화 · ${issues[invalid]}`, `Episode ${rows[invalid]?.number} · ${issues[invalid]}`)}
          {invalid !== index && <button type="button" className={quiet} onClick={() => selectRow(invalid, true)}>{t("해당 화로 이동", "Go to episode")}</button>}
        </div>}
        {stale || !canAppend ? <p role="alert">{t("기준 원고나 저장 상태가 바뀌었어요. 고친 대본을 복사한 뒤 다시 열어 주세요.",
          "The source or save state changed. Copy your edits and reopen the planner.")}</p> :
          <p className="leading-6 text-fg-2">{season
            ? t("시즌 끝에 기획을 추가해요. ‘내 대본’의 ‘여러 화 미리 짜기’에서 이 기획을 골라 가져올 수 있어요.",
              "Add plans at the end of the season. Import them using Plan several episodes in My script.")
            : t("목록 끝에 대본과 목표 컷 수를 저장해요. 컷 계획은 저장한 다음에 추가할 수 있어요.",
              "Save scripts and targets at the end of the list. Add the panels separately after saving.")}</p>}
        {season && count >= MAX_STORY_CHAPTERS && <p className="text-sm text-fg-2">
          {t("기획은 모두 저장해요. ‘내 대본’에는 기존 회차를 포함해 100편까지 가져올 수 있어요.",
            "All plans will be saved. My script holds 100 episodes including existing chapters.")}
        </p>}
        {discard === "tail" && <div role="alert" ref={reveal} tabIndex={-1} className="space-y-2 border-s-2 border-warn ps-3">
          <p>{season?.saveCurrent
            ? t(`현재 화의 수정 내용과 앞 ${count}편을 함께 저장해요. 빼 둔 ${hidden}편은 복원할 수 없어요.`,
              `Save changes to the current episode and the first ${count} plans. The other ${hidden} drafts will be discarded.`)
            : t(`앞 ${count}편만 저장하면 빼 둔 ${hidden}편은 복원할 수 없어요. 기존 원고와 기획은 그대로예요.`,
              `Saving the first ${count} will discard the other ${hidden} drafts. Existing scripts and plans stay intact.`)}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={choice} onClick={() => setDiscard(null)}>{t("계속 쓰기", "Keep editing")}</button>
            <button type="button" className={quiet} disabled={invalid >= 0 || comparing || stale || !canAppend} onClick={() => save(true)}>
              {season?.saveCurrent
                ? t(`현재 화와 앞 ${count}편 저장하고 ${hidden}편 버리기`, `Save this episode and ${count} plans, discard ${hidden}`)
                : t(`앞 ${count}편만 저장하고 ${hidden}편 버리기`, `Save ${count} and discard ${hidden}`)}
            </button>
          </div>
        </div>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass({ className: action })} disabled={invalid >= 0 || comparing || stale || !canAppend || discard === "tail"} onClick={() => save()}>
            {season ? season.saveCurrent ? t(`현재 화 저장하고 기획 ${count}편 추가`, `Save this episode and add ${count} plans`)
              : t(`기획 ${count}편 추가`, `Add ${count} plans`) : t(`대본 ${count}편 추가`, `Add ${count} scripts`)}
          </button>
          <button type="button" className={quiet} onClick={() => leave("restart")}>{t("다시 설정", "Start over")}</button>
        </div>
      </div>
    </>}
    {error && <p key={error} role="alert" tabIndex={-1} ref={reveal} className="scroll-mt-20 scroll-mb-40 text-bad">{error}</p>}
  </section>;
}
