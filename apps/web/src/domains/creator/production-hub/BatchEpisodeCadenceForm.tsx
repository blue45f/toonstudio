/**
 * 연재 요일 기준 일괄 회차 생성 폼.
 *
 * `planCadenceEpisodeSchedule`로 KST(+09:00) 게시 일정을 만들고, 각 생성 대상에 대해
 * `buildEpisodePipelinePlan`으로 공정 마감을 계산해 미리 보기 표로 보여 준 뒤
 * `batch-upsert-episode-operations` 명령 하나로 원자 저장한다.
 */
import { CalendarDays, Layers3 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import {
  DEFAULT_CADENCE_RELEASE_TIME,
  MAX_CADENCE_EPISODE_COUNT,
  planCadenceEpisodeSchedule,
  toKstDateKey,
  type EpisodeCollaboration,
  type EpisodePlan,
  type ProductionProjectAggregate,
} from "@toonstudio/contracts/production";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import type { ProductionBatchEpisodeOperationsItem, ProductionClientCommand } from "./production-api";
import { buildEpisodePipelinePlan, nextEpisodeNumber } from "./production-episode-operations";
import { productionErrorMessage } from "./production-error-message";

export interface BatchEpisodeCadenceFormProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<boolean | void>;
  readonly canEdit: boolean;
  readonly suggestedDate: Date;
}

const WEEKDAY_CHIPS: readonly { readonly day: number; readonly ko: string; readonly en: string }[] = [
  { day: 0, ko: "일", en: "Sun" },
  { day: 1, ko: "월", en: "Mon" },
  { day: 2, ko: "화", en: "Tue" },
  { day: 3, ko: "수", en: "Wed" },
  { day: 4, ko: "목", en: "Thu" },
  { day: 5, ko: "금", en: "Fri" },
  { day: 6, ko: "토", en: "Sat" },
];

const FIELD_CLASS =
  "mt-1.5 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg outline-none focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function formatShortKst(iso: string | null): string {
  if (!iso) return "—";
  return toKstDateKey(iso) ?? "—";
}

function buildBatchItem(
  aggregate: ProductionProjectAggregate,
  seasonId: string | null,
  slot: { readonly episodeNumber: number; readonly episodeId: string; readonly title: string; readonly releaseAt: string },
  now: string,
): {
  readonly item: ProductionBatchEpisodeOperationsItem;
  readonly firstDueAt: string | null;
  readonly lastDueAt: string | null;
  readonly taskCount: number;
} {
  const episode: EpisodeCollaboration = {
    id: `episode-collaboration-${slot.episodeNumber}`,
    projectId: aggregate.projectId,
    episodeId: slot.episodeId,
    revision: 0,
    state: "episode-planning",
    narrativeRevisionRef: null,
    visualRevisionRef: null,
    integratedRevisionRef: null,
    activeHandoffId: null,
    openBlockerCount: 0,
    storyLockApproved: false,
    thumbnailLockApproved: false,
    jointProofApproved: false,
    creditPreflightPassed: false,
    publicationPreflightPassed: false,
    updatedAt: now,
  };
  const episodePlan: EpisodePlan = {
    id: `episode-plan-${slot.episodeId}`,
    projectId: aggregate.projectId,
    seasonId,
    episodeId: slot.episodeId,
    episodeNumber: slot.episodeNumber,
    revision: 1,
    status: "draft",
    title: slot.title,
    logline: "새 회차의 핵심 사건과 독자 경험을 정리해 주세요.",
    openingHook: "",
    coreConflict: "",
    turningPoints: [],
    cliffhanger: "",
    characterRefs: [],
    locationRefs: [],
    targetCutCount: 60,
    targetScrollHeightPx: 80_000,
    dialogueDensity: "medium",
    difficulty: 3,
    riskIds: [],
    narrativeRevisionRef: null,
    approvedByAssignmentIds: [],
    createdAt: now,
  };
  const pipeline = buildEpisodePipelinePlan({
    aggregate,
    episode,
    episodePlan,
    releaseAt: slot.releaseAt,
    rebaselineExisting: false,
  });
  const dueTimes = pipeline.tasks
    .map((task) => task.dueAt)
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => Date.parse(left) - Date.parse(right));
  const item: ProductionBatchEpisodeOperationsItem = {
    episodeId: slot.episodeId,
    episode: {
      ...episode,
      ...(pipeline.plannedReleaseAt ? { plannedReleaseAt: pipeline.plannedReleaseAt } : { plannedReleaseAt: slot.releaseAt }),
    },
    episodePlan,
    ...(pipeline.workflowRevision !== undefined ? { expectedWorkflowRevision: pipeline.workflowRevision } : {}),
    tasks: pipeline.tasks.map((task) => ({ ...task, status: "draft" })),
  };
  return {
    item,
    firstDueAt: dueTimes[0] ?? null,
    lastDueAt: dueTimes.at(-1) ?? null,
    taskCount: pipeline.tasks.length,
  };
}

