import "./production-hub-i18n";
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Filter,
  GitBranch,
  ListFilter,
  Plus,
  Users,
} from "lucide-react";
import { type FormEvent, useCallback, useMemo, useRef, useState } from "react";
import {
  forecastProductionSchedule,
  type ProductionProjectAggregate,
  type ProductionTask,
  type ProductionTaskStatus,
} from "@toonstudio/contracts/production";
import { canonicalProductionProcessKey } from "@toonstudio/contracts/production-workflow";
import type { ProductionClientCommand } from "./production-api";
import {
  PRODUCTION_PROCESS_LABELS,
  scheduleRiskLabel,
  scopeKindLabel,
  taskStatusLabel,
  type ProductionLocalize,
  type ScheduleRiskLevel,
} from "./production-labels";
import { deriveProductionOperationsOverview } from "./production-episode-operations";
import { deriveAssignmentWorkload } from "./production-management-overview";
import { deriveProductionRiskIntelligence, type ProductionRiskSignal } from "./production-risk-intelligence";
import { ProductionBatchScheduleSuite } from "./ProductionBatchScheduleSuite";
import { ProductionNotionKnowledgeCalendarSuite } from "./ProductionLorebookKnowledgeCalendarSuite";
import { ProductionFold } from "./ProductionFold";
import { ProductionPmsBlueprintSuite } from "./ProductionPmsBlueprintSuite";
import { ScheduleCapacityTimelineSvg } from "./ProductionVisualCharts";
import {
  ScheduleCalendarView,
  ScheduleInlineTaskEditor,
  ScheduleListView,
  type ScheduleViewSharedProps,
  type TaskInlineDraft,
} from "./ProductionScheduleViews";
import "./production-schedule-workspace.css";
import { ScheduleFlowView } from "./schedule-flow/ScheduleFlowView";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";
import { hubText } from "./production-hub-text";

export type ScheduleView = "timeline" | "calendar" | "list" | "workload" | "flow";
export type ScheduleSortKey = "due-asc" | "risk-desc" | "hours-desc" | "title-asc";
type ExecuteCommand = (command: ProductionClientCommand, message: string) => Promise<void>;
type RiskLevel = ScheduleRiskLevel;

export interface ProductionScheduleWorkspaceProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly execute: ExecuteCommand;
  readonly canEdit: boolean;
}

const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DATE_LABEL_OPTIONS: Intl.DateTimeFormatOptions = { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short" };
const formatDateLabelText = (value: Date): string => new Intl.DateTimeFormat(getCurrentUiLocale(), DATE_LABEL_OPTIONS).format(value);
const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const STATUS_OPTIONS: readonly ProductionTaskStatus[] = [
  "draft",
  "needs-input",
  "ready",
  "in-progress",
  "internal-review",
  "external-review",
  "changes-requested",
  "conditionally-approved",
  "approved",
  "done",
  "blocked",
  "paused",
  "cancelled",
  "out-of-scope",
];
const PROCESS_OPTIONS = Object.keys(PRODUCTION_PROCESS_LABELS);
const FOCUS_OUTLINE = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const VIEW_TAB_BTN = `min-h-9 pointer-coarse:min-h-11 rounded-lg px-3 text-xs font-semibold [word-break:keep-all] ${FOCUS_OUTLINE}`;
const TOOLBAR_BTN = `min-h-9 pointer-coarse:min-h-11 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised [word-break:keep-all] ${FOCUS_OUTLINE}`;
const FILTER_LABEL = "flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-line bg-card px-3 text-xs text-fg-2";
const ROW_CONTROL = `min-h-9 pointer-coarse:min-h-11 max-w-full rounded-lg border border-line bg-panel px-2 text-xs text-fg disabled:opacity-60 ${FOCUS_OUTLINE}`;
const ROW_ACTION_BTN = `min-h-9 pointer-coarse:min-h-11 rounded-md border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-50 [word-break:keep-all] ${FOCUS_OUTLINE}`;

const RISK_PRIORITY: Readonly<Record<RiskLevel, number>> = {
  overdue: 5,
  predicted: 4,
  forecast: 3,
  attention: 2,
  normal: 1,
};

/** KST(Asia/Seoul, UTC+9) 기준 YYYY-MM-DD 날짜 문자열을 반환해 자정·월말·연말 경계 드리프트를 방지한다. */
function dateOnly(value: Date): string {
  const kst = new Date(value.getTime() + KST_OFFSET_MS);
  const year = kst.getUTCFullYear();
  const month = String(kst.getUTCMonth() + 1).padStart(2, "0");
  const day = String(kst.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  const match = DATE_ONLY_PATTERN.exec(trimmed);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const utcCheck = new Date(Date.UTC(year, month - 1, day));
    if (Number.isFinite(utcCheck.getTime()) && utcCheck.getUTCFullYear() === year && utcCheck.getUTCMonth() === month - 1 && utcCheck.getUTCDate() === day) {
      return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    }
    return null;
  }
  const date = new Date(trimmed);
  return Number.isFinite(date.getTime()) ? date : null;
}

function dueIsoFromDateInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = parseDate(trimmed);
  if (!parsed) return null;
  const key = dateOnly(parsed);
  const year = Number(key.slice(0, 4));
  if (year < 1970 || year > 2100) return null;
  return new Date(`${key}T09:00:00+09:00`).toISOString();
}

function addDays(value: Date, amount: number): Date {
  return new Date(value.getTime() + amount * DAY_MS);
}

function startOfDay(value: Date): Date {
  const kst = new Date(value.getTime() + KST_OFFSET_MS);
  return new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()) - KST_OFFSET_MS);
}

function formatDueRelativeBadge(task: ProductionTask, now: Date): string {
  if (task.status === "done" || task.status === "approved") return "완료";
  const due = parseDate(task.dueAt);
  if (!due) return "마감 미정";
  const diffDays = Math.round((startOfDay(due).getTime() - startOfDay(now).getTime()) / DAY_MS);
  if (diffDays === 0) return "D-Day";
  if (diffDays > 0) return `D-${diffDays}`;
  return `D+${Math.abs(diffDays)} 지연`;
}

