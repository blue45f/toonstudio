import { QueryInput } from "@/shared/components/QueryInput";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  CircleAlert,
  Clock3,
  Filter,
  ListChecks,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import "./production-hub-i18n";
import {
  evaluateProductionRisks,
  type ProductionProjectAggregate,
  type ProductionRisk,
  type ProductionRiskCategory,
  type ProductionRiskPolicy,
  type ProductionRiskSeverity,
  type ProductionRiskSignal,
  type ProductionRiskStatus,
} from "@toonstudio/contracts/production";

import type { ProductionClientCommand } from "./production-api";
import { productionActivityLabel } from "./production-labels";
import { ProductionRiskEditorDialog } from "./ProductionRiskEditorDialog";
import { ProductionRiskResponseCard } from "./ProductionRiskResponseCard";
import { ProductionRiskResponseComposer, type ProductionRiskResponseDraftAction } from "./ProductionRiskResponseComposer";
import { ProductionRiskMultiFilter } from "./ProductionRiskMultiFilter";
import { ProductionRiskEpisodeView, ProductionRiskMatrixView, ProductionRiskViewSwitcher } from "./ProductionRiskViews";
import { RiskSeverityHeatmapSvg } from "./ProductionVisualCharts";
import { parseProductionRiskUrlState } from "./production-risk-url-state"; import { productionErrorMessage } from "./production-error-message"; import { handleTabListKeyDown } from "./production-roving-selection";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n"; import { resolveJosa } from "@/shared/lib/resolve-josa";
import { productionToneClass, type ProductionTone } from "./production-tone";
import { formatProductionDateTime } from "./production-format"; import { hubText } from "./production-hub-text";

interface ProductionRiskWorkspaceProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
  readonly canEdit: boolean;
  readonly canManage: boolean;
  readonly now?: Date;
}

type DetailTab = "overview" | "evidence" | "impact" | "response" | "history";
type NumericRiskPolicyKey =
  | "dueSoonHours"
  | "blockedWarningHours"
  | "blockedCriticalHours"
  | "capacityWarningPercent"
  | "capacityCriticalPercent"
  | "defaultReviewSlaHours"
  | "minimumReadyBufferEpisodes"
  | "notificationCooldownHours"
  | "autoResolveStableHours";

const CATEGORY_LABELS: Readonly<Record<ProductionRiskCategory, string>> = Object.freeze({
  story: "스토리", visual: "시각·작화", schedule: "일정", capacity: "인력·작업량", review: "검수", asset: "소재", budget: "예산",
  rights: "권리·라이선스", contract: "계약·외주", platform: "게시·플랫폼", health: "휴식·연속성", security: "보안", communication: "소통·차단", technical: "기술",
});
const STATUS_LABELS: Readonly<Record<ProductionRiskStatus, string>> = Object.freeze({
  open: "새 위험", monitoring: "관찰 중", mitigating: "대응 중", occurred: "실제 발생", accepted: "위험 수용", resolved: "해결됨", dismissed: "오탐 처리", closed: "종료",
});
const SEVERITY_LABELS: Readonly<Record<ProductionRiskSeverity, string>> = Object.freeze({ watch: "관찰", warning: "주의", high: "높음", critical: "긴급" });
const ACTIVE_STATUSES = new Set<ProductionRiskStatus>(["open", "monitoring", "mitigating", "occurred"]);

function severityTone(severity: ProductionRiskSeverity): ProductionTone {
  if (severity === "critical" || severity === "high") return "danger";
  if (severity === "warning") return "warning";
  return "neutral";
}

function statusTone(status: ProductionRiskStatus): ProductionTone {
  if (status === "occurred") return "danger";
  if (status === "mitigating" || status === "monitoring") return "warning";
  if (status === "resolved" || status === "closed") return "success";
  if (status === "accepted" || status === "dismissed") return "neutral";
  return "accent";
}

function Pill({ children, tone = "neutral" }: { readonly children: ReactNode; readonly tone?: ProductionTone }) {
  return (
    <span className={cn(
      "inline-flex min-h-6 items-center rounded-full border px-2 py-0.5 text-xs font-bold",
      productionToneClass(tone),
    )}>
      {children}
    </span>
  );
}

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tone,
}: {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly icon: LucideIcon;
  readonly tone: ProductionTone;
}) {
  return (
    <div className={cn("rounded-2xl border p-4", productionToneClass(tone))}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide">{label}</p>
        <Icon className="size-4" aria-hidden="true" />
      </div>
      <p className="mt-2 text-2xl font-semibold text-fg">{value}</p>
      <p className="mt-1 text-xs leading-5 text-fg-2">{detail}</p>
    </div>
  );
}

