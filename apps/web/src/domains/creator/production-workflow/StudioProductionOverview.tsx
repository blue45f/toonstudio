import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import type { ProductionChecklistState } from "./studio-production-checklist";
import type { ProductionWorkspace } from "./studio-production-workspace";
import type { StudioProductionSurface } from "./StudioProductionHubPageProduction";

import { sceneMedia, type SceneId } from "@/shared/components/scene/scene-media";
import { ProductionSurfaceGuide } from "@/shared/components/production-surface-guide";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const SCENE_BY_SURFACE: Record<StudioProductionSurface, SceneId> = {
  projects: "crew",
  review: "magnify",
  versions: "history",
  present: "unveil",
  share: "share",
  join: "seat",
};

interface Props {
  readonly surface: StudioProductionSurface;
  readonly workspace: ProductionWorkspace;
  readonly checklist: ProductionChecklistState;
  readonly blocked: number;
  readonly openBlockers: number;
  readonly openMajor: number;
  readonly showCollaborationUi: boolean;
  readonly serverAuthoritative: boolean;
  readonly saveStatus: ReactNode;
  readonly children?: ReactNode;
}

function Metric({ title, value, description }: {
  readonly title: string;
  readonly value: string;
  readonly description: string;
}) {
  return (
    <div className="min-w-0 border-s-2 border-line ps-3 text-xs">
      <dt className="font-semibold text-fg-2">{title}</dt>
      <dd className="mt-0.5 text-xl font-bold tabular-nums text-fg">{value}</dd>
      <dd className="mt-0.5 leading-relaxed text-fg-2 [word-break:keep-all]">{description}</dd>
    </div>
  );
}

/** 저장이 확인된 작업만 집계한다. 체크리스트 통과와 원고 승인은 서로 다르다. */
export function StudioProductionOverview({
  surface, workspace, checklist, blocked, openBlockers, openMajor, showCollaborationUi, serverAuthoritative, saveStatus, children,
}: Props) {
  const bt = useBilingual("StudioProductionOverview");
  const { tasks, revision, members } = workspace;
  const picture = sceneMedia(SCENE_BY_SURFACE[surface]).wide;
  const progress = tasks.length ? Math.round(tasks.reduce((total, task) => total + task.progress, 0) / tasks.length) : 0;
  const completed = tasks.length - (checklist.unfinishedTasks ?? tasks.length);
  const count = (n: number) => formatI18nTemplate(bt("{n}건", "{n}"), { n });
  const verified = checklist.state !== "unavailable";
  const needsReview = checklist.requiredReviews ?? 0;
  const status = () => {
    if (!verified) return null;
    if (blocked > 0) return formatI18nTemplate(bt("막힌 작업 {blocked}건", "{blocked} blocked"), { blocked });
    if (needsReview > 0) return formatI18nTemplate(bt("필수 검토 {needsReview}건", "{needsReview} to review"), { needsReview });
    if (checklist.state === "clear") return bt("체크리스트 확인됨", "Checklist complete");
    return tasks.length ? formatI18nTemplate(bt("{completed}/{total} 완료", "{completed}/{total} done"), { completed, total: tasks.length }) : bt("시작 전", "Not started");
  };

  return (
    <details className="group/overview min-w-0 rounded-xl border border-line bg-panel" data-studio-production-overview>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-xl p-2 pe-3 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <img src={picture.small ?? picture.src} alt="" width={96} height={54} decoding="async"
          style={{ objectPosition: picture.focus }}
          className="h-11 w-16 shrink-0 rounded-lg object-cover sm:h-[3.375rem] sm:w-24" />
        <span className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-1 [word-break:keep-all] sm:flex-row sm:items-center sm:justify-between">
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-sm font-bold">{bt("진행 상황", "Progress")}</span>
            <span className="text-xs font-medium text-fg-2 tabular-nums">{status()}</span>
          </span>
          {saveStatus}
        </span>
        {verified && tasks.length > 0 && (
          <span className="hidden shrink-0 items-center gap-2 text-sm font-bold tabular-nums sm:flex">
            <progress className="hidden h-1.5 w-32 accent-accent sm:block" value={progress} max={100} aria-hidden />
            {progress}%
          </span>
        )}
        <ChevronDown size={17} aria-hidden className="shrink-0 transition-transform group-open/overview:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="space-y-4 border-t border-line p-3 sm:p-4">
        {verified ? (
          <>
            <p className="text-xs text-fg-2 tabular-nums">{formatI18nTemplate(bt("변경 {revision}", "Revision {revision}"), { revision })}</p>
            <dl className="grid grid-cols-2 gap-4 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
              <Metric title={bt("진행률", "Progress")} value={`${progress}%`}
                description={tasks.length ? formatI18nTemplate(bt("{completed}/{total} 작업 완료", "{completed}/{total} tasks complete"), { completed, total: tasks.length }) : bt("작업을 추가하면 진행률이 표시돼요.", "Add a task to track progress.")} />
              <Metric title={bt("먼저 해결할 항목", "Blocked tasks")} value={count(blocked)}
                description={blocked ? bt("다음 단계 전에 확인하세요.", "Review before moving on.") : bt("진행을 막는 항목이 없어요.", "No tasks are blocked.")} />
              <Metric title={bt("확인할 의견", "Open feedback")} value={count(openBlockers + openMajor)}
                description={formatI18nTemplate(bt("진행 차단 {openBlockers} · 중요 {openMajor}", "{openBlockers} blocking · {openMajor} major"), { openBlockers, openMajor })} />
              {showCollaborationUi && <Metric title={bt("참여자", "Team")} value={formatI18nTemplate(bt("{n}명", "{n}"), { n: members.length })}
                description={serverAuthoritative ? bt("팀 권한에 따라 표시", "Based on team access") : bt("이 기기의 프로젝트 정보", "Project data on this device")} />}
            </dl>
          </>
        ) : <p className="text-sm text-fg-2">{bt("저장 상태를 확인해야 진행 상황을 볼 수 있어요.", "Check the save status to see progress.")}</p>}
        {children}
        <ProductionSurfaceGuide surface="studio" />
      </div>
    </details>
  );
}
