import {
  AlertTriangle,
  ChevronDown,
  Clock,
  Gauge,
  GitBranch,
  ShieldCheck,
} from "lucide-react";
import { useMemo, useState } from "react";

import { cn } from "@/shared/lib/utils";

import {
  type CreditCascadeExecutionPlan,
  type CreditCascadeState,
} from "./credit-cascade-policy";
import {
  CROSS_MODEL_WORKFLOW_PRESETS,
  CROSS_MODEL_WORKFLOW_PRESET_ORDER,
  computeCrossModelCreditMultiplier,
  resolveBurnRatePriorityQueue,
  resolveCrossModelPipeline,
  type BurnRateBucketId,
  type BurnRatePoolAvailability,
  type BurnRateUrgency,
  type CrossModelStageRouteStatus,
  type CrossModelWorkflowPresetId,
} from "./credit-cross-model-optimizer";

const TACTILE_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface CreditCrossModelOptimizerCardProps {
  readonly state: CreditCascadeState;
  readonly plan: CreditCascadeExecutionPlan;
  readonly defaultOpen?: boolean;
  readonly defaultPresetId?: CrossModelWorkflowPresetId;
  readonly initialPromptCachingEnabled?: boolean;
  readonly initialBatchApiEnabled?: boolean;
  readonly referenceDate?: Date;
  readonly daysRemainingOverrides?: Partial<Record<BurnRateBucketId, number | null>>;
}

function stageRouteBadgeClass(status: CrossModelStageRouteStatus): string {
  switch (status) {
    case "primary":
      return "bg-good/12 text-good";
    case "tier2-fallback":
      return "bg-warn/12 text-warn";
    case "tier3-local-gpu":
      return "bg-accent-soft text-accent";
  }
}

function stageCardBorderClass(status: CrossModelStageRouteStatus): string {
  switch (status) {
    case "primary":
      return "border-line bg-card/85";
    case "tier2-fallback":
      return "border-warn/35 bg-card";
    case "tier3-local-gpu":
      return "border-accent/45 bg-accent-soft/25";
  }
}

function burnRateExpiryBadgeClass(urgency: BurnRateUrgency): string {
  switch (urgency) {
    case "expiring-soon":
      return "bg-warn/12 text-warn";
    case "daily-reset":
      return "bg-accent-soft text-accent";
    case "zero-cost-local":
      return "bg-good/12 text-good";
    case "scheduled":
    case "non-expiring":
      return "bg-raised text-fg-2";
  }
}

function burnRatePoolBadgeClass(availability: BurnRatePoolAvailability): string {
  switch (availability) {
    case "active":
      return "bg-accent text-on-accent";
    case "available":
      return "bg-good/12 text-good";
    case "partial":
      return "bg-warn/12 text-warn";
    case "exhausted":
      return "bg-bad/12 text-bad";
    case "standby":
      return "border border-line bg-panel text-fg-2";
  }
}

/**
 * 3모델 교차 연출 파이프라인 · 프롬프트 캐싱/배치 API 크레딧 효율 배율 · 만료 인지 소진 우선순위 카드.
 *
 * Calm Atelier 점진적 공개(`<details>`) 패턴으로 `CreditCascadePriorityPanel` 내부에 통합된다.
 */