export function BatchEpisodeCadenceForm({
  aggregate,
  execute,
  canEdit,
  suggestedDate,
}: BatchEpisodeCadenceFormProps) {
  const bt = useBilingual("BatchEpisodeCadenceForm");
  const defaultEpisodeNumber = nextEpisodeNumber(aggregate);
  const defaultStartDate = toKstDateKey(suggestedDate) ?? "2026-12-28";
  const [weekdays, setWeekdays] = useState<readonly number[]>([2, 5]);
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [releaseTime, setReleaseTime] = useState(DEFAULT_CADENCE_RELEASE_TIME);
  const [startEpisodeNumber, setStartEpisodeNumber] = useState(String(defaultEpisodeNumber));
  const [episodeCount, setEpisodeCount] = useState("4");
  const [titleTemplate, setTitleTemplate] = useState("{n}화 제목 미정");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const latestSeason = [...aggregate.seasonPlans].sort((left, right) => right.revision - left.revision)[0] ?? null;

  const existingEpisodeIds = useMemo(
    () => aggregate.episodes.map((episode) => episode.episodeId),
    [aggregate.episodes],
  );
  const existingEpisodeNumbers = useMemo(
    () => aggregate.episodePlans.map((plan) => plan.episodeNumber),
    [aggregate.episodePlans],
  );
  const existingReleaseDates = useMemo(
    () => aggregate.episodes
      .map((episode) => episode.plannedReleaseAt)
      .filter((value): value is string => Boolean(value)),
    [aggregate.episodes],
  );

  const preview = useMemo(() => {
    try {
      const parsedStart = Number(startEpisodeNumber);
      const parsedCount = Number(episodeCount);
      const schedule = planCadenceEpisodeSchedule({
        startDate,
        releaseTime,
        weekdays,
        episodeCount: parsedCount,
        startEpisodeNumber: parsedStart,
        titleTemplate,
        existingEpisodeIds: skipDuplicates ? existingEpisodeIds : [],
        existingEpisodeNumbers: skipDuplicates ? existingEpisodeNumbers : [],
        existingReleaseDates: skipDuplicates ? existingReleaseDates : [],
      });
      const stamp = new Date().toISOString();
      const rows = schedule.slots.map((slot) => {
        if (slot.skipped) return { slot, planned: null };
        return { slot, planned: buildBatchItem(aggregate, latestSeason?.seasonId ?? null, slot, stamp) };
      });
      return { ok: true as const, schedule, rows };
    } catch (cause) {
      return { ok: false as const, message: cause instanceof Error ? cause.message : bt("일정 입력을 확인해 주세요.", "Check the schedule inputs.") };
    }
  }, [
    aggregate,
    bt,
    episodeCount,
    existingEpisodeIds,
    existingEpisodeNumbers,
    existingReleaseDates,
    latestSeason?.seasonId,
    releaseTime,
    skipDuplicates,
    startDate,
    startEpisodeNumber,
    titleTemplate,
    weekdays,
  ]);

  const toggleWeekday = (day: number) => {
    setError(null);
    setWeekdays((current) =>
      current.includes(day) ? current.filter((item) => item !== day) : [...current, day].sort((a, b) => a - b),
    );
  };

  const createCount = preview.ok ? preview.schedule.createCount : 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || submitting || !preview.ok || createCount === 0) return;
    const stamp = new Date().toISOString();
    const items = preview.schedule.createSlots.map((slot) =>
      buildBatchItem(aggregate, latestSeason?.seasonId ?? null, slot, stamp).item,
    );
    setSubmitting(true);
    setError(null);
    let succeeded = false;
    try {
      const result = await execute(
        { type: "batch-upsert-episode-operations", items },
        formatI18nTemplate(bt("회차 {v0}개를 일괄 생성했어요.", "Created {v0} episodes in batch."), { v0: items.length }),
      );
      succeeded = result !== false;
    } catch (cause) {
      setError(productionErrorMessage(cause, bt("회차를 일괄 생성하지 못했어요. 입력값을 유지했어요.", "Could not create episodes. Your inputs are preserved.")));
    } finally {
      setSubmitting(false);
    }
    if (succeeded) {
      const lastNumber = items.at(-1)?.episodePlan?.episodeNumber ?? defaultEpisodeNumber;
      setStartEpisodeNumber(String(lastNumber + 1));
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} aria-label={bt("연재 요일 일괄 생성", "Batch create by release weekdays")} className="space-y-4 [word-break:keep-all]">
      <fieldset disabled={!canEdit || submitting} className="space-y-4">
        <div>
          <legend className="text-xs font-semibold text-fg-2">{bt("연재 요일 (KST 기준 · 1개 이상)", "Release weekdays (KST · pick at least one)")}</legend>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={bt("연재 요일 선택", "Select release weekdays")}>
            {WEEKDAY_CHIPS.map(({ day, ko, en }) => {
              const selected = weekdays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleWeekday(day)}
                  className={cn(
                    "min-h-11 min-w-11 rounded-lg border px-2.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                    selected ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:bg-raised",
                  )}
                >
                  {bt(ko, en)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-fg-2">
            {bt("시작일 (KST)", "Start date (KST)")}
            <input type="date" aria-label={bt("시작일", "Start date")} className={FIELD_CLASS} value={startDate} onChange={(event) => setStartDate(event.target.value)} required />
          </label>
          <label className="text-xs font-semibold text-fg-2">
            {bt("공개 시각 (KST)", "Release time (KST)")}
            <input type="time" aria-label={bt("공개 시각", "Release time")} className={FIELD_CLASS} value={releaseTime} onChange={(event) => setReleaseTime(event.target.value)} required />
          </label>
          <label className="text-xs font-semibold text-fg-2">
            {bt("시작 화수", "Starting episode #")}
            <input type="number" min={1} step={1} aria-label={bt("시작 화수", "Starting episode number")} className={FIELD_CLASS} value={startEpisodeNumber} onChange={(event) => setStartEpisodeNumber(event.target.value)} required />
          </label>
          <label className="text-xs font-semibold text-fg-2">
            {bt(`생성 개수 (1~${MAX_CADENCE_EPISODE_COUNT})`, `Episode count (1–${MAX_CADENCE_EPISODE_COUNT})`)}
            <input type="number" min={1} max={MAX_CADENCE_EPISODE_COUNT} step={1} aria-label={bt("생성 개수", "Episode count")} className={FIELD_CLASS} value={episodeCount} onChange={(event) => setEpisodeCount(event.target.value)} required />
          </label>
        </div>

        <label className="block text-xs font-semibold text-fg-2">
          {bt("제목 규칙 ({n}에 화수가 들어가요)", "Title pattern ({n} becomes the episode number)")}
          <input type="text" maxLength={160} aria-label={bt("제목 규칙", "Title pattern")} className={FIELD_CLASS} value={titleTemplate} onChange={(event) => setTitleTemplate(event.target.value)} />
        </label>

        <label className="flex min-h-11 items-center gap-2.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg">
          <input type="checkbox" checked={skipDuplicates} onChange={(event) => setSkipDuplicates(event.target.checked)} className="size-4 accent-[var(--color-accent)]" />
          {bt("이미 있는 회차나 같은 날짜는 건너뛰기", "Skip existing episodes or matching dates")}
        </label>
      </fieldset>

      {!preview.ok ? (
        <p role="alert" className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-xs text-fg">
          {preview.message}
        </p>
      ) : (
        <div className="space-y-2 rounded-xl border border-line bg-panel p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-fg">
              <CalendarDays className="size-4 text-accent" aria-hidden="true" />
              {bt("미리 보기", "Preview")}
            </span>
            <span className="font-semibold tabular-nums text-fg-2">
              {formatI18nTemplate(bt("생성 {v0}화 · 건너뜀 {v1}화", "Create {v0} · skip {v1}"), {
                v0: preview.schedule.createCount,
                v1: preview.schedule.skippedCount,
              })}
            </span>
          </div>
          <div className="max-h-64 overflow-x-auto overflow-y-auto rounded-lg border border-line bg-card">
            <table className="w-full min-w-[26rem] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-line bg-panel text-fg-2">
                  <th className="px-2.5 py-2 font-semibold">{bt("화수", "Ep.")}</th>
                  <th className="px-2.5 py-2 font-semibold">{bt("공개 (KST)", "Release (KST)")}</th>
                  <th className="px-2.5 py-2 font-semibold">{bt("첫 공정~마감", "Pipeline window")}</th>
                  <th className="px-2.5 py-2 font-semibold">{bt("상태", "Status")}</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map(({ slot, planned }) => {
                  const weekdayLabel = WEEKDAY_CHIPS[slot.weekday];
                  return (
                    <tr key={`${slot.episodeNumber}-${slot.releaseDateKst}`} className={cn("border-b border-line/60 last:border-b-0", slot.skipped && "text-fg-3")}>
                      <td className="px-2.5 py-2 font-semibold tabular-nums">{formatI18nTemplate(bt("{v0}화", "Ep. {v0}"), { v0: slot.episodeNumber })}</td>
                      <td className="px-2.5 py-2 tabular-nums">
                        {slot.releaseDateKst} ({weekdayLabel ? bt(weekdayLabel.ko, weekdayLabel.en) : ""}) {slot.releaseTimeKst}
                      </td>
                      <td className="px-2.5 py-2 tabular-nums">
                        {planned ? `${formatShortKst(planned.firstDueAt)} ~ ${formatShortKst(planned.lastDueAt)} (${planned.taskCount})` : "—"}
                      </td>
                      <td className="px-2.5 py-2 font-semibold">
                        {slot.skipped
                          ? slot.skipReason === "existing-episode"
                            ? bt("건너뜀(기존 회차)", "Skip (exists)")
                            : bt("건너뜀(같은 날짜)", "Skip (same date)")
                          : bt("생성 예정", "Ready")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {error ? (
        <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 p-3 text-xs text-fg">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={!canEdit || submitting || !preview.ok || createCount === 0}
        className={buttonClass({ size: "sm", className: "min-h-11 w-full gap-1.5" })}
      >
        <Layers3 className="size-4" aria-hidden="true" />
        {submitting
          ? bt("일괄 생성 중…", "Creating episodes…")
          : formatI18nTemplate(bt("{v0}개 회차 일괄 생성", "Create {v0} episodes"), { v0: createCount })}
      </button>
    </form>
  );
}