function taskRisk(
  task: ProductionTask,
  now: Date,
  signals: readonly ProductionRiskSignal[] = [],
  slackHours?: number | null,
): RiskLevel {
  if (["done", "approved", "cancelled", "out-of-scope"].includes(task.status)) return "normal";
  const due = parseDate(task.dueAt);
  if (due && due.getTime() < now.getTime()) return "overdue";
  if (signals.some((signal) => signal.source === "derived" && (signal.severity === "critical" || signal.severity === "high"))) return "predicted";
  if (typeof slackHours === "number" && slackHours < 0) return "forecast";
  if (task.status === "blocked" || task.status === "changes-requested") return "attention";
  if (due && startOfDay(due).getTime() - startOfDay(now).getTime() <= DAY_MS * 2) return "attention";
  return "normal";
}

function assignmentLabel(aggregate: ProductionProjectAggregate, assignmentId: string): string {
  const assignment = aggregate.assignments.find((entry) => entry.id === assignmentId);
  const party = assignment ? aggregate.parties.find((entry) => entry.id === assignment.partyId) : null;
  return party?.publicDisplayName ?? assignmentId;
}

/** 공정 코드를 사람이 읽는 공정명으로. 팀 공정 설정의 이름은 이 표면에서 알 수 없어 정본 이름표를 쓴다. */
function processLabel(processKey: string, localize: ProductionLocalize): string {
  const label = PRODUCTION_PROCESS_LABELS[canonicalProductionProcessKey(processKey)];
  return label ? localize(label.ko, label.en) : processKey;
}

function taskHours(task: ProductionTask): number {
  return task.estimateHours?.likely ?? 0;
}

function scopeLabel(task: ProductionTask, localize: ProductionLocalize): string {
  return `${scopeKindLabel(task.scope.kind, localize)} · ${task.scope.id}`;
}

function riskClass(risk: RiskLevel): string {
  if (risk === "overdue") return "border-bad/35 bg-bad/10 text-bad";
  if (risk === "predicted") return "border-warn/50 bg-warn/15 text-warn";
  if (risk === "attention" || risk === "forecast") return "border-warn/35 bg-warn/10 text-warn";
  return "border-line bg-raised text-fg-2";
}

function statusClass(status: ProductionTaskStatus): string {
  if (status === "done" || status === "approved") return "border-good/35 bg-good/10 text-good";
  if (status === "blocked" || status === "changes-requested") return "border-bad/35 bg-bad/10 text-bad";
  if (status === "in-progress" || status === "internal-review" || status === "external-review") return "border-accent/35 bg-accent-soft text-accent";
  if (status === "paused" || status === "needs-input") return "border-warn/35 bg-warn/10 text-warn";
  return "border-line bg-raised text-fg-2";
}

