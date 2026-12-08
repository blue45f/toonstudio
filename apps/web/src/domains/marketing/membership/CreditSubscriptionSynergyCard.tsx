import { ArrowRight, Check, Coins, Layers3, Minus, Plus, ShieldCheck, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";

import { MEMBERSHIP_ECONOMY_POLICY } from "@toonstudio/core/membership-wallet";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import {
  MONTHLY_WORKLOAD_PRESETS,
  TRANSPARENT_CREDIT_ACTION_COSTS,
  WALLET_DEDUCTION_AND_EXPIRY_RULES,
  calculateMonthlyCreditSynergy,
  type MonthlyWorkloadInput,
} from "./credit-subscription-synergy";

export interface CreditSubscriptionSynergyCardProps {
  readonly className?: string;
}

const KRW_FORMATTER = new Intl.NumberFormat("ko-KR");

function StepperRow({
  id,
  label,
  unitCostCredits,
  value,
  step,
  onChange,
  unitMonthlySuffix,
}: {
  readonly id: string;
  readonly label: string;
  readonly unitCostCredits: number;
  readonly value: number;
  readonly step: number;
  readonly onChange: (next: number) => void;
  readonly unitMonthlySuffix: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-panel px-3.5 py-2.5">
      <div className="min-w-0">
        <p className="text-xs font-bold text-fg [word-break:keep-all]">{label}</p>
        <p className="mt-0.5 text-xs text-fg-3 tabular-nums">
          {KRW_FORMATTER.format(unitCostCredits)} {unitMonthlySuffix}{" "}
          <strong className="font-bold text-fg">
            {KRW_FORMATTER.format(value * unitCostCredits)} C
          </strong>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          data-testid={`synergy-stepper-${id}-minus`}
          aria-label={`${label} 줄이기`}
          onClick={() => onChange(Math.max(0, value - step))}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-card text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none"
        >
          <Minus size={14} aria-hidden="true" />
        </button>
        <span
          data-testid={`synergy-stepper-${id}-value`}
          className="min-w-[3.25rem] text-center text-sm font-extrabold text-fg tabular-nums"
        >
          {KRW_FORMATTER.format(value)}
        </span>
        <button
          type="button"
          data-testid={`synergy-stepper-${id}-plus`}
          aria-label={`${label} 늘리기`}
          onClick={() => onChange(Math.min(2_000, value + step))}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-card text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none"
        >
          <Plus size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/**
 * 구독 월 포함 크레딧 자동 충전, 단건 충전 단가 비교, 미사용 크레딧 이월·유효기간,
 * 작업별 크레딧 소모량을 하나의 종이 기반(Paper-Backed Calm Atelier) 패널로 통합 안내한다.
 *
 * 참고: /pricing 페이지의 4-article 카드 계약(screen.getAllByRole("article") === 4)을
 * 보존하기 위해 내부에 <article> 태그를 두지 않고 section·div·table·dl만 사용한다.
 */
export function CreditSubscriptionSynergyCard({
  className,
}: CreditSubscriptionSynergyCardProps) {
  const bi = useBilingual("CreditSubscriptionSynergyCard");
  const [selectedPresetId, setSelectedPresetId] = useState<string>("serial");
  const [workload, setWorkload] = useState<MonthlyWorkloadInput>(
    MONTHLY_WORKLOAD_PRESETS[1]!.input,
  );

  const summary = useMemo(
    () => calculateMonthlyCreditSynergy(workload),
    [workload],
  );
  const recommendedPlan = summary.plans.find(
    (plan) => plan.planId === summary.recommendedPlanId,
  ) ?? summary.plans[0]!;
  const betaFreeMode = !MEMBERSHIP_ECONOMY_POLICY.paymentsEnabled;

  function applyPreset(presetId: string, nextInput: MonthlyWorkloadInput): void {
    setSelectedPresetId(presetId);
    setWorkload(nextInput);
  }

  function updateField(field: keyof MonthlyWorkloadInput, value: number): void {
    setSelectedPresetId("custom");
    setWorkload((prev) => ({ ...prev, [field]: value }));
  }

  return (
    <section
      id="credit-synergy"
      data-testid="credit-subscription-synergy-card"
      aria-labelledby="credit-synergy-heading"
      className={cn(
        "paper-backed-surface rounded-2xl p-4 sm:p-6 [word-break:keep-all]",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div className="min-w-0 max-w-2xl space-y-1.5">
          <p className="eyebrow inline-flex items-center gap-1.5 text-accent">
            <Coins size={14} aria-hidden="true" />
            <span>
              {bi(
                "구독 혜택 + 월간 크레딧 자동 충전 · 투명 소모 계산기",
                "Subscription + Monthly Credit Synergy Estimator",
              )}
            </span>
          </p>
          <h2
            id="credit-synergy-heading"
            className="text-balance text-xl font-bold tracking-[-0.025em] text-fg sm:text-2xl"
          >
            {bi(
              "내 작업량에 맞는 구독 크레딧과 단건 충전 차이를 바로 계산하세요",
              "Compare monthly plan credits vs top-up economics for your workload",
            )}
          </h2>
          <p className="text-sm leading-6 text-fg-2">
            {bi(
              "로컬 캔버스·3D·개인 API 키 작업은 0 C이며, 서버 AI·배치 렌더만 아래 단가로 차감돼요.",
              "Local drawing, 3D and personal BYOK spend 0 C; only server AI and batch render use credits.",
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="synergy-mode-badge"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold",
              betaFreeMode
                ? "border-good/40 bg-good/10 text-good"
                : "border-accent/40 bg-accent-soft text-accent",
            )}
          >
            <ShieldCheck size={14} aria-hidden="true" />
            {betaFreeMode
              ? bi("현재 구현: 베타 무결제(₩0) · 활동 적립 활성", "Current: Free Beta (₩0) · Activity Rewards")
              : bi("정식 과금 활성 · 자동충전 적용", "Paid Billing Active")}
          </span>
        </div>
      </div>

      {/* 프리셋 선택 버튼 (5~9 컨트롤 예산 내) */}
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={bi("월간 제작 패턴 프리셋", "Monthly workload presets")}>
        {MONTHLY_WORKLOAD_PRESETS.map((preset) => {
          const active = selectedPresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`synergy-preset-${preset.id}`}
              aria-pressed={active}
              onClick={() => applyPreset(preset.id, preset.input)}
              className={cn(
                "min-h-11 rounded-xl border px-3.5 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none",
                active
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-line bg-panel text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg",
              )}
            >
              <span className="block font-bold">{bi(preset.labelKo, preset.labelEn)}</span>
              <span className="mt-0.5 block text-fg-3">{bi(preset.summaryKo, preset.summaryEn)}</span>
            </button>
          );
        })}
      </div>

      {/* 좌: 작업량 조절 + 예측 결과 / 우: 등급별 자동충전·단가 비교 */}
      <div className="mt-5 grid gap-5 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-5">
          <StepperRow
            id="storyboards"
            label={bi("스토리보드 콘티 시안", "Storyboard sequences")}
            unitCostCredits={10}
            value={summary.input.storyboardsPerMonth}
            step={10}
            onChange={(next) => updateField("storyboardsPerMonth", next)}
            unitMonthlySuffix={bi("C/회 · 월 합계", "C/run · Monthly total")}
          />
          <StepperRow
            id="images"
            label={bi("AI 보조 이미지 시안", "AI reference images")}
            unitCostCredits={8}
            value={summary.input.imagesPerMonth}
            step={20}
            onChange={(next) => updateField("imagesPerMonth", next)}
            unitMonthlySuffix={bi("C/회 · 월 합계", "C/run · Monthly total")}
          />
          <StepperRow
            id="threeD"
            label={bi("3D 소품·배경 메시 생성", "3D prop / scene meshes")}
            unitCostCredits={20}
            value={summary.input.threeDAssetsPerMonth}
            step={5}
            onChange={(next) => updateField("threeDAssetsPerMonth", next)}
            unitMonthlySuffix={bi("C/회 · 월 합계", "C/run · Monthly total")}
          />

          <div
            data-testid="synergy-estimate-summary"
            className="paper-inset-well rounded-xl p-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs font-bold text-fg-2">
                {bi("예상 월간 소모량", "Estimated monthly spend")}
              </span>
              <span
                data-testid="synergy-total-credits"
                className="numeral text-2xl font-extrabold text-fg"
              >
                {KRW_FORMATTER.format(summary.totalMonthlyCredits)} C
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-fg-2 tabular-nums">
              {bi(
                `일 평균 약 ${KRW_FORMATTER.format(summary.dailyAverageCredits)} C · 단건 팩(10원/C)만으로 충전 시 정식 기준 ${KRW_FORMATTER.format(summary.standaloneTopUpOnlyKrw)}원 상당`,
                `~${KRW_FORMATTER.format(summary.dailyAverageCredits)} C/day · Top-up benchmark: ${KRW_FORMATTER.format(summary.standaloneTopUpOnlyKrw)} KRW`,
              )}
            </p>
            <p className="mt-2 flex items-center gap-1.5 text-xs font-bold text-accent">
              <Sparkles size={14} aria-hidden="true" />
              <span data-testid="synergy-recommended-plan">
                {bi(
                  `적합 플랜: ${recommendedPlan.label} (월 ${KRW_FORMATTER.format(recommendedPlan.monthlyIncludedCredits)} C 자동 포함)`,
                  `Recommended: ${recommendedPlan.label} (${KRW_FORMATTER.format(recommendedPlan.monthlyIncludedCredits)} C/mo included)`,
                )}
              </span>
            </p>
          </div>
        </div>

        <div className="space-y-3 lg:col-span-7">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {summary.plans.map((plan) => {
              const isBest = plan.planId === summary.recommendedPlanId;
              return (
                <div
                  key={plan.planId}
                  data-testid={`synergy-plan-${plan.planId}`}
                  data-recommended={isBest ? "true" : "false"}
                  className={cn(
                    "rounded-xl border p-3.5 transition-colors",
                    isBest
                      ? "border-accent bg-accent-soft/40"
                      : "border-line bg-panel",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-fg">{plan.label}</span>
                    {isBest ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-xs font-bold text-on-accent">
                        <Check size={12} aria-hidden="true" />
                        {bi("작업량 맞춤", "Best match")}
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-fg-3 tabular-nums">
                        {plan.storageGb}GB
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-base font-extrabold text-fg tabular-nums">
                    {bi(
                      `월 ${KRW_FORMATTER.format(plan.monthlyIncludedCredits)} C 자동 충전`,
                      `${KRW_FORMATTER.format(plan.monthlyIncludedCredits)} C/mo`,
                    )}
                  </p>
                  <p className="mt-0.5 text-xs text-fg-2 tabular-nums">
                    {plan.plannedMonthlyPriceKrw === 0
                      ? bi(
                          `일일 한도 ${KRW_FORMATTER.format(plan.dailyCreditLimit)} C · 현재 0원`,
                          `Daily cap ${KRW_FORMATTER.format(plan.dailyCreditLimit)} C · ₩0`,
                        )
                      : bi(
                          `예정 ${KRW_FORMATTER.format(plan.plannedMonthlyPriceKrw)}원/월 · 크레딧당 ${plan.effectiveKrwPerCredit}원 (단건 대비 ${plan.savingsPercentVsTopUp}% 절감 · 현재 베타 0원)`,
                          `Planned ${KRW_FORMATTER.format(plan.plannedMonthlyPriceKrw)} KRW/mo · ${plan.savingsPercentVsTopUp}% lower unit rate`,
                        )}
                  </p>
                  <p className="mt-2 border-t border-line/70 pt-2 text-xs font-semibold tabular-nums">
                    {plan.fitsWithoutTopUp ? (
                      <span className="text-good">
                        {bi(
                          `추가 충전 0 C (월 여유 ${KRW_FORMATTER.format(plan.monthlyIncludedCredits - summary.totalMonthlyCredits)} C)`,
                          `0 C top-up needed (${KRW_FORMATTER.format(plan.monthlyIncludedCredits - summary.totalMonthlyCredits)} C left)`,
                        )}
                      </span>
                    ) : (
                      <span className="text-fg-2">
                        {bi(
                          `초과 시 +${KRW_FORMATTER.format(plan.shortfallCredits)} C 추가 필요`,
                          `Needs +${KRW_FORMATTER.format(plan.shortfallCredits)} C top-up`,
                        )}
                      </span>
                    )}
                  </p>
                </div>
              );
            })}
          </div>

          {/* 미사용 크레딧 이월·소진 우선순위 요약 */}
          <div className="rounded-xl border border-line bg-panel p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-bold text-fg">
              <Layers3 size={14} className="text-accent" aria-hidden="true" />
              {bi(
                "미사용 크레딧 이월 기준 및 자동 차감 순서",
                "Unused Credit Rollover & Automatic Deduction Order",
              )}
            </p>
            <ol className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {WALLET_DEDUCTION_AND_EXPIRY_RULES.map((rule) => (
                <li
                  key={rule.id}
                  data-testid={`synergy-rule-${rule.id}`}
                  className="rounded-lg border border-line bg-card px-3 py-2 text-xs"
                >
                  <p className="font-bold text-fg tabular-nums">
                    {rule.stepOrder}. {bi(rule.bucketKo, rule.bucketEn)}
                  </p>
                  <p className="mt-0.5 font-semibold text-accent">{bi(rule.cadenceKo, rule.cadenceEn)}</p>
                  <p className="mt-0.5 text-fg-2">{bi(rule.rolloverKo, rule.rolloverEn)}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>

      {/* 작업별 크레딧 소모량 투명 공개 (progressive disclosure) */}
      <details
        data-testid="synergy-action-costs-disclosure"
        className="group mt-4 rounded-xl border border-line bg-panel"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span className="tabular-nums">
            {bi(
              `작업별 서버 크레딧 소모량 투명 안내 (${TRANSPARENT_CREDIT_ACTION_COSTS.length}개 기능 · 로컬 작업 0 C)`,
              `Transparent per-action credit table (${TRANSPARENT_CREDIT_ACTION_COSTS.length} actions · Local 0 C)`,
            )}
          </span>
          <span className="text-fg-3 group-open:hidden">{bi("표 펼치기", "Show table")}</span>
          <span className="hidden text-accent group-open:inline">{bi("접기", "Hide")}</span>
        </summary>
        <div className="border-t border-line p-3">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {TRANSPARENT_CREDIT_ACTION_COSTS.map((cost) => (
              <div
                key={cost.key}
                className="flex items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-fg">{bi(cost.labelKo, cost.labelEn)}</p>
                  <p className="text-fg-3">{bi(cost.unitHintKo, cost.unitHintEn)}</p>
                </div>
                <span className="shrink-0 font-bold text-accent tabular-nums">
                  {cost.rangeLabel}
                </span>
              </div>
            ))}
          </div>
        </div>
      </details>

      {/* 랭킹 공정성 원칙 분리 배지 + 실제 동선 연결 */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-raised/60 px-4 py-3 text-xs">
        <p data-testid="synergy-ranking-fairness-note" className="text-fg-2">
          <strong className="font-bold text-fg">
            {bi("랭킹·검색 공정성 분리:", "Ranking Independence:")}
          </strong>{" "}
          {bi(
            "구독 등급, 크레딧 소모량, 후원은 작품 랭킹·검색 순위에 반영되지 않으며, 스폰서 지면은 AD 배지로 항상 분리 표기돼요.",
            "Tiers, credit spend, and donations never alter organic rankings; sponsored placements are always separated with an AD badge.",
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/membership"
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 font-semibold text-fg transition-colors hover:border-line-strong hover:bg-raised"
          >
            <span>{bi("지갑·활동 적립 보기", "Wallet & rewards")}</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
          <Link
            href="/studio/ai-lab#ai-credit-playbook"
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 font-semibold text-fg transition-colors hover:border-line-strong hover:bg-raised"
          >
            <span>{bi("₩0 활용 레시피", "₩0 Credit Playbook")}</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
