import type { ProductionProjectAggregate, ProductionTask } from "@toonstudio/contracts/production";

import { canonicalProductionProcessKey } from "@toonstudio/contracts/production-workflow";

import { productionScopeEpisodeId } from "./production-scope-episode";

const DAY_MS = 24 * 60 * 60 * 1000;
/** 한국 시간 자정을 하루의 시작으로 본다. */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 56;
const CLOSED_STATUSES: ReadonlySet<ProductionTask["status"]> = new Set(["approved", "done", "cancelled", "out-of-scope"]);

export function isOpenProductionTask(task: ProductionTask): boolean {
  return !CLOSED_STATUSES.has(task.status);
}

/** 1970-01-01부터 센 한국 시간 날짜 번호. */
function kstDay(time: number): number {
  return Math.floor((time + KST_OFFSET_MS) / DAY_MS);
}

function dueDay(task: ProductionTask): number | null {
  const time = task.dueAt ? Date.parse(task.dueAt) : Number.NaN;
  return Number.isFinite(time) ? kstDay(time) : null;
}

/** 작업이 속한 회차 번호. 범위에 회차가 없으면 "12화 …"처럼 제목에 적힌 번호를 쓰고, 그것도 없으면 null이다. */
export function taskEpisodeNumber(aggregate: ProductionProjectAggregate, task: ProductionTask): number | null {
  const episodeId = productionScopeEpisodeId(task.scope);
  const planned = aggregate.episodePlans.find((plan) => plan.episodeId === episodeId)?.episodeNumber;
  if (planned) return planned;
  const written = (episodeId ? /^episode-([1-9]\d{0,4})$/u.exec(episodeId) : null) ?? /^([1-9]\d{0,4})화(?:\s|$)/u.exec(task.title);
  return written ? Number(written[1]) : null;
}

/** 작업을 맡은 사람 이름. 맡은 사람이 없으면 빈 배열이다. */
export function taskAssigneeNames(aggregate: ProductionProjectAggregate, task: ProductionTask): readonly string[] {
  return task.assignmentIds.flatMap((id) => {
    const partyId = aggregate.assignments.find((assignment) => assignment.id === id)?.partyId;
    const name = aggregate.parties.find((party) => party.id === partyId)?.publicDisplayName;
    return name ? [name] : [];
  });
}

export function taskProcessKey(task: ProductionTask): string {
  return canonicalProductionProcessKey(task.processKey);
}

export type TaskLineTone = "late" | "soon" | "normal";

export interface TaskLine {
  readonly task: ProductionTask;
  /** 그림 폭을 1로 본 시작과 길이. 마감이 없으면 null이다. */
  readonly bar: { readonly start: number; readonly span: number } | null;
  readonly daysLeft: number | null;
  readonly tone: TaskLineTone;
}

export interface TaskTimeline {
  readonly lines: readonly TaskLine[];
  readonly today: number;
  readonly ticks: readonly { readonly position: number; readonly label: string }[];
}

function tickLabel(day: number): string {
  const date = new Date(day * DAY_MS);
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
}

/** 열린 작업을 마감 순으로 늘어놓고, 같은 시간 자 위에서의 자리를 계산한다. */
export function deriveTaskTimeline(tasks: readonly ProductionTask[], now: Date): TaskTimeline {
  const today = kstDay(now.getTime());
  const entries = tasks
    .filter(isOpenProductionTask)
    .map((task) => {
      const due = dueDay(task);
      const days = Math.max(1, Math.ceil((task.estimateHours?.likely ?? 0) / 8));
      return { task, due, start: due === null ? null : due - days + 1 };
    })
    .sort((left, right) => (left.due ?? Number.MAX_SAFE_INTEGER) - (right.due ?? Number.MAX_SAFE_INTEGER) || left.task.title.localeCompare(right.task.title, "ko"));
  const starts = entries.flatMap((entry) => (entry.start === null ? [] : [entry.start]));
  const dues = entries.flatMap((entry) => (entry.due === null ? [] : [entry.due]));
  const first = Math.max(Math.min(today - 1, ...starts), today - MAX_RANGE_DAYS / 2);
  const last = Math.min(Math.max(today + 6, ...dues), first + MAX_RANGE_DAYS);
  const total = last - first + 1;
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  return {
    today: clamp((today - first + 0.5) / total),
    ticks: [0, 0.5, 1].map((position) => ({ position, label: tickLabel(Math.round(first + (total - 1) * position)) })),
    lines: entries.map(({ task, due, start }) => {
      const daysLeft = due === null ? null : due - today;
      const from = start === null ? 0 : clamp((start - first) / total);
      const to = due === null ? 0 : clamp((due - first + 1) / total);
      return {
        task,
        bar: due === null ? null : { start: Math.min(from, 1 - 1 / total), span: Math.max(1 / total, to - from) },
        daysLeft,
        tone: daysLeft === null ? "normal" : daysLeft < 0 ? "late" : daysLeft <= 3 ? "soon" : "normal",
      };
    }),
  };
}

/** 남은 날을 "D-3", "D-day", "D+2"로 적는다. */
export function dayCountLabel(daysLeft: number): string {
  if (daysLeft === 0) return "D-day";
  return daysLeft > 0 ? `D-${daysLeft}` : `D+${-daysLeft}`;
}