export function CreditCrossModelOptimizerCard({
  state,
  plan,
  defaultOpen = false,
  defaultPresetId = "episode-directing",
  initialPromptCachingEnabled = false,
  initialBatchApiEnabled = false,
  referenceDate,
  daysRemainingOverrides,
}: CreditCrossModelOptimizerCardProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<CrossModelWorkflowPresetId>(defaultPresetId);
  const [promptCachingEnabled, setPromptCachingEnabled] = useState<boolean>(initialPromptCachingEnabled);
  const [batchApiEnabled, setBatchApiEnabled] = useState<boolean>(initialBatchApiEnabled);

  const pipeline = useMemo(
    () => resolveCrossModelPipeline(selectedPresetId, state, plan),
    [selectedPresetId, state, plan],
  );

  const multiplier = useMemo(
    () =>
      computeCrossModelCreditMultiplier({
        promptCachingEnabled,
        batchApiEnabled,
        presetId: selectedPresetId,
      }),
    [promptCachingEnabled, batchApiEnabled, selectedPresetId],
  );

  const burnRateQueue = useMemo(
    () =>
      resolveBurnRatePriorityQueue({
        cascadeState: state,
        referenceDate,
        daysRemainingOverrides,
      }),
    [state, referenceDate, daysRemainingOverrides],
  );

  return (
    <details
      data-testid="cross-model-optimizer-details"
      open={defaultOpen || undefined}
      data-ink="panel"
      className="atelier-surface-card ink-frame group/cross mt-4 rounded-2xl border border-line bg-card [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <GitBranch className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <span className="text-balance">3모델 교차 연출 · 캐싱/배치 배율 · 만료 우선 소진</span>
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="cross-model-summary-multiplier-badge"
            className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-accent tabular-nums"
          >
            실효 {multiplier.effectiveLabelKo} ({multiplier.rangeLabelKo})
          </span>
          <span
            data-testid="cross-model-summary-status-badge"
            className={cn(
              "rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums",
              pipeline.allLocalFallback
                ? "bg-accent text-on-accent"
                : pipeline.substitutedCount > 0
                  ? "bg-warn/12 text-warn"
                  : "bg-good/12 text-good",
            )}
          >
            {pipeline.preset.labelKo} · {pipeline.summaryBadgeKo}
          </span>
          {burnRateQueue.expiringSoonCount > 0 ? (
            <span
              data-testid="cross-model-summary-expiring-badge"
              className="rounded-full bg-warn/12 px-2.5 py-0.5 text-[11px] font-bold text-warn tabular-nums"
            >
              만료 임박 {burnRateQueue.expiringSoonCount}건
            </span>
          ) : null}
          <ChevronDown
            className="size-4 shrink-0 text-fg-3 transition-transform duration-150 group-open/cross:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </span>
      </summary>

      <div className="space-y-4 border-t border-line p-3.5 sm:p-4">
        <div className="space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <h3 className="text-balance text-sm font-bold text-fg">
                웹툰 작업별 3모델 교차 연출 파이프라인
              </h3>
              <p
                data-testid="cross-model-preset-summary"
                className="text-xs leading-5 text-fg-2"
              >
                {pipeline.preset.summaryKo}
              </p>
            </div>
            <div
              role="group"
              aria-label="웹툰 교차 연출 작업 프리셋"
              className="fx-swipe-snap-rail max-w-full items-center gap-1.5 pr-6"
            >
              {CROSS_MODEL_WORKFLOW_PRESET_ORDER.map((presetId) => {
                const preset = CROSS_MODEL_WORKFLOW_PRESETS[presetId];
                const selected = presetId === selectedPresetId;
                return (
                  <button
                    key={presetId}
                    type="button"
                    data-testid={`cross-model-preset-${presetId}`}
                    aria-pressed={selected}
                    onClick={() => setSelectedPresetId(presetId)}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold",
                      TACTILE_TRANSITION,
                      selected
                        ? "bg-accent text-on-accent"
                        : "border border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
                    )}
                  >
                    <span>{preset.labelKo}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {pipeline.tier1ByokPriorityActive ? (
            <p className="rounded-xl border border-line bg-panel/80 px-3 py-2 text-xs leading-5 text-fg-2 tabular-nums">
              1순위 개인 API 키가 활성 상태예요. 아래 3단계 교차 구성은 2순위 무료·크레딧 풀과 소진 시 대체·로컬 전환 흐름을 기준으로 실시간 표시해요.
            </p>
          ) : null}

          <ol
            data-testid="cross-model-pipeline-stages"
            aria-label="3모델 교차 연출 단계"
            data-ink-stagger="panel"
            className="grid gap-2.5 lg:grid-cols-3"
          >
            {pipeline.stages.map((stage) => (
              <li
                key={stage.spec.id}
                data-testid={`cross-model-stage-${stage.spec.stageOrder}`}
                data-route-status={stage.routeStatus}
                data-resolved-service={stage.resolvedServiceId ?? stage.resolvedLocalProfile?.id ?? "local"}
                className={cn(
                  "ink-frame flex min-w-0 flex-col justify-between gap-2.5 rounded-xl border p-3 transition-[background-color,border-color] duration-150 motion-reduce:transition-none",
                  stage.routeStatus === "primary"
                    ? "atelier-surface-card border-line bg-card"
                    : stageCardBorderClass(stage.routeStatus),
                )}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <span className="inline-block text-[11px] font-bold text-fg-3 tabular-nums">
                        {stage.spec.stageOrder}단계
                      </span>
                      <p className="text-xs font-bold text-fg">{stage.spec.roleTitleKo}</p>
                    </div>
                    <span
                      data-testid={`cross-model-stage-status-${stage.spec.stageOrder}`}
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
                        stageRouteBadgeClass(stage.routeStatus),
                      )}
                    >
                      {stage.statusLabelKo}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-semibold text-fg">{stage.resolvedProviderLabelKo}</span>
                    <span
                      data-testid={`cross-model-stage-model-${stage.spec.stageOrder}`}
                      className="rounded-lg border border-line bg-panel px-2 py-0.5 text-[11px] font-semibold text-fg tabular-nums"
                    >
                      {stage.resolvedModelId}
                    </span>
                    {stage.alternateModelId ? (
                      <span className="text-[11px] text-fg-3 tabular-nums">
                        보조 {stage.alternateModelId}
                      </span>
                    ) : null}
                  </div>

                  {stage.substitutionReasonKo ? (
                    <p
                      data-testid={`cross-model-stage-substitution-${stage.spec.stageOrder}`}
                      className={cn(
                        "rounded-lg px-2.5 py-1.5 text-[11px] font-semibold leading-4",
                        stage.routeStatus === "tier3-local-gpu"
                          ? "bg-accent-soft/60 text-accent"
                          : "bg-warn/12 text-warn",
                      )}
                    >
                      {stage.substitutionReasonKo}
                    </p>
                  ) : null}

                  <p className="text-[11px] leading-4 text-fg-2">{stage.spec.purposeKo}</p>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2 text-[11px]">
                  <span className="font-semibold text-fg-2">{stage.spec.optimizationTagKo}</span>
                  <span className="shrink-0 font-bold text-good tabular-nums">
                    {stage.resolvedTier}순위 · ₩0 초과 차단
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div className="ink-frame rounded-xl border border-line bg-panel/80 p-3.5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5">
                <Gauge className="size-4 shrink-0 text-accent" aria-hidden="true" />
                <h3 className="text-balance text-sm font-bold text-fg">
                  캐싱 · 배치 API 실효 크레딧 배율
                </h3>
              </div>
              <p className="text-xs leading-5 text-fg-2">
                프롬프트 캐싱과 배치 API를 켜면 같은 무료·구독 크레딧으로 처리하는 회차 작업량이 실시간으로 늘어나요.
              </p>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={promptCachingEnabled}
                data-testid="cross-model-toggle-cache"
                onClick={() => setPromptCachingEnabled((prev) => !prev)}
                className={cn(
                  "flex min-h-11 items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left",
                  TACTILE_TRANSITION,
                  promptCachingEnabled
                    ? "border-accent/50 bg-accent-soft/45 text-fg"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-fg">프롬프트 캐싱</span>
                  <span className="block text-[11px] text-fg-2 tabular-nums">최대 90% 입력 절감</span>
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
                    promptCachingEnabled ? "bg-accent text-on-accent" : "bg-raised text-fg-3",
                  )}
                >
                  {promptCachingEnabled ? "켜짐" : "꺼짐"}
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={batchApiEnabled}
                data-testid="cross-model-toggle-batch"
                onClick={() => setBatchApiEnabled((prev) => !prev)}
                className={cn(
                  "flex min-h-11 items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left",
                  TACTILE_TRANSITION,
                  batchApiEnabled
                    ? "border-accent/50 bg-accent-soft/45 text-fg"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-fg">배치 API</span>
                  <span className="block text-[11px] text-fg-2 tabular-nums">토큰 단가 50% 절감</span>
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
                    batchApiEnabled ? "bg-accent text-on-accent" : "bg-raised text-fg-3",
                  )}
                >
                  {batchApiEnabled ? "켜짐" : "꺼짐"}
                </span>
              </button>
            </div>
          </div>

          <div
            data-testid="cross-model-multiplier-readout"
            aria-live="polite"
            className="mt-3 flex flex-col gap-2 rounded-xl border border-line bg-panel/80 p-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  data-testid="cross-model-multiplier-value"
                  className="text-lg font-extrabold tracking-[-0.02em] text-accent tabular-nums"
                >
                  {multiplier.effectiveLabelKo}
                </span>
                <span
                  data-testid="cross-model-multiplier-range"
                  className="rounded-lg bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent tabular-nums"
                >
                  구간 {multiplier.rangeLabelKo}
                </span>
                <span
                  data-testid="cross-model-cost-reduction"
                  className="rounded-lg bg-good/12 px-2 py-0.5 text-xs font-bold text-good tabular-nums"
                >
                  비용 절감 {multiplier.costReductionPercent}%
                </span>
              </div>
              <p className="text-xs leading-5 text-fg-2 tabular-nums">{multiplier.detailKo}</p>
            </div>

            <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
              <span
                data-testid="cross-model-cuts-estimate"
                className="rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-bold text-fg tabular-nums"
              >
                기준 {multiplier.baseCutsBudget}컷 예산 → 약 {multiplier.estimatedCutsPerBaseBudget}컷 처리
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-good tabular-nums">
                <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
                <span>초과 결제 ₩0 차단 유지</span>
              </span>
            </div>
          </div>
        </div>

        <div className="ink-frame rounded-xl border border-line bg-panel/80 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Clock className="size-4 shrink-0 text-accent" aria-hidden="true" />
              <h3 className="text-balance text-sm font-bold text-fg">
                만료 인지 크레딧 소진 우선순위
              </h3>
            </div>
            <span className="rounded-full bg-raised px-2.5 py-0.5 text-[11px] font-bold text-fg-2 tabular-nums">
              남은 기간 D-{burnRateQueue.thresholdDays} 이하 자동 경고
            </span>
          </div>

          <p className="mt-1 text-xs leading-5 text-fg-2">
            매일 사라지는 무료 풀과 이월되지 않는 월말 구독 크레딧을 먼저 쓰고, 유효 기간이 긴 크레딧과 선불 잔액은 뒤로 아껴요.
          </p>

          {burnRateQueue.alertMessageKo ? (
            <div
              role="status"
              data-testid="burn-rate-expiring-alert"
              className="mt-2.5 flex items-start gap-2 rounded-xl border border-warn/30 bg-warn/10 px-3 py-2.5 text-xs font-semibold text-warn tabular-nums"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{burnRateQueue.alertMessageKo}</span>
            </div>
          ) : null}

          <ol
            data-testid="cross-model-burn-rate-list"
            aria-label="만료 인지 크레딧 소진 우선순위"
            className="mt-3 space-y-2"
          >
            {burnRateQueue.buckets.map((bucket) => (
              <li
                key={bucket.id}
                data-testid={`burn-rate-bucket-${bucket.id}`}
                data-expiring-soon={bucket.isExpiringSoon ? "true" : "false"}
                className={cn(
                  "ink-frame flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between",
                  bucket.isExpiringSoon
                    ? "border-warn/40 bg-warn/5"
                    : "atelier-surface-card border-line bg-card",
                )}
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-7 shrink-0 place-items-center rounded-lg text-xs font-extrabold tabular-nums",
                      bucket.isExpiringSoon
                        ? "bg-warn/15 text-warn"
                        : bucket.priorityRank === 1
                          ? "bg-accent text-on-accent"
                          : "bg-raised text-fg",
                    )}
                  >
                    {bucket.priorityRank}
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-bold text-fg">{bucket.labelKo}</p>
                    <p className="text-[11px] leading-4 text-fg-2 tabular-nums">
                      {bucket.providersKo} · {bucket.expiryPolicyKo}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5 self-end sm:self-center">
                  <span
                    data-testid={`burn-rate-expiry-badge-${bucket.id}`}
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums",
                      burnRateExpiryBadgeClass(bucket.urgency),
                    )}
                  >
                    {bucket.expiryBadgeKo}
                  </span>
                  <span
                    data-testid={`burn-rate-pool-status-${bucket.id}`}
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums",
                      burnRatePoolBadgeClass(bucket.poolAvailability),
                    )}
                  >
                    {bucket.poolStatusLabelKo}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </details>
  );
}
