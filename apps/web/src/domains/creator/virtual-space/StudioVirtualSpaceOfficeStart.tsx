import type { ProductionTask } from "@toonstudio/contracts/production";
import { Armchair, ArrowUpRight, ClipboardList, Copy, RefreshCw, UsersRound, X } from "lucide-react";
import { useState } from "react";

import Link from "@/shared/navigation/router-link";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { HyperAutomationOsDisclosure, SpaceRoleGuide } from "./SpaceRoleGuide";
import type { SpaceRolePreset } from "./use-space-role-preset";
import type { StudioVirtualOperationsSnapshot } from "./use-studio-virtual-space-operations";
import { STUDIO_VIRTUAL_PRODUCTION_DESTINATIONS, STUDIO_VIRTUAL_TASK_STATUS_LABELS, studioVirtualProductionDestination, type StudioVirtualProductionDestination } from "./studio-virtual-space-production-route";
import "./studio-virtual-space-office-start.css";

const CLOSED_TASKS = new Set(["approved", "done", "cancelled", "out-of-scope"]);
const dueTime = (value: string | null | undefined) => {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : Infinity;
};

function NextTaskCard({ task, projectId, assigned, onGuide, onRequestNavigate }: {
  readonly task: ProductionTask;
  readonly projectId: string;
  readonly assigned: boolean;
  readonly onGuide?: (destination: StudioVirtualProductionDestination) => void;
  readonly onRequestNavigate?: (href: string, label?: string) => void;
}) {
  const bt = useBilingual("StudioVirtualSpaceOfficeStart");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "manual">("idle");
  const destination = studioVirtualProductionDestination(task);
  const taskHref = `/production/projects/${encodeURIComponent(projectId)}/production?productionView=board&openTask=${encodeURIComponent(task.id)}`;
  const due = dueTime(task.dueAt);
  const dateOptions = { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" } as const;
  const dueLabel = Number.isFinite(due)
    ? bt(`마감 ${new Intl.DateTimeFormat("ko-KR", dateOptions).format(due)}`, `Due ${new Intl.DateTimeFormat("en-US", dateOptions).format(due)}`)
    : bt("마감 미정", "No due date");
  const status = bt(...STUDIO_VIRTUAL_TASK_STATUS_LABELS[task.status]);
  const handoff = () => [
    task.title, `${status} · ${dueLabel}`,
    ...task.completionCriteria.map((criterion) => `• ${criterion}`),
    new URL(taskHref, window.location.href).href,
  ].join("\n");

  return <div className="studio-vspace-office-next">
    <span>{assigned ? bt("내 다음 작업", "Your next task") : bt("팀의 다음 작업", "Team's next task")}</span>
    <Link className="studio-vspace-office-task-link" href={taskHref}
      onClick={(event) => {
        if (!onRequestNavigate) return;
        event.preventDefault();
        onRequestNavigate(taskHref, task.title);
      }}
      aria-label={bt(`${task.title} 작업 카드 열기`, `Open task card for ${task.title}`)}>
      <strong>{task.title}</strong><ArrowUpRight size={16} aria-hidden />
    </Link>
    <small>{status} · {dueLabel}</small>
    <div className="studio-vspace-office-task-actions">
      <button type="button" onClick={async () => { setCopyState(await copyText(handoff()) ? "copied" : "manual"); }}>
        <Copy size={15} aria-hidden />{bt("인계 메모 복사", "Copy handoff note")}
      </button>
      {onGuide ? <button type="button" onClick={() => onGuide(destination)}>
        {bt(...STUDIO_VIRTUAL_PRODUCTION_DESTINATIONS[destination])}{bt("로 이동", " · walk there")}<ArrowUpRight size={15} aria-hidden />
      </button> : null}
    </div>
    {copyState === "copied" ? <small role="status">{bt("작업 링크와 인계 메모를 복사했어요.", "Handoff note and task link copied.")}</small> : null}
    {copyState === "manual" ? <label className="studio-vspace-office-manual-copy">
      {bt("인계 메모를 선택해 직접 복사하세요.", "Select the handoff note to copy it manually.")}
      <textarea readOnly rows={3} value={handoff()} onFocus={(event) => event.currentTarget.select()} />
    </label> : null}
  </div>;
}

export function StudioVirtualSpaceOfficeStart({ snapshot, workId, personal = false, peerCount, onOpenWork, onOpenPeople, onOpenSeats, onRefresh, onGuide, onGuidePlace, onRequestNavigate, onDismiss, showHeader = true, rolePreset }: {
  readonly snapshot: StudioVirtualOperationsSnapshot;
  readonly workId: string;
  readonly personal?: boolean;
  readonly peerCount: number;
  readonly onOpenWork: () => void;
  readonly onOpenPeople: () => void;
  readonly onOpenSeats: () => void;
  readonly onRefresh: () => void;
  readonly onGuide?: (destination: StudioVirtualProductionDestination) => void;
  /** 직군 추천 공간(방 id)으로 걷기. 없으면 추천 공간 이동 버튼을 그리지 않는다. */
  readonly onGuidePlace?: (roomId: string) => void;
  /** 외부 작업실 경로로 나가기 전 확인 모달을 거친다. */
  readonly onRequestNavigate?: (href: string, label?: string) => void;
  /** 내 직군 상태. 직군이 없으면 가이드 영역 자체를 그리지 않는다. */
  readonly rolePreset?: SpaceRolePreset | null;
  readonly onDismiss?: () => void;
  /** 팝오버처럼 바깥 창이 제목을 이미 보여 주면 false로 둔다. */
  readonly showHeader?: boolean;
}) {
  const bt = useBilingual("StudioVirtualSpaceOfficeStart");
  const scopeChanged = Boolean(snapshot.project && snapshot.project.aggregate.workId !== workId);
  const project = !personal && snapshot.phase === "ready" && !scopeChanged ? snapshot.project?.aggregate : null;
  const tasks = (project?.tasks ?? []).filter((task) => !CLOSED_TASKS.has(task.status));
  const assignedIds = new Set(snapshot.inbox.filter((item) => item.projectId === project?.projectId || item.projectId === workId).map((item) => item.taskId));
  const assignedTasks = tasks.filter((task) => assignedIds.has(task.id));
  const nextTask = [...(assignedTasks.length ? assignedTasks : tasks)].sort((a, b) => dueTime(a.dueAt) - dueTime(b.dueAt))[0];
  const count = Number.isFinite(peerCount) ? Math.max(0, Math.floor(peerCount)) : 0;

  return <section className="studio-vspace-office-start" aria-label={bt("스튜디오에서 작업 시작", "Start work in the studio")} data-space-interactive="true">
    {showHeader ? <header><h2>{bt("무엇부터 할까요?", "What will you work on?")}</h2>
      {onDismiss ? <button type="button" className="studio-vspace-office-dismiss" onClick={onDismiss} aria-label={bt("작업 시작 안내 접기", "Collapse work start guide")}><X size={18} aria-hidden /></button> : null}
    </header> : null}
    {nextTask && project ? <NextTaskCard key={JSON.stringify([project.projectId, nextTask.id])}
      task={nextTask} projectId={project.projectId} assigned={assignedTasks.length > 0} onGuide={onGuide} onRequestNavigate={onRequestNavigate} />
      : personal ? <p>{bt("이 기기에서 혼자 쓰는 작업실이에요.", "A personal office on this device.")}</p>
      : snapshot.phase === "loading" || scopeChanged ? <p role="status">{bt("오늘의 작업을 확인하고 있어요. 작업함은 바로 열 수 있어요.", "Checking today's tasks. You can open your work inbox now.")}</p>
        : snapshot.phase === "unavailable" || snapshot.error ? <div className="studio-vspace-office-unavailable"><p role="status">{bt("오늘의 작업을 확인하지 못했어요. 작업함에서 작품 연결과 작업을 확인할 수 있어요.", "Today's tasks could not be confirmed. Check the work connection and tasks in your inbox.")}</p><button type="button" onClick={onRefresh}><RefreshCw size={16} aria-hidden />{bt("다시 확인", "Try again")}</button></div>
          : <p>{bt("지금 표시할 진행 작업이 없어요. 작업함에서 다음 작업을 선택하세요.", "There are no open tasks to show. Choose your next task in the inbox.")}</p>}
    {rolePreset?.definition ? (
      <SpaceRoleGuide
        role={rolePreset}
        aggregate={project ?? null}
        onGuide={onGuide}
        onGuidePlace={onGuidePlace}
        showHyperAutomationDisclosure={false}
      />
    ) : null}
    <div className="studio-vspace-office-actions">
      {personal ? <Link href="/studio" onClick={(event) => {
          if (!onRequestNavigate) return;
          event.preventDefault();
          onRequestNavigate("/studio", bt("내 작품 열기", "Open my works"));
        }}><ClipboardList size={19} aria-hidden /><strong>{bt("내 작품 열기", "Open my works")}</strong><span>{bt("원고 작업 시작", "Start a manuscript")}</span></Link>
        : <button type="button" onClick={onOpenWork}><ClipboardList size={19} aria-hidden /><strong>{bt("내 작업 열기", "Open my work")}</strong><span>{bt("원고·검수 확인", "Manuscripts & reviews")}</span></button>}
      <button type="button" onClick={onOpenPeople} disabled={personal}><UsersRound size={19} aria-hidden /><strong>{bt("동료 찾기", "Find teammates")}</strong><span>{personal ? bt("개인 작업실 · 동료 없음", "Personal office · no teammates") : count ? bt(`현재 공간 ${count}명`, `${count} in this space`) : bt("현재 접속한 동료 없음", "No teammates connected")}</span></button>
      <button type="button" onClick={onOpenSeats}><Armchair size={19} aria-hidden /><strong>{bt("작업 자리", "Work desk")}</strong><span>{personal ? bt("작업 위치로 이동", "Go to your workspace") : bt("빈 자리 확인·이동", "Find an available desk")}</span></button>
    </div>
    <footer><Link href={personal ? "/studio/new" : `/studio/p/${encodeURIComponent(workId)}/production?view=documents`} onClick={(event) => {
      if (!onRequestNavigate) return;
      event.preventDefault();
      const targetHref = personal ? "/studio/new" : `/studio/p/${encodeURIComponent(workId)}/production?view=documents`;
      onRequestNavigate(targetHref, personal ? bt("새 작품 만들기", "Create a work") : bt("원고 목록", "Manuscript list"));
    }}>{personal ? bt("새 작품 만들기", "Create a work") : bt("원고 목록 바로 열기", "Open manuscript list")}<ArrowUpRight size={15} aria-hidden /></Link></footer>
    {/* 보조 도구라 주 행동(작품 열기·자리 찾기) 뒤에 접어 둔다. */}
    <HyperAutomationOsDisclosure />
  </section>;
}
