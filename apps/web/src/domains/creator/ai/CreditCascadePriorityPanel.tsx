import {
  ArrowDown,
  ArrowUp,
  KeyRound,
  Layers,
  RotateCcw,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { useMemo, useState } from "react";

import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { CreditCascadeLocalGpuSection } from "./CreditCascadeLocalGpuSection";
import { CreditCrossModelOptimizerCard } from "./CreditCrossModelOptimizerCard";
import {
  CREDIT_CASCADE_SERVICES,
  DEFAULT_CREDIT_CASCADE_ORDER,
  DEFAULT_SAFETY_CUTOFF_PERCENT,
  EXHAUSTION_REASON_LABELS_KO,
  advanceCascadeOnExhaustion,
  createCreditCascadeState,
  detectBrowserWebGpuSupport,
  extractCreditCascadePreferences,
  isTier2ServiceAvailable,
  loadCreditCascadePreferences,
  reorderCreditService,
  resetCreditCascadeExhaustion,
  resolveThreeTierExecutionPlan,
  saveCreditCascadePreferences,
  setCreditServiceSafetyCutoff,
  type BrowserWebGpuProbe,
  type CascadeExhaustionReason,
  type CreditCascadeServiceId,
  type CreditCascadeState,
  type LocalGpuVramTierId,
  type UserByokCascadeBinding,
} from "./credit-cascade-policy";
import { CLOUD_BYOK_ENDPOINT_SPECS, CLOUD_BYOK_TIER_ORDER } from "./personal-inference-byok";

export interface CreditCascadePriorityPanelProps {
  /** 1순위 사용자 등록 API 키(BYOK) 상태 */
  readonly userByok?: UserByokCascadeBinding | null;
  /** 서버 공용 무료·크레딧 풀 도달 여부(정직한 상태 표기용) */
  readonly serverPoolConnected?: boolean;
  /** 로컬 Ollama(또는 호환 로컬 LLM) 연결 여부 */
  readonly localOllamaConnected?: boolean;
  /** 로컬 ComfyUI GPU 런타임 연결 여부 */
  readonly localComfyUiConnected?: boolean;
  /** 테스트·진단용 WebGPU 감지 결과 주입 */
  readonly webGpuOverride?: BrowserWebGpuProbe;
  /** 간편 키 입력 배너를 바로 여는 상위 콜백 */
  readonly onOpenSimpleByokSetup?: () => void;
  readonly className?: string;
}

const TACTILE_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const ROTATING_SIMULATION_REASONS: readonly CascadeExhaustionReason[] = Object.freeze([
  "http_429",
  "http_402",
  "safety_cutoff",
  "quota_exhausted",
]);

function tierStatusBadgeClass(status: "active" | "standby" | "exhausted" | "not-configured"): string {
  switch (status) {
    case "active":
      return "bg-accent text-on-accent";
    case "standby":
      return "bg-good/12 text-good";
    case "exhausted":
      return "bg-bad/12 text-bad";
    case "not-configured":
      return "bg-raised text-fg-2";
  }
}

/**
 * 3단계 AI 크레딧 자동 소진 · 추가 과금 차단 · 로컬 GPU 전환 제어 패널.
 *
 * - 1순위: 사용자 본인 API 키(Google Gemini · Anthropic Claude · OpenAI GPT · OpenRouter)
 * - 2순위: 클라우드 무료·크레딧 고품질 풀(90% 안전 차단선 도달 시 ₩0 초과 차단 후 다음 풀로 자동 회전)
 * - 3순위: 로컬 AI · 로컬 GPU 안전 전환(브라우저 WebGPU · Ollama/llama.cpp/LM Studio · ComfyUI · 로컬 코치)
 */
export function CreditCascadePriorityPanel({
  userByok = null,
  serverPoolConnected = true,
  localOllamaConnected = false,
  localComfyUiConnected = false,
  webGpuOverride,
  onOpenSimpleByokSetup,
  className,
}: CreditCascadePriorityPanelProps) {
  const [cascadeState, setCascadeState] = useState<CreditCascadeState>(() => {
    const saved = loadCreditCascadePreferences();
    return createCreditCascadeState({
      tier2Order: saved.tier2Order,
      safetyCutoffs: saved.safetyCutoffs,
      exhaustedServices: saved.exhaustedServices,
      preferredVramTier: saved.preferredVramTier,
      blockPaidOverage: true,
    });
  });

  const webGpu = useMemo(
    () => webGpuOverride ?? detectBrowserWebGpuSupport(),
    [webGpuOverride],
  );

  const effectiveState = useMemo<CreditCascadeState>(
    () =>
      Object.freeze({
        ...cascadeState,
        tier1UserByok: userByok,
        webGpu,
        localOllamaConnected,
        localComfyUiConnected,
      }),
    [cascadeState, userByok, webGpu, localOllamaConnected, localComfyUiConnected],
  );

  const plan = useMemo(
    () => resolveThreeTierExecutionPlan(effectiveState),
    [effectiveState],
  );

  const exhaustedCount = useMemo(
    () =>
      effectiveState.tier2Order.filter(
        (serviceId) => !isTier2ServiceAvailable(effectiveState.tier2Pools[serviceId], effectiveState.blockPaidOverage),
      ).length,
    [effectiveState],
  );

  const isCustomOrderOrCutoff = useMemo(() => {
    const orderChanged = effectiveState.tier2Order.some(
      (serviceId, index) => DEFAULT_CREDIT_CASCADE_ORDER[index] !== serviceId,
    );
    const cutoffChanged = DEFAULT_CREDIT_CASCADE_ORDER.some(
      (serviceId) => effectiveState.tier2Pools[serviceId].safetyCutoffPercent !== DEFAULT_SAFETY_CUTOFF_PERCENT,
    );
    return orderChanged || cutoffChanged;
  }, [effectiveState]);

  function commitCascadeState(nextState: CreditCascadeState): void {
    setCascadeState(nextState);
    saveCreditCascadePreferences(extractCreditCascadePreferences(nextState));
  }

  function handleMoveService(serviceId: CreditCascadeServiceId, direction: "up" | "down"): void {
    const nextOrder = reorderCreditService(effectiveState.tier2Order, serviceId, direction);
    commitCascadeState(Object.freeze({ ...effectiveState, tier2Order: nextOrder }));
  }

  function handleSimulateServiceExhaustion(
    serviceId: CreditCascadeServiceId,
    reason: CascadeExhaustionReason,
  ): void {
    const result = advanceCascadeOnExhaustion(effectiveState, serviceId, reason);
    commitCascadeState(result.nextState);
  }

  function handleSimulateNextFailover(): void {
    const targetId =
      plan.activeServiceId
      ?? effectiveState.tier2Order.find((serviceId) =>
        isTier2ServiceAvailable(effectiveState.tier2Pools[serviceId], effectiveState.blockPaidOverage),
      );
    if (!targetId) return;
    const reason = ROTATING_SIMULATION_REASONS[exhaustedCount % ROTATING_SIMULATION_REASONS.length] ?? "http_429";
    handleSimulateServiceExhaustion(targetId, reason);
  }

  function handleResetExhaustion(serviceId?: CreditCascadeServiceId): void {
    commitCascadeState(resetCreditCascadeExhaustion(effectiveState, serviceId));
  }

  function handleResetDefaults(): void {
    commitCascadeState(
      createCreditCascadeState({
        tier1UserByok: userByok,
        tier2Order: DEFAULT_CREDIT_CASCADE_ORDER,
        preferredVramTier: effectiveState.preferredVramTier,
        webGpu,
        localOllamaConnected,
        localComfyUiConnected,
        blockPaidOverage: true,
      }),
    );
  }

  function handleChangeCutoff(serviceId: CreditCascadeServiceId, cutoffPercent: number): void {
    commitCascadeState(setCreditServiceSafetyCutoff(effectiveState, serviceId, cutoffPercent));
  }

  function handleSelectVramTier(tierId: LocalGpuVramTierId): void {
    commitCascadeState(Object.freeze({ ...effectiveState, preferredVramTier: tierId }));
  }

  const nextSimulatableServiceId =
    plan.activeServiceId
    ?? effectiveState.tier2Order.find((serviceId) =>
      isTier2ServiceAvailable(effectiveState.tier2Pools[serviceId], effectiveState.blockPaidOverage),
    )
    ?? null;

  return (
    <section
      id="ai-credit-cascade"
      data-testid="credit-cascade-priority-panel"
      aria-labelledby="credit-cascade-priority-title"
      data-spectrum-domain="3d"
      data-ink="panel"
      className={cn(
        "atelier-surface-card ink-frame min-w-0 rounded-3xl border border-line bg-card p-4 sm:p-6 [word-break:keep-all]",
        className,
      )}
    >
      <header className="flex flex-col gap-3 border-b border-line pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 max-w-2xl space-y-1.5">
          <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-accent">
            <Layers className="size-3.5 shrink-0" aria-hidden="true" />
            <span>3단계 자동 전환 정책 · 추가 결제 방지</span>
          </p>
          <h2
            id="credit-cascade-priority-title"
            className="text-balance text-xl font-bold tracking-[-0.025em] text-fg sm:text-2xl"
          >
            내 API 키 → 무료·크레딧 자동 소진 → 로컬 AI·GPU 전환
          </h2>
          <p className="text-sm leading-6 text-fg-2">
            내가 연결한 API 키를 가장 먼저 쓰고, 키가 없거나 한도에 닿으면 무료·크레딧 고품질 풀을 안전 차단선(90%)까지만 차례대로 사용해요.
            모두 소진되면 추가 과금 없이 기기 내 로컬 AI와 GPU로 자동 전환해요.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="credit-cascade-active-tier-badge"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold tabular-nums",
              plan.activeTier === 1
                ? "bg-accent text-on-accent"
                : plan.activeTier === 2
                  ? "bg-good/12 text-good"
                  : "bg-warn/12 text-warn",
            )}
          >
            <Zap className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{plan.tierLabelKo}</span>
          </span>
          <span
            data-testid="credit-cascade-zero-overage-badge"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1.5 text-xs font-bold text-fg tabular-nums"
          >
            <ShieldCheck className="size-3.5 shrink-0 text-good" aria-hidden="true" />
            <span>추가 과금 차단(₩0 초과 방지)</span>
          </span>
        </div>
      </header>

      <div className="mt-4 space-y-3">
        <div
          data-testid="credit-cascade-live-summary"
          className="ink-frame flex flex-col gap-2 rounded-2xl border border-line bg-panel/80 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4"
        >
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-bold text-fg">{plan.headlineKo}</p>
            <p className="text-xs leading-5 text-fg-2 tabular-nums">{plan.sublineKo}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-lg border border-line bg-card px-2.5 py-1 font-semibold text-fg tabular-nums">
              현재 모델: {plan.activeModelId}
            </span>
            <span className="rounded-lg bg-raised/80 px-2.5 py-1 font-medium text-fg-2 tabular-nums">
              다음 전환: {plan.nextFallbackLabelKo}
            </span>
            {!serverPoolConnected && plan.activeTier === 2 ? (
              <span className="rounded-lg bg-warn/12 px-2.5 py-1 font-semibold text-warn">
                서버 공용 풀 오프라인 · 우선순위 대기
              </span>
            ) : null}
          </div>
        </div>

        <ol aria-label="3단계 AI 실행 우선순위" data-ink-stagger="panel" className="grid gap-2.5 md:grid-cols-3">
          {plan.tierSummaries.map((item) => {
            const isActive = item.tier === plan.activeTier;
            return (
              <li
                key={item.tier}
                data-testid={`credit-cascade-tier-step-${item.tier}`}
                data-active={isActive ? "true" : "false"}
                className={cn(
                  "ink-frame flex min-w-0 flex-col justify-between gap-2 rounded-2xl border p-3.5 transition-colors motion-reduce:transition-none",
                  isActive ? "border-accent/50 bg-accent-soft/45" : "atelier-surface-card border-line bg-card",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-bold text-fg">{item.titleKo}</span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums",
                      tierStatusBadgeClass(item.status),
                    )}
                  >
                    {item.statusLabelKo}
                  </span>
                </div>
                <p className="text-xs leading-5 text-fg-2 tabular-nums">{item.detailKo}</p>
                {item.tier === 1 ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {CLOUD_BYOK_TIER_ORDER.map((providerId) => {
                      const spec = CLOUD_BYOK_ENDPOINT_SPECS[providerId];
                      const connected = userByok?.configured && userByok.providerId === providerId;
                      return (
                        <span
                          key={providerId}
                          className={cn(
                            "rounded-md px-2 py-0.5 text-[11px] font-semibold",
                            connected ? "bg-accent text-on-accent" : "bg-card text-fg-2",
                          )}
                        >
                          {spec.shortLabelKo}
                        </span>
                      );
                    })}
                    {!userByok?.configured ? (
                      onOpenSimpleByokSetup ? (
                        <button
                          type="button"
                          data-testid="cascade-open-byok-btn"
                          onClick={onOpenSimpleByokSetup}
                          className={cn(
                            "mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-accent hover:bg-raised",
                            TACTILE_TRANSITION,
                          )}
                        >
                          <KeyRound className="size-3.5 shrink-0" aria-hidden="true" />
                          <span>내 API 키 연결하기</span>
                        </button>
                      ) : (
                        <Link
                          href="/settings/ai"
                          className="mt-1 inline-flex min-h-11 items-center gap-1 text-xs font-bold text-accent underline-offset-4 transition-[color,transform] duration-150 hover:underline active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none"
                        >
                          <KeyRound className="size-3.5 shrink-0" aria-hidden="true" />
                          <span>내 API 키 설정 열기 →</span>
                        </Link>
                      )
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>

      {effectiveState.lastTransition ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="credit-cascade-transition-notice"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-raised/75 px-4 py-3 text-xs"
        >
          <p className="font-semibold text-fg">{effectiveState.lastTransition.summaryKo}</p>
          <span className="rounded-full bg-good/12 px-2.5 py-1 font-bold text-good tabular-nums">
            추가 과금 ₩0 차단됨
          </span>
        </div>
      ) : null}

      <div className="ink-frame mt-5 rounded-2xl border border-line bg-panel/70 p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-0.5">
            <h3 className="text-base font-bold text-fg">
              2순위 무료·크레딧 고품질 풀 우선순위
            </h3>
            <p className="text-xs leading-5 text-fg-2 tabular-nums">
              위에서 아래 순서대로 고품질 모델을 먼저 호출하고, 각 서비스의 안전 차단선 도달 시 유료 전환 없이 다음 풀로 넘어가요.
              (사용 가능 {plan.availableTier2Count}/{plan.totalTier2Count})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="cascade-simulate-next-btn"
              disabled={!nextSimulatableServiceId}
              onClick={handleSimulateNextFailover}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-on-accent hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45",
                TACTILE_TRANSITION,
              )}
            >
              <Zap className="size-3.5 shrink-0" aria-hidden="true" />
              <span>한도 소진 시 다음 전환 테스트</span>
            </button>
            <button
              type="button"
              data-testid="cascade-reset-exhaustion-btn"
              disabled={exhaustedCount === 0}
              onClick={() => handleResetExhaustion()}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-fg-2 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-45",
                TACTILE_TRANSITION,
              )}
            >
              <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
              <span>소진 상태 초기화</span>
            </button>
            {isCustomOrderOrCutoff ? (
              <button
                type="button"
                data-testid="cascade-reset-order-btn"
                onClick={handleResetDefaults}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
                  TACTILE_TRANSITION,
                )}
              >
                <span>기본 순서 복원</span>
              </button>
            ) : null}
          </div>
        </div>

        <ol
          data-testid="credit-cascade-tier2-list"
          aria-label="2순위 무료·크레딧 서비스 우선순위 목록"
          className="mt-3.5 space-y-2"
        >
          {effectiveState.tier2Order.map((serviceId, index) => {
            const spec = CREDIT_CASCADE_SERVICES[serviceId];
            const pool = effectiveState.tier2Pools[serviceId];
            const available = isTier2ServiceAvailable(pool, effectiveState.blockPaidOverage);
            const isCurrentActive = plan.activeTier === 2 && plan.activeServiceId === serviceId;
            const isFirst = index === 0;
            const isLast = index === effectiveState.tier2Order.length - 1;

            return (
              <li
                key={serviceId}
                data-testid={`cascade-service-row-${serviceId}`}
                data-exhausted={available ? "false" : "true"}
                data-active={isCurrentActive ? "true" : "false"}
                className={cn(
                  "ink-frame flex flex-col gap-3 rounded-xl border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between motion-reduce:transition-none",
                  isCurrentActive
                    ? "border-accent/50 bg-card"
                    : available
                      ? "atelier-surface-card border-line bg-card"
                      : "border-line bg-raised/55 opacity-80",
                )}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-lg text-xs font-extrabold tabular-nums",
                      isCurrentActive
                        ? "bg-accent text-on-accent"
                        : available
                          ? "bg-raised text-fg"
                          : "bg-bad/12 text-bad",
                    )}
                  >
                    {index + 1}
                  </span>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-fg">{spec.labelKo}</span>
                      <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] font-semibold text-fg-2">
                        {spec.poolKindKo}
                      </span>
                      <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] font-semibold text-fg tabular-nums">
                        {spec.bestQualityModel}
                      </span>
                      <span
                        data-testid={`cascade-cutoff-badge-${serviceId}`}
                        className="rounded-md bg-good/12 px-2 py-0.5 text-[11px] font-bold text-good tabular-nums"
                      >
                        차단선 {pool.safetyCutoffPercent}%
                      </span>
                    </div>
                    <p className="text-xs leading-5 text-fg-2 tabular-nums">
                      {!available && pool.exhaustedReason
                        ? `${EXHAUSTION_REASON_LABELS_KO[pool.exhaustedReason]} · 추가 과금을 막고 건너뛰어요.`
                        : `${spec.strengthKo} · ${spec.cutoffNoteKo}`}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5 self-end sm:self-center">
                  <span
                    data-testid={`cascade-service-status-${serviceId}`}
                    className={cn(
                      "rounded-full px-2.5 py-1 text-xs font-bold tabular-nums",
                      isCurrentActive
                        ? "bg-accent-soft text-accent"
                        : available
                          ? "bg-good/12 text-good"
                          : "bg-bad/12 text-bad",
                    )}
                  >
                    {isCurrentActive ? "현재 활성" : available ? "대기 중" : "소진 · 차단됨"}
                  </span>
                  <button
                    type="button"
                    data-testid={`cascade-move-up-${serviceId}`}
                    aria-label={`${spec.labelKo} 우선순위 위로 이동`}
                    disabled={isFirst}
                    onClick={() => handleMoveService(serviceId, "up")}
                    className={cn(
                      "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-35",
                      TACTILE_TRANSITION,
                    )}
                  >
                    <ArrowUp className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid={`cascade-move-down-${serviceId}`}
                    aria-label={`${spec.labelKo} 우선순위 아래로 이동`}
                    disabled={isLast}
                    onClick={() => handleMoveService(serviceId, "down")}
                    className={cn(
                      "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-35",
                      TACTILE_TRANSITION,
                    )}
                  >
                    <ArrowDown className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      <CreditCrossModelOptimizerCard state={effectiveState} plan={plan} />

      <CreditCascadeLocalGpuSection
        state={effectiveState}
        plan={plan}
        webGpu={webGpu}
        exhaustedCount={exhaustedCount}
        onSelectVramTier={handleSelectVramTier}
        onChangeCutoff={handleChangeCutoff}
        onSimulateExhaustion={handleSimulateServiceExhaustion}
        onRestoreService={(serviceId) => handleResetExhaustion(serviceId)}
      />
    </section>
  );
}
