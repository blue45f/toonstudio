import { AlertTriangle, BarChart3, Bot, CalendarDays, ChevronDown, Coins, CheckCircle2, ClipboardList, Clock3, Copy, GitBranch, LayoutDashboard, Link2, LoaderCircle, Play, Rocket, Save, Scissors, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { canonicalProductionProcessKey } from "@toonstudio/contracts/production-workflow";
import "./production-hub-i18n";
import { deriveCriticalPathSchedule, derivePersonalProductionInbox, deriveProductionFinancialForecast, deriveProductionFlowAnalytics, deriveScheduleRecoveryScenarios, evaluateReleaseReadiness, type EpisodeReleasePlan, type ExternalReviewAccess, type ExternalReviewPermission, type ProductionAutomationRule, type ProductionNotification, type ProductionProjectAggregate, type ProductionSavedView, type ProductionTask, type ResourceCalendar, type ScheduleBaseline, type ScheduleRecoveryScenario } from "@toonstudio/contracts/production";

import type { ProductionClientCommand } from "./production-api";
import { PRODUCTION_PROCESS_LABELS } from "./production-labels";
import { ProductionNotificationDigest } from "./ProductionNotificationDigest";
import { ProductionNotificationPolicyEditor } from "./ProductionNotificationPolicyEditor";
import { ProductionAutomationExecutionControl } from "./ProductionAutomationExecutionControl";

import { downloadBlob } from "../export/studio-export";
import { copyText } from "@/shared/lib/copy-text";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";
import { hostErrorText } from "../status-i18n/studio-host-reason-i18n"; import { productionErrorMessage } from "./production-error-message";
import { productionToneClass, type ProductionTone } from "./production-tone";
import { formatProductionDateTime } from "./production-format"; import { formatI18nTemplate, getCurrentUiLocale } from "@/shared/lib/i18n-bilingual-copy"; import { hubText } from "./production-hub-text";

type ControlView = "schedule" | "inbox" | "calendar" | "cuts" | "release" | "review" | "automation" | "analytics" | "views";

interface ProductionOperationsControlWorkspaceProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
  readonly canEdit: boolean;
  readonly canManage: boolean;
}

const DAY_MS = 86_400_000;
const CLOSED_STATUSES = new Set<ProductionTask["status"]>([
  "approved",
  "done",
  "cancelled",
  "out-of-scope",
]);
const VIEWS: readonly {
  readonly id: ControlView;
  readonly label: string;
  readonly description: string;
  readonly icon: LucideIcon;
}[] = [
  { id: "schedule", label: "일정 회복", description: "핵심 흐름·대안", icon: GitBranch },
  { id: "inbox", label: "개인 작업함", description: "내 업무·검수", icon: ClipboardList },
  { id: "calendar", label: "근무 캘린더", description: "휴가·가용량", icon: CalendarDays },
  { id: "cuts", label: "컷 분배", description: "컷 범위 배정", icon: Scissors },
  { id: "release", label: "연재 계획", description: "플랫폼·현지화", icon: Rocket },
  { id: "review", label: "외부 검수", description: "만료·워터마크", icon: Link2 },
  { id: "automation", label: "자동화·알림", description: "규칙·에스컬레이션", icon: Bot },
  { id: "analytics", label: "분석·예산", description: "병목·비용 전망", icon: BarChart3 },
  { id: "views", label: "저장된 보기", description: "개인화·공유", icon: LayoutDashboard },
];

function id(prefix: string): string {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
}

function formatMoney(currency: string, amountMinor: number): string {
  try {
    const formatter = new Intl.NumberFormat(getCurrentUiLocale(), { style: "currency", currency });
    const divisor = 10 ** (formatter.resolvedOptions().maximumFractionDigits ?? 2);
    return formatter.format(amountMinor / divisor);
  } catch {
    return `${currency} ${amountMinor.toLocaleString(getCurrentUiLocale())}`;
  }
}

function localToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function isoToLocalInput(value: Date): string {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

type ReviewPermissionPreset = "viewer" | "commenter" | "approver";

function reviewPermissionsFor(preset: ReviewPermissionPreset): readonly ExternalReviewPermission[] {
  if (preset === "viewer") return ["view"];
  if (preset === "commenter") return ["view", "comment"];
  return ["view", "comment", "approve"];
}

function reviewPermissionPresetOf(permissions: readonly ExternalReviewPermission[]): ReviewPermissionPreset {
  if (permissions.includes("approve")) return "approver";
  if (permissions.includes("comment")) return "commenter";
  return "viewer";
}

function reviewPresetLabel(preset: ReviewPermissionPreset): string {
  if (preset === "viewer") return "보기 전용";
  if (preset === "commenter") return "보기·댓글";
  return "보기, 댓글, 승인";
}

function Pill({ children, tone = "neutral" }: { readonly children: ReactNode; readonly tone?: ProductionTone }) {
  return (
    <span className={cn("inline-flex min-h-6 items-center rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums", productionToneClass(tone))}>
      {children}
    </span>
  );
}

function assignmentName(aggregate: ProductionProjectAggregate, assignmentId: string): string {
  const assignment = aggregate.assignments.find((entry) => entry.id === assignmentId);
  const party = assignment ? aggregate.parties.find((entry) => entry.id === assignment.partyId) : null;
  return party?.publicDisplayName ?? assignment?.publicCreditRole ?? assignmentId;
}

function activeAssignments(aggregate: ProductionProjectAggregate) {
  return aggregate.assignments.filter((entry) => entry.status === "active");
}

async function sha256Digest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return `sha256:${[...new Uint8Array(hash)].map((entry) => entry.toString(16).padStart(2, "0")).join("")}`;
}

function currentCutPlans(aggregate: ProductionProjectAggregate, episodeId: string) {
  const latest = new Map<string, (typeof aggregate.cutPlans)[number]>();
  for (const cut of aggregate.cutPlans.filter((entry) => entry.episodeId === episodeId)) {
    const current = latest.get(cut.cutId);
    if (!current || cut.revision > current.revision) latest.set(cut.cutId, cut);
  }
  return [...latest.values()].sort((left, right) => left.order - right.order);
}

