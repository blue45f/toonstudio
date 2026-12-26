import "./production-hub-i18n";

import {
  ArrowRight,
  CalendarClock,
  ChevronLeft,
  CircleAlert,
  Pencil,
  Workflow,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import "./production-hub-i18n";
import type {
  ProductionProjectAggregate,
  ProductionRisk,
  ProductionRiskSignal,
  ProductionRiskStatus,
} from "@toonstudio/contracts/production";

import { ProductionRiskResponseCard } from "./ProductionRiskResponseCard";
import { ProductionRiskResponseComposer, type ProductionRiskResponseDraftAction } from "./ProductionRiskResponseComposer";
import { ProductionRiskPill as Pill } from "./ProductionRiskSubpanels";
import type { ProductionClientCommand } from "./production-api";
import { formatProductionDateTime } from "./production-format";
import { hubText } from "./production-hub-text";
import { productionActivityLabel } from "./production-labels";
import {
  CATEGORY_LABELS,
  SEVERITY_LABELS,
  STATUS_LABELS,
  riskOwnerName,
  severityTone,
  statusTone,
  taskLabel,
  type RiskDetailTab,
} from "./production-risk-helpers";
import { handleTabListKeyDown } from "./production-roving-selection";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import { cn } from "@/shared/lib/utils";

export function ProductionRiskDetailPanel({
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
  readonly tab: RiskDetailTab;
  readonly setTab: (tab: RiskDetailTab) => void;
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
      }, resolveJosa`${risk.title} 상태를 ${STATUS_LABELS[toStatus]}(으)로 변경했어요.`);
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

  const tabs: readonly { readonly id: RiskDetailTab; readonly label: string }[] = [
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
            aria-selected={tab === item.id}
            tabIndex={tab === item.id ? 0 : -1}
            onKeyDown={handleTabListKeyDown}
            onClick={() => setTab(item.id)}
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
          {responseDraft ? (
            <ProductionRiskResponseComposer
              key={`${risk.id}:${responseDraft.actionType}`}
              aggregate={aggregate}
              risk={risk}
              action={responseDraft}
              actorAssignmentId={actorAssignmentId}
              description={reason}
              execute={execute}
              canEdit={canEdit}
              onClose={() => setResponseDraft(null)}
            />
          ) : null}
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