export function ProductionScheduleWorkspace({
  aggregate,
  execute,
  canEdit,
}: ProductionScheduleWorkspaceProps) {
  const t = useT();
  const bt = useBilingual("ProductionScheduleWorkspace.labels");
  const now = useMemo(() => new Date(), []);
  const schedule = useMemo(() => forecastProductionSchedule(aggregate, now), [aggregate, now]);
  const dueDates = aggregate.tasks.map((task) => parseDate(task.dueAt)).filter((date): date is Date => date !== null);
  const initialStart = dueDates.length > 0
    ? addDays(new Date(Math.min(...dueDates.map((date) => date.getTime()))), -3)
    : addDays(now, -2);
  const [view, setView] = useState<ScheduleView>("timeline");
  const [windowStart, setWindowStart] = useState(startOfDay(initialStart));
  const [query, setQuery] = useState("");
  const [assignmentFilter, setAssignmentFilter] = useState("all");
  const [riskFilter, setRiskFilter] = useState<"all" | RiskLevel>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | ProductionTaskStatus>("all");
  const [sortBy, setSortBy] = useState<ScheduleSortKey>("due-asc");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState<TaskInlineDraft | null>(null);
  const lastEditTriggerTaskIdRef = useRef<string | null>(null);
  const shouldAutoFocusEditorRef = useRef(false);

  const activeAssignments = useMemo(
    () => aggregate.assignments.filter((entry) => entry.status === "active"),
    [aggregate.assignments],
  );
  const riskTranslate = useMemo(
    () => (key: string, fallback: string, values?: Readonly<Record<string, string | number>>) =>
      values ? t(key, values, fallback) : t(key, fallback),
    [t],
  );
  const riskIntelligence = useMemo(() => {
    const operations = deriveProductionOperationsOverview(aggregate, now);
    return deriveProductionRiskIntelligence(aggregate, {
      now,
      operations,
      workload: deriveAssignmentWorkload(aggregate, now),
      translate: riskTranslate,
    });
  }, [aggregate, now, riskTranslate]);
  const riskSignalsByTask = useMemo(() => {
    const byTask = new Map<string, ProductionRiskSignal[]>();
    for (const signal of riskIntelligence.signals) {
      if (!signal.taskId) continue;
      const current = byTask.get(signal.taskId) ?? [];
      current.push(signal);
      byTask.set(signal.taskId, current);
    }
    return byTask;
  }, [riskIntelligence.signals]);

  const days = useMemo(
    () => Array.from({ length: 14 }, (_, index) => addDays(windowStart, index)),
    [windowStart],
  );

  const hasActiveFilters = query.trim().length > 0 || assignmentFilter !== "all" || riskFilter !== "all" || statusFilter !== "all" || selectedDate !== null;
  const resetFilters = () => {
    setQuery("");
    setAssignmentFilter("all");
    setRiskFilter("all");
    setStatusFilter("all");
    setSelectedDate(null);
  };

  const tasks = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("ko-KR");
    const filtered = aggregate.tasks.filter((task) => {
      const localizedProcess = processLabel(task.processKey, bt).toLocaleLowerCase("ko-KR");
      const localizedScope = scopeLabel(task, bt).toLocaleLowerCase("ko-KR");
      const assigneeNames = task.assignmentIds.map((id) => assignmentLabel(aggregate, id).toLocaleLowerCase("ko-KR")).join(" ");
      const matchesQuery = !normalized || [task.title, task.processKey, localizedProcess, task.scope.id, localizedScope, assigneeNames].some((field) => field.toLocaleLowerCase("ko-KR").includes(normalized));
      const matchesAssignment = assignmentFilter === "all" ? true : assignmentFilter === "unassigned" ? task.assignmentIds.length === 0 : task.assignmentIds.includes(assignmentFilter);
      const matchesStatus = statusFilter === "all" || task.status === statusFilter;
      const risk = taskRisk(task, now, riskSignalsByTask.get(task.id), schedule.byTaskId[task.id]?.slackHours);
      const matchesRisk = riskFilter === "all" || riskFilter === risk;
      return matchesQuery && matchesAssignment && matchesStatus && matchesRisk;
    });

    if (sortBy === "due-asc") {
      return [...filtered].sort((left, right) => {
        const leftDue = parseDate(left.dueAt)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const rightDue = parseDate(right.dueAt)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        if (leftDue !== rightDue) return leftDue - rightDue;
        return left.title.localeCompare(right.title, "ko");
      });
    }
    if (sortBy === "risk-desc") {
      return [...filtered].sort((left, right) => {
        const leftRisk = RISK_PRIORITY[taskRisk(left, now, riskSignalsByTask.get(left.id), schedule.byTaskId[left.id]?.slackHours)];
        const rightRisk = RISK_PRIORITY[taskRisk(right, now, riskSignalsByTask.get(right.id), schedule.byTaskId[right.id]?.slackHours)];
        if (rightRisk !== leftRisk) return rightRisk - leftRisk;
        return left.title.localeCompare(right.title, "ko");
      });
    }
    if (sortBy === "hours-desc") {
      return [...filtered].sort((left, right) => taskHours(right) - taskHours(left));
    }
    return [...filtered].sort((left, right) => left.title.localeCompare(right.title, "ko"));
  }, [aggregate, assignmentFilter, bt, now, query, riskFilter, riskSignalsByTask, schedule.byTaskId, sortBy, statusFilter]);

  const saveTask = useCallback((task: ProductionTask, patch: Partial<ProductionTask>, message: string) => {
    if (!canEdit) return;
    void execute({ type: "upsert-task", task: { ...task, ...patch } }, message);
  }, [canEdit, execute]);

  const shiftTaskDueByDays = useCallback((task: ProductionTask, deltaDays: number) => {
    if (!canEdit) return;
    const base = parseDate(task.dueAt) ?? startOfDay(now);
    const nextDate = addDays(startOfDay(base), deltaDays);
    const nextIso = new Date(`${dateOnly(nextDate)}T09:00:00+09:00`).toISOString();
    const label = formatI18nTemplate(hubText(deltaDays > 0 ? "+{v0}일" : "{v0}일"), { v0: deltaDays });
    saveTask(task, { dueAt: nextIso }, formatI18nTemplate(hubText("{v0} 마감일을 {v1} 조정했어요."), { v0: task.title, v1: label }));
  }, [canEdit, now, saveTask]);

  const jumpToTaskWindow = useCallback((task: ProductionTask) => {
    const due = parseDate(task.dueAt);
    if (!due) return;
    setWindowStart(startOfDay(addDays(due, -3)));
  }, []);

  const openInlineEditor = useCallback((task: ProductionTask) => {
    const due = parseDate(task.dueAt);
    lastEditTriggerTaskIdRef.current = task.id;
    shouldAutoFocusEditorRef.current = true;
    setEditingDraft({
      taskId: task.id,
      title: task.title,
      processKey: canonicalProductionProcessKey(task.processKey),
      assignmentId: task.assignmentIds[0] ?? "",
      likelyHours: String(taskHours(task)),
      dueDate: due ? dateOnly(due) : "",
    });
  }, []);

  const closeInlineEditor = useCallback((taskId?: string) => {
    const targetId = taskId ?? editingDraft?.taskId ?? lastEditTriggerTaskIdRef.current;
    shouldAutoFocusEditorRef.current = false;
    setEditingDraft(null);
    const restore = () => {
      if (!targetId || typeof document === "undefined") return;
      const buttons = document.querySelectorAll<HTMLButtonElement>("button[data-schedule-edit-trigger]");
      for (const button of buttons) {
        if (button.getAttribute("data-schedule-edit-trigger") === targetId) {
          button.focus();
          break;
        }
      }
    };
    restore();
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(restore);
    }
  }, [editingDraft?.taskId]);

  const handleTitleInputMount = useCallback((node: HTMLInputElement | null) => {
    if (node && shouldAutoFocusEditorRef.current) {
      shouldAutoFocusEditorRef.current = false;
      node.focus();
    }
  }, []);

  const submitInlineEditor = useCallback((event: FormEvent<HTMLFormElement>, task: ProductionTask) => {
    event.preventDefault();
    if (!canEdit || !editingDraft || editingDraft.taskId !== task.id) return;
    const nextTitle = editingDraft.title.trim() || task.title;
    const parsedLikely = Number(editingDraft.likelyHours);
    const likely = Number.isFinite(parsedLikely) && parsedLikely >= 0 ? Math.min(999, Math.round(parsedLikely)) : taskHours(task);
    const nextDueAt = editingDraft.dueDate.trim() === "" ? null : (dueIsoFromDateInput(editingDraft.dueDate) ?? task.dueAt);
    saveTask(
      task,
      {
        title: nextTitle,
        processKey: editingDraft.processKey,
        assignmentIds: editingDraft.assignmentId ? [editingDraft.assignmentId] : [],
        estimateHours: { optimistic: Math.max(1, Math.floor(likely * 0.6)), likely, pessimistic: Math.max(likely + 2, Math.ceil(likely * 1.5)) },
        dueAt: nextDueAt,
      },
      `${nextTitle} 세부 일정을 저장했어요.`,
    );
    closeInlineEditor(task.id);
  }, [canEdit, closeInlineEditor, editingDraft, saveTask]);

  const createTask = async () => {
    if (!canEdit) return;
    const producer = aggregate.assignments.find((assignment) => assignment.status === "active" && assignment.roleType === "producer");
    const task: ProductionTask = {
      id: `task-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`,
      projectId: aggregate.projectId,
      scope: { kind: "project", id: aggregate.projectId, ancestors: [] },
      processKey: aggregate.workflowProfile?.steps[0]?.key ?? "planning",
      title: "새 제작 작업",
      status: "draft",
      assignmentIds: producer ? [producer.id] : [],
      reviewerAssignmentIds: [],
      inputRevisionRefs: [],
      outputDeliverableIds: [],
      dependencyTaskIds: [],
      dueAt: addDays(now, 7).toISOString(),
      estimateHours: { optimistic: 2, likely: 4, pessimistic: 8 },
      completionCriteria: ["완료 기준을 정의하세요."],
      sourceAgreementMilestoneId: null,
    };
    await execute({ type: "upsert-task", task }, "새 제작 작업을 만들었어요.");
  };

  const workload = useMemo(() => activeAssignments
    .map((assignment) => {
      const assignedTasks = tasks.filter((task) => task.assignmentIds.includes(assignment.id));
      return {
        assignment,
        name: assignmentLabel(aggregate, assignment.id),
        tasks: assignedTasks,
        hours: assignedTasks.reduce((sum, task) => sum + taskHours(task), 0),
        attention: assignedTasks.filter((task) => taskRisk(task, now, riskSignalsByTask.get(task.id), schedule.byTaskId[task.id]?.slackHours) !== "normal").length,
      };
    })
    .filter((entry) => entry.tasks.length > 0)
    .sort((left, right) => right.hours - left.hours), [activeAssignments, aggregate, now, riskSignalsByTask, schedule.byTaskId, tasks]);

  const calendarTasksByDateKey = useMemo(() => {
    const map = new Map<string, ProductionTask[]>();
    for (const day of days) map.set(dateOnly(day), []);
    for (const task of tasks) {
      const due = parseDate(task.dueAt);
      if (!due) continue;
      const key = dateOnly(due);
      if (map.has(key)) {
        const list = map.get(key) ?? [];
        list.push(task);
        map.set(key, list);
      }
    }
    return map;
  }, [days, tasks]);

  const calendarOutsideOrUndatedTasks = useMemo(() => {
    const windowKeys = new Set(days.map((day) => dateOnly(day)));
    return tasks.filter((task) => {
      const due = parseDate(task.dueAt);
      return !due || !windowKeys.has(dateOnly(due));
    });
  }, [days, tasks]);

  const riskForTask = (task: ProductionTask) => taskRisk(task, now, riskSignalsByTask.get(task.id), schedule.byTaskId[task.id]?.slackHours);
  const overdueCount = tasks.filter((task) => riskForTask(task) === "overdue").length;
  const predictedCount = tasks.filter((task) => riskForTask(task) === "predicted").length;
  const forecastCount = tasks.filter((task) => riskForTask(task) === "forecast").length;
  const attentionCount = tasks.filter((task) => riskForTask(task) === "attention").length;
  const scheduledHours = tasks.reduce((sum, task) => sum + taskHours(task), 0);
  const formatDateLabel = useCallback((value: Date) => formatDateLabelText(value), []);

  const sharedViewProps = useMemo<ScheduleViewSharedProps>(() => ({
    aggregate,
    canEdit,
    now,
    bt,
    statusOptions: STATUS_OPTIONS,
    processOptions: PROCESS_OPTIONS,
    activeAssignments,
    riskSignalsByTask,
    forecastByTaskId: schedule.byTaskId,
    editingDraft,
    onChangeDraft: setEditingDraft,
    onOpenEditor: openInlineEditor,
    onCloseEditor: closeInlineEditor,
    onSubmitEditor: submitInlineEditor,
    onTitleInputMount: handleTitleInputMount,
    onSaveTask: saveTask,
    onShiftTaskDueByDays: shiftTaskDueByDays,
    onJumpToTaskWindow: jumpToTaskWindow,
    parseDate,
    dateOnly,
    dueIsoFromDateInput,
    formatDateLabel,
    formatDueRelativeBadge,
    taskRisk,
    assignmentLabel,
    processLabel,
    scopeLabel,
    taskHours,
    riskClass,
    statusClass,
  }), [activeAssignments, aggregate, bt, canEdit, closeInlineEditor, editingDraft, formatDateLabel, handleTitleInputMount, jumpToTaskWindow, now, openInlineEditor, riskSignalsByTask, saveTask, schedule.byTaskId, shiftTaskDueByDays, submitInlineEditor]);

  const renderEmptyFilteredTasks = () => (
    <div className="flex flex-col items-center justify-center gap-3 p-10 text-center">
      <p className="text-sm font-semibold text-fg-2 [word-break:keep-all]">{t("productionHub.schedule.emptyFilteredTasks", "현재 필터에 맞는 작업이 없어요.")}</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {hasActiveFilters ? <button type="button" onClick={resetFilters} className={TOOLBAR_BTN}>{hubText("필터 초기화")}</button> : null}
        <button type="button" disabled={!canEdit} onClick={() => void createTask()} className={buttonClass({ size: "sm" })}><Plus className="size-4" aria-hidden="true" />{hubText("새 작업 추가")}</button>
      </div>
    </div>
  );

  const viewLabels: Readonly<Record<ScheduleView, string>> = {
    timeline: hubText("타임라인"), calendar: hubText("캘린더"), list: hubText("목록"), workload: hubText("워크로드"), flow: bt("흐름", "Flow"),
  };
  return (
    <section className="overflow-hidden" data-production-schedule-workspace>
      <header className="border-b border-line pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="min-w-0 text-lg font-semibold text-fg [word-break:keep-all]">{hubText("일정·용량 작업실")}</h2>
          <button type="button" className={buttonClass({ size: "sm" })} disabled={!canEdit} onClick={() => void createTask()}><Plus className="size-4" aria-hidden="true" />{hubText("작업 추가")}</button>
        </div>
        <p role="status" className="sr-only">{formatI18nTemplate(hubText("작업 {v0}건 표시 중"), { v0: tasks.length })}</p>
        <ProductionFold
          icon={ListFilter}
          label={bt("보기·거르기", "View & filter")}
          testId="schedule-view-tools"
          note={<span className="shrink-0 text-xs font-normal text-fg-3">{viewLabels[view]}</span>}
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="production-schedule-view-switcher flex flex-wrap rounded-xl border border-line bg-card p-1" role="group" aria-label={hubText("일정 보기 방식")}>
              <button type="button" aria-pressed={view === "timeline"} className={cn(VIEW_TAB_BTN, view === "timeline" ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised")} onClick={() => setView("timeline")}>{hubText("타임라인")}</button>
              <button type="button" aria-pressed={view === "calendar"} className={cn(VIEW_TAB_BTN, view === "calendar" ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised")} onClick={() => setView("calendar")}>{hubText("캘린더")}</button>
              <button type="button" aria-pressed={view === "list"} className={cn(VIEW_TAB_BTN, view === "list" ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised")} onClick={() => setView("list")}>{hubText("목록")}</button>
              <button type="button" aria-pressed={view === "workload"} className={cn(VIEW_TAB_BTN, view === "workload" ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised")} onClick={() => setView("workload")}>{hubText("워크로드")}</button>
              <button type="button" aria-pressed={view === "flow"} className={cn(VIEW_TAB_BTN, view === "flow" ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised")} onClick={() => setView("flow")}>{bt("흐름", "Flow")}</button>
            </div>
            <label className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs text-fg-2">
              <span className="[word-break:keep-all]">{hubText("시작일")}</span>
              <input type="date" aria-label={hubText("구간 시작일 선택")} value={dateOnly(windowStart)} onChange={(event) => { const parsed = parseDate(event.target.value); if (parsed) setWindowStart(startOfDay(parsed)); }} className={cn("min-w-0 rounded bg-transparent font-semibold tabular-nums text-fg", FOCUS_OUTLINE)} />
            </label>
            <button type="button" onClick={() => setWindowStart(startOfDay(addDays(now, -2)))} className={TOOLBAR_BTN}>{hubText("오늘 기준")}</button>
            <button type="button" onClick={() => setWindowStart(startOfDay(initialStart))} className={TOOLBAR_BTN}>{hubText("첫 마감 기준")}</button>
          </div>
          <div className="production-schedule-filter-toolbar mt-3 flex flex-wrap items-center gap-2">
            <label className={cn("production-schedule-search-label min-w-0 flex-1 sm:min-w-52", FILTER_LABEL)}>
              <ListFilter className="size-4 shrink-0 text-fg-3" aria-hidden="true" />
              <input type="search" enterKeyHint="search" aria-label={hubText("작업 검색")} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={hubText("작업, 공정, 담당자, 범위 검색")} className={cn("min-w-0 flex-1 rounded bg-transparent text-fg", FOCUS_OUTLINE)} />
            </label>
            <label className={FILTER_LABEL}><Users className="size-4 shrink-0 text-fg-3" aria-hidden="true" /><span className="sr-only">{hubText("담당자 필터")}</span><select aria-label={hubText("담당자 필터")} value={assignmentFilter} onChange={(event) => setAssignmentFilter(event.target.value)} className={cn("min-w-0 rounded bg-transparent font-semibold text-fg", FOCUS_OUTLINE)}><option value="all">{hubText("모든 담당자")}</option><option value="unassigned">{hubText("담당 미지정")}</option>{activeAssignments.map((assignment) => <option key={assignment.id} value={assignment.id}>{assignmentLabel(aggregate, assignment.id)}</option>)}</select></label>
            <label className={FILTER_LABEL}><Filter className="size-4 shrink-0 text-fg-3" aria-hidden="true" /><span className="sr-only">{hubText("위험 필터")}</span><select aria-label={hubText("위험 필터")} value={riskFilter} onChange={(event) => setRiskFilter(event.target.value as typeof riskFilter)} className={cn("min-w-0 rounded bg-transparent font-semibold text-fg", FOCUS_OUTLINE)}><option value="all">{hubText("모든 위험")}</option><option value="overdue">{t("productionHub.status.scheduleOverdue", "기한 초과")}</option><option value="predicted">{hubText("예측 위험")}</option><option value="forecast">{t("productionHub.status.scheduleForecastOverrun", "예상 초과")}</option><option value="attention">{hubText("주의 필요")}</option><option value="normal">{hubText("정상")}</option></select></label>
            <label className={FILTER_LABEL}><span className="sr-only">{hubText("상태 필터")}</span><select aria-label={hubText("상태 필터")} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)} className={cn("min-w-0 rounded bg-transparent font-semibold text-fg", FOCUS_OUTLINE)}><option value="all">{hubText("모든 상태")}</option>{STATUS_OPTIONS.map((status) => <option key={status} value={status}>{taskStatusLabel(status, bt)}</option>)}</select></label>
            <label className={FILTER_LABEL}><span className="sr-only">{hubText("작업 정렬")}</span><select aria-label={hubText("작업 정렬")} value={sortBy} onChange={(event) => setSortBy(event.target.value as ScheduleSortKey)} className={cn("min-w-0 rounded bg-transparent font-semibold text-fg", FOCUS_OUTLINE)}><option value="due-asc">{hubText("마감 빠른순")}</option><option value="risk-desc">{hubText("위험 높은순")}</option><option value="hours-desc">{hubText("공수 큰순")}</option><option value="title-asc">{hubText("제목 가나다순")}</option></select></label>
          </div>
          <details className="group/summary mt-3 rounded-xl border border-line bg-panel/60">
            <summary className={cn("flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 text-xs font-semibold text-fg hover:bg-raised [&::-webkit-details-marker]:hidden", FOCUS_OUTLINE)}>
              <span className="inline-flex items-center gap-1.5 [word-break:keep-all]">
                <ChevronRight className="size-4 shrink-0 text-fg-3 transition-transform group-open/summary:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
                {bt("위험·공수 요약", "Risk & workload summary")}
              </span>
              <span className="shrink-0 tabular-nums text-fg-3">
                {formatI18nTemplate(hubText("{v0}건"), { v0: tasks.length })} · {scheduledHours}h
              </span>
            </summary>
            <div className="space-y-3 border-t border-line p-3">
              <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-8">
                <div className="rounded-xl border border-line bg-card p-3"><p className="text-xs font-bold text-fg-3 [word-break:keep-all]">{hubText("표시 작업")}</p><p className="mt-1 text-xl font-semibold tabular-nums text-fg">{tasks.length}</p></div>
                <div className={cn("rounded-xl border p-3", overdueCount > 0 ? "border-bad/30 bg-bad/10" : "border-line bg-card")}><p className="text-xs font-bold text-fg-3 [word-break:keep-all]">{t("productionHub.status.scheduleOverdue", "기한 초과")}</p><p className="mt-1 text-xl font-semibold tabular-nums text-fg">{overdueCount}</p></div>
                <div className={cn("rounded-xl border p-3", predictedCount > 0 ? "border-warn/40 bg-warn/15" : "border-line bg-card")}><p className="text-xs font-bold text-fg-3 [word-break:keep-all]">{hubText("예측 위험")}</p><p className="mt-1 text-xl font-semibold tabular-nums text-fg">{predictedCount}</p></div>
                <div className={cn("rounded-xl border p-3", forecastCount > 0 ? "border-warn/30 bg-warn/10" : "border-line bg-card")}><p className="text-xs font-bold text-fg-3 [word-break:keep-all]">{t("productionHub.status.scheduleForecastOverrun", "예상 초과")}</p><p className="mt-1 text-xl font-semibold tabular-nums text-fg">{forecastCount}</p></div>
                <div className={cn("rounded-xl border p-3", attentionCount > 0 ? "border-warn/30 bg-warn/10" : "border-line bg-card")}><p className="text-xs font-bold text-fg-3 [word-break:keep-all]">{hubText("주의 필요")}</p><p className="mt-1 text-xl font-semibold tabular-nums text-fg">{attentionCount}</p></div>
                <div className="rounded-xl border border-line bg-card p-3"><p className="text-xs font-bold text-fg-3 [word-break:keep-all]">{hubText("예상 공수")}</p><p className="mt-1 text-xl font-semibold tabular-nums text-fg">{scheduledHours}h</p></div>
                <div className="rounded-xl border border-line bg-card p-3"><p className="text-xs font-bold text-fg-3 [word-break:keep-all]">{hubText("활성 담당")}</p><p className="mt-1 text-xl font-semibold tabular-nums text-fg">{workload.length}</p></div>
                <div className="rounded-xl border border-line bg-card p-3"><p className="text-xs font-bold text-fg-3 [word-break:keep-all]">{hubText("의존 연결")}</p><p className="mt-1 text-xl font-semibold tabular-nums text-fg">{tasks.reduce((sum, task) => sum + task.dependencyTaskIds.length, 0)}</p></div>
              </div>
              <ScheduleCapacityTimelineSvg
                items={tasks.slice(0, 4).map((task, idx) => {
                  const due = parseDate(task.dueAt);
                  const dueIndex = due ? Math.round((startOfDay(due).getTime() - windowStart.getTime()) / DAY_MS) : 0;
                  const spanDays = Math.max(1, Math.ceil(taskHours(task) / 8));
                  const risk = riskForTask(task);
                  return {
                    label: `${idx + 1}. ${processLabel(task.processKey, bt)} ${taskHours(task)}h`,
                    startRatio: Math.max(0, (dueIndex - spanDays + 1) / 14),
                    spanRatio: spanDays / 14,
                    tone: risk === "overdue" ? "bad" : risk === "predicted" || risk === "forecast" || risk === "attention" ? "warn" : "accent",
                  };
                })}
              />
            </div>
          </details>
        </ProductionFold>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold tabular-nums text-fg">{formatI18nTemplate(hubText("표시 구간: {v0} – {v1}"), { v0: dateOnly(days[0]!), v1: dateOnly(days.at(-1)!) })}</span>
            {selectedDate ? <span data-selected-date-badge={selectedDate} className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 rounded-xl border border-accent/40 bg-accent-soft px-3 text-xs font-bold tabular-nums text-accent">{formatI18nTemplate(hubText("선택 날짜: {v0}"), { v0: selectedDate })}</span> : null}
            {hasActiveFilters ? <button type="button" onClick={resetFilters} className={TOOLBAR_BTN}>{hubText("필터 초기화")}</button> : null}
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" className={buttonClass({ variant: "quiet", size: "icon" })} aria-label={hubText("이전 2주")} onClick={() => setWindowStart((value) => addDays(value, -14))}><ChevronLeft className="size-4" /></button>
            <button type="button" className={buttonClass({ variant: "quiet", size: "icon" })} aria-label={hubText("다음 2주")} onClick={() => setWindowStart((value) => addDays(value, 14))}><ChevronRight className="size-4" /></button>
          </div>
        </div>
      </header>

      {view === "timeline" ? (
        <div className="production-schedule-timeline-scroll">
          <div>
            <div className="production-schedule-timeline-grid grid border-b border-line bg-card">
              <div className="production-schedule-sticky-col flex items-center justify-between border-r border-line bg-card px-3 py-2">
                <span className="text-xs font-bold text-fg">{hubText("작업 · 담당 · 마감 제어")}</span>
                <span className="text-xs font-semibold text-fg-3">{formatI18nTemplate(hubText("{v0}건"), { v0: tasks.length })}</span>
              </div>
              {days.map((day) => {
                const today = dateOnly(day) === dateOnly(now);
                return <div key={day.toISOString()} className={cn("border-r border-line px-1 py-2 text-center text-xs font-semibold", today ? "bg-accent-soft text-accent" : "text-fg-3")}>{formatDateLabelText(day)}</div>;
              })}
            </div>

            {tasks.map((task) => {
              const due = parseDate(task.dueAt);
              const dueIndex = due ? Math.round((startOfDay(due).getTime() - windowStart.getTime()) / DAY_MS) : -1;
              const durationDays = Math.max(1, Math.ceil(taskHours(task) / 8));
              const startIndex = Math.max(0, dueIndex - durationDays + 1);
              const isOutOfWindow = due !== null && (dueIndex < 0 || dueIndex >= 14);
              const taskSignals = riskSignalsByTask.get(task.id) ?? [];
              const taskForecast = schedule.byTaskId[task.id];
              const risk = taskRisk(task, now, taskSignals, taskForecast?.slackHours);
              const assignees = task.assignmentIds.map((id) => assignmentLabel(aggregate, id));
              const isEditing = editingDraft?.taskId === task.id;
              return (
                <div key={task.id} className="production-schedule-timeline-grid grid min-h-24 border-b border-line bg-panel/45">
                  <div className="production-schedule-sticky-col border-r border-line bg-card p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={cn("rounded-full border px-2 py-0.5 text-xs font-bold", statusClass(task.status))}>{taskStatusLabel(task.status, bt)}</span>
                          <span className={cn("rounded-full border px-2 py-0.5 text-xs font-bold", riskClass(risk))}>{scheduleRiskLabel(risk, bt)}</span>
                          <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2">{formatDueRelativeBadge(task, now)}</span>
                        </div>
                        <h3 title={task.title} className="production-schedule-task-title mt-2 text-sm font-bold text-fg">{task.title}</h3>
                        <p className="mt-1 text-xs text-fg-3">{processLabel(task.processKey, bt)} · {scopeLabel(task, bt)} · {assignees.length > 0 ? assignees.join(", ") : hubText("담당 미지정")}</p>
                        <p className="mt-1 text-xs text-fg-3">{formatI18nTemplate(hubText("기준 {v0} · 예상 {v1}{v2}"), { v0: taskForecast?.baselineDueAt ? dateOnly(new Date(taskForecast.baselineDueAt)) : hubText("미정"), v1: taskForecast ? dateOnly(new Date(taskForecast.forecastDueAt)) : hubText("미정"), v2: typeof taskForecast?.slackHours === "number" ? formatI18nTemplate(hubText(" · 여유 {v0}h"), { v0: taskForecast.slackHours }) : "" })}</p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-fg">{taskHours(task)}h</span>
                    </div>
                    <details className="group/row mt-2">
                      <summary aria-label={formatI18nTemplate(bt("{v0} 상태·마감 고치기", "Status & due date: {v0}"), { v0: task.title })} className={cn("inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-lg pr-2 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all] [&::-webkit-details-marker]:hidden", FOCUS_OUTLINE)}>
                        <ChevronRight className="size-4 transition-transform group-open/row:rotate-90 motion-reduce:transition-none" aria-hidden="true" />{bt("상태·마감 고치기", "Status & due date")}
                      </summary>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <select aria-label={formatI18nTemplate(hubText("{v0} 상태"), { v0: task.title })} value={task.status} disabled={!canEdit} className={cn(ROW_CONTROL, "font-semibold")} onChange={(event) => saveTask(task, { status: event.target.value as ProductionTaskStatus }, `${task.title} 상태를 변경했어요.`)}>{STATUS_OPTIONS.map((status) => <option key={status} value={status}>{taskStatusLabel(status, bt)}</option>)}</select>
                        <input type="date" aria-label={formatI18nTemplate(hubText("{v0} 마감일"), { v0: task.title })} value={due ? dateOnly(due) : ""} disabled={!canEdit} className={cn(ROW_CONTROL, "tabular-nums")} onChange={(event) => saveTask(task, { dueAt: dueIsoFromDateInput(event.target.value) }, `${task.title} 마감일을 변경했어요.`)} />
                        {task.dependencyTaskIds.length > 0 ? <span className="inline-flex items-center gap-1 text-xs tabular-nums text-fg-3"><GitBranch className="size-3" aria-hidden="true" />{formatI18nTemplate(hubText("선행 {v0}"), { v0: task.dependencyTaskIds.length })}</span> : null}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <button type="button" disabled={!canEdit} aria-label={formatI18nTemplate(hubText("{v0} 마감 1일 앞당기기"), { v0: task.title })} onClick={() => shiftTaskDueByDays(task, -1)} className={ROW_ACTION_BTN}>{hubText("-1일")}</button>
                          <button type="button" disabled={!canEdit} aria-label={formatI18nTemplate(hubText("{v0} 마감 1일 늦추기"), { v0: task.title })} onClick={() => shiftTaskDueByDays(task, 1)} className={ROW_ACTION_BTN}>{hubText("+1일")}</button>
                          <button type="button" disabled={!canEdit} aria-label={formatI18nTemplate(hubText("{v0} 마감 1주 늦추기"), { v0: task.title })} onClick={() => shiftTaskDueByDays(task, 7)} className={ROW_ACTION_BTN}>{hubText("+1주")}</button>
                          {isOutOfWindow ? <button type="button" onClick={() => jumpToTaskWindow(task)} className={cn("min-h-9 pointer-coarse:min-h-11 rounded-md border border-warn/40 bg-warn/10 px-2.5 text-xs font-semibold text-warn hover:bg-warn/20 [word-break:keep-all]", FOCUS_OUTLINE)}>{hubText("마감 구간으로 이동")}</button> : null}
                        </div>
                        <button type="button" data-schedule-edit-trigger={task.id} aria-expanded={isEditing} aria-label={formatI18nTemplate(hubText("{v0} 상세 편집"), { v0: task.title })} onClick={() => (isEditing ? closeInlineEditor(task.id) : openInlineEditor(task))} className={cn(ROW_ACTION_BTN, "bg-card text-fg")}>{isEditing ? hubText("편집 닫기") : hubText("상세 편집")}</button>
                      </div>
                    </details>
                    {taskSignals[0] ? <p className="mt-2 line-clamp-2 text-xs leading-4 text-warn">{taskSignals[0].summary}</p> : null}
                    <ScheduleInlineTaskEditor task={task} shared={sharedViewProps} />
                  </div>
                  {days.map((day, index) => {
                    const withinBar = dueIndex >= 0 && dueIndex < 14 && index >= startIndex && index <= dueIndex;
                    const isDue = dueIndex === index;
                    const today = dateOnly(day) === dateOnly(now);
                    return (
                      <div key={day.toISOString()} className={cn("relative border-r border-line/70", today && "bg-accent-soft/40")}>
                        {withinBar ? <div className={cn("absolute inset-y-7", index === startIndex ? "left-2 rounded-l-full" : "left-0", index === dueIndex ? "right-2 rounded-r-full" : "right-0", risk === "overdue" ? "bg-bad/45" : risk === "predicted" ? "bg-warn/55" : risk === "attention" || risk === "forecast" ? "bg-warn/45" : "bg-accent/35")} /> : null}
                        {isDue ? <div className={cn("absolute left-1/2 top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card", risk === "overdue" ? "bg-bad" : risk === "predicted" || risk === "attention" || risk === "forecast" ? "bg-warn" : "bg-accent")} title={formatI18nTemplate(hubText("{v0} 마감"), { v0: task.title })} /> : null}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {tasks.length === 0 ? renderEmptyFilteredTasks() : null}
          </div>
        </div>
      ) : null}

      {view === "calendar" ? (
        <ScheduleCalendarView
          days={days}
          tasks={tasks}
          calendarTasksByDateKey={calendarTasksByDateKey}
          calendarOutsideOrUndatedTasks={calendarOutsideOrUndatedTasks}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          onOpenListViewForSelectedDate={() => setView("list")}
          renderEmptyFilteredTasks={renderEmptyFilteredTasks}
          shared={sharedViewProps}
        />
      ) : null}

      {view === "list" ? (
        <ScheduleListView
          tasks={tasks}
          selectedDate={selectedDate}
          onClearSelectedDate={() => setSelectedDate(null)}
          renderEmptyFilteredTasks={renderEmptyFilteredTasks}
          shared={sharedViewProps}
        />
      ) : null}

      {view === "workload" ? (
        <div className="grid gap-4 p-4 lg:grid-cols-2 2xl:grid-cols-3">
          {workload.map(({ assignment, name, tasks: assignedTasks, hours, attention }) => {
            const target = 40;
            const ratio = Math.min(140, Math.round((hours / target) * 100));
            return (
              <article key={assignment.id} className="min-w-0 rounded-2xl border border-line bg-panel p-4">
                <header className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-sm font-semibold text-fg">{name}</p><p className="mt-1 text-xs text-fg-3">{assignment.publicCreditRole ?? assignment.roleType}</p></div><span className={cn("shrink-0 rounded-full border px-2 py-1 text-xs font-bold", ratio > 100 ? "border-bad/30 bg-bad/10 text-bad" : ratio > 80 ? "border-warn/30 bg-warn/10 text-warn" : "border-good/30 bg-good/10 text-good")}>{hours}h / {target}h</span></header>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-raised"><div className={cn("h-full rounded-full", ratio > 100 ? "bg-bad" : ratio > 80 ? "bg-warn" : "bg-good")} style={{ width: `${Math.min(100, ratio)}%` }} /></div>
                <div className="mt-3 flex items-center justify-between text-xs text-fg-3"><span>{formatI18nTemplate(hubText("{v0}개 작업"), { v0: assignedTasks.length })}</span><span>{formatI18nTemplate(hubText("{v0}개 주의"), { v0: attention })}</span></div>
                <div className="mt-4 space-y-2">
                  {assignedTasks.map((task) => {
                    const signals = riskSignalsByTask.get(task.id) ?? [];
                    const taskForecast = schedule.byTaskId[task.id];
                    const risk = taskRisk(task, now, signals, taskForecast?.slackHours);
                    return (
                      <div key={task.id} className="min-w-0 rounded-xl border border-line bg-card p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p title={task.title} className="production-schedule-task-title text-xs font-semibold text-fg">{task.title}</p>
                            <p className="mt-1 text-xs text-fg-3">{processLabel(task.processKey, bt)} · {taskHours(task)}h</p>
                          </div>
                          {risk === "normal"
                            ? <CheckCircle2 className="size-4 shrink-0 text-good" aria-label={hubText("일정 정상")} />
                            : <AlertTriangle className={cn("size-4 shrink-0", risk === "overdue" ? "text-bad" : "text-warn")} aria-label={scheduleRiskLabel(risk, bt)} />}
                        </div>
                        {signals[0] ? <p className="mt-2 text-xs leading-4 text-warn">{signals[0].summary}</p> : null}
                        {taskForecast ? <p className="mt-2 text-xs text-fg-3">{formatI18nTemplate(hubText("예상 {v0}{v1}"), { v0: dateOnly(new Date(taskForecast.forecastDueAt)), v1: typeof taskForecast.slackHours === "number" ? formatI18nTemplate(hubText(" · 여유 {v0}h"), { v0: taskForecast.slackHours }) : "" })}</p> : null}
                        <div className="mt-2 flex items-center justify-between text-xs"><span className="text-fg-3">{task.dueAt ? dateOnly(new Date(task.dueAt)) : hubText("마감 미정")}</span><span className={cn("rounded-full border px-1.5 py-0.5 font-bold", statusClass(task.status))}>{taskStatusLabel(task.status, bt)}</span></div>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
          {workload.length === 0 ? (
            <div className="col-span-full flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line p-10 text-center">
              <Clock3 className="mx-auto size-8 text-fg-3" />
              <p className="text-sm font-bold text-fg">{t("productionHub.schedule.emptyWorkload", "표시할 워크로드가 없어요")}</p>
              <p className="text-xs text-fg-2">{hubText("담당자를 지정한 작업이 생기면 역할별 용량이 표시돼요.")}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {hasActiveFilters ? <button type="button" onClick={resetFilters} className={TOOLBAR_BTN}>{hubText("필터 초기화")}</button> : null}
                <button type="button" onClick={() => setView("list")} className={cn("min-h-9 pointer-coarse:min-h-11 rounded-xl bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent/90 [word-break:keep-all]", FOCUS_OUTLINE)}>{hubText("목록 보기에서 작업 확인")}</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {view === "flow" ? <ScheduleFlowView tasks={tasks} isSample={aggregate.projectId === "sample-project"} empty={renderEmptyFilteredTasks} /> : null}

      {aggregate.projectId === "sample-project" ? (
        <ProductionFold icon={CalendarRange} label={bt("한꺼번에 잡기·계획 도구 (샘플)", "Bulk scheduling & planning tools (sample)")} testId="schedule-batch-tools">
          <div className="space-y-5">
            <ProductionBatchScheduleSuite />
            <ProductionPmsBlueprintSuite />
            <ProductionNotionKnowledgeCalendarSuite />
          </div>
        </ProductionFold>
      ) : null}
    </section>
  );
}
