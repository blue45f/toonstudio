import {
  evaluateProductionRisks,
  type ProductionProjectAggregate,
  type ProductionRisk,
} from "@toonstudio/contracts/production";
import {
  AlertTriangle,
  BadgeCheck,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Filter,
  ListChecks,
  Plus,
  RefreshCw,
  ShieldAlert,
  Workflow,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import "./production-hub-i18n";
import { ProductionRiskDetailPanel as RiskDetail } from "./ProductionRiskDetailPanel";
import { ProductionRiskEditorDialog } from "./ProductionRiskEditorDialog";
import { ProductionRiskMultiFilter } from "./ProductionRiskMultiFilter";
import {
  ProductionRiskListRow as RiskListRow,
  ProductionRiskMetricCard as MetricCard,
  ProductionRiskPill as Pill,
  ProductionRiskPolicyPanel as RiskPolicyPanel,
  ProductionRiskSection as Section,
} from "./ProductionRiskSubpanels";
import { ProductionRiskEpisodeView, ProductionRiskMatrixView, ProductionRiskViewSwitcher } from "./ProductionRiskViews";
import { RiskSeverityHeatmapSvg } from "./ProductionVisualCharts";
import type { ProductionClientCommand } from "./production-api";
import { formatProductionDateTime } from "./production-format";
import { hubText } from "./production-hub-text";
import {
  ACTIVE_STATUSES,
  CATEGORY_LABELS,
  STATUS_LABELS,
  sourceSignal,
  type RiskDetailTab as DetailTab,
} from "./production-risk-helpers";
import { parseProductionRiskUrlState } from "./production-risk-url-state";

import { QueryInput } from "@/shared/components/QueryInput";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";

interface ProductionRiskWorkspaceProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
  readonly canEdit: boolean;
  readonly canManage: boolean;
  readonly now?: Date;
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
