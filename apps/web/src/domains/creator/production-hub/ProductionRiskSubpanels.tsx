import "./production-hub-i18n";

import { SlidersHorizontal, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import "./production-hub-i18n";
import type {
  ProductionProjectAggregate,
  ProductionRisk,
  ProductionRiskPolicy,
  ProductionRiskSignal,
} from "@toonstudio/contracts/production";

import type { ProductionClientCommand } from "./production-api";
import { productionErrorMessage } from "./production-error-message";
import { formatProductionDateTime } from "./production-format";
import { hubText } from "./production-hub-text";
import {
  CATEGORY_LABELS,
  SEVERITY_LABELS,
  STATUS_LABELS,
  riskOwnerName,
  severityTone,
  statusTone,
  validateRiskPolicy,
  type NumericRiskPolicyKey,
} from "./production-risk-helpers";
import { productionToneClass, type ProductionTone } from "./production-tone";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export function ProductionRiskPill({
  children,
  tone = "neutral",
}: {
  readonly children: ReactNode;
  readonly tone?: ProductionTone;
}) {
  return (
    <span className={cn(
      "inline-flex min-h-6 items-center rounded-full border px-2 py-0.5 text-xs font-bold",
      productionToneClass(tone),
    )}>
      {children}
    </span>
  );
}

export function ProductionRiskMetricCard({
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

export function ProductionRiskSection({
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

export function ProductionRiskListRow({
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
        <ProductionRiskPill tone={severityTone(risk.severity)}>{SEVERITY_LABELS[risk.severity]}</ProductionRiskPill>
        <ProductionRiskPill tone={statusTone(risk.status)}>{STATUS_LABELS[risk.status]}</ProductionRiskPill>
        <ProductionRiskPill>{risk.source === "automatic" ? hubText("자동 감지") : hubText("직접 등록")}</ProductionRiskPill>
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

export function ProductionRiskPolicyPanel({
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
    <ProductionRiskSection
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
    </ProductionRiskSection>
  );
}