function Section({ title, description, children, action }: {
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line bg-card p-4 sm:p-5">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-fg">{title}</h3>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-fg-2">{description}</p>
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function ExternalReviewAccessCard({ access, nowMs, canManage, disabled, onUpdate, onRevoke }: {
  readonly access: ExternalReviewAccess;
  readonly nowMs: number;
  readonly canManage: boolean;
  readonly disabled: boolean;
  readonly onUpdate: (next: ExternalReviewAccess) => void;
  readonly onRevoke: (access: ExternalReviewAccess) => void;
}) {
  const initialPermission = reviewPermissionPresetOf(access.permissions);
  const initialExpiresAt = isoToLocalInput(new Date(Date.parse(access.expiresAt)));
  const [permission, setPermission] = useState<ReviewPermissionPreset>(initialPermission);
  const [allowDownload, setAllowDownload] = useState(access.permissions.includes("download"));
  const [expiresAt, setExpiresAt] = useState(initialExpiresAt);
  useEffect(() => {
    setPermission(reviewPermissionPresetOf(access.permissions));
    setAllowDownload(access.permissions.includes("download"));
    setExpiresAt(isoToLocalInput(new Date(Date.parse(access.expiresAt))));
  }, [access.permissions, access.expiresAt]);
  const expired = Date.parse(access.expiresAt) <= nowMs;
  const dirty = permission !== reviewPermissionPresetOf(access.permissions)
    || allowDownload !== access.permissions.includes("download")
    || expiresAt !== isoToLocalInput(new Date(Date.parse(access.expiresAt)));
  const extend = (days: number) => {
    const base = Math.max(Date.parse(access.expiresAt), Date.now());
    setExpiresAt(isoToLocalInput(new Date(base + days * DAY_MS)));
  };
  const save = () => {
    const iso = localToIso(expiresAt);
    if (!iso) return;
    onUpdate({
      ...access,
      permissions: [...reviewPermissionsFor(permission), ...(allowDownload ? ["download" as const] : [])],
      expiresAt: iso,
    });
  };
  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-fg">{access.label}</p>
        <Pill tone={expired ? "danger" : access.status === "active" ? "success" : "neutral"}>{expired ? hubText("만료됨") : access.status === "active" ? hubText("활성") : access.status === "revoked" ? hubText("회수됨") : hubText("만료됨")}</Pill>
      </div>
      <p className="mt-1 text-xs text-fg-3">
        {formatI18nTemplate(hubText("만료 {v0} · 제출본 {v1}개 · 권한 {v2} · 원본 링크 {v3}"), { v0: formatProductionDateTime(access.expiresAt, hubText("미정")), v1: access.submissionIds.length, v2: reviewPresetLabel(initialPermission), v3: access.permissions.includes("download") ? hubText("허용") : hubText("차단") })}
      </p>
      <p className="mt-2 text-xs text-fg-2">{formatI18nTemplate(hubText("응답 {v0}건 · 최근 접근 {v1}"), { v0: access.responses.length, v1: formatProductionDateTime(access.lastAccessedAt, hubText("미정")) })}</p>
      <div className="mt-3 grid gap-2 border-t border-line pt-3">
        <label className="text-xs font-semibold text-fg-2">{hubText("권한")}
          <select className="mt-1 min-h-10 w-full rounded-lg border border-line bg-card px-3 text-xs text-fg" value={permission} disabled={!canManage || disabled} onChange={(event) => setPermission(event.target.value as ReviewPermissionPreset)}>
            <option value="viewer">{hubText("보기 전용")}</option>
            <option value="commenter">{hubText("댓글 가능 (보기·댓글)")}</option>
            <option value="approver">{hubText("승인 가능 (보기, 댓글, 승인)")}</option>
          </select>
        </label>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs text-fg-2">
          <input type="checkbox" className="size-4 shrink-0" checked={allowDownload} disabled={!canManage || disabled} onChange={(event) => setAllowDownload(event.target.checked)} />
          {hubText("원본 자료 링크 허용")}
        </label>
        <div>
          <label className="text-xs font-semibold text-fg-2">{hubText("만료 시각")}
            <input className="mt-1 min-h-10 w-full rounded-lg border border-line bg-card px-3 text-xs text-fg" type="datetime-local" value={expiresAt} disabled={!canManage || disabled} onChange={(event) => setExpiresAt(event.target.value)} />
          </label>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={hubText("기한 연장")}>
            <button type="button" className={cn(buttonClass({ variant: "outline", size: "sm" }))} disabled={!canManage || disabled} onClick={() => extend(7)}>{hubText("7일 연장")}</button>
            <button type="button" className={cn(buttonClass({ variant: "outline", size: "sm" }))} disabled={!canManage || disabled} onClick={() => extend(30)}>{hubText("30일 연장")}</button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={cn(buttonClass({ size: "sm" }))} disabled={!canManage || disabled || !dirty} onClick={save}>{hubText("변경 저장")}</button>
          <button type="button" className={cn(buttonClass({ variant: "outline", size: "sm" }))} disabled={!canManage || disabled} onClick={() => onRevoke(access)}>{hubText("접근 즉시 회수")}</button>
        </div>
      </div>
    </div>
  );
}

export function ProductionOperationsControlWorkspace({  aggregate,
  execute,
  canEdit,
  canManage,
}: ProductionOperationsControlWorkspaceProps) {
  const t = useT();
  const [now] = useState(() => new Date());
  const assignments = useMemo(() => activeAssignments(aggregate), [aggregate]);
  const defaultAssignmentId = assignments.find((entry) => entry.roleType === "producer")?.id
    ?? assignments[0]?.id
    ?? "";
  const [view, setView] = useState<ControlView>("schedule");
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(defaultAssignmentId);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const schedule = useMemo(
    () => deriveCriticalPathSchedule(aggregate, now),
    [aggregate, now],
  );
  const scenarios = useMemo(
    () => deriveScheduleRecoveryScenarios(aggregate, now),
    [aggregate, now],
  );
  const inbox = useMemo(
    () => derivePersonalProductionInbox(aggregate, selectedAssignmentId, now),
    [aggregate, now, selectedAssignmentId],
  );
  const flowAnalytics = useMemo(
    () => deriveProductionFlowAnalytics(aggregate, now),
    [aggregate, now],
  );
  const financialForecast = useMemo(
    () => deriveProductionFinancialForecast(aggregate, now),
    [aggregate, now],
  );

  const [calendarWeeklyHours, setCalendarWeeklyHours] = useState(40);
  const [calendarDailyHours, setCalendarDailyHours] = useState(8);
  const [calendarWeekdays, setCalendarWeekdays] = useState<readonly number[]>([1, 2, 3, 4, 5]);
  const [timeOffFrom, setTimeOffFrom] = useState("");
  const [timeOffTo, setTimeOffTo] = useState("");
  const [timeOffReason, setTimeOffReason] = useState("");

  const episodeIds = useMemo(
    () => aggregate.episodes.map((entry) => entry.episodeId),
    [aggregate.episodes],
  );
  const [cutEpisodeId, setCutEpisodeId] = useState(episodeIds[0] ?? "");
  const cuts = useMemo(
    () => currentCutPlans(aggregate, cutEpisodeId),
    [aggregate, cutEpisodeId],
  );
  const [cutFrom, setCutFrom] = useState(1);
  const [cutTo, setCutTo] = useState(1);
  const [cutProcessKey, setCutProcessKey] = useState("line-art");
  const [cutAssignmentId, setCutAssignmentId] = useState(defaultAssignmentId);

  const [releaseEpisodeId, setReleaseEpisodeId] = useState(episodeIds[0] ?? "");
  const [releasePlatform, setReleasePlatform] = useState("webtoon");
  const [releaseLocale, setReleaseLocale] = useState("ko-KR");
  const [releaseAt, setReleaseAt] = useState("");
  const [releaseTitle, setReleaseTitle] = useState("");
  const [releaseDescription, setReleaseDescription] = useState("");
  const [releaseThumbnail, setReleaseThumbnail] = useState("");
  const [releaseChecks, setReleaseChecks] = useState<readonly string[]>([]);
  const requiredReleaseChecks = ["image-size", "scroll-order", "credit", "rights", "age-rating"] as const;

  const approvedSubmissions = aggregate.submissions.filter((entry) => entry.status === "approved");
  const [reviewSubmissionId, setReviewSubmissionId] = useState(approvedSubmissions[0]?.id ?? "");
  const [reviewLabel, setReviewLabel] = useState("편집부 최종 검수");
  const [reviewExpiresAt, setReviewExpiresAt] = useState("");
  const [reviewPermission, setReviewPermission] = useState<ReviewPermissionPreset>("approver");
  const [reviewAllowDownload, setReviewAllowDownload] = useState(false);
  const [generatedReviewLink, setGeneratedReviewLink] = useState<string | null>(null);

  const [automationName, setAutomationName] = useState("마감 경과 즉시 알림");
  const [automationTrigger, setAutomationTrigger] = useState<ProductionAutomationRule["trigger"]>("due-passed");
  const [savedViewName, setSavedViewName] = useState("내 운영 보기");
  const [savedViewDensity, setSavedViewDensity] = useState<ProductionSavedView["density"]>("comfortable");
  const [savedViewShared, setSavedViewShared] = useState(false);

  const run = async (key: string, operation: () => Promise<void>) => {
    if (busyKey) return;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      await operation();
    } catch (cause) {
      setError(productionErrorMessage(cause, t("productionHub.status.taskCompleteFailed", "작업을 완료하지 못했어요. 잠시 후 다시 시도해 주세요.")));
    } finally {
      setBusyKey(null);
    }
  };

  const saveRecord = (
    record: Extract<ProductionClientCommand, { readonly type: "upsert-operations-record" }>["record"], message: string,
  ) => execute({ type: "upsert-operations-record", record }, message);

  const applyScenario = (scenario: ScheduleRecoveryScenario) => run(`scenario:${scenario.id}`, async () => {
    if (!canEdit || !selectedAssignmentId || !schedule.inputReadiness.complete) return;
    const tasks = aggregate.tasks
      .filter((task) => !CLOSED_STATUSES.has(task.status) && scenario.forecastByTaskId[task.id])
      .map((task) => ({ ...task, dueAt: scenario.forecastByTaskId[task.id]! }));
    const baseline: ScheduleBaseline = {
      id: id(`baseline-${scenario.id}`),
      projectId: aggregate.projectId,
      name: `${scenario.label} · ${new Date().toLocaleDateString(getCurrentUiLocale())}`,
      createdByAssignmentId: selectedAssignmentId,
      releaseAt: schedule.releaseAt,
      items: tasks.map((task) => ({
        taskId: task.id,
        dueAt: task.dueAt,
        assignmentIds: task.assignmentIds,
        estimateLikelyHours: task.estimateHours?.likely ?? null,
      })),
      active: true,
      createdAt: new Date().toISOString(),
    };
    await execute({ type: "apply-schedule-scenario", baseline, tasks }, `${scenario.label} 일정안을 적용했어요.`);
    setNotice(formatI18nTemplate(hubText("{v0} 기준선과 {v1}개 업무 마감을 한 번에 저장했어요."), { v0: scenario.label, v1: tasks.length }));
  });

  const loadCalendar = (assignmentId: string) => {
    setSelectedAssignmentId(assignmentId);
    const calendar = (aggregate.resourceCalendars ?? []).find((entry) => entry.assignmentId === assignmentId);
    setCalendarWeeklyHours(calendar?.weeklyHours ?? 40);
    setCalendarDailyHours(calendar?.dailyHours ?? 8);
    setCalendarWeekdays(calendar?.workingWeekdays ?? [1, 2, 3, 4, 5]);
  };

  const saveCalendar = () => run("calendar", async () => {
    if (!canManage || !selectedAssignmentId) return;
    const current = (aggregate.resourceCalendars ?? []).find((entry) => entry.assignmentId === selectedAssignmentId);
    const nextException = timeOffFrom && timeOffTo
      ? [{
          id: id("calendar-exception"),
          type: "time-off" as const,
          startsAt: new Date(`${timeOffFrom}T00:00:00`).toISOString(),
          endsAt: new Date(`${timeOffTo}T23:59:59`).toISOString(),
          availableHours: 0,
          reason: timeOffReason.trim() || "부재",
        }]
      : [];
    const calendar: ResourceCalendar = {
      id: current?.id ?? id("resource-calendar"),
      projectId: aggregate.projectId,
      assignmentId: selectedAssignmentId,
      timezone: "Asia/Seoul",
      weeklyHours: calendarWeeklyHours,
      dailyHours: calendarDailyHours,
      workingWeekdays: calendarWeekdays,
      exceptions: [...(current?.exceptions ?? []), ...nextException],
      revision: (current?.revision ?? 0) + 1,
      updatedAt: new Date().toISOString(),
    };
    await saveRecord({ kind: "resource-calendar", value: calendar }, "근무 캘린더를 저장했어요.");
    setTimeOffFrom("");
    setTimeOffTo("");
    setTimeOffReason("");
    setNotice(hubText("휴가와 가용 시간이 일정·작업량 계산에 반영됐어요."));
  });

  const assignCuts = () => run("cuts", async () => {
    if (!canEdit || !cutAssignmentId || cuts.length === 0) return;
    const lower = Math.max(1, Math.min(cutFrom, cutTo));
    const upper = Math.min(cuts.length, Math.max(cutFrom, cutTo));
    const selectedCuts = cuts.slice(lower - 1, upper);
    const duplicateCutIds = selectedCuts
      .filter((cut) => aggregate.tasks.some((task) =>
        task.scope.kind === "cut"
        && task.scope.id === cut.cutId
        && task.processKey === cutProcessKey
        && !CLOSED_STATUSES.has(task.status)))
      .map((cut) => cut.cutId);
    if (duplicateCutIds.length > 0) {
      throw new Error(hostErrorText("studio.hostError.duplicateProcessCuts", { cutIds: duplicateCutIds.join(", ") }, "이미 같은 공정이 배정된 컷이 있어요: {cutIds}"));
    }
    const episode = aggregate.episodes.find((entry) => entry.episodeId === cutEpisodeId);
    const reviewers = assignments
      .filter((entry) => entry.roleType === "art-lead" || entry.roleType === "editor")
      .map((entry) => entry.id)
      .slice(0, 2);
    const dueAt = aggregate.tasks
      .filter((task) => task.scope.kind === "episode" && task.scope.id === cutEpisodeId && task.processKey === cutProcessKey)
      .map((task) => task.dueAt)
      .filter((value): value is string => Boolean(value))
      .sort()[0]
      ?? new Date(now.getTime() + 7 * DAY_MS).toISOString();
    const tasks: ProductionTask[] = selectedCuts.map((cut) => ({
      id: id(`task-${cutProcessKey}-${cut.cutId}`),
      projectId: aggregate.projectId,
      scope: {
        kind: "cut",
        id: cut.cutId,
        ancestors: [
          { kind: "project", id: aggregate.projectId },
          { kind: "episode", id: cut.episodeId },
          { kind: "scene", id: cut.sceneId },
        ],
      },
      processKey: cutProcessKey,
      title: `${cutEpisodeId} ${cut.order}컷 ${cutProcessKey}`,
      status: "ready",
      assignmentIds: [cutAssignmentId],
      reviewerAssignmentIds: reviewers,
      inputRevisionRefs: [episode?.narrativeRevisionRef, episode?.visualRevisionRef]
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null && entry !== undefined),
      outputDeliverableIds: [],
      dependencyTaskIds: [],
      dueAt,
      estimateHours: {
        optimistic: Math.max(0.25, cut.estimatedHours * 0.75),
        likely: Math.max(0.25, cut.estimatedHours),
        pessimistic: Math.max(0.5, cut.estimatedHours * 1.5),
      },
      completionCriteria: [
        `${cut.cutId} ${cutProcessKey} 산출물 제출`,
        "컷 계획의 구도, 카메라, 레이어 요구 충족",
      ],
      sourceAgreementMilestoneId: null,
    }));
    await execute({ type: "upsert-task-batch", tasks }, `${tasks.length}개 컷 업무를 배정했어요.`);
    setNotice(formatI18nTemplate(hubText("{v0}~{v1}번 컷을 {v2}에게 한 번에 배정했어요."), { v0: String(lower), v1: String(upper), v2: String(assignmentName(aggregate, cutAssignmentId)) }));
  });

  const currentReleasePlan = (aggregate.releasePlans ?? []).find((plan) =>
    plan.episodeId === releaseEpisodeId
    && plan.platformKey === releasePlatform
    && plan.locale === releaseLocale) ?? null;
  const releaseDraft: EpisodeReleasePlan = {
    id: currentReleasePlan?.id ?? id(`release-${releaseEpisodeId}-${releasePlatform}-${releaseLocale}`),
    projectId: aggregate.projectId,
    episodeId: releaseEpisodeId,
    platformKey: releasePlatform,
    locale: releaseLocale,
    timezone: "Asia/Seoul",
    scheduledAt: localToIso(releaseAt),
    status: currentReleasePlan?.status ?? "draft",
    title: releaseTitle,
    description: releaseDescription,
    thumbnailRevisionRef: releaseThumbnail.trim() || null,
    sourceSubmissionIds: approvedSubmissions.map((entry) => entry.id).slice(0, 1),
    requiredCheckKeys: requiredReleaseChecks,
    passedCheckKeys: releaseChecks,
    blockers: [],
    warnings: [],
    externalReleaseId: currentReleasePlan?.externalReleaseId ?? null,
    externalUrl: currentReleasePlan?.externalUrl ?? null,
    revision: (currentReleasePlan?.revision ?? 0) + 1,
    updatedAt: new Date().toISOString(),
  };
  const releaseReadiness = evaluateReleaseReadiness(aggregate, releaseDraft);

  const saveReleasePlan = (status: EpisodeReleasePlan["status"]) => run(`release:${status}`, async () => {
    if (!canEdit || !releaseEpisodeId) return;
    const plan: EpisodeReleasePlan = {
      ...releaseDraft,
      status,
      revision: (currentReleasePlan?.revision ?? 0) + 1,
      updatedAt: new Date().toISOString(),
    };
    await saveRecord({ kind: "release-plan", value: plan }, status === "scheduled" ? "연재 일정을 예약했어요." : "연재 계획을 저장했어요.");
    setNotice(status === "scheduled" ? "플랫폼별 연재 일정이 예약 상태로 전환됐어요." : "연재 사전 검사 결과를 저장했어요.");
  });

  const downloadReleaseManifest = (plan: EpisodeReleasePlan) => {
    const submissions = plan.sourceSubmissionIds.map((submissionId) => {
      const submission = aggregate.submissions.find((entry) => entry.id === submissionId);
      const deliverable = submission
        ? aggregate.deliverables.find((entry) => entry.id === submission.deliverableId) ?? null
        : null;
      return {
        submissionId,
        status: submission?.status ?? "missing",
        revisionRef: submission?.revisionRef ?? null,
        evidenceRefs: submission?.evidenceRefs ?? [],
        deliverable: deliverable ? {
          id: deliverable.id,
          type: deliverable.type,
          expectedFormat: deliverable.expectedFormat,
          completionCriteria: deliverable.completionCriteria,
        } : null,
      };
    });
    const manifest = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      project: { id: aggregate.projectId, title: aggregate.title, workId: aggregate.workId },
      releasePlan: plan,
      readiness: evaluateReleaseReadiness(aggregate, plan),
      submissions,
    };
    const filename = `${aggregate.title}-${plan.episodeId}-${plan.platformKey}-${plan.locale}-release-manifest.json`
      .replace(/[^\p{L}\p{N}._-]+/gu, "-");
    downloadBlob(new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" }), filename);
    setNotice(hubText("플랫폼 API가 없는 경우 사용할 수 있는 업로드 manifest를 내려받았어요."));
  };

  const updateReleaseStatus = (
    plan: EpisodeReleasePlan,
    status: Extract<EpisodeReleasePlan["status"], "published" | "failed" | "withdrawn">,
  ) => run(`release-status:${plan.id}:${status}`, async () => {
    if (!canEdit) return;
    await saveRecord({
      kind: "release-plan",
      value: { ...plan, status, revision: plan.revision + 1, updatedAt: new Date().toISOString() },
    }, status === "published" ? "실제 공개를 기록했어요." : status === "failed" ? t("productionHub.operations.releaseFailedRecorded", "게시 실패를 기록했어요.") : "공개 회수를 기록했어요.");
    setNotice(status === "published" ? "플랫폼 실제 공개 상태를 기록했어요." : "수동 게시 상태 변경을 감사 이력에 남겼어요.");
  });

  const generateExternalReview = () => run("external-review", async () => {
    if (!canManage || !reviewSubmissionId || !selectedAssignmentId) return;
    const token = `${globalThis.crypto?.randomUUID?.() ?? Date.now()}${globalThis.crypto?.randomUUID?.() ?? "token"}`.replaceAll("-", "");
    const reviewId = id("external-review");
    const digest = await sha256Digest(token);
    const scope = aggregate.deliverables.find((entry) => entry.currentSubmissionId === reviewSubmissionId)?.scope
      ?? { kind: "project" as const, id: aggregate.projectId, ancestors: [] };
    const permissions: ExternalReviewAccess["permissions"] = [
      ...reviewPermissionsFor(reviewPermission),
      ...(reviewAllowDownload ? ["download" as const] : []),
    ];
    const access: ExternalReviewAccess = {
      id: reviewId,
      projectId: aggregate.projectId,
      scope,
      label: reviewLabel.trim() || "외부 검수",
      tokenDigest: digest,
      submissionIds: [reviewSubmissionId],
      permissions,
      watermark: true,
      expiresAt: localToIso(reviewExpiresAt) ?? new Date(now.getTime() + 7 * DAY_MS).toISOString(),
      status: "active",
      createdByAssignmentId: selectedAssignmentId,
      createdAt: new Date().toISOString(),
      lastAccessedAt: null,
      responses: [],
    };
    await saveRecord({ kind: "external-review-access", value: access }, "외부 검수 링크를 만들었어요.");
    const link = `${globalThis.location?.origin ?? ""}/production/review/${encodeURIComponent(aggregate.projectId)}/${encodeURIComponent(reviewId)}?token=${encodeURIComponent(token)}`;
    setGeneratedReviewLink(link);
    setNotice(hubText("원문 토큰은 다시 표시되지 않아요. 지금 링크를 복사해 전달해 주세요."));
  });

  const revokeExternalReview = (access: ExternalReviewAccess) => run(`external-review-revoke:${access.id}`, async () => {
    if (!canManage) return;
    await saveRecord({ kind: "external-review-access", value: { ...access, status: "revoked" } }, "외부 검수 접근을 회수했어요.");
    setNotice(formatI18nTemplate(hubText("{v0} 링크를 즉시 비활성화했어요."), { v0: access.label }));
  });

  const updateExternalReview = (next: ExternalReviewAccess) => run(`external-review-update:${next.id}`, async () => {
    if (!canManage) return;
    await saveRecord({ kind: "external-review-access", value: next }, "외부 검수 링크 설정을 변경했어요.");
    setNotice(formatI18nTemplate(hubText("{v0} 링크의 권한과 만료 시각을 변경했어요."), { v0: next.label }));
  });

  const saveAutomation = () => run("automation-save", async () => {
    if (!canManage || !selectedAssignmentId) return;
    const existing = (aggregate.automationRules ?? []).find((entry) => entry.name === automationName);
    const rule: ProductionAutomationRule = {
      id: existing?.id ?? id("automation-rule"),
      projectId: aggregate.projectId,
      name: automationName.trim() || "제작 자동화",
      trigger: automationTrigger,
      conditions: automationTrigger === "task-status-changed"
        ? [{ field: "task-status", operator: "equals", value: "changes-requested" }]
        : [],
      actions: [{
        type: "notify",
        assignmentIds: [selectedAssignmentId],
        urgency: automationTrigger === "due-passed" ? "critical" : "warning",
        message: `${automationName.trim() || "제작 자동화"} 조건이 충족됐어요.`,
      }],
      failurePolicy: "require-review",
      enabled: true,
      revision: (existing?.revision ?? 0) + 1,
      lastEvaluatedAt: existing?.lastEvaluatedAt ?? null,
      createdByAssignmentId: selectedAssignmentId,
      updatedAt: new Date().toISOString(),
    };
    await saveRecord({ kind: "automation-rule", value: rule }, "자동화 규칙을 저장했어요.");
    setNotice(hubText("자동화는 승인, 공개, 지급을 직접 하지 않고 조치 항목만 만들어요."));
  });

  const markNotificationRead = (notification: ProductionNotification) => run(`notification-read:${notification.id}`, async () => {
    await saveRecord({
      kind: "notification",
      value: { ...notification, status: "read", readAt: new Date().toISOString() },
    }, "알림을 읽음 처리했어요.");
  });

  const saveView = () => run("saved-view", async () => {
    if (!canEdit) return;
    const existing = (aggregate.savedViews ?? []).find((entry) =>
      entry.ownerAssignmentId === selectedAssignmentId && entry.name === savedViewName);
    const savedView: ProductionSavedView = {
      id: existing?.id ?? id("saved-view"),
      projectId: aggregate.projectId,
      ownerAssignmentId: selectedAssignmentId || null,
      name: savedViewName.trim() || "운영 보기",
      resource: "portfolio",
      filters: { role: selectedAssignmentId || "all", controlView: view },
      sort: [{ field: "risk", direction: "desc" }],
      columns: ["episode", "process", "owner", "dueAt", "risk", "progress"],
      density: savedViewDensity,
      shared: savedViewShared,
      dashboardWidgets: ["health", "critical-path", "inbox", "release", "capacity", "notifications"],
      updatedAt: new Date().toISOString(),
    };
    await saveRecord({ kind: "saved-view", value: savedView }, "저장된 보기를 만들었어요.");
    setNotice(savedView.shared ? "팀 공유 보기를 저장했어요." : "개인 운영 보기를 저장했어요.");
  });

  const unreadNotifications = (aggregate.notifications ?? []).filter((entry) => entry.status === "unread");
  const activeExternalReviews = (aggregate.externalReviewAccesses ?? []).filter((entry) => entry.status === "active");
  const activeAdvancedView = VIEWS.slice(5).find((item) => item.id === view);
  const renderTab = ({ id: itemId, label, description, icon: Icon }: (typeof VIEWS)[number]) => (
    <button key={itemId} type="button" aria-pressed={view === itemId} className={cn("flex min-h-12 items-center gap-2 rounded-xl px-3 text-left transition-colors", view === itemId ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised hover:text-fg")} onClick={() => setView(itemId)}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span><span className="block text-xs font-semibold">{label}</span><span className={cn("mt-0.5 block text-xs", view === itemId ? "text-on-accent/75" : "text-fg-3")}>{description}</span></span>
    </button>
  );

  return (
    <div className="space-y-4" data-production-operations-control>
      {!schedule.inputReadiness.complete ? <section className="space-y-2 rounded-xl border border-warn/40 bg-warn/10 p-4" aria-label={hubText("일정 계산 입력 확인")}>
        <h3 className="font-semibold">{hubText("아직 확인되지 않은 일정 입력이 있어요.")}</h3>
        <p className="text-sm">{formatI18nTemplate(hubText("예상 시간 미입력 {v0}개 · 미배정·비활성 담당 업무 {v1}개 · 근무 시간·시간대 확인 필요 {v2}명 · 누락 선행 작업 {v3}개 · 순환 의존 업무 {v4}개"), { v0: schedule.inputReadiness.missingEstimateIds.length, v1: schedule.inputReadiness.missingAssignmentTaskIds.length, v2: schedule.inputReadiness.missingCalendarAssignmentIds.length, v3: schedule.inputReadiness.missingDependencyIds.length, v4: schedule.inputReadiness.cycleTaskIds.length })}</p>
        <p className="text-xs">{hubText("모르는 값을 0시간이나 기본 8시간으로 확정하지 않아요. 실제 공수·가용량을 저장하기 전에는 완료일·신뢰도를 확정 표시하거나 일정 회복안을 적용하지 않아요.")}</p>
        <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-sm" onClick={() => setView("calendar")}>{hubText("가용 시간 확인하기")}</button>
      </section> : null}
      <section className="overflow-hidden rounded-2xl border border-line bg-card">
        <div className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone="accent">{hubText("제작 운영")}</Pill>
              <Pill tone={schedule.cycleTaskIds.length > 0 ? "danger" : schedule.marginHours !== null && schedule.marginHours < 0 ? "warning" : "success"}>
                {schedule.cycleTaskIds.length > 0
                  ? formatI18nTemplate(hubText("의존 순환 {v0}건"), { v0: schedule.cycleTaskIds.length })
                  : schedule.marginHours === null
                    ? hubText("게시 목표 미연결")
                    : schedule.marginHours < 0
                      ? formatI18nTemplate(hubText("예상 {v0}일 지연"), { v0: Math.ceil(Math.abs(schedule.marginHours) / 24) })
                      : formatI18nTemplate(hubText("게시 여유 {v0}일"), { v0: Math.floor(schedule.marginHours / 24) })}
              </Pill>
            </div>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{hubText("운영 센터")}</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-fg-2">
              {hubText("실제 근무 캘린더, 마감을 좌우하는 핵심 작업, 컷 배정, 플랫폼별 연재, 외부 검수, 자동화와 개인화 설정을 한곳에서 관리해요.")}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-line bg-panel p-3">
              <p className="text-xs font-medium text-fg-3">{hubText("핵심 업무")}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-fg">{schedule.criticalTaskIds.length}</p>
            </div>
            <div className="rounded-xl border border-line bg-panel p-3">
              <p className="text-xs font-medium text-fg-3">{hubText("완료 신뢰도")}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-fg">{schedule.confidencePercent === null ? "—" : `${schedule.confidencePercent}%`}</p>
            </div>
            <div className="rounded-xl border border-line bg-panel p-3">
              <p className="text-xs font-medium text-fg-3">{hubText("외부 검수")}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-fg">{activeExternalReviews.length}</p>
            </div>
            <div className={cn("rounded-xl border p-3", unreadNotifications.length > 0 ? "border-warn/35 bg-warn/10" : "border-line bg-panel")}>
              <p className="text-xs font-medium text-fg-3">{hubText("읽지 않은 알림")}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-fg">{unreadNotifications.length}</p>
            </div>
          </div>
        </div>
      </section>

      <nav aria-label={hubText("제작 운영 도구")} className="space-y-2 overflow-x-auto overscroll-x-contain rounded-2xl border border-line bg-card p-2">
        <div className="flex min-w-max gap-1">{VIEWS.slice(0, 5).map(renderTab)}</div>
        <details data-testid="production-ops-advanced-tabs" className="group border-t border-line pt-2">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2">
              <span>{hubText("고급 운영 · 4개")}</span>
              {activeAdvancedView ? <Pill tone="accent">{activeAdvancedView.label}</Pill> : null}
            </span>
            <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <div className="mt-1 flex min-w-max gap-1">{VIEWS.slice(5).map(renderTab)}</div>
        </details>
      </nav>

      {notice ? <div role="status" className="rounded-xl border border-good/35 bg-good/10 px-4 py-3 text-xs font-semibold text-fg">{notice}</div> : null}
      {error ? <div role="alert" className="rounded-xl border border-bad/35 bg-bad/10 px-4 py-3 text-xs font-semibold text-fg">{error}</div> : null}

      {view === "schedule" ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            <div className="rounded-2xl border border-line bg-card p-4"><p className="text-xs font-medium text-fg-3">{hubText("예상 완료")}</p><p className="mt-2 text-lg font-semibold tabular-nums text-fg">{schedule.inputReadiness.complete ? formatProductionDateTime(schedule.projectFinishAt, hubText("미정")) : hubText("입력 확인 필요")}</p></div>
            <div className="rounded-2xl border border-line bg-card p-4"><p className="text-xs font-medium text-fg-3">{hubText("게시 목표")}</p><p className="mt-2 text-lg font-semibold tabular-nums text-fg">{formatProductionDateTime(schedule.releaseAt, hubText("미정"))}</p></div>
            <div className="rounded-2xl border border-line bg-card p-4"><p className="text-xs font-medium text-fg-3">{hubText("예상 공정 길이")}</p><p className="mt-2 text-lg font-semibold tabular-nums text-fg">{schedule.inputReadiness.complete ? `${Math.round(schedule.projectDurationHours)}h` : hubText("공수·가용량 확인 필요")}</p></div>
            <div className={cn("rounded-2xl border p-4", schedule.marginHours !== null && schedule.marginHours < 0 ? "border-bad/35 bg-bad/10" : "border-good/35 bg-good/10")}><p className="text-xs font-medium text-fg-3">{hubText("일정 여유")}</p><p className="mt-2 text-lg font-semibold tabular-nums text-fg">{schedule.marginHours === null ? "—" : `${Math.round(schedule.marginHours)}h`}</p></div>
          </div>

          <Section
            title={hubText("일정 회복 계획")}
            description={hubText("현재 계획과 검수 병렬화, 핵심 작화 분할, 핵심 공정 인원 추가안을 동일 기준으로 비교해요. 적용 전 예상 완료일, 절감 시간과 부작용을 확인할 수 있어요.")}
          >
            <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-4">
              {(schedule.inputReadiness.complete ? scenarios : []).map((scenario) => {
                const baseline = scenario.id === "baseline";
                const active = busyKey === `scenario:${scenario.id}`;
                const tone: ProductionTone = baseline
                  ? "neutral"
                  : scenario.savedHours > 0
                    ? "success"
                    : "warning";
                return (
                  <article key={scenario.id} className={cn("rounded-2xl border p-4", productionToneClass(tone))}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <Pill tone={tone}>{baseline ? hubText("기준안") : formatI18nTemplate(hubText("{v0}h 단축"), { v0: Math.round(scenario.savedHours) })}</Pill>
                        <h4 className="mt-2 text-sm font-semibold text-fg">{scenario.label}</h4>
                      </div>
                      <span className="text-right text-xs tabular-nums text-fg-3">
                        {scenario.confidencePercent === null ? hubText("신뢰도 —") : formatI18nTemplate(hubText("신뢰도 {v0}%"), { v0: scenario.confidencePercent })}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-fg-2">{scenario.description}</p>
                    <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg border border-line/70 bg-card/70 p-2">
                        <dt className="text-fg-3">{hubText("예상 완료")}</dt>
                        <dd className="mt-1 font-bold text-fg">{formatProductionDateTime(scenario.projectFinishAt, hubText("미정"))}</dd>
                      </div>
                      <div className="rounded-lg border border-line/70 bg-card/70 p-2">
                        <dt className="text-fg-3">{hubText("비용 영향")}</dt>
                        <dd className="mt-1 font-bold text-fg">{scenario.costImpact}</dd>
                      </div>
                    </dl>
                    <ul className="mt-3 space-y-1 text-xs leading-5 text-fg-2">
                      {scenario.tradeoffs.map((tradeoff) => (
                        <li key={tradeoff} className="flex gap-2">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden="true" />
                          <span>{tradeoff}</span>
                        </li>
                      ))}
                    </ul>
                    {!baseline ? (
                      <button
                        type="button"
                        className={cn(buttonClass({ size: "sm" }), "mt-4 w-full")}
                        disabled={!canEdit || busyKey !== null || scenario.affectedTaskIds.length === 0}
                        onClick={() => void applyScenario(scenario)}
                      >
                        {active ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
                        {active ? hubText("적용 중…") : hubText("이 일정안 적용")}
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </Section>

          <Section
            title={hubText("핵심 일정과 여유 시간")}
            description={hubText("공수의 3점 추정값과 의존관계를 사용해 가장 긴 제작 경로, 총 여유시간과 근무 캘린더 기준 예상 완료일을 계산해요.")}
            action={schedule.cycleTaskIds.length > 0 ? <Pill tone="danger">{hubText("순환 의존성 해결 필요")}</Pill> : <Pill tone="success">{hubText("의존성 정상")}</Pill>}
          >
            {schedule.inputReadiness.complete && schedule.nodes.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full min-w-[56rem] border-collapse text-left">
                  <thead className="bg-panel text-xs font-medium text-fg-3">
                    <tr>
                      <th className="px-3 py-3">{hubText("업무")}</th>
                      <th className="px-3 py-3">{hubText("공정")}</th>
                      <th className="px-3 py-3 text-right">{hubText("예상 공수")}</th>
                      <th className="px-3 py-3 text-right">{hubText("총 여유")}</th>
                      <th className="px-3 py-3">{hubText("예상 시작")}</th>
                      <th className="px-3 py-3">{hubText("예상 완료")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedule.nodes.map((node) => (
                      <tr key={node.task.id} className={cn("border-t border-line text-xs", node.critical && "bg-bad/5")}>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2">
                            {node.critical ? <Pill tone="danger">{hubText("핵심")}</Pill> : <Pill tone="neutral">{hubText("여유")}</Pill>}
                            <span className="font-semibold text-fg">{node.task.title}</span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-fg-2">{PRODUCTION_PROCESS_LABELS[canonicalProductionProcessKey(node.task.processKey)]?.ko ?? node.task.processKey}</td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums text-fg">{Math.round(node.expectedHours * 10) / 10}h</td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums text-fg">{Math.round(node.totalFloatHours * 10) / 10}h</td>
                        <td className="px-3 py-3 tabular-nums text-fg-2">{formatProductionDateTime(node.forecastStartAt, hubText("미정"))}</td>
                        <td className="px-3 py-3 tabular-nums text-fg-2">{formatProductionDateTime(node.forecastEndAt, hubText("미정"))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-line p-8 text-center">
                <AlertTriangle className="mx-auto size-8 text-warn" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-fg">{t("productionHub.operations.emptySchedulable", "계산할 수 있는 일정이 없어요")}</p>
                <p className="mt-1 text-xs text-fg-2">{hubText("작업 공수와 의존관계를 확인하거나 순환 의존성을 해소해 주세요.")}</p>
              </div>
            )}
          </Section>
        </div>
      ) : null}

      {view === "inbox" ? (
        <div className="space-y-4">
          <Section
            title={hubText("개인 통합 작업함")}
            description={hubText("프로젝트 화면을 순회하지 않고 시작 가능 업무, 진행 중, 오늘 제출, 내 검수, 입력 대기와 다른 사람을 막고 있는 업무를 한곳에서 처리해요.")}
            action={(
              <label className="flex items-center gap-2 text-xs font-semibold text-fg-2">
                {hubText("담당자")}
                <select
                  aria-label={hubText("개인 작업함 담당자")}
                  className="min-h-11 rounded-lg border border-line bg-panel px-2 text-fg"
                  value={selectedAssignmentId}
                  onChange={(event) => loadCalendar(event.target.value)}
                >
                  {assignments.map((assignment) => (
                    <option key={assignment.id} value={assignment.id}>{assignmentName(aggregate, assignment.id)}</option>
                  ))}
                </select>
              </label>
            )}
          >
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {([
                ["dueToday", "오늘 제출", inbox.dueToday, "danger"],
                ["inProgress", "진행 중", inbox.inProgress, "accent"],
                ["ready", "지금 시작 가능", inbox.ready, "success"],
                ["review", "내 검수", inbox.review, "warning"],
                ["waitingInput", "입력 대기", inbox.waitingInput, "warning"],
                ["blockingOthers", "내가 막고 있는 업무", inbox.blockingOthers, "danger"],
              ] as const).map(([key, label, tasks, tone]) => (
                <article key={key} className="rounded-2xl border border-line bg-panel p-4">
                  <header className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-fg">{label}</h4>
                    <Pill tone={tone}>{tasks.length}</Pill>
                  </header>
                  <div className="mt-3 space-y-2">
                    {tasks.slice(0, 6).map((task) => (
                      <a
                        key={task.id}
                        href={`/production/projects/${encodeURIComponent(aggregate.projectId)}/production?task=${encodeURIComponent(task.id)}`}
                        className="block rounded-xl border border-line bg-card p-3 transition-colors hover:border-accent/40 hover:bg-raised"
                      >
                        <p className="text-xs font-bold text-fg">{task.title}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-fg-3">
                          <span>{task.processKey}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatProductionDateTime(task.dueAt, hubText("미정"))}</span>
                          <span aria-hidden="true">·</span>
                          <span>{task.estimateHours ? `${task.estimateHours.likely}h` : hubText("공수 미입력")}</span>
                        </div>
                      </a>
                    ))}
                    {tasks.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-line p-5 text-center text-xs text-fg-3">{t("productionHub.operations.emptyTasks", "해당하는 업무가 없어요.")}</div>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          </Section>
        </div>
      ) : null}

      {view === "calendar" ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,0.9fr)_minmax(20rem,0.6fr)]">
          <Section
            title={hubText("근무 캘린더와 가용량")}
            description={hubText("팀원별 근무 요일, 일·주간 가용 시간, 휴가, 공휴일, 초과 근무를 일정 계산에 반영해요.")}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-semibold text-fg-2 sm:col-span-2">
                {hubText("대상 담당자")}
                <select
                  className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg"
                  value={selectedAssignmentId}
                  onChange={(event) => loadCalendar(event.target.value)}
                >
                  {assignments.map((assignment) => (
                    <option key={assignment.id} value={assignment.id}>{assignmentName(aggregate, assignment.id)}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-fg-2">
                {hubText("주간 가용 시간")}
                <input
                  className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg"
                  type="number"
                  min={1}
                  max={168}
                  value={calendarWeeklyHours}
                  onChange={(event) => setCalendarWeeklyHours(Number(event.target.value))}
                />
              </label>
              <label className="text-xs font-semibold text-fg-2">
                {hubText("하루 가용 시간")}
                <input
                  className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg"
                  type="number"
                  min={1}
                  max={24}
                  value={calendarDailyHours}
                  onChange={(event) => setCalendarDailyHours(Number(event.target.value))}
                />
              </label>
            </div>
            <fieldset className="mt-4">
              <legend className="text-xs font-semibold text-fg-2">{hubText("근무 요일")}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {["일", "월", "화", "수", "목", "금", "토"].map((label, day) => {
                  const checked = calendarWeekdays.includes(day);
                  return (
                    <label key={label} className={cn("flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold", checked ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2")}>
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={checked}
                        onChange={() => setCalendarWeekdays(checked
                          ? calendarWeekdays.filter((value) => value !== day)
                          : [...calendarWeekdays, day].sort())}
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <div className="mt-5 rounded-xl border border-line bg-panel p-4">
              <h4 className="text-xs font-semibold text-fg">{hubText("휴가·부재 추가")}</h4>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-fg-2">{hubText("시작일")}<input className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg" type="date" value={timeOffFrom} onChange={(event) => setTimeOffFrom(event.target.value)} /></label>
                <label className="text-xs font-semibold text-fg-2">{hubText("종료일")}<input className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg" type="date" value={timeOffTo} onChange={(event) => setTimeOffTo(event.target.value)} /></label>
                <label className="text-xs font-semibold text-fg-2 sm:col-span-2">{hubText("사유")}<input className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg" value={timeOffReason} onChange={(event) => setTimeOffReason(event.target.value)} placeholder={hubText("휴가, 병가, 외부 일정")} /></label>
              </div>
            </div>
            <button type="button" className={cn(buttonClass(), "mt-4 w-full")} disabled={!canManage || busyKey !== null || !selectedAssignmentId || calendarWeekdays.length === 0} onClick={() => void saveCalendar()}>
              {busyKey === "calendar" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}
              {hubText("근무 캘린더 저장")}
            </button>
          </Section>

          <Section
            title={hubText("등록된 예외 일정")}
            description={hubText("휴가, 공휴일, 가용량 변경은 핵심 작업 흐름과 담당자 배정 예측에 즉시 반영돼요.")}
          >
            <div className="space-y-2">
              {((aggregate.resourceCalendars ?? []).find((entry) => entry.assignmentId === selectedAssignmentId)?.exceptions ?? []).map((exception) => (
                <div key={exception.id} className="rounded-xl border border-line bg-panel p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Pill tone={exception.type === "time-off" || exception.type === "holiday" ? "warning" : "accent"}>{exception.type}</Pill>
                    <span className="text-xs text-fg-3">{exception.availableHours}h</span>
                  </div>
                  <p className="mt-2 text-xs font-bold text-fg">{exception.reason}</p>
                  <p className="mt-1 text-xs text-fg-3">{formatProductionDateTime(exception.startsAt, hubText("미정"))} → {formatProductionDateTime(exception.endsAt, hubText("미정"))}</p>
                </div>
              ))}
              {((aggregate.resourceCalendars ?? []).find((entry) => entry.assignmentId === selectedAssignmentId)?.exceptions.length ?? 0) === 0 ? (
                <div className="rounded-xl border border-dashed border-line p-8 text-center text-xs text-fg-3">{t("productionHub.operations.emptyCalendarExceptions", "등록된 예외 일정이 없어요.")}</div>
              ) : null}
            </div>
          </Section>
        </div>
      ) : null}

      {view === "cuts" ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,0.8fr)_minmax(22rem,0.7fr)]">
          <Section
            title={hubText("컷 범위 업무 배정")}
            description={hubText("회차의 연속 컷 범위를 하나의 공정으로 나누어 배정해요. 같은 컷·공정의 열린 업무가 이미 있으면 중복 배정을 차단해요.")}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-fg-2 sm:col-span-2">{hubText("회차")}<select className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={cutEpisodeId} onChange={(event) => { setCutEpisodeId(event.target.value); setCutFrom(1); setCutTo(1); }}>
                {episodeIds.map((episodeId) => <option key={episodeId} value={episodeId}>{episodeId}</option>)}
              </select></label>
              <label className="text-xs font-semibold text-fg-2">{hubText("시작 컷")}<input className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" type="number" min={1} max={Math.max(1, cuts.length)} value={cutFrom} onChange={(event) => setCutFrom(Number(event.target.value))} /></label>
              <label className="text-xs font-semibold text-fg-2">{hubText("종료 컷")}<input className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" type="number" min={1} max={Math.max(1, cuts.length)} value={cutTo} onChange={(event) => setCutTo(Number(event.target.value))} /></label>
              <label className="text-xs font-semibold text-fg-2">{hubText("공정")}<select className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={cutProcessKey} onChange={(event) => setCutProcessKey(event.target.value)}>
                <option value="line-art">{hubText("선화")}</option><option value="background">{hubText("배경")}</option><option value="color">{hubText("채색")}</option><option value="lettering">{hubText("식자")}</option><option value="effect">{hubText("효과")}</option>
              </select></label>
              <label className="text-xs font-semibold text-fg-2">{hubText("담당자")}<select className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={cutAssignmentId} onChange={(event) => setCutAssignmentId(event.target.value)}>
                {assignments.map((assignment) => <option key={assignment.id} value={assignment.id}>{assignmentName(aggregate, assignment.id)}</option>)}
              </select></label>
            </div>
            <button type="button" className={cn(buttonClass(), "mt-4 w-full")} disabled={!canEdit || busyKey !== null || cuts.length === 0 || !cutAssignmentId} onClick={() => void assignCuts()}>
              {busyKey === "cuts" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Scissors className="size-4" aria-hidden="true" />}
              {hubText("선택 범위 업무로 배정")}
            </button>
          </Section>

          <Section title={hubText("선택 범위 미리보기")} description={formatI18nTemplate(hubText("{v0}개 컷 중 실제 배정될 범위와 예상 공수를 확인해요."), { v0: cuts.length })}>
            <div className="space-y-2 max-h-[34rem] overflow-y-auto overscroll-contain pr-1">
              {cuts.map((cut, index) => {
                const selected = index + 1 >= Math.min(cutFrom, cutTo) && index + 1 <= Math.max(cutFrom, cutTo);
                return (
                  <div key={cut.cutId} className={cn("rounded-xl border p-3", selected ? "border-accent/40 bg-accent-soft" : "border-line bg-panel opacity-65")}>
                    <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold tabular-nums text-fg">{formatI18nTemplate(hubText("{v0}컷 · {v1}"), { v0: cut.order, v1: cut.cutId })}</span><Pill tone={selected ? "accent" : "neutral"}>{cut.estimatedHours}h</Pill></div>
                    <p className="mt-1 text-xs tabular-nums text-fg-2">{formatI18nTemplate(hubText("{v0} · {v1} · {v2}개 레이어 요구"), { v0: cut.framing, v1: cut.camera, v2: cut.layerRequirements.length })}</p>
                  </div>
                );
              })}
              {cuts.length === 0 ? <div className="rounded-xl border border-dashed border-line p-8 text-center text-xs text-fg-3">{t("productionHub.operations.emptyLatestCutPlan", "이 회차에는 최신 컷 계획이 없어요.")}</div> : null}
            </div>
          </Section>
        </div>
      ) : null}

      {view === "release" ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,0.9fr)_minmax(22rem,0.6fr)]">
          <Section
            title={hubText("플랫폼·언어별 연재 계획")}
            description={hubText("원본 회차에서 플랫폼과 언어별 변형본을 분리하고, 승인본, 메타데이터, 썸네일, 권리, 규격 검사를 통과한 경우에만 예약해요.")}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-fg-2">{hubText("회차")}<select className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={releaseEpisodeId} onChange={(event) => setReleaseEpisodeId(event.target.value)}>{episodeIds.map((episodeId) => <option key={episodeId} value={episodeId}>{episodeId}</option>)}</select></label>
              <label className="text-xs font-semibold text-fg-2">{hubText("플랫폼")}<select className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={releasePlatform} onChange={(event) => setReleasePlatform(event.target.value)}><option value="naver-webtoon">{hubText("네이버웹툰")}</option><option value="kakao-page">{hubText("카카오페이지")}</option><option value="webtoon">WEBTOON</option><option value="tapas">Tapas</option><option value="community">{hubText("자체 커뮤니티")}</option></select></label>
              <label className="text-xs font-semibold text-fg-2">{hubText("언어")}<select className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={releaseLocale} onChange={(event) => setReleaseLocale(event.target.value)}><option value="ko-KR">{hubText("한국어")}</option><option value="en-US">{hubText("영어")}</option><option value="ja-JP">{hubText("일본어")}</option><option value="zh-TW">{hubText("중국어 번체")}</option></select></label>
              <label className="text-xs font-semibold text-fg-2">{hubText("공개 예정")}<input className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" type="datetime-local" value={releaseAt} onChange={(event) => setReleaseAt(event.target.value)} /></label>
              <label className="text-xs font-semibold text-fg-2 sm:col-span-2">{hubText("회차 제목")}<input className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={releaseTitle} onChange={(event) => setReleaseTitle(event.target.value)} /></label>
              <label className="text-xs font-semibold text-fg-2 sm:col-span-2">{hubText("소개문")}<textarea className="mt-1.5 min-h-24 w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg" value={releaseDescription} onChange={(event) => setReleaseDescription(event.target.value)} /></label>
              <label className="text-xs font-semibold text-fg-2 sm:col-span-2">{hubText("썸네일 revision")}<input className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={releaseThumbnail} onChange={(event) => setReleaseThumbnail(event.target.value)} placeholder="asset-revision-id" /></label>
            </div>
            <fieldset className="mt-4">
              <legend className="text-xs font-semibold text-fg-2">{hubText("게시 사전 검사")}</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {requiredReleaseChecks.map((check) => {
                  const checked = releaseChecks.includes(check);
                  return (
                    <label key={check} className={cn("flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-bold", checked ? "border-good/40 bg-good/10 text-good" : "border-line bg-panel text-fg-2")}>
                      <input type="checkbox" checked={checked} onChange={() => setReleaseChecks(checked ? releaseChecks.filter((entry) => entry !== check) : [...releaseChecks, check])} />
                      {check}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canEdit || busyKey !== null} onClick={() => void saveReleasePlan("preflight")}><Save className="size-4" aria-hidden="true" />{hubText("계획·검사 저장")}</button>
              <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} onClick={() => downloadReleaseManifest(currentReleasePlan ?? releaseDraft)}><ClipboardList className="size-4" aria-hidden="true" />{hubText("업로드 manifest")}</button>
              <button type="button" className={buttonClass({ size: "sm" })} disabled={!canEdit || busyKey !== null || !releaseReadiness.ready || !releaseDraft.scheduledAt} onClick={() => void saveReleasePlan("scheduled")}><Rocket className="size-4" aria-hidden="true" />{hubText("예약 상태로 전환")}</button>
            </div>
          </Section>

          <Section title={hubText("연재 준비도")} description={hubText("예약 버튼이 비활성화된 이유를 항목별로 보여 줘요.")}>
            <div className={cn("rounded-2xl border p-4", releaseReadiness.ready ? "border-good/35 bg-good/10" : "border-warn/35 bg-warn/10")}>
              <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-medium text-fg-3">{hubText("준비 점수")}</p><p className="mt-1 text-3xl font-semibold tabular-nums text-fg">{releaseReadiness.score}</p></div>{releaseReadiness.ready ? <CheckCircle2 className="size-9 text-good" aria-hidden="true" /> : <AlertTriangle className="size-9 text-warn" aria-hidden="true" />}</div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-card"><div className={cn("h-full rounded-full", releaseReadiness.ready ? "bg-good" : "bg-warn")} style={{ width: `${releaseReadiness.score}%` }} /></div>
            </div>
            <div className="mt-3 space-y-2">
              {[...releaseReadiness.blockers, ...releaseReadiness.missingCheckKeys].map((issue) => <div key={issue} className="flex gap-2 rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs text-fg-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" /><span>{issue}</span></div>)}
              {releaseReadiness.ready ? <div className="flex gap-2 rounded-xl border border-good/30 bg-good/10 p-3 text-xs text-fg-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" aria-hidden="true" /><span>{hubText("필수 승인, 메타데이터, 썸네일, 사전 검사가 완료됐어요.")}</span></div> : null}
            </div>
            <div className="mt-4 space-y-2">
              {(aggregate.releasePlans ?? []).filter((plan) => plan.episodeId === releaseEpisodeId).map((plan) => (
                <div key={plan.id} className="rounded-xl border border-line bg-panel p-3">
                  <div className="flex items-center justify-between gap-2"><span className="text-xs font-bold text-fg">{plan.platformKey} · {plan.locale}</span><Pill tone={plan.status === "scheduled" || plan.status === "published" ? "success" : plan.status === "failed" ? "danger" : "accent"}>{plan.status}</Pill></div>
                  <p className="mt-1 text-xs text-fg-3">{formatProductionDateTime(plan.scheduledAt, hubText("미정"))}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <button type="button" className={buttonClass({ variant: "ghost", size: "sm" })} onClick={() => downloadReleaseManifest(plan)}>manifest</button>
                    {plan.status === "scheduled" || plan.status === "failed" ? <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canEdit || busyKey !== null} onClick={() => void updateReleaseStatus(plan, "published")}>{hubText("공개 완료")}</button> : null}
                    {plan.status === "scheduled" ? <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canEdit || busyKey !== null} onClick={() => void updateReleaseStatus(plan, "failed")}>{t("productionHub.operations.recordFailure", "실패 기록")}</button> : null}
                    {plan.status === "published" ? <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canEdit || busyKey !== null} onClick={() => void updateReleaseStatus(plan, "withdrawn")}>{hubText("회수 기록")}</button> : null}
                  </div>
                </div>
              ))}
            </div>
          </Section>
        </div>
      ) : null}

      {view === "review" ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,0.85fr)_minmax(22rem,0.65fr)]">
          <Section title={hubText("외부 검수 링크 생성")} description={hubText("승인된 불변 제출본만 선택하고, 만료, 워터마크, 권한을 고정한 일회성 전달 링크를 만들어요.")}>
            <div className="grid gap-3">
              <label className="text-xs font-semibold text-fg-2">{hubText("제출본")}<select className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={reviewSubmissionId} onChange={(event) => setReviewSubmissionId(event.target.value)}>{approvedSubmissions.map((submission) => <option key={submission.id} value={submission.id}>{submission.id}</option>)}</select></label>
              <label className="text-xs font-semibold text-fg-2">{hubText("링크 이름")}<input className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={reviewLabel} onChange={(event) => setReviewLabel(event.target.value)} /></label>
              <label className="text-xs font-semibold text-fg-2">{hubText("권한")}
                <select className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={reviewPermission} onChange={(event) => setReviewPermission(event.target.value as ReviewPermissionPreset)}>
                  <option value="viewer">{hubText("보기 전용")}</option>
                  <option value="commenter">{hubText("댓글 가능 (보기·댓글)")}</option>
                  <option value="approver">{hubText("승인 가능 (보기, 댓글, 승인)")}</option>
                </select>
              </label>
              <div>
                <label className="text-xs font-semibold text-fg-2">{hubText("만료 시각")}<input className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" type="datetime-local" value={reviewExpiresAt} onChange={(event) => setReviewExpiresAt(event.target.value)} /></label>
                <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={hubText("만료 기한 빠른 선택")}>
                  <button type="button" className={cn(buttonClass({ variant: "outline", size: "sm" }))} disabled={!canManage || busyKey !== null} onClick={() => setReviewExpiresAt(isoToLocalInput(new Date(now.getTime() + 7 * DAY_MS)))}>{hubText("7일")}</button>
                  <button type="button" className={cn(buttonClass({ variant: "outline", size: "sm" }))} disabled={!canManage || busyKey !== null} onClick={() => setReviewExpiresAt(isoToLocalInput(new Date(now.getTime() + 30 * DAY_MS)))}>{hubText("30일")}</button>
                </div>
              </div>
              <label htmlFor="external-review-allow-download" className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-line bg-panel p-3 text-xs text-fg-2">
                <input id="external-review-allow-download" aria-label={hubText("원본 자료 링크 허용")} type="checkbox" className="mt-0.5 size-4 shrink-0" checked={reviewAllowDownload} onChange={(event) => setReviewAllowDownload(event.target.checked)} />
                <span><strong className="block text-fg">{hubText("원본 자료 링크 허용")}</strong><span className="mt-1 block leading-5 text-fg-3">{hubText("켜면 외부 검수자가 연결된 증빙 URL을 열고 저장할 수 있어요. 기본값은 비공개예요.")}</span></span>
              </label>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <div className="rounded-xl border border-line bg-panel p-3 text-xs"><ShieldCheck className="size-4 text-good" aria-hidden="true" /><p className="mt-2 font-bold text-fg">{hubText("워터마크")}</p><p className="mt-1 text-fg-3">{hubText("항상 적용")}</p></div>
              <div className="rounded-xl border border-line bg-panel p-3 text-xs"><UserRound className="size-4 text-accent" aria-hidden="true" /><p className="mt-2 font-bold text-fg">{hubText("권한")}</p><p className="mt-1 text-fg-3">{reviewPresetLabel(reviewPermission)}{reviewAllowDownload ? hubText("·원본 링크") : ""}</p></div>
              <div className="rounded-xl border border-line bg-panel p-3 text-xs"><Clock3 className="size-4 text-warn" aria-hidden="true" /><p className="mt-2 font-bold text-fg">{hubText("자동 만료")}</p><p className="mt-1 text-fg-3">{hubText("기본 7일")}</p></div>
            </div>
            <button type="button" className={cn(buttonClass(), "mt-4 w-full")} disabled={!canManage || busyKey !== null || !reviewSubmissionId} onClick={() => void generateExternalReview()}>{busyKey === "external-review" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}{hubText("외부 검수 링크 만들기")}</button>
            {generatedReviewLink ? (
              <div className="mt-4 rounded-xl border border-good/35 bg-good/10 p-3">
                <p className="text-xs font-semibold text-fg">{hubText("이번 한 번만 표시되는 링크")}</p>
                <p className="mt-2 break-all rounded-lg bg-card p-2 font-mono text-xs text-fg-2">{generatedReviewLink}</p>
                <button type="button" className={cn(buttonClass({ variant: "outline", size: "sm" }), "mt-2")} onClick={() => void copyText(generatedReviewLink).then((ok) => { if (ok) { setError(null); setNotice(hubText("검수 링크를 복사했어요. 원문 토큰은 다시 표시되지 않으니 지금 전달해 주세요.")); } else setError(hubText("링크를 복사하지 못했어요. 화면의 링크를 직접 선택해 복사해 주세요. 다시 표시되지 않는 링크예요.")); })}><Copy className="size-3.5" aria-hidden="true" />{hubText("복사")}</button>
              </div>
            ) : null}
          </Section>

          <Section title={hubText("활성 외부 검수")} description={hubText("만료 시각과 응답 이력을 확인하고, 권한·기한을 변경하거나 계약 종료 시 접근을 회수해요.")}>
            <div className="space-y-2">
              {activeExternalReviews.map((access) => (
                <ExternalReviewAccessCard
                  key={access.id}
                  access={access}
                  nowMs={now.getTime()}
                  canManage={canManage}
                  disabled={busyKey !== null}
                  onUpdate={(next) => void updateExternalReview(next)}
                  onRevoke={(entry) => void revokeExternalReview(entry)}
                />
              ))}
              {activeExternalReviews.length === 0 ? <div className="rounded-xl border border-dashed border-line p-8 text-center text-xs text-fg-3">{t("productionHub.operations.emptyActiveReviewLinks", "활성 외부 검수 링크가 없어요.")}</div> : null}
            </div>
          </Section>
        </div>
      ) : null}

      {view === "automation" ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,0.85fr)_minmax(22rem,0.65fr)]">
          <div className="space-y-4">
            <Section title={hubText("자동화 규칙")} description={hubText("자동화는 알림과 조치 업무를 만드는 데까지만 해요. 승인, 공개, 계약 선정, 지급과 원본 삭제는 사람 검토 없이 실행하지 않아요.")}>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-fg-2 sm:col-span-2">{hubText("규칙 이름")}<input className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={automationName} onChange={(event) => setAutomationName(event.target.value)} /></label>
                <label className="text-xs font-semibold text-fg-2">{hubText("트리거")}<select className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={automationTrigger} onChange={(event) => setAutomationTrigger(event.target.value as ProductionAutomationRule["trigger"])}><option value="due-passed">{hubText("마감 경과")}</option><option value="due-soon">{hubText("마감 임박")}</option><option value="task-status-changed">{hubText("업무 상태 변경")}</option><option value="review-opened">{hubText("검수 시작")}</option><option value="capacity-exceeded">{hubText("일정 용량 초과")}</option><option value="release-preflight-failed">{t("productionHub.operations.releaseCheckFailed", "연재 검사 실패")}</option><option value="manual">{hubText("수동 실행")}</option></select></label>
                <label className="text-xs font-semibold text-fg-2">{hubText("알림 대상")}<select className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={selectedAssignmentId} onChange={(event) => setSelectedAssignmentId(event.target.value)}>{assignments.map((assignment) => <option key={assignment.id} value={assignment.id}>{assignmentName(aggregate, assignment.id)}</option>)}</select></label>
              </div>
              <div className="mt-4 flex flex-wrap gap-2"><button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canManage || busyKey !== null} onClick={() => void saveAutomation()}><Save className="size-4" aria-hidden="true" />{hubText("규칙 저장")}</button><ProductionAutomationExecutionControl aggregate={aggregate} canManage={canManage} disabled={busyKey !== null} execute={execute} /></div>
            </Section>
            <Section title={hubText("알림·에스컬레이션 정책")} description={hubText("담당자의 묶음 주기와 시간대를 프로젝트에 명시적으로 저장해요. 실제 예약 발송은 별도이고, 이 기기에만 저장되는 품질 도구 알림 설정과는 서로 반영되지 않아요.")}>
              <ProductionNotificationPolicyEditor aggregate={aggregate} assignmentId={selectedAssignmentId} canManage={canManage} disabled={busyKey !== null} execute={execute} />
            </Section>
          </div>

          <div className="space-y-4">
            <Section title={hubText("등록된 규칙")} description={hubText("실행 근거와 마지막 평가 시각을 확인해요.")}>
              <div className="space-y-2">{(aggregate.automationRules ?? []).map((rule) => <div key={rule.id} className="rounded-xl border border-line bg-panel p-3"><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold text-fg">{rule.name}</p><Pill tone={rule.enabled ? "success" : "neutral"}>{rule.enabled ? hubText("활성") : hubText("중지")}</Pill></div><p className="mt-1 text-xs tabular-nums text-fg-3">{formatI18nTemplate(hubText("{v0} · 행동 {v1}개"), { v0: rule.trigger, v1: rule.actions.length })}</p><p className="mt-1 text-xs tabular-nums text-fg-3">{formatI18nTemplate(hubText("최근 평가 {v0}"), { v0: formatProductionDateTime(rule.lastEvaluatedAt, hubText("미정")) })}</p></div>)}{(aggregate.automationRules ?? []).length === 0 ? <div className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-fg-3">{t("productionHub.operations.emptyRules", "등록된 규칙이 없어요.")}</div> : null}</div>
            </Section>
            <Section title={hubText("알림 받은함")} description={hubText("선택한 담당자의 알림을 같은 원인별로 묶고 안전한 작품 경로로 이동해요.")}>
              <ProductionNotificationDigest aggregate={aggregate} assignmentId={selectedAssignmentId} disabled={!canEdit || busyKey !== null} onRead={markNotificationRead} />
            </Section>
          </div>
        </div>
      ) : null}

      {view === "analytics" ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {[
              ["전체 완료율", `${flowAnalytics.completionPercent}%`, `완료 ${flowAnalytics.completedTaskCount} / 전체 ${flowAnalytics.totalTaskCount}`, BarChart3, "accent"],
              ["잔여 예상 공수", `${flowAnalytics.remainingHours}h${schedule.inputReadiness.missingEstimateIds.length ? " + 미입력" : ""}`, `열린 업무 ${flowAnalytics.openTaskCount}개 · 공수 미입력 ${schedule.inputReadiness.missingEstimateIds.length}개`, Clock3, "neutral"],
              ["차단·기한 초과", String(flowAnalytics.blockedCount + flowAnalytics.overdueCount), `차단 ${flowAnalytics.blockedCount} · 초과 ${flowAnalytics.overdueCount}`, AlertTriangle, flowAnalytics.blockedCount + flowAnalytics.overdueCount > 0 ? "danger" : "success"],
              ["연재 준비도", flowAnalytics.averageReleaseReadiness === null ? "—" : `${flowAnalytics.averageReleaseReadiness}%`, `활성 위험 ${flowAnalytics.activeRiskCount}건`, Rocket, "neutral"],
            ].map(([label, value, detail, Icon, tone]) => (
              <div key={String(label)} className={cn("rounded-2xl border p-4", productionToneClass(tone as ProductionTone))}>
                <div className="flex items-center justify-between gap-2"><p className="text-xs font-medium">{String(label)}</p><Icon className="size-4" aria-hidden="true" /></div>
                <p className="mt-2 text-2xl font-semibold tabular-nums text-fg">{String(value)}</p><p className="mt-1 text-xs tabular-nums text-fg-2">{String(detail)}</p>
              </div>
            ))}
          </div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(22rem,0.7fr)]">
            <Section title={hubText("공정 병목 분석")} description={hubText("잔여 공수, 추정 불확실성, 차단, 지연, 검수 대기를 합산해 먼저 조치할 공정을 정렬해요.")}>
              <div className="overflow-x-auto rounded-xl border border-line"><table className="w-full min-w-[42rem] border-collapse text-left">
                <thead className="bg-panel text-xs font-medium text-fg-3"><tr><th className="px-3 py-3">{hubText("공정")}</th><th className="px-3 py-3 text-right">{hubText("병목 점수")}</th><th className="px-3 py-3 text-right">{hubText("잔여 공수")}</th><th className="px-3 py-3 text-right">{hubText("열린 업무")}</th><th className="px-3 py-3 text-right">{hubText("차단, 초과, 검수")}</th></tr></thead>
                <tbody>{flowAnalytics.processes.map((process, index) => <tr key={process.processKey} className="border-t border-line text-xs tabular-nums"><td className="px-3 py-3"><div className="flex items-center gap-2"><Pill tone={index === 0 && process.bottleneckScore > 0 ? "danger" : index < 3 ? "warning" : "neutral"}>{index + 1}</Pill><span className="font-semibold text-fg">{process.processKey}</span></div></td><td className="px-3 py-3 text-right font-semibold text-fg">{process.bottleneckScore}</td><td className="px-3 py-3 text-right text-fg-2">{process.remainingHours}h</td><td className="px-3 py-3 text-right text-fg-2">{process.openTaskCount}</td><td className="px-3 py-3 text-right text-fg-2">{process.blockedCount} · {process.overdueCount} · {process.reviewCount}</td></tr>)}</tbody>
              </table></div>
            </Section>
            <Section title={hubText("예산·정산 전망")} description={hubText("계약, 승인 변경, 청구서와 검증된 지급을 통화별로 분리해 계산해요.")}>
              <div className="space-y-3">{financialForecast.currencies.map((forecast) => <article key={forecast.currency} className="rounded-xl border border-line bg-panel p-4"><div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2"><Coins className="size-4 text-accent" aria-hidden="true" /><p className="text-sm font-semibold text-fg">{forecast.currency}</p></div><Pill tone={forecast.overdueInvoiceCount > 0 ? "danger" : "success"}>{formatI18nTemplate(hubText("기한 초과 {v0}"), { v0: forecast.overdueInvoiceCount })}</Pill></div><dl className="mt-3 grid grid-cols-2 gap-2 text-xs tabular-nums"><div className="rounded-lg border border-line bg-card p-2"><dt className="text-fg-3">{hubText("계약+변경 전망")}</dt><dd className="mt-1 font-semibold text-fg">{formatMoney(forecast.currency, forecast.forecastMinor)}</dd></div><div className="rounded-lg border border-line bg-card p-2"><dt className="text-fg-3">{hubText("청구")}</dt><dd className="mt-1 font-semibold text-fg">{formatMoney(forecast.currency, forecast.invoicedMinor)}</dd></div><div className="rounded-lg border border-line bg-card p-2"><dt className="text-fg-3">{hubText("검증 지급")}</dt><dd className="mt-1 font-semibold text-good">{formatMoney(forecast.currency, forecast.verifiedPaidMinor)}</dd></div><div className="rounded-lg border border-line bg-card p-2"><dt className="text-fg-3">{hubText("미지급 잔액")}</dt><dd className="mt-1 font-semibold text-warn">{formatMoney(forecast.currency, forecast.outstandingMinor)}</dd></div></dl></article>)}
                {financialForecast.currencies.length === 0 ? <div className="rounded-xl border border-dashed border-line p-7 text-center text-xs text-fg-3">{t("productionHub.operations.emptyFinanceData", "등록된 계약·청구 데이터가 없어요.")}</div> : null}
                {financialForecast.warnings.map((warning) => <div key={warning} className="flex gap-2 rounded-xl border border-warn/35 bg-warn/10 p-3 text-xs text-fg-2"><AlertTriangle className="size-4 shrink-0 text-warn" aria-hidden="true" /><span>{warning}</span></div>)}
              </div>
            </Section>
          </div>
        </div>
      ) : null}

      {view === "views" ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,0.75fr)_minmax(24rem,0.75fr)]">
          <Section title={hubText("운영 보기 저장")} description={hubText("현재 역할·운영 탭, 정렬, 열, 밀도와 대시보드 위젯을 개인 또는 팀 공유 보기로 저장해요.")}>
            <div className="grid gap-3">
              <label className="text-xs font-semibold text-fg-2">{hubText("보기 이름")}<input className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={savedViewName} onChange={(event) => setSavedViewName(event.target.value)} /></label>
              <label className="text-xs font-semibold text-fg-2">{hubText("표 밀도")}<select className="mt-1.5 min-h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={savedViewDensity} onChange={(event) => setSavedViewDensity(event.target.value as ProductionSavedView["density"])}><option value="comfortable">{hubText("기본")}</option><option value="compact">{hubText("조밀")}</option></select></label>
              <label className="flex min-h-10 items-center gap-2 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg-2"><input type="checkbox" checked={savedViewShared} onChange={(event) => setSavedViewShared(event.target.checked)} />{hubText("팀 공유 보기로 저장")}</label>
            </div>
            <button type="button" className={cn(buttonClass(), "mt-4 w-full")} disabled={!canEdit || busyKey !== null} onClick={() => void saveView()}>{busyKey === "saved-view" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}{hubText("현재 보기 저장")}</button>
          </Section>

          <Section title={hubText("저장된 보기")} description={hubText("개인 보기와 팀 공유 보기의 필터, 열, 위젯 구성을 확인해요.")}>
            <div className="grid gap-3 sm:grid-cols-2">
              {(aggregate.savedViews ?? []).map((savedView) => (
                <article key={savedView.id} className="rounded-2xl border border-line bg-panel p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold text-fg">{savedView.name}</h4><Pill tone={savedView.shared ? "accent" : "neutral"}>{savedView.shared ? hubText("팀 공유") : hubText("개인")}</Pill></div>
                  <p className="mt-2 text-xs text-fg-2">{savedView.resource} · {savedView.density}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">{savedView.dashboardWidgets.map((widget) => <span key={widget} className="rounded-full border border-line bg-card px-2 py-1 text-xs font-semibold text-fg-2">{widget}</span>)}</div>
                  <p className="mt-3 text-xs tabular-nums text-fg-3">{formatI18nTemplate(hubText("열 {v0}개 · {v1}"), { v0: savedView.columns.length, v1: formatProductionDateTime(savedView.updatedAt, hubText("미정")) })}</p>
                </article>
              ))}
              {(aggregate.savedViews ?? []).length === 0 ? <div className="rounded-xl border border-dashed border-line p-8 text-center text-xs text-fg-3 sm:col-span-2">{t("productionHub.operations.emptySavedViews", "저장된 운영 보기가 없어요.")}</div> : null}
            </div>
          </Section>
        </div>
      ) : null}
    </div>
  );
}
