import type { ReactNode } from "react";

import type { ProductionTask, ProductionTaskStatus } from "@toonstudio/contracts/production";

import { taskStatusLabel } from "../production-labels";

import type { StatusMarkKind } from "@/shared/components/manuscript/core/print-types";
import { StoryboardFlow } from "@/shared/components/manuscript/sequence/StoryboardFlow";
import type { FlowNode } from "@/shared/components/manuscript/sequence/sequence-types";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 작업 상태 → 상태 글리프(모양만으로 갈린다). */
const STATUS_MARK: Readonly<Record<ProductionTaskStatus, StatusMarkKind>> = {
  draft: "draft",
  "needs-input": "alert",
  ready: "empty",
  "in-progress": "half",
  "internal-review": "half",
  "external-review": "half",
  "changes-requested": "alert",
  "conditionally-approved": "half",
  approved: "done",
  done: "done",
  blocked: "blocked",
  paused: "alert",
  cancelled: "empty",
  "out-of-scope": "empty",
};

/** 마감 꼬리표 "9/20"(KST). 날짜가 없거나 읽을 수 없으면 꼬리표를 달지 않는다. */
function dueTag(value: string | null): { readonly ko: string; readonly en: string } | undefined {
  if (!value) return undefined;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return undefined;
  const kst = new Date(time + KST_OFFSET_MS);
  const label = `${kst.getUTCMonth() + 1}/${kst.getUTCDate()}`;
  return { ko: label, en: label };
}

function scheduleFlowNodes(tasks: readonly ProductionTask[]): readonly FlowNode[] {
  const shown = new Set(tasks.map((task) => task.id));
  return tasks.map((task) => ({
    id: task.id,
    label: { ko: task.title, en: task.title },
    tag: dueTag(task.dueAt),
    status: {
      label: { ko: taskStatusLabel(task.status, (ko) => ko), en: taskStatusLabel(task.status, (_ko, en) => en) },
      mark: STATUS_MARK[task.status],
    },
    // 필터로 숨긴 작업과의 의존은 그리지 않는다(없는 노드로 가는 선 0).
    deps: task.dependencyTaskIds.filter((id) => shown.has(id)),
  }));
}

/**
 * 일정 "흐름" 보기 — 선행 작업을 화살표로 이은 원고 칸. 데이터에 시작일이 없어 기간 막대(간트)는 그리지 않고
 * 마감만 꼬리표로 단다. 샘플 프로젝트면 "견본" 도장.
 */
export function ScheduleFlowView({ tasks, isSample, empty }: {
  readonly tasks: readonly ProductionTask[];
  readonly isSample: boolean;
  readonly empty: () => ReactNode;
}) {
  if (tasks.length === 0) return <>{empty()}</>;
  return (
    <div className="p-4" data-schedule-flow="">
      <StoryboardFlow
        nodes={scheduleFlowNodes(tasks)}
        plate="teal"
        stamp={isSample ? "sample" : undefined}
        label={{ ko: "작업 흐름 — 선행 작업 순서", en: "Task flow — dependency order" }}
        caption={{ ko: "꼬리표는 마감일(KST) · 시작일이 없어 기간은 그리지 않아요", en: "Tags are due dates (KST) · no start dates, so no duration bars" }}
      />
    </div>
  );
}
