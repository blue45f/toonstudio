import { useEffect, useState } from "react";

import type { ProductionPersonalInboxItem, ProductionProjectSummary } from "./production-dashboard-api";
import { nextProductionMidnight, productionDaysUntil, productionReleaseSlot } from "./production-format";
import { reviewInboxItemHref } from "./review-request-model";

export type NextTask = ProductionPersonalInboxItem & { readonly workId: string };
const CLOSED = new Set(["approved", "done", "cancelled", "out-of-scope"]);
const WORKABLE = new Set(["draft", "ready", "in-progress", "changes-requested"]);

/** 원고 벽의 현지 날짜와 작업함의 한국 날짜가 바뀔 때 함께 갱신한다. */
export function useProductionToday() {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setToday(new Date());
    const localMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    const midnight = Math.min(localMidnight.getTime(), nextProductionMidnight(today.getTime()));
    const timer = window.setTimeout(refresh, Math.max(10, midnight - Date.now()));
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [today]);
  return today;
}

/** 같은 작업이 여러 분류로 와도 목적지별로 한 번만 둔다. 검수와 제작 보드는 서로 다른 목적지다. */
export function selectProductionDayTasks(
  projects: readonly ProductionProjectSummary[],
  inboxItems: readonly ProductionPersonalInboxItem[],
  today: Date,
) {
  const visible = new Map(projects.filter((project) => project.access?.view)
    .map((project) => [project.projectId, project]));
  const tasks = new Map<string, ProductionPersonalInboxItem>();
  for (const item of inboxItems) {
    if (!visible.has(item.projectId) || !item.taskId || CLOSED.has(item.status)) continue;
    const href = reviewInboxItemHref(item);
    // 당일 마감에도 선행 작업을 기다리는 중이면 바로 시작할 수 없다.
    if (!tasks.has(href) || item.bucket === "waitingInput") tasks.set(href, item);
  }

  let next: NextTask | null = null;
  let dueToday = false;
  let earliestTime = Infinity;
  for (const item of tasks.values()) {
    const project = visible.get(item.projectId);
    if (!project || item.bucket === "waitingInput" || ["paused", "blocked", "needs-input"].includes(item.status)) continue;
    const canAct = item.bucket === "review"
      ? project.access.comment || project.access.edit
      : project.access.edit && WORKABLE.has(item.status);
    if (!canAct) continue;
    // 서버의 '오늘' 표시는 자정을 넘으면 어긋난다. 오늘 마감부터, 그 외에는 기한이 이른 순으로 고른다.
    const isToday = productionDaysUntil(item.dueAt, today.getTime()) === 0;
    if (dueToday && !isToday) continue;
    const time = productionReleaseSlot(item.dueAt)?.through ?? Infinity;
    if (next && dueToday === isToday && time >= earliestTime) continue;
    next = { ...item, workId: project.workId };
    dueToday = isToday;
    earliestTime = time;
  }
  if (next) tasks.delete(reviewInboxItemHref(next));
  return { next, remaining: [...tasks.values()] };
}