function Section({
  title,
  description,
  action,
  children,
}: {
  readonly title: string;
  readonly description?: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line bg-card p-4 sm:p-5">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-fg">{title}</h2>
          {description ? <p className="mt-1 max-w-3xl text-xs leading-5 text-fg-2">{description}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}


function riskOwnerName(aggregate: ProductionProjectAggregate, risk: ProductionRisk): string {
  const assignment = aggregate.assignments.find((entry) => entry.id === risk.ownerAssignmentId);
  const party = assignment ? aggregate.parties.find((entry) => entry.id === assignment.partyId) : null;
  return party?.publicDisplayName ?? "담당자 미정";
}

function sourceSignal(
  signals: readonly ProductionRiskSignal[],
  risk: ProductionRisk,
): ProductionRiskSignal | null {
  return signals.find((signal) => risk.signalIds.includes(signal.id)) ?? null;
}

function RiskListRow({
  aggregate,
  risk,
  signal,
  selected,
  onSelect,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly risk: ProductionRisk;
  readonly signal: ProductionRiskSignal | null;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "w-full rounded-2xl border p-4 text-left transition-colors",
        selected ? "border-accent/50 bg-accent-soft" : "border-line bg-panel hover:border-accent/35 hover:bg-raised",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={severityTone(risk.severity)}>{SEVERITY_LABELS[risk.severity]}</Pill>
        <Pill tone={statusTone(risk.status)}>{STATUS_LABELS[risk.status]}</Pill>
        <Pill>{risk.source === "automatic" ? hubText("자동 감지") : hubText("직접 등록")}</Pill>
      </div>
      <p className="mt-3 text-sm font-semibold leading-5 text-fg">{risk.title}</p>
      <p className="mt-1 text-xs leading-5 text-fg-2">{risk.description}</p>
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-3">
        <span>{CATEGORY_LABELS[risk.category]}</span>
        <span>{formatI18nTemplate(hubText("우선순위 {v0}"), { v0: Math.round(risk.priorityScore) })}</span>
        <span>{riskOwnerName(aggregate, risk)}</span>
        {risk.varianceHours !== null ? (
          <span>{formatI18nTemplate(hubText("예상 {v0}{v1}h"), { v0: risk.varianceHours >= 0 ? "+" : "", v1: Math.round(risk.varianceHours) })}</span>
        ) : null}
      </div>
      {signal ? <p className="mt-2 text-xs leading-4 text-fg-3">{formatI18nTemplate(hubText("마지막 평가 {v0}"), { v0: formatProductionDateTime(signal.lastDetectedAt, hubText("미정")) })}</p> : null}
    </button>
  );
}

function taskLabel(aggregate: ProductionProjectAggregate, taskId: string): string {
  return aggregate.tasks.find((task) => task.id === taskId)?.title ?? taskId;
}

function validateRiskPolicy(
  policy: ProductionRiskPolicy,
  messages: { readonly blockedOrder: string; readonly capacityOrder: string },
): string | null {
  if (policy.blockedWarningHours > policy.blockedCriticalHours) {
    return messages.blockedOrder;
  }
  if (policy.capacityWarningPercent > policy.capacityCriticalPercent) {
    return messages.capacityOrder;
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/u.test(policy.workdayEndLocal)) {
    return "업무 종료 시각은 00:00부터 23:59 사이여야 해요.";
  }
  try {
    new Intl.DateTimeFormat("ko-KR", { timeZone: policy.timezone }).format(new Date());
  } catch {
    return "유효한 IANA 시간대 이름을 입력해 주세요. 예: Asia/Seoul";
  }
  return null;
}

function RiskDetail({
  aggregate,
  risk,
  signal,
  tab,
  setTab,
  execute,
  canEdit,
  canManage,
  actorAssignmentId,
  onEditRisk,
  onBack,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly risk: ProductionRisk;
  readonly signal: ProductionRiskSignal | null;
  readonly tab: DetailTab;
  readonly setTab: (tab: DetailTab) => void;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
  readonly canEdit: boolean;
  readonly canManage: boolean;
  readonly actorAssignmentId: string | null;
  readonly onEditRisk: () => void;
  readonly onBack: () => void;
}) {
  const t = useT();
  const bt = useBilingual("ProductionRiskWorkspace.history");
  const [reason, setReason] = useState("");
  const [responseDraft, setResponseDraft] = useState<ProductionRiskResponseDraftAction | null>(null);
  const [busy, setBusy] = useState(false);
  const responses = aggregate.riskResponses.filter((response) => response.riskId === risk.id);
  const projectBase = `/production/projects/${encodeURIComponent(aggregate.projectId)}`;

  const trimmedReason = reason.trim();
  const requiresRecordedReason = (status: ProductionRiskStatus): boolean =>
    ["accepted", "dismissed", "resolved", "closed"].includes(status);

  const transition = async (toStatus: ProductionRiskStatus, fallbackReason: string) => {
    const transitionReason = trimmedReason || (requiresRecordedReason(toStatus) ? "" : fallbackReason);
    if (!canEdit || busy || !transitionReason) return;
    setBusy(true);
    try {
      await execute({
        type: "transition-risk",
        riskId: risk.id,
        toStatus,
        reason: transitionReason,
        expectedRiskRevision: risk.revision,
      }, resolveJosa(`${risk.title} 상태를 ${STATUS_LABELS[toStatus]}(으)로 변경했어요.`));
      setReason("");
    } finally {
      setBusy(false);
    }
  };

  const createResponse = (actionType: ProductionRiskResponseDraftAction["actionType"], title: string) => {
    if (!canEdit || busy) return;
    setResponseDraft({ actionType, title });
  };

  const suppressSignal = async () => {
    if (!signal || !canManage || !actorAssignmentId || busy || !trimmedReason) return;
    setBusy(true);
    try {
      await execute({
        type: "suppress-risk-signal",
        signalId: signal.id,
        reason: trimmedReason,
        suppressedByAssignmentId: actorAssignmentId,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1_000).toISOString(),
      }, "위험 신호를 24시간 숨겼어요.");
      setReason("");
    } finally {
      setBusy(false);
    }
  };

  const tabs: readonly { readonly id: DetailTab; readonly label: string }[] = [
    { id: "overview", label: "개요" },
    { id: "evidence", label: "근거" },
    { id: "impact", label: "영향 경로" },
    { id: "response", label: "대응" },
    { id: "history", label: "변경 이력" },
  ];

  return (
    <div className="rounded-2xl border border-line bg-card p-4 sm:p-5">
      <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-xs font-bold text-fg-3 hover:text-accent xl:hidden">
        <ChevronLeft className="size-4" aria-hidden="true" />{" "}{hubText("위험 목록")}
      </button>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap gap-2">
            <Pill tone={severityTone(risk.severity)}>{SEVERITY_LABELS[risk.severity]}</Pill>
            <Pill tone={statusTone(risk.status)}>{STATUS_LABELS[risk.status]}</Pill>
            <Pill>{CATEGORY_LABELS[risk.category]}</Pill>
          </div>
          <h2 className="mt-3 text-xl font-semibold tracking-tight text-fg">{risk.title}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-fg-2">{risk.description}</p>
        </div>
        <div className="flex flex-col items-end gap-3">
          <div className="text-right text-xs leading-5 text-fg-3">
            <p>{hubText("우선순위")}{" "}<strong className="text-fg">{Math.round(risk.priorityScore)}</strong></p>
            <p>{formatI18nTemplate(hubText("노출도 P{v0} × I{v1} = {v2}"), { v0: risk.probability, v1: risk.impact, v2: risk.exposureScore })}</p>
            <p>{riskOwnerName(aggregate, risk)}</p>
          </div>
          <button
            type="button"
            className={buttonClass({ variant: "outline", size: "sm" })}
            disabled={!canEdit || busy}
            onClick={onEditRisk}
          >
            <Pencil className="size-4" aria-hidden="true" />{" "}{hubText("위험 편집")}
          </button>
        </div>
      </div>

      <div className="mt-5 flex gap-1 overflow-x-auto rounded-xl border border-line bg-panel p-1" role="tablist" aria-label={hubText("위험 상세 보기")}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1}
            onKeyDown={handleTabListKeyDown} onClick={() => setTab(item.id)}
            className={cn(
              "min-h-9 shrink-0 rounded-lg px-3 text-xs font-bold",
              tab === item.id ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "overview" ? (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-line bg-panel p-3"><p className="text-xs font-bold text-fg-3">{hubText("기준 마감")}</p><p className="mt-1 text-xs font-semibold text-fg">{formatProductionDateTime(risk.baselineDueAt, hubText("미정"))}</p></div>
            <div className="rounded-xl border border-line bg-panel p-3"><p className="text-xs font-bold text-fg-3">{hubText("예상 완료")}</p><p className="mt-1 text-xs font-semibold text-fg">{formatProductionDateTime(risk.forecastDueAt, hubText("미정"))}</p></div>
            <div className="rounded-xl border border-line bg-panel p-3"><p className="text-xs font-bold text-fg-3">{hubText("대응 기한")}</p><p className="mt-1 text-xs font-semibold text-fg">{formatProductionDateTime(risk.responseDueAt, hubText("미정"))}</p></div>
            <div className="rounded-xl border border-line bg-panel p-3"><p className="text-xs font-bold text-fg-3">{hubText("최근 평가")}</p><p className="mt-1 text-xs font-semibold text-fg">{formatProductionDateTime(risk.lastEvaluatedAt, hubText("미정"))}</p></div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-line bg-panel p-4">
              <p className="text-xs font-semibold text-fg">{hubText("조기 징후")}</p>
              <ul className="mt-3 space-y-2 text-xs leading-5 text-fg-2">
                {risk.earlySignals.length > 0
                  ? risk.earlySignals.slice(0, 8).map((entry) => <li key={entry} className="flex gap-2"><CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden="true" /><span>{entry}</span></li>)
                  : <li>{t("productionHub.risk.emptyEarlySignals", "기록된 조기 징후가 없어요.")}</li>}
              </ul>
            </div>
            <div className="rounded-xl border border-line bg-panel p-4">
              <p className="text-xs font-semibold text-fg">{hubText("대응 계획")}</p>
              <p className="mt-2 text-xs leading-5 text-fg-2">{risk.mitigation || t("productionHub.risk.emptyMitigation", "대응 계획이 아직 없어요.")}</p>
              <p className="mt-3 text-xs font-semibold text-fg">{hubText("비상 계획")}</p>
              <p className="mt-2 text-xs leading-5 text-fg-2">{risk.contingency || t("productionHub.risk.emptyContingency", "비상 계획이 아직 없어요.")}</p>
            </div>
          </div>
        </div>
      ) : null}

      {tab === "evidence" ? (
        <div className="mt-4 space-y-2">
          {(signal?.evidence ?? []).map((item) => (
            <div key={item.key} className="grid gap-2 rounded-xl border border-line bg-panel p-3 sm:grid-cols-[minmax(10rem,1fr)_minmax(8rem,0.7fr)_minmax(8rem,0.7fr)] sm:items-center">
              <div><p className="text-xs font-bold text-fg">{item.label}</p><p className="mt-1 text-xs text-fg-3">{item.sourceType} · {item.sourceId}</p></div>
              <p className="text-xs font-semibold text-fg">{String(item.value ?? hubText("미정"))}{item.unit ? ` ${item.unit}` : ""}</p>
              <p className="text-xs text-fg-3">{formatI18nTemplate(hubText("기준 {v0}"), { v0: String(item.threshold ?? "—") })}</p>
            </div>
          ))}
          {!signal || signal.evidence.length === 0 ? <div className="rounded-xl border border-dashed border-line p-8 text-center text-xs text-fg-3">{hubText("직접 등록 위험에는 자동 계산 근거가 없을 수 있어요.")}</div> : null}
        </div>
      ) : null}

      {tab === "impact" ? (
        <div className="mt-4 space-y-4">
          <div className="rounded-xl border border-line bg-panel p-4">
            <p className="text-xs font-semibold text-fg">{hubText("영향받는 작업")}</p>
            <div className="mt-3 space-y-2">
              {risk.affectedTaskIds.map((taskId, index) => (
                <div key={taskId} className="flex items-center gap-2 text-xs text-fg-2">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-line bg-raised text-xs font-semibold text-fg">{index + 1}</span>
                  <span className="font-semibold text-fg">{taskLabel(aggregate, taskId)}</span>
                  {index < risk.affectedTaskIds.length - 1 ? <ArrowRight className="ml-auto size-3.5 text-fg-3" aria-hidden="true" /> : null}
                </div>
              ))}
              {risk.affectedTaskIds.length === 0 ? <p className="text-xs text-fg-3">{t("productionHub.risk.emptyLinkedTasks", "직접 연결된 작업이 없어요.")}</p> : null}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-panel p-4"><p className="text-xs font-semibold text-fg">{hubText("영향 회차")}</p><p className="mt-2 text-xs leading-5 text-fg-2">{risk.affectedEpisodeIds.join(" · ") || hubText("없음")}</p></div>
            <div className="rounded-xl border border-line bg-panel p-4"><p className="text-xs font-semibold text-fg">{hubText("계약 마일스톤")}</p><p className="mt-2 text-xs leading-5 text-fg-2">{risk.affectedMilestoneIds.join(" · ") || hubText("없음")}</p></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link className={buttonClass({ variant: "outline", size: "sm" })} to={`${projectBase}/schedule`}><CalendarClock className="size-4" aria-hidden="true" />{" "}{hubText("일정에서 보기")}</Link>
            <Link className={buttonClass({ variant: "outline", size: "sm" })} to={`${projectBase}/production`}><Workflow className="size-4" aria-hidden="true" />{" "}{hubText("작업 보드에서 보기")}</Link>
            {risk.affectedEpisodeIds[0] ? <Link className={buttonClass({ variant: "outline", size: "sm" })} to={`${projectBase}/episodes/${encodeURIComponent(risk.affectedEpisodeIds[0])}`}>{hubText("회차 열기")}</Link> : null}
          </div>
        </div>
      ) : null}

      {tab === "response" ? (
        <div className="mt-4 space-y-4">
          <label className="block">
            <span className="text-xs font-bold text-fg">{hubText("위험 상태 판단 사유")}</span>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              className="mt-2 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg outline-none focus:border-accent"
              placeholder={hubText("왜 이 대응을 선택했는지 기록하세요.")}
              disabled={!canEdit || busy}
            />
          </label>
          <p className="text-xs leading-4 text-fg-3">
            {hubText("위험 수용, 오탐 처리, 해결 확인, 신호 숨김은 판단 사유를 입력해야 실행할 수 있어요.")}
          </p>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canEdit || busy} onClick={() => void createResponse("split-task", "작업 분할")}>{hubText("작업 분할")}</button>
            <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canEdit || busy} onClick={() => void createResponse("reschedule", "일정 조정")}>{hubText("일정 조정")}</button>
            <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canEdit || busy} onClick={() => void createResponse("resolve-dependency", "차단 해소")}>{hubText("차단 해소")}</button>
            <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canEdit || busy} onClick={() => void createResponse("outsource", "외주 전환 검토")}>{hubText("외주 전환")}</button>
          </div>
          {responseDraft ? <ProductionRiskResponseComposer
            key={`${risk.id}:${responseDraft.actionType}`} aggregate={aggregate} risk={risk}
            action={responseDraft} actorAssignmentId={actorAssignmentId} description={reason}
            execute={execute} canEdit={canEdit} onClose={() => setResponseDraft(null)}
          /> : null}
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            {risk.status === "open" || risk.status === "monitoring" ? <button type="button" className={buttonClass({ size: "sm" })} disabled={!canEdit || busy} onClick={() => void transition("mitigating", "대응을 시작해요.")}>{hubText("대응 시작")}</button> : null}
            {risk.status === "mitigating" || risk.status === "occurred" ? <button type="button" className={buttonClass({ size: "sm" })} disabled={!canEdit || busy || !trimmedReason} onClick={() => void transition("resolved", "")}>{hubText("해결 확인")}</button> : null}
            {risk.status === "resolved" || risk.status === "dismissed" || risk.status === "closed" ? <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canEdit || busy} onClick={() => void transition("open", "조건이 변경되어 위험을 다시 열어요.")}>{hubText("다시 열기")}</button> : null}
            {["open", "monitoring", "mitigating", "occurred"].includes(risk.status) ? <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canManage || busy || !trimmedReason} onClick={() => void transition("accepted", "")}>{hubText("위험 수용")}</button> : null}
            {["open", "monitoring"].includes(risk.status) ? <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canManage || busy || !trimmedReason} onClick={() => void transition("dismissed", "")}>{hubText("오탐 처리")}</button> : null}
            {signal && signal.severity !== "critical" ? <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canManage || !actorAssignmentId || busy || !trimmedReason} onClick={() => void suppressSignal()}>{hubText("신호 24시간 숨김")}</button> : null}
          </div>
          <div className="space-y-2">
            {responses.map((response) => (
              <ProductionRiskResponseCard
                key={response.id}
                aggregate={aggregate}
                response={response}
                execute={execute}
                canEdit={canEdit}
                canManage={canManage}
              />
            ))}
            {responses.length === 0 ? <div className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-fg-3">{t("productionHub.risk.emptyResponses", "등록된 대응 항목이 없어요.")}</div> : null}
          </div>
        </div>
      ) : null}

      {tab === "history" ? (
        <div className="mt-4 space-y-2">
          {aggregate.auditEvents
            .filter((event) => event.targetId === risk.id || risk.signalIds.includes(event.targetId))
            .slice()
            .reverse()
            .map((event) => (
              <div key={event.id} className="rounded-xl border border-line bg-panel p-3">
                <div className="flex items-center justify-between gap-3"><p className="text-xs font-bold text-fg">{productionActivityLabel(event.action, bt)}</p><span className="text-xs text-fg-3">{formatI18nTemplate(bt("{v0}번째 변경", "Change #{v0}"), { v0: event.aggregateRevision })}</span></div>
                <p className="mt-1 text-xs text-fg-3">{formatProductionDateTime(event.occurredAt, hubText("미정"))}{event.reason ? ` · ${event.reason}` : ""}</p>
              </div>
            ))}
          <div className="rounded-xl border border-line bg-panel p-3">
            <p className="text-xs font-bold text-fg">{hubText("위험 최초 감지")}</p>
            <p className="mt-1 text-xs text-fg-3">{formatProductionDateTime(risk.detectedAt, hubText("미정"))}</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function RiskPolicyPanel({
  policy,
  execute,
  canManage,
}: {
  readonly policy: ProductionRiskPolicy;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
  readonly canManage: boolean;
}) {
  const t = useT();
  const [draft, setDraft] = useState(policy);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const validationError = validateRiskPolicy(draft, {
    blockedOrder: t("productionHub.risk.policyBlockedOrder", "차단 주의 기준은 차단 긴급 기준보다 클 수 없어요."),
    capacityOrder: t("productionHub.risk.policyCapacityOrder", "작업량 주의 기준은 작업량 긴급 기준보다 클 수 없어요."),
  });
  useEffect(() => {
    setDraft(policy);
    setSaveError(null);
  }, [policy]);

  const setNumber = (key: NumericRiskPolicyKey, value: string) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    setDraft((current) => ({ ...current, [key]: parsed }));
  };

  const save = async () => {
    if (!canManage || saving) return;
    if (validationError) {
      setSaveError(validationError);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await execute({
        type: "update-risk-policy",
        policy: {
          ...draft,
          revision: policy.revision + 1,
          updatedAt: new Date().toISOString(),
        },
      }, "위험 감지 정책을 저장했어요.");
    } catch (error) {
      setSaveError(productionErrorMessage(error, t("productionHub.status.riskPolicySaveFailed", "위험 감지 정책을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.")));
    } finally {
      setSaving(false);
    }
  };

  const fields: readonly { readonly key: NumericRiskPolicyKey; readonly label: string; readonly suffix: string }[] = [
    { key: "dueSoonHours", label: "마감 임박", suffix: "시간" },
    { key: "blockedWarningHours", label: "차단 주의", suffix: "시간" },
    { key: "blockedCriticalHours", label: "차단 긴급", suffix: "시간" },
    { key: "capacityWarningPercent", label: "작업량 주의", suffix: "%" },
    { key: "capacityCriticalPercent", label: "작업량 긴급", suffix: "%" },
    { key: "defaultReviewSlaHours", label: "기본 검수 응답", suffix: "시간" },
    { key: "minimumReadyBufferEpisodes", label: "최소 준비 버퍼", suffix: "회" },
    { key: "notificationCooldownHours", label: "알림 재전송 간격", suffix: "시간" },
    { key: "autoResolveStableHours", label: "자동 해결 안정화", suffix: "시간" },
  ];

  return (
    <Section
      title={hubText("자동 감지 정책")}
      description={hubText("자동 오픈 기준, 안정화 시간, 알림 주기와 차단, 작업량, 검수, 연재 버퍼 임계값을 조정해요.")}
      action={<button type="button" className={buttonClass({ size: "sm" })} disabled={!canManage || saving || Boolean(validationError)} onClick={() => void save()}><SlidersHorizontal className="size-4" aria-hidden="true" />{" "}{hubText("정책 저장")}</button>}
    >
      <div className="mb-3 grid gap-3 sm:grid-cols-3">
        <label className="rounded-xl border border-line bg-panel p-3">
          <span className="text-xs font-bold text-fg">{hubText("프로젝트 시간대")}</span>
          <input
            value={draft.timezone}
            onChange={(event) => setDraft((current) => ({ ...current, timezone: event.target.value }))}
            disabled={!canManage}
            className="min-h-11 mt-2 w-full rounded-lg border border-line bg-card px-2 py-1.5 text-sm text-fg outline-none focus:border-accent"
            placeholder="Asia/Seoul"
          />
        </label>
        <label className="rounded-xl border border-line bg-panel p-3">
          <span className="text-xs font-bold text-fg">{hubText("업무 종료 시각")}</span>
          <input
            type="time"
            value={draft.workdayEndLocal}
            onChange={(event) => setDraft((current) => ({ ...current, workdayEndLocal: event.target.value }))}
            disabled={!canManage}
            className="min-h-11 mt-2 w-full rounded-lg border border-line bg-card px-2 py-1.5 text-sm text-fg outline-none focus:border-accent"
          />
        </label>
        <label className="rounded-xl border border-line bg-panel p-3">
          <span className="text-xs font-bold text-fg">{hubText("자동 위험 생성 기준")}</span>
          <select
            value={draft.autoOpenSeverity}
            onChange={(event) => setDraft((current) => ({ ...current, autoOpenSeverity: event.target.value as ProductionRiskPolicy["autoOpenSeverity"] }))}
            disabled={!canManage}
            className="mt-2 w-full rounded-lg border border-line bg-card px-2 py-1.5 text-sm text-fg"
          >
            <option value="warning">{hubText("주의 이상")}</option>
            <option value="high">{hubText("높음 이상")}</option>
            <option value="critical">{hubText("긴급만")}</option>
          </select>
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {fields.map((field) => (
          <label key={field.key} className="rounded-xl border border-line bg-panel p-3">
            <span className="text-xs font-bold text-fg">{field.label}</span>
            <span className="mt-2 flex items-center gap-2">
              <input
                type="number"
                min={field.key === "minimumReadyBufferEpisodes" ? 0 : 1}
                value={String(draft[field.key])}
                onChange={(event) => setNumber(field.key, event.target.value)}
                disabled={!canManage}
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2 py-1.5 text-sm font-bold text-fg outline-none focus:border-accent"
              />
              <span className="text-xs text-fg-3">{field.suffix}</span>
            </span>
          </label>
        ))}
      </div>
      {validationError || saveError ? (
        <div role="alert" className="mt-3 rounded-xl border border-bad/35 bg-bad/10 px-3 py-2 text-xs font-semibold text-bad">
          {saveError ?? validationError}
        </div>
      ) : null}
    </Section>
  );
}

export function ProductionRiskWorkspace({
  aggregate,
  execute,
  canEdit,
  canManage,
  now,
}: ProductionRiskWorkspaceProps) {
  const t = useT();
  const currentNow = useMemo(() => now ?? new Date(), [now]);
  const evaluation = useMemo(
    () => evaluateProductionRisks(aggregate, currentNow),
    [aggregate, currentNow],
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const [detailTab, setDetailTab] = useState<DetailTab>("overview");
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRisk, setEditingRisk] = useState<ProductionRisk | null>(null);
  const userId = useApp((state) => state.userId);
  const actorPartyId = aggregate.parties.find((party) => party.accountUserId === userId)?.id ?? null;
  const actorAssignment = aggregate.assignments.find((assignment) =>
    assignment.partyId === actorPartyId && assignment.status === "active")
    ?? (aggregate.projectId === "sample-project"
      ? aggregate.assignments.find((assignment) => assignment.roleType === "producer" && assignment.status === "active")
      : null);

  const urlState = parseProductionRiskUrlState(searchParams, {
    episodeIds: aggregate.episodes.map((episode) => episode.episodeId),
    ownerAssignmentIds: aggregate.assignments.map((assignment) => assignment.id),
    ruleKeys: [], riskIds: evaluation.risks.map((risk) => risk.id),
  });
  const { severities: severityFilters, statuses: statusFilters, categories: categoryFilters,
    source: sourceFilter, selectedRiskId, view, matrixCell, episodeIds, ownerAssignmentIds } = urlState;
  const search = urlState.search.toLocaleLowerCase("ko-KR");
  const episodeOptions = [{ value: "project", label: "프로젝트 공통" }, ...aggregate.episodes.map((episode) => ({
    value: episode.episodeId, label: aggregate.episodePlans.find((plan) => plan.episodeId === episode.episodeId)?.title ?? episode.episodeId,
  }))];
  const ownerOptions = [{ value: "unassigned", label: "담당자 미정" }, ...aggregate.assignments.map((assignment) => ({
    value: assignment.id, label: aggregate.parties.find((party) => party.id === assignment.partyId)?.publicDisplayName ?? assignment.id,
  }))];

  const baseFilteredRisks = evaluation.risks.filter((risk) => {
    const signal = sourceSignal(evaluation.signals, risk);
    const statusMatch = statusFilters.length > 0
      ? statusFilters.includes(risk.status)
      : ACTIVE_STATUSES.has(risk.status) && signal?.state !== "suppressed";
    return statusMatch
      && (severityFilters.length === 0 || severityFilters.includes(risk.severity))
      && (categoryFilters.length === 0 || categoryFilters.includes(risk.category))
      && (!sourceFilter || sourceFilter === risk.source)
      && (episodeIds.length === 0 || (risk.affectedEpisodeIds.length === 0
        ? episodeIds.includes("project") : risk.affectedEpisodeIds.some((id) => episodeIds.includes(id))))
      && (ownerAssignmentIds.length === 0 || ownerAssignmentIds.includes(risk.ownerAssignmentId ?? "unassigned"))
      && (!search || `${risk.title} ${risk.description} ${risk.causeCodes.join(" ")}`.toLocaleLowerCase("ko-KR").includes(search));
  });
  const filteredRisks = matrixCell ? baseFilteredRisks.filter((risk) =>
    risk.probability === matrixCell.probability && risk.impact === matrixCell.impact) : baseFilteredRisks;
  const selectedRisk = evaluation.risks.find((risk) => risk.id === selectedRiskId)
    ?? filteredRisks[0]
    ?? null;
  const selectedSignal = selectedRisk ? sourceSignal(evaluation.signals, selectedRisk) : null;

  const updateParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === "all") next.delete(key);
    else next.set(key, value);
    if (key !== "risk") next.delete("risk");
    if (key === "view" && value !== "matrix") next.delete("matrix");
    setSearchParams(next, { replace: true });
  };

  const selectRisk = (riskId: string) => {
    updateParam("risk", riskId);
    setMobileDetailOpen(true);
    setDetailTab("overview");
  };

  const refresh = async () => {
    if (!canEdit) return;
    await execute({ type: "evaluate-risks" }, "제작 데이터를 다시 평가했어요.");
  };

  const openCreateRisk = () => {
    if (!canEdit) return;
    setEditingRisk(null);
    setEditorOpen(true);
  };

  const openEditRisk = (risk: ProductionRisk) => {
    if (!canEdit) return;
    setEditingRisk(risk);
    setEditorOpen(true);
  };

  const saveRisk = async (risk: ProductionRisk) => {
    const editing = Boolean(editingRisk);
    await execute(
      { type: "upsert-risk", risk },
      editing ? "위험 항목 변경을 저장했어요." : "새 위험 항목을 등록했어요.",
    );
    selectRisk(risk.id);
  };

  const nextDeadlineRisk = evaluation.risks.find((risk) =>
    ACTIVE_STATUSES.has(risk.status) && risk.category === "schedule");

  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-3xl border border-accent/30 bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone="accent">{hubText("자동 위험 감지")}</Pill>
              <Pill tone={evaluation.summary.critical > 0 ? "danger" : evaluation.summary.high > 0 ? "warning" : "success"}>
                {formatI18nTemplate(hubText("마지막 평가 {v0}"), { v0: formatProductionDateTime(evaluation.evaluatedAt, hubText("미정")) })}
              </Pill>
            </div>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{hubText("위험·병목")}</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-fg-2">
              {hubText("마감 초과 전에 예상 지연과 병목을 발견하고, 근거, 영향 경로, 대응 결과를 한곳에서 관리해요.")}
            </p>
            {nextDeadlineRisk ? <p className="mt-2 text-xs leading-5 text-fg-3">{formatI18nTemplate(hubText("가장 먼저 확인할 항목 · {v0}"), { v0: nextDeadlineRisk.title })}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <RiskSeverityHeatmapSvg risks={evaluation.risks} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonClass({ variant: "outline", size: "sm" })} disabled={!canEdit} onClick={() => void refresh()}><RefreshCw className="size-4" aria-hidden="true" />{" "}{hubText("다시 평가")}</button>
              <button type="button" className={buttonClass({ size: "sm" })} disabled={!canEdit} onClick={openCreateRisk}><Plus className="size-4" aria-hidden="true" />{" "}{hubText("위험 직접 등록")}</button>
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <MetricCard label={hubText("긴급")} value={String(evaluation.summary.critical)} detail={hubText("지금 조치가 필요한 위험")} icon={ShieldAlert} tone={evaluation.summary.critical > 0 ? "danger" : "success"} />
        <MetricCard label={hubText("높은 위험")} value={String(evaluation.summary.high)} detail={hubText("게시·후행 작업 영향 가능")} icon={AlertTriangle} tone={evaluation.summary.high > 0 ? "warning" : "success"} />
        <MetricCard label={hubText("실제 초과")} value={String(evaluation.summary.actualOverdue)} detail={hubText("마감을 지난 미완료 항목")} icon={Clock3} tone={evaluation.summary.actualOverdue > 0 ? "danger" : "success"} />
        <MetricCard label={hubText("예상 초과")} value={String(evaluation.summary.forecastSlip)} detail={hubText("현재 속도 기준 마감 초과")} icon={CalendarClock} tone={evaluation.summary.forecastSlip > 0 ? "warning" : "success"} />
        <MetricCard label={hubText("차단 장기화")} value={String(evaluation.summary.blocked)} detail={hubText("정책 기준을 넘긴 차단")} icon={Workflow} tone={evaluation.summary.blocked > 0 ? "warning" : "success"} />
        <MetricCard label={hubText("영향 회차")} value={String(evaluation.summary.affectedEpisodeCount)} detail={formatI18nTemplate(hubText("일정 신뢰도 {v0}"), { v0: evaluation.schedule.confidence })} icon={ListChecks} tone={evaluation.summary.affectedEpisodeCount > 0 ? "accent" : "success"} />
      </div>

      <Section
        title={hubText("위험 필터")}
        description={hubText("기본값은 현재 대응이 필요한 위험만 보여 줘요. 종료된 항목은 상태 필터에서 선택해요.")}
        action={<Filter className="size-4 text-fg-3" aria-hidden="true" />}
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <label className="block"><span className="text-xs font-bold text-fg-3">{hubText("검색")}</span><QueryInput type="search" enterKeyHint="search" value={searchParams.get("q") ?? ""} onChange={(event) => updateParam("q", event.target.value)} className="min-h-11 mt-1 w-full rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg outline-none focus:border-accent" placeholder={hubText("제목·원인 검색")} /></label>
          <label className="block"><span className="text-xs font-bold text-fg-3">{hubText("위험도")}</span><select value={searchParams.get("severity") ?? "all"} onChange={(event) => updateParam("severity", event.target.value)} className="mt-1 w-full rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg"><option value="all">{hubText("전체")}</option><option value="critical">{hubText("긴급")}</option><option value="high">{hubText("높음")}</option><option value="warning">{hubText("주의")}</option><option value="watch">{hubText("관찰")}</option></select></label>
          <label className="block"><span className="text-xs font-bold text-fg-3">{hubText("상태")}</span><select value={searchParams.get("status") ?? "all"} onChange={(event) => updateParam("status", event.target.value)} className="mt-1 w-full rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg"><option value="all">{hubText("활성 위험")}</option>{Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="block"><span className="text-xs font-bold text-fg-3">{hubText("유형")}</span><select value={searchParams.get("category") ?? "all"} onChange={(event) => updateParam("category", event.target.value)} className="mt-1 w-full rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg"><option value="all">{hubText("전체")}</option>{Object.entries(CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="block"><span className="text-xs font-bold text-fg-3">{hubText("등록 방식")}</span><select value={searchParams.get("source") ?? "all"} onChange={(event) => updateParam("source", event.target.value)} className="mt-1 w-full rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg"><option value="all">{hubText("전체")}</option><option value="automatic">{hubText("자동 감지")}</option><option value="manual">{hubText("직접 등록")}</option></select></label>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <ProductionRiskMultiFilter label={hubText("회차")} options={episodeOptions} selected={episodeIds} onChange={(values) => updateParam("episode", values.join(","))} />
          <ProductionRiskMultiFilter label={hubText("담당자")} options={ownerOptions} selected={ownerAssignmentIds} onChange={(values) => updateParam("owner", values.join(","))} />
        </div>
      </Section>
      <ProductionRiskViewSwitcher value={view} onChange={(value) => updateParam("view", value)} />
      {view === "matrix" ? <ProductionRiskMatrixView
        aggregate={aggregate} risks={baseFilteredRisks} selectedRiskId={selectedRisk?.id ?? null}
        onSelect={selectRisk} selectedCell={matrixCell}
        onSelectCell={(cell) => updateParam("matrix", cell ? `${cell.probability}-${cell.impact}` : null)}
      /> : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(20rem,0.8fr)_minmax(0,1.4fr)]">
        <section className={cn("rounded-2xl border border-line bg-card p-4", mobileDetailOpen && "hidden xl:block")}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <div><h2 className="text-sm font-semibold text-fg">{view === "episode" ? hubText("회차별 위험") : hubText("위험 목록")}</h2><p className="mt-1 text-xs text-fg-3" aria-live="polite">{formatI18nTemplate(hubText("{v0}건 · 운영 우선순위순"), { v0: filteredRisks.length })}</p></div>
            <Pill>{formatI18nTemplate(hubText("{v0} 활성"), { v0: evaluation.risks.filter((risk) => ACTIVE_STATUSES.has(risk.status)).length })}</Pill>
          </div>
          <div className="space-y-2">
            {view === "episode" ? <ProductionRiskEpisodeView aggregate={aggregate} risks={filteredRisks}
              selectedRiskId={selectedRisk?.id ?? null} onSelect={selectRisk} /> : filteredRisks.map((risk) => (
              <RiskListRow
                key={risk.id}
                aggregate={aggregate}
                risk={risk}
                signal={sourceSignal(evaluation.signals, risk)}
                selected={selectedRisk?.id === risk.id}
                onSelect={() => selectRisk(risk.id)}
              />
            ))}
            {filteredRisks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line p-8 text-center">
                <CheckCircle2 className="mx-auto size-8 text-good" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-fg">{t("productionHub.risk.emptyFiltered", "조건에 맞는 위험이 없어요")}</p>
                <p className="mt-1 text-xs text-fg-3">{hubText("필터를 바꾸거나 제작 데이터를 다시 평가해 보세요.")}</p>
              </div>
            ) : null}
          </div>
        </section>

        <div className={cn(!mobileDetailOpen && "hidden xl:block")}>
          {selectedRisk ? (
            <RiskDetail
              key={selectedRisk.id}
              aggregate={aggregate}
              risk={selectedRisk}
              signal={selectedSignal}
              tab={detailTab}
              setTab={setDetailTab}
              execute={execute}
              canEdit={canEdit}
              canManage={canManage}
              actorAssignmentId={actorAssignment?.id ?? null}
              onEditRisk={() => openEditRisk(selectedRisk)}
              onBack={() => setMobileDetailOpen(false)}
            />
          ) : (
            <div className="rounded-2xl border border-dashed border-line bg-card p-10 text-center">
              <BadgeCheck className="mx-auto size-9 text-good" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-fg">{hubText("확인할 위험을 선택해 주세요")}</p>
            </div>
          )}
        </div>
      </div>

      <RiskPolicyPanel policy={aggregate.riskPolicy} execute={execute} canManage={canManage} />
      <ProductionRiskEditorDialog
        open={editorOpen}
        aggregate={aggregate}
        risk={editingRisk}
        defaultOwnerAssignmentId={actorAssignment?.id ?? null}
        onClose={() => setEditorOpen(false)}
        onSave={saveRisk}
      />
    </div>
  );
}
